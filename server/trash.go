package main

import (
	"net/http"
	"strings"
)

func (a *App) trashList(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	return a.jsonQuery(w, r, `SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.trashed_at DESC,t.id),'[]') FROM (
 SELECT c.id,c.name,'folders' AS kind,c.trashed_at,'' AS parent FROM courses c JOIN student_folders f ON f.course_id=c.id
 WHERE c.trashed_at IS NOT NULL AND (c.owner_id=$1 OR $2)
 UNION ALL SELECT b.id,b.name,'boards',b.trashed_at,concat_ws(' · ',c.name,nullif(l.name,b.name)) FROM boards b JOIN lessons l ON l.id=b.lesson_id JOIN live_courses c ON c.id=l.course_id
 WHERE b.trashed_at IS NOT NULL AND (c.owner_id=$1 OR $2)
 ) t`, u.ID, u.Role == "admin")
}

func (a *App) changeTrash(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	kind := r.PathValue("kind")
	if kind != "folders" && kind != "boards" || !uuidPattern.MatchString(id(r)) {
		return missing()
	}
	restore := r.Method == http.MethodPost
	var confirmation struct{ Name string }
	if !restore {
		if err = decode(w, r, &confirmation); err != nil {
			return err
		}
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var s Scope
	var name string
	var query string
	if kind == "folders" {
		query = `SELECT c.id,'','',c.owner_id,c.name FROM courses c JOIN student_folders f ON f.course_id=c.id
   WHERE c.id=$1 AND (c.owner_id=$2 OR $3) FOR UPDATE OF c`
	} else {
		query = `SELECT c.id,l.id,b.id,c.owner_id,b.name FROM boards b JOIN lessons l ON b.lesson_id=l.id JOIN courses c ON c.id=l.course_id
   WHERE b.id=$1 AND c.trashed_at IS NULL AND (c.owner_id=$2 OR $3) FOR SHARE OF c FOR UPDATE OF b`
	}
	if err = tx.QueryRow(ctx, query, id(r), u.ID, u.Role == "admin").Scan(&s.Course, &s.Lesson, &s.Board, &s.Owner, &name); err != nil {
		return err
	}
	if !restore && strings.TrimSpace(confirmation.Name) != strings.TrimSpace(name) {
		return problem{409, "Название изменилось или введено неверно. Проверьте название."}
	}
	table := "boards"
	if kind == "folders" {
		table = "courses"
	}
	if _, err = tx.Exec(ctx, "UPDATE "+table+" SET trashed_at=CASE WHEN $2 THEN NULL ELSE coalesce(trashed_at,now()) END WHERE id=$1", id(r), restore); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	a.notifyScope(ctx, s)
	return send(w, true)
}
