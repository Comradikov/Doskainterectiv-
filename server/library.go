package main

import (
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/minio/minio-go/v7"
)

const libraryMaxFile = 80 << 20
const libraryPreviewBytes = 64 << 10
const libraryFileColumns = "id,folder_id,name,description,tags,favorite,content_type,size,created_at,trashed_at"

func libraryName(s string, limit int) bool {
	return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= limit && !strings.ContainsAny(s, "/\\") && strings.IndexFunc(s, unicode.IsControl) < 0
}

func libraryRelationError(err error) error {
	if unique(err) {
		return problem{409, "В этой папке уже есть раздел с таким названием"}
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "23503" {
		return problem{409, "Проверьте выбранную папку. Удалить можно только пустую папку, включая файлы в корзине"}
	}
	return err
}

func (a *App) libraryFolders(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	return a.jsonQuery(w, r, `SELECT jsonb_build_object(
		'folders',coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY lower(f.name),f.id) FROM
		(SELECT id,parent_id,name FROM library_folders WHERE owner_id=$1) f),'[]'),
		'count',count(*) FILTER (WHERE trashed_at IS NULL),
		'bytes',(SELECT coalesce(sum(size),0) FROM library_blobs WHERE owner_id=$1))
		FROM library_files WHERE owner_id=$1`, u.ID)
}

func (a *App) libraryFolder(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	if r.Method == http.MethodDelete {
		result, err := a.db.Exec(ctx, "DELETE FROM library_folders WHERE owner_id=$1 AND id=$2", u.ID, id(r))
		if err != nil {
			return libraryRelationError(err)
		}
		if result.RowsAffected() == 0 {
			return missing()
		}
		return send(w, true)
	}
	var b struct{ Name, Parent string }
	if err = decode(w, r, &b); err != nil {
		return err
	}
	b.Name = strings.TrimSpace(b.Name)
	if !libraryName(b.Name, 180) || b.Parent != "" && !uuidPattern.MatchString(b.Parent) {
		return bad("Проверьте название и родительскую папку")
	}
	var key string
	if r.Method == http.MethodPost {
		err = a.db.QueryRow(ctx, `INSERT INTO library_folders(owner_id,name,parent_id) VALUES($1,$2,nullif($3,'')::uuid) RETURNING id`, u.ID, b.Name, b.Parent).Scan(&key)
	} else {
		err = a.db.QueryRow(ctx, `UPDATE library_folders SET name=$3 WHERE owner_id=$1 AND id=$2 RETURNING id`, u.ID, id(r), b.Name).Scan(&key)
	}
	if err != nil {
		return libraryRelationError(err)
	}
	return send(w, map[string]string{"id": key})
}

func (a *App) libraryList(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	query := r.URL.Query()
	view, folder, q := query.Get("view"), query.Get("folder"), strings.TrimSpace(query.Get("q"))
	if view != "" && view != "all" && view != "favorites" && view != "trash" || folder != "" && !uuidPattern.MatchString(folder) || len(q) > 500 {
		return bad("Некорректные параметры поиска")
	}
	page := 0
	if raw := query.Get("page"); raw != "" {
		page, err = strconv.Atoi(raw)
		if err != nil || page < 0 || page > 100000 {
			return bad("Некорректная страница")
		}
	}
	order := "created_at DESC, id"
	if query.Get("sort") == "name" {
		order = `lower(name COLLATE "und-x-icu"), id`
	}
	// Fetch the count and page in the same snapshot. Only the selected page carries file metadata.
	return a.jsonQuery(w, r, `WITH matches AS NOT MATERIALIZED (
		SELECT * FROM library_files WHERE owner_id=$1 AND (trashed_at IS NOT NULL)=($2='trash')
		AND ($2!='favorites' OR favorite) AND ($3='' OR folder_id=nullif($3,'')::uuid)
		AND ($4='' OR position(lower($4 COLLATE "und-x-icu") in lower((name||' '||description||' '||array_to_string(tags,' ')||' '||search_excerpt) COLLATE "und-x-icu"))>0)
	), items AS (SELECT `+libraryFileColumns+` FROM matches ORDER BY `+order+` LIMIT 50 OFFSET $5)
	SELECT jsonb_build_object('total',(SELECT count(*) FROM matches),'items',coalesce((SELECT jsonb_agg(to_jsonb(items)||jsonb_build_object('theory_count',(SELECT count(*) FROM theory_files l WHERE l.owner_id=$1 AND l.file_id=items.id)) ORDER BY `+order+`) FROM items),'[]'))`,
		u.ID, view, folder, q, page*50)
}

func (a *App) libraryUpload(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	r.Body = http.MaxBytesReader(w, r.Body, libraryMaxFile+(1<<20))
	if err = r.ParseMultipartForm(1 << 20); err != nil {
		return bad("Не удалось принять файл. Максимум — 80 МБ")
	}
	defer r.MultipartForm.RemoveAll()
	f, h, err := r.FormFile("file")
	if err != nil {
		return bad("Выберите файл")
	}
	defer f.Close()
	name := strings.TrimSpace(h.Filename)
	folder := r.FormValue("folder")
	if !libraryName(name, 240) || h.Size > libraryMaxFile || folder != "" && !uuidPattern.MatchString(folder) {
		return bad("Проверьте имя, размер файла и папку")
	}
	ctx := r.Context()
	if folder != "" {
		var found bool
		if err = a.db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM library_folders WHERE owner_id=$1 AND id=$2)", u.ID, folder).Scan(&found); err != nil {
			return err
		}
		if !found {
			return missing()
		}
	}
	sample, err := io.ReadAll(io.LimitReader(f, libraryPreviewBytes))
	if err != nil {
		return err
	}
	ct := materialType(name, sample)
	if ct == "" {
		ct = "application/octet-stream"
	}
	excerpt := ""
	if ct == "text/plain" {
		excerpt = strings.ToValidUTF8(strings.ReplaceAll(string(sample), "\x00", ""), "�")
	}
	if _, err = f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	key := "library/" + token()
	// A crash after writing bytes but before publishing metadata must leave a collectible key.
	if _, err = a.db.Exec(ctx, `INSERT INTO storage_deletions(key,retry_after) VALUES($1,now()+interval '1 day')`, key); err != nil {
		return err
	}
	if _, err = a.store.PutObject(ctx, a.bucket, key, f, h.Size, minio.PutObjectOptions{ContentType: ct}); err != nil {
		return err
	}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	res, err := tx.Exec(ctx, "DELETE FROM storage_deletions WHERE key=$1", key)
	if err != nil {
		return err
	}
	if res.RowsAffected() != 1 {
		return problem{409, "Срок загрузки истёк. Загрузите файл ещё раз"}
	}
	var fileID string
	err = tx.QueryRow(ctx, `INSERT INTO library_files(owner_id,folder_id,name,object_key,content_type,size,search_excerpt)
		VALUES($1,nullif($2,'')::uuid,$3,$4,$5,$6,$7) RETURNING id`, u.ID, folder, name, key, ct, h.Size, excerpt).Scan(&fileID)
	if err != nil {
		return libraryRelationError(err)
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, map[string]string{"id": fileID})
}

