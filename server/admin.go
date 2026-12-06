package main

import (
	"net/http"
	"strconv"
	"strings"
)

func (a *App) directory(w http.ResponseWriter, r *http.Request) error {
	user, err := a.require(r)
	if err != nil {
		return err
	}
	if user.Role != "admin" {
		return denied()
	}
	params := r.URL.Query()
	search, role := strings.TrimSpace(params.Get("q")), params.Get("role")
	page, err := strconv.Atoi(params.Get("page"))
	if err != nil || page < 1 || page > 100000 || len(search) > 400 || (role != "" && role != "admin" && role != "student" && role != "teacher") {
		return bad("Проверьте параметры поиска")
	}
	return a.jsonQuery(w, r, `WITH filtered AS (
	SELECT id,name,email,role,created_at FROM users
	WHERE ($2='' OR role=$2) AND (strpos(lower(name),lower($1))>0 OR strpos(lower(email),lower($1))>0)
	), entries AS (
	SELECT f.*, (SELECT count(*) FROM sessions s WHERE s.user_id=f.id AND s.expires_at>now()) AS sessions
	FROM filtered f ORDER BY created_at DESC,id LIMIT 25 OFFSET $3
	) SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY created_at DESC,id) FROM entries e),'[]'),
	'total',(SELECT count(*) FROM filtered),'users',(SELECT count(*) FROM users),'boards',(SELECT count(*) FROM live_boards),
	'sessions',(SELECT count(*) FROM sessions WHERE expires_at>now()))`, search, role, (page-1)*25)
}

func (a *App) endUserSessions(w http.ResponseWriter, r *http.Request) error {
	user, err := a.require(r)
	if err != nil {
		return err
	}
	if user.Role != "admin" || user.ID == id(r) {
		return denied()
	}
	_, err = a.db.Exec(r.Context(), `WITH ended AS (DELETE FROM sessions WHERE user_id=$1 RETURNING token)
	DELETE FROM access_grants WHERE session_key IN (SELECT token FROM ended)`, id(r))
	if err != nil {
		return err
	}
	return send(w, true)
}
