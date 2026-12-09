package main

import (
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"
)

type User struct {
	ID            string    `json:"id"`
	Email         string    `json:"email"`
	Name          string    `json:"name"`
	SessionExpiry time.Time `json:"session_expires_at"`
}

func cookieValue(r *http.Request, n string) string {
	c, e := r.Cookie(n)
	if e != nil || len(c.Value) != 64 {
		return ""
	}
	return c.Value
}
func (a *App) cookie(w http.ResponseWriter, n, v string, age int) {
	http.SetCookie(w, &http.Cookie{Name: n, Value: v, Path: "/", MaxAge: age, Secure: a.secure, HttpOnly: true, SameSite: http.SameSiteLaxMode})
}

func (a *App) identity(r *http.Request) (User, string, error) {
	raw := cookieValue(r, "library_session")
	if raw == "" {
		return User{}, "", nil
	}
	key := hash(raw)
	var u User
	err := a.db.QueryRow(r.Context(), `SELECT u.id,u.email,u.name,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=$1 AND s.expires_at>now()`, key).Scan(&u.ID, &u.Email, &u.Name, &u.SessionExpiry)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, "", nil
	}
	return u, key, err
}
func (a *App) require(r *http.Request) (User, error) {
	u, _, err := a.identity(r)
	if err == nil && u.ID == "" {
		err = problem{401, "Войдите в аккаунт"}
	}
	return u, err
}
func validEmail(s string) bool {
	m, err := mail.ParseAddress(s)
	return err == nil && m.Address == s && len(s) <= 254
}
func validPassword(s string) bool { return len([]rune(s)) >= 10 && len(s) <= 72 }
func unique(err error) bool       { var pg *pgconn.PgError; return errors.As(err, &pg) && pg.Code == "23505" }

var fakeHash, _ = bcrypt.GenerateFromPassword([]byte("password-check-placeholder"), 12)

func (a *App) newSession(w http.ResponseWriter, r *http.Request, u User) error {
	raw := token()
	u.SessionExpiry = time.Now().Add(30 * 24 * time.Hour)
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if previous := cookieValue(r, "library_session"); previous != "" {
		if _, err = tx.Exec(ctx, "DELETE FROM sessions WHERE token=$1", hash(previous)); err != nil {
			return err
		}
	}
	if _, err = tx.Exec(ctx, `INSERT INTO sessions(token,user_id,expires_at,agent) VALUES($1,$2,now()+interval '30 days',left($3,250))`, hash(raw), u.ID, r.UserAgent()); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	a.cookie(w, "library_session", raw, 2592000)
	return send(w, u)
}
func (a *App) register(w http.ResponseWriter, r *http.Request) error {
	if err := repeatLimit(a, r, "register", 12, time.Hour); err != nil {
		return err
	}
	var b struct{ Name, Email, Password string }
	if err := decode(w, r, &b); err != nil {
		return err
	}
	b.Name = strings.TrimSpace(b.Name)
	b.Email = strings.ToLower(strings.TrimSpace(b.Email))
	if !validEmail(b.Email) || !validPassword(b.Password) {
		return bad("Проверьте email и пароль (не менее 10 символов и не более 72 байт)")
	}
	if b.Name == "" {
		b.Name, _, _ = strings.Cut(b.Email, "@")
	}
	if !validName(b.Name) {
		return bad("Проверьте имя")
	}
	p, err := bcrypt.GenerateFromPassword([]byte(b.Password), 12)
	if err != nil {
		return err
	}
	u := User{Name: b.Name, Email: b.Email}
	err = a.db.QueryRow(r.Context(), "INSERT INTO users(name,email,password) VALUES($1,$2,$3) RETURNING id", b.Name, b.Email, string(p)).Scan(&u.ID)
	if unique(err) {
		return problem{409, "Этот email уже зарегистрирован"}
	}
	if err != nil {
		return err
	}
	return a.newSession(w, r, u)
}
func (a *App) login(w http.ResponseWriter, r *http.Request) error {
	if err := repeatLimit(a, r, "login", 20, 15*time.Minute); err != nil {
		return err
	}
	var b struct{ Email, Password string }
	if err := decode(w, r, &b); err != nil {
		return err
	}
	email := strings.ToLower(strings.TrimSpace(b.Email))
	if !validEmail(email) || len(b.Password) > 72 {
		return problem{401, "Неверный email или пароль"}
	}
	if err := repeatLimit(a, r, "login:"+email, 8, 10*time.Minute); err != nil {
		return err
	}
	var u User
	var pass string
	err := a.db.QueryRow(r.Context(), "SELECT id,email,name,password FROM users WHERE email=$1", email).Scan(&u.ID, &u.Email, &u.Name, &pass)
	if errors.Is(err, pgx.ErrNoRows) {
		pass = string(fakeHash)
	} else if err != nil {
		return err
	}
	if bcrypt.CompareHashAndPassword([]byte(pass), []byte(b.Password)) != nil || u.ID == "" {
		return problem{401, "Неверный email или пароль"}
	}
	return a.newSession(w, r, u)
}
func (a *App) logout(w http.ResponseWriter, r *http.Request) error {
	if raw := cookieValue(r, "library_session"); raw != "" {
		if _, err := a.db.Exec(r.Context(), "DELETE FROM sessions WHERE token=$1", hash(raw)); err != nil {
			return err
		}
	}
	a.cookie(w, "library_session", "", -1)
	return send(w, true)
}
func (a *App) me(w http.ResponseWriter, r *http.Request) error {
	u, _, err := a.identity(r)
	if err != nil {
		return err
	}
	if u.ID == "" {
		return send(w, nil)
	}
	return send(w, u)
}