func (a *App) libraryEdit(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	var b struct {
		Name, Description, Folder *string
		Tags                      *[]string
		Favorite                  *bool
	}
	if err = decode(w, r, &b); err != nil {
		return err
	}
	if b.Name != nil {
		s := strings.TrimSpace(*b.Name)
		if !libraryName(s, 240) {
			return bad("Введите имя файла")
		}
		b.Name = &s
	}
	if b.Folder != nil && *b.Folder != "" && !uuidPattern.MatchString(*b.Folder) {
		return bad("Некорректная папка")
	}
	if b.Description != nil && (utf8.RuneCountInString(*b.Description) > 4000 || strings.ContainsRune(*b.Description, 0)) {
		return bad("Описание до 4000 символов")
	}
	if b.Tags != nil {
		if len(*b.Tags) > 16 {
			return bad("Можно указать до 16 тегов")
		}
		tags := make([]string, 0, len(*b.Tags))
		seen := map[string]bool{}
		for _, s := range *b.Tags {
			s = strings.TrimSpace(s)
			if !libraryName(s, 48) {
				return bad("Тег должен содержать от 1 до 48 символов")
			}
			k := strings.ToLower(s)
			if !seen[k] {
				tags = append(tags, s)
				seen[k] = true
			}
		}
		b.Tags = &tags
	}
	result, err := a.db.Exec(r.Context(), `UPDATE library_files SET name=coalesce($3,name),description=coalesce($4,description),
		folder_id=CASE WHEN $5::text IS NULL THEN folder_id ELSE nullif($5,'')::uuid END,
		tags=coalesce($6::text[],tags), favorite=coalesce($7,favorite)
		WHERE owner_id=$1 AND id=$2 AND trashed_at IS NULL`, u.ID, id(r), b.Name, b.Description, b.Folder, b.Tags, b.Favorite)
	if err != nil {
		return libraryRelationError(err)
	}
	if result.RowsAffected() == 0 {
		return missing()
	}
	return send(w, true)
}

