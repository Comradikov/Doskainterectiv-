package main

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
)

const linkColumns = "id,token,permission,audience,expires_at,revoked,password<>'' AS protected,array(SELECT email FROM invitations i WHERE i.link_id=l.id ORDER BY email) AS emails"

func (a *App) links(w http.ResponseWriter, r *http.Request) error {
	s, _, err := a.check(r, r.PathValue("scope"), "manage")
	if err != nil {
		return err
	}
	return a.jsonQuery(w, r, `SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM (SELECT `+linkColumns+` FROM access_links l WHERE
 ($4='courses' AND course_id=$1) OR ($4='lessons' AND lesson_id=nullif($2,'')::uuid) OR ($4='boards' AND board_id=nullif($3,'')::uuid)) t`, s.Course, s.Lesson, s.Board, r.PathValue("scope"))
}

type linkForm struct {
	Permission, Audience, Password, Expires string
	Emails                                  []string
	Revoked, ClearPassword                  bool
}

func (b *linkForm) validate() (string, error) {
	if (b.Permission != "view" && b.Permission != "edit") || (b.Audience != "guest" && b.Audience != "authenticated" && b.Audience != "invited") || len(b.Password) > 72 || len(b.Emails) > 100 {
		return "", bad("Проверьте параметры ссылки")
	}
	if b.Expires != "" {
		if _, err := time.Parse(time.RFC3339, b.Expires); err != nil {
			return "", bad("Некорректный срок")
		}
	}
	if b.Audience == "invited" && len(b.Emails) == 0 {
		return "", bad("Добавьте email приглашённых")
	}
	for i, v := range b.Emails {
		b.Emails[i] = strings.ToLower(strings.TrimSpace(v))
		if !validEmail(b.Emails[i]) {
			return "", bad("Некорректный email")
		}
	}
	if b.Password == "" {
		return "", nil
	}
	if len(b.Password) < 6 {
		return "", bad("Пароль ссылки должен содержать не менее 6 символов")
	}
	p, err := bcrypt.GenerateFromPassword([]byte(b.Password), 11)
	return string(p), err
}
func (a *App) createLink(w http.ResponseWriter, r *http.Request) error {
	kind := r.PathValue("scope")
	s, _, err := a.check(r, kind, "manage")
	if err != nil {
		return err
	}
	if kind != "courses" {
		s.Course = ""
	}
	if kind != "lessons" {
		s.Lesson = ""
	}
	if kind != "boards" {
		s.Board = ""
	}
	var b linkForm
	if err = decode(w, r, &b); err != nil {
		return err
	}
	p, err := b.validate()
	if err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var key string
	raw := token()
	if err = tx.QueryRow(ctx, `INSERT INTO access_links(token,course_id,lesson_id,board_id,permission,audience,password,expires_at)
 VALUES($1,nullif($2,'')::uuid,nullif($3,'')::uuid,nullif($4,'')::uuid,$5,$6,$7,nullif($8,'')::timestamptz) RETURNING id`, raw, s.Course, s.Lesson, s.Board, b.Permission, b.Audience, p, b.Expires).Scan(&key); err != nil {
		return err
	}
	if err = saveInvitations(r, tx, key, b.Emails); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, map[string]string{"id": key, "token": raw})
}
func saveInvitations(r *http.Request, tx pgx.Tx, key string, emails []string) error {
	if _, err := tx.Exec(r.Context(), "DELETE FROM invitations WHERE link_id=$1", key); err != nil {
		return err
	}
	for _, email := range emails {
		if _, err := tx.Exec(r.Context(), "INSERT INTO invitations VALUES($1,$2) ON CONFLICT DO NOTHING", key, email); err != nil {
			return err
		}
	}
	return nil
}
func (a *App) updateLink(w http.ResponseWriter, r *http.Request) error {
	var course, lesson, board *string
	err := a.db.QueryRow(r.Context(), "SELECT course_id,lesson_id,board_id FROM access_links WHERE id=$1", id(r)).Scan(&course, &lesson, &board)
	if err != nil {
		return err
	}
	var s Scope
	switch {
	case course != nil:
		s, err = a.scope(r, "courses", *course)
	case lesson != nil:
		s, err = a.scope(r, "lessons", *lesson)
	case board != nil:
		s, err = a.scope(r, "boards", *board)
	}
	if err != nil {
		return err
	}
	perm, err := a.access(r, s)
	if err != nil {
		return err
	}
	if perm != "manage" {
		return denied()
	}
	var b linkForm
	if err = decode(w, r, &b); err != nil {
		return err
	}
	p, err := b.validate()
	if err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var invalidate bool
	if err = tx.QueryRow(ctx, `SELECT audience<>$2 OR ($3 AND password<>'') OR $4<>'' OR audience='invited' OR $5 FROM access_links WHERE id=$1 FOR UPDATE`, id(r), b.Audience, b.ClearPassword, p, b.Revoked).Scan(&invalidate); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE access_links SET permission=$2,audience=$3,password=CASE WHEN $4<>'' OR $5 THEN $4 ELSE password END,expires_at=nullif($6,'')::timestamptz,revoked=$7 WHERE id=$1`, id(r), b.Permission, b.Audience, p, b.ClearPassword, b.Expires, b.Revoked); err != nil {
		return err
	}
	if err = saveInvitations(r, tx, id(r), b.Emails); err != nil {
		return err
	}
	if invalidate {
		if _, err = tx.Exec(ctx, "DELETE FROM access_grants WHERE link_id=$1", id(r)); err != nil {
			return err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	a.notifyScope(ctx, s)
	return send(w, true)
}
func (a *App) shareInfo(w http.ResponseWriter, r *http.Request) error {
	if len(r.PathValue("token")) != 64 {
		return missing()
	}
	return a.jsonQuery(w, r, `SELECT jsonb_build_object('audience',audience,'permission',permission,'protected',password<>'','kind',CASE WHEN b.id IS NOT NULL THEN 'boards' WHEN s.id IS NOT NULL THEN 'lessons' WHEN EXISTS(SELECT 1 FROM student_folders f WHERE f.course_id=c.id) THEN 'folders' ELSE 'courses' END,'name',coalesce(b.name,s.name,c.name)) FROM live_share_links l LEFT JOIN boards b ON b.id=l.board_id LEFT JOIN lessons s ON s.id=l.lesson_id LEFT JOIN courses c ON c.id=l.course_id WHERE token=$1 AND NOT revoked AND (expires_at IS NULL OR expires_at>now())`, r.PathValue("token"))
}
func (a *App) redeem(w http.ResponseWriter, r *http.Request) error {
	if len(r.PathValue("token")) != 64 {
		return missing()
	}
	if err := repeatLimit(a, r, "share", 30, 10*time.Minute); err != nil {
		return err
	}
	var input struct{ Password string }
	if err := decode(w, r, &input); err != nil {
		return err
	}
	if len(input.Password) > 72 {
		return denied()
	}
	u, k, err := a.userKey(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var link, audience, pass, kind, dest string
	err = tx.QueryRow(ctx, `SELECT id,audience,password,CASE WHEN board_id IS NOT NULL THEN 'boards' WHEN lesson_id IS NOT NULL THEN 'lessons' WHEN EXISTS(SELECT 1 FROM student_folders f WHERE f.course_id=al.course_id) THEN 'folders' ELSE 'courses' END,coalesce(board_id,lesson_id,course_id) FROM live_share_links al WHERE token=$1 AND NOT revoked AND (expires_at IS NULL OR expires_at>now()) FOR SHARE`, r.PathValue("token")).Scan(&link, &audience, &pass, &kind, &dest)
	if errors.Is(err, pgx.ErrNoRows) {
		return missing()
	}
	if err != nil {
		return err
	}
	if audience != "guest" && u.ID == "" {
		return problem{401, "Войдите в аккаунт для доступа"}
	}
	if audience == "invited" {
		if !u.EmailVerified {
			return problem{403, "Подтвердите email, чтобы открыть приглашение"}
		}
		var invited bool
		if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM invitations WHERE link_id=$1 AND email=$2)", link, u.Email).Scan(&invited); err != nil {
			return err
		}
		if !invited {
			return denied()
		}
	}
	if pass != "" && bcrypt.CompareHashAndPassword([]byte(pass), []byte(input.Password)) != nil {
		return problem{403, "Неверный пароль ссылки"}
	}
	guest := ""
	if k == "" {
		guest = token()
		k = hash(guest)
	}
	if _, err = tx.Exec(ctx, `INSERT INTO access_grants(link_id,session_key,user_id,expires_at) VALUES($1,$2,nullif($3,'')::uuid,now()+interval '30 days') ON CONFLICT(link_id,session_key) DO UPDATE SET expires_at=excluded.expires_at`, link, k, u.ID); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	if guest != "" {
		a.cookie(w, "doska_guest", guest, 2592000)
	}
	return send(w, map[string]string{"path": "/" + kind + "/" + dest})
}
