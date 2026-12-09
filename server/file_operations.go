package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"path"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5"
)

type fileCommand struct {
	Operation string   `json:"operation"`
	IDs       []string `json:"ids"`
	Folder    string   `json:"folder"` // empty means the library root
	RequestID string   `json:"request_id"`
}

func (c *fileCommand) validate() error {
	switch c.Operation {
	case "copy", "move":
		if c.Folder != "" && !uuidPattern.MatchString(c.Folder) {
			return bad("Некорректная папка назначения")
		}
	case "trash", "restore":
		if c.Folder != "" {
			return bad("Для этой операции папка не требуется")
		}
	default:
		return bad("Неизвестная операция")
	}
	if !uuidPattern.MatchString(c.RequestID) || len(c.IDs) == 0 || len(c.IDs) > 100 {
		return bad("Выберите от 1 до 100 файлов")
	}
	sort.Strings(c.IDs)
	for i, id := range c.IDs {
		if !uuidPattern.MatchString(id) || (i > 0 && c.IDs[i-1] == id) {
			return bad("Некорректный список файлов")
		}
	}
	return nil
}

type sourceFile struct{ ID, Name, Folder string }

func (a *App) fileOperation(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	var cmd fileCommand
	if err = decode(w, r, &cmd); err != nil {
		return err
	}
	if err = cmd.validate(); err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	// Serialize batches within one library, including concurrent name allocation and retries.
	if _, err = tx.Exec(ctx, "SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE", u.ID); err != nil {
		return err
	}
	fingerprint := hash(cmd.Operation + "|" + cmd.Folder + "|" + strings.Join(cmd.IDs, ","))
	var prior string
	var ids []string
	err = tx.QueryRow(ctx, `SELECT fingerprint,result_ids FROM library_operation_receipts WHERE owner_id=$1 AND request_id=$2`, u.ID, cmd.RequestID).Scan(&prior, &ids)
	if err == nil {
		if prior != fingerprint {
			return problem{409, "Идентификатор запроса уже использован"}
		}
		return send(w, map[string]any{"ids": ids})
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}

	if cmd.Folder != "" {
		var folder string
		if err = tx.QueryRow(ctx, "SELECT id FROM library_folders WHERE owner_id=$1 AND id=$2 FOR KEY SHARE", u.ID, cmd.Folder).Scan(&folder); err != nil {
			return err
		}
	}
	rows, err := tx.Query(ctx, `SELECT id,name,coalesce(folder_id::text,'') FROM library_files
		WHERE owner_id=$1 AND id=ANY($2::uuid[]) AND (trashed_at IS NOT NULL)=$3
		ORDER BY id FOR UPDATE`, u.ID, cmd.IDs, cmd.Operation == "restore")
	if err != nil {
		return err
	}
	files, err := pgx.CollectRows(rows, pgx.RowToStructByPos[sourceFile])
	if err != nil {
		return err
	}
	if len(files) != len(cmd.IDs) {
		return problem{404, "Один из файлов недоступен. Обновите список и выберите файлы снова"}
	}

	ids = cmd.IDs
	switch cmd.Operation {
	case "copy", "move":
		ids, err = transferFiles(ctx, tx, u.ID, cmd, files)
	case "trash":
		_, err = tx.Exec(ctx, "UPDATE library_files SET trashed_at=now() WHERE owner_id=$1 AND id=ANY($2::uuid[])", u.ID, cmd.IDs)
	case "restore":
		_, err = tx.Exec(ctx, "UPDATE library_files SET trashed_at=NULL WHERE owner_id=$1 AND id=ANY($2::uuid[])", u.ID, cmd.IDs)
	}
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "DELETE FROM library_operation_receipts WHERE owner_id=$1 AND created_at < now()-interval '7 days'", u.ID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO library_operation_receipts(owner_id,request_id,fingerprint,result_ids) VALUES($1,$2,$3,$4::uuid[])`, u.ID, cmd.RequestID, fingerprint, ids); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, map[string]any{"ids": ids})
}

func transferFiles(ctx context.Context, tx pgx.Tx, owner string, cmd fileCommand, files []sourceFile) ([]string, error) {
	rows, err := tx.Query(ctx, `SELECT name FROM library_files WHERE owner_id=$1 AND folder_id IS NOT DISTINCT FROM nullif($2,'')::uuid AND trashed_at IS NULL`, owner, cmd.Folder)
	if err != nil {
		return nil, err
	}
	used := make(map[string]bool)
	for rows.Next() {
		var name string
		if err = rows.Scan(&name); err != nil {
			rows.Close()
			return nil, err
		}
		used[strings.ToLower(name)] = true
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(files))
	for _, file := range files {
		id := file.ID
		if cmd.Operation == "move" && file.Folder == cmd.Folder {
			ids = append(ids, id)
			continue
		}
		name := availableFileName(file.Name, used, cmd.Operation == "copy")
		used[strings.ToLower(name)] = true
		if cmd.Operation == "copy" {
			err = tx.QueryRow(ctx, `INSERT INTO library_files(owner_id,folder_id,name,description,tags,object_key,content_type,size,search_excerpt)
				SELECT owner_id,nullif($3,'')::uuid,$4,description,tags,object_key,content_type,size,search_excerpt
				FROM library_files WHERE owner_id=$1 AND id=$2 RETURNING id`, owner, file.ID, cmd.Folder, name).Scan(&id)
		} else {
			_, err = tx.Exec(ctx, `UPDATE library_files SET folder_id=nullif($3,'')::uuid,name=$4 WHERE owner_id=$1 AND id=$2`, owner, file.ID, cmd.Folder, name)
		}
		if err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, nil
}

func availableFileName(name string, used map[string]bool, copyFile bool) string {
	if !used[strings.ToLower(name)] {
		return name
	}
	ext := path.Ext(name)
	if ext == name || len([]rune(ext)) > 64 {
		ext = ""
	}
	stem := []rune(strings.TrimSuffix(name, ext))
	for n := 1; ; n++ {
		suffix := fmt.Sprintf(" (%d)", n+1)
		if copyFile {
			suffix = " (копия)"
			if n > 1 {
				suffix = fmt.Sprintf(" (копия %d)", n)
			}
		}
		limit := 240 - len([]rune(suffix+ext))
		candidate := string(stem[:min(len(stem), limit)]) + suffix + ext
		if !used[strings.ToLower(candidate)] {
			return candidate
		}
	}
}