func (a *App) libraryRemove(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	query := "UPDATE library_files SET trashed_at=now() WHERE owner_id=$1 AND id=$2 AND trashed_at IS NULL"
	if r.URL.Query().Get("permanent") == "1" {
		query = "DELETE FROM library_files WHERE owner_id=$1 AND id=$2 AND trashed_at IS NOT NULL"
	}
	result, err := a.db.Exec(r.Context(), query, u.ID, id(r))
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return missing()
	}
	return send(w, true)
}

func (a *App) libraryRestore(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	result, err := a.db.Exec(r.Context(), "UPDATE library_files SET trashed_at=NULL WHERE owner_id=$1 AND id=$2 AND trashed_at IS NOT NULL", u.ID, id(r))
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return missing()
	}
	return send(w, true)
}

func (a *App) libraryContent(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	var key, name, ct string
	var modified time.Time
	err = a.db.QueryRow(r.Context(), "SELECT object_key,name,content_type,created_at FROM library_files WHERE owner_id=$1 AND id=$2 AND trashed_at IS NULL", u.ID, id(r)).Scan(&key, &name, &ct, &modified)
	if err != nil {
		return err
	}
	obj, err := a.store.GetObject(r.Context(), a.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return err
	}
	defer obj.Close()
	if _, err = obj.Stat(); err != nil {
		return err
	}
	disposition := "attachment"
	if r.URL.Query().Get("download") != "1" && (strings.HasPrefix(ct, "image/") || strings.HasPrefix(ct, "audio/") || strings.HasPrefix(ct, "video/") || ct == "application/pdf" || ct == "text/plain") {
		disposition = "inline"
	}
	w.Header().Set("Content-Disposition", mime.FormatMediaType(disposition, map[string]string{"filename": name}))
	w.Header().Set("Content-Type", ct)
	http.ServeContent(w, r, path.Base(name), modified, obj)
	return nil
}

func (a *App) jsonQuery(w http.ResponseWriter, r *http.Request, q string, args ...any) error {
	var raw json.RawMessage
	if err := a.db.QueryRow(r.Context(), q, args...).Scan(&raw); err != nil {
		return err
	}
	return send(w, raw)
}

func materialType(name string, data []byte) string {
	detected := strings.Split(http.DetectContentType(data), ";")[0]
	switch strings.ToLower(path.Ext(name)) {
	case ".pdf":
		if detected == "application/pdf" {
			return detected
		}
	case ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp":
		if strings.HasPrefix(detected, "image/") {
			return detected
		}
	case ".docx":
		if detected == "application/zip" {
			return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
		}
	case ".pptx":
		if detected == "application/zip" {
			return "application/vnd.openxmlformats-officedocument.presentationml.presentation"
		}
	case ".txt", ".md", ".csv":
		return "text/plain"
	case ".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac", ".mp4", ".webm", ".mov", ".mkv":
		if ct := mime.TypeByExtension(strings.ToLower(path.Ext(name))); strings.HasPrefix(ct, "video/") || strings.HasPrefix(ct, "audio/") {
			return ct
		}
		if strings.HasPrefix(detected, "video/") || strings.HasPrefix(detected, "audio/") {
			return detected
		}
	}
	return ""
}

func (a *App) libraryFileInfo(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	return a.jsonQuery(w, r, "SELECT to_jsonb(f) FROM (SELECT "+libraryFileColumns+" FROM library_files WHERE owner_id=$1 AND id=$2 AND trashed_at IS NULL) f", u.ID, id(r))
}
