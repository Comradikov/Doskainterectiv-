package main

import (
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"net/http"
)

func (a *App) importDraft(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	if u.Role != "teacher" && u.Role != "admin" {
		return denied()
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32<<20)
	var b struct {
		Name    string
		Objects []BoardObject
	}
	d := json.NewDecoder(r.Body)
	if err = d.Decode(&b); err != nil || !validName(b.Name) || len(b.Objects) > 30000 {
		return bad("Не удалось прочитать черновик (до 32 МБ)")
	}
	seen := map[string]bool{}
	for _, o := range b.Objects {
		validated, e := validateOperation(Operation{ID: o.ID, ObjectID: o.ID, Value: o.Value})
		if e != nil || validated.Kind == "" || validated.Material != "" || seen[o.ID] {
			return bad("Некорректный объект черновика")
		}
		seen[o.ID] = true
	}
	raw, err := json.Marshal(b)
	if err != nil {
		return err
	}
	digest := hash(string(raw))
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", u.ID+id(r)); err != nil {
		return err
	}
	var board string
	err = tx.QueryRow(ctx, "SELECT board_id FROM draft_imports WHERE owner_id=$1 AND draft_id=$2 AND digest=$3", u.ID, id(r), digest).Scan(&board)
	if err == nil {
		var available bool
		if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM live_boards WHERE id=$1)", board).Scan(&available); err != nil {
			return err
		}
		if !available {
			return problem{409, "Облачная копия в корзине. Восстановите её, чтобы завершить перенос черновика."}
		}
		return send(w, map[string]string{"id": board})
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	var course string
	err = tx.QueryRow(ctx, `INSERT INTO courses(owner_id,name,personal) VALUES($1,'Личные доски',true) ON CONFLICT(owner_id) WHERE personal DO UPDATE SET personal=true RETURNING id`, u.ID).Scan(&course)
	if err != nil {
		return err
	}
	board, err = createBoardCopy(ctx, tx, course, folderBoardForm{Name: b.Name}, false)
	if err != nil {
		return err
	}
	if len(b.Objects) > 0 {
		_, err = tx.CopyFrom(ctx, pgx.Identifier{"board_objects"}, []string{"board_id", "id", "version", "value"}, pgx.CopyFromSlice(len(b.Objects), func(i int) ([]any, error) { o := b.Objects[i]; return []any{board, o.ID, int64(1), o.Value}, nil }))
		if err != nil {
			return err
		}
	}
	if _, err = tx.Exec(ctx, "INSERT INTO draft_imports VALUES($1,$2,$3,$4)", u.ID, id(r), digest, board); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, map[string]string{"id": board})
}
