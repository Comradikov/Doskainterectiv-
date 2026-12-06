package main

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"os"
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
	Role          string    `json:"role"`
	Avatar        string    `json:"avatar"`
	EmailVerified bool      `json:"email_verified"`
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

type queryRower interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func (a *App) identity(r *http.Request) (User, string, error) {
	return identityWith(r, a.db)
}
func identityWith(r *http.Request, q queryRower) (User, string, error) {
	raw := cookieValue(r, "doska_session")
	if raw == "" {
		return User{}, "", nil
	}
	key := hash(raw)
	var u User
	err := q.QueryRow(r.Context(), `SELECT u.id,u.email,u.name,u.role,u.avatar,u.email_verified,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=$1 AND s.expires_at>now()`, key).Scan(&u.ID, &u.Email, &u.Name, &u.Role, &u.Avatar, &u.EmailVerified, &u.SessionExpiry)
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
func (a *App) userKey(r *http.Request) (User, string, error) {
	return userKeyWith(r, a.db)
}
func userKeyWith(r *http.Request, q queryRower) (User, string, error) {
	u, key, err := identityWith(r, q)
	// A redeemed link follows a signed-in pupil across authenticated sessions.
	if err == nil && u.Role == "student" && key != "" {
		return u, "student:" + u.ID, nil
	}
	if err != nil || key != "" {
		return u, key, err
	}
	if raw := cookieValue(r, "doska_guest"); raw != "" {
		key = hash(raw)
	}
	return u, key, nil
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
	if previous := cookieValue(r, "doska_session"); previous != "" {
		if _, err = tx.Exec(ctx, "DELETE FROM access_grants WHERE session_key=$1", hash(previous)); err != nil {
			return err
		}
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
	a.cookie(w, "doska_session", raw, 2592000)
	a.cookie(w, "doska_guest", "", -1)
	return send(w, u)
}
func (a *App) register(w http.ResponseWriter, r *http.Request) error {
	if err := repeatLimit(a, r, "register", 12, time.Hour); err != nil {
		return err
	}
	var b struct{ Name, Email, Password, Role string }
	if err := decode(w, r, &b); err != nil {
		return err
	}
	b.Name = strings.TrimSpace(b.Name)
	b.Email = strings.ToLower(strings.TrimSpace(b.Email))
	if b.Role != "" && b.Role != "student" {
		return denied()
	}
	if !validEmail(b.Email) || !validPassword(b.Password) {
		return bad("Проверьте email и пароль (не менее 10 символов и не более 72 байт)")
	}
	if b.Name == "" {
		b.Name, _, _ = strings.Cut(b.Email, "@")
	}
	if !validName(b.Name) {
		return bad("Проверьте имя ученика")
	}
	p, err := bcrypt.GenerateFromPassword([]byte(b.Password), 12)
	if err != nil {
		return err
	}
	u := User{Name: b.Name, Email: b.Email, Role: "student"}
	err = a.db.QueryRow(r.Context(), "INSERT INTO users(name,email,password,role) VALUES($1,$2,$3,$4) RETURNING id", b.Name, b.Email, string(p), u.Role).Scan(&u.ID)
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
	err := a.db.QueryRow(r.Context(), "SELECT id,email,name,role,avatar,email_verified,password FROM users WHERE email=$1", email).Scan(&u.ID, &u.Email, &u.Name, &u.Role, &u.Avatar, &u.EmailVerified, &pass)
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
	ctx := r.Context()
	for _, k := range []string{"doska_session", "doska_guest"} {
		if raw := cookieValue(r, k); raw != "" {
			if _, err := a.db.Exec(ctx, "DELETE FROM access_grants WHERE session_key=$1", hash(raw)); err != nil {
				return err
			}
			if k == "doska_session" {
				if _, err := a.db.Exec(ctx, "DELETE FROM sessions WHERE token=$1", hash(raw)); err != nil {
					return err
				}
			}
		}
		a.cookie(w, k, "", -1)
	}
	return send(w, true)
}
func (a *App) me(w http.ResponseWriter, r *http.Request) error {
	u, k, err := a.userKey(r)
	if err != nil {
		return err
	}
	if u.ID != "" {
		return send(w, u)
	}
	return send(w, map[string]bool{"guest": k != ""})
}
func (a *App) profile(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	var b struct{ Name, Avatar string }
	if err = decode(w, r, &b); err != nil {
		return err
	}
	if !validName(b.Name) || len(b.Avatar) > 240000 || !(b.Avatar == "" || strings.HasPrefix(b.Avatar, "data:image/png;base64,") || strings.HasPrefix(b.Avatar, "data:image/jpeg;base64,") || strings.HasPrefix(b.Avatar, "data:image/webp;base64,")) {
		return bad("Проверьте имя и изображение")
	}
	u.Name, u.Avatar = b.Name, b.Avatar
	if _, err = a.db.Exec(r.Context(), "UPDATE users SET name=$1,avatar=$2 WHERE id=$3", u.Name, u.Avatar, u.ID); err != nil {
		return err
	}
	return send(w, u)
}
func (a *App) sessions(w http.ResponseWriter, r *http.Request) error {
	u, k, err := a.identity(r)
	if err != nil {
		return err
	}
	if u.ID == "" {
		return denied()
	}
	return a.jsonQuery(w, r, `SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM (SELECT id,agent,created_at,expires_at,token=$2 AS current FROM sessions WHERE user_id=$1 AND expires_at>now() ORDER BY created_at DESC) t`, u.ID, k)
}
func (a *App) revokeSession(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	_, err = a.db.Exec(r.Context(), `WITH revoked AS (DELETE FROM sessions WHERE id=$1 AND user_id=$2 RETURNING token) DELETE FROM access_grants WHERE session_key IN (SELECT token FROM revoked)`, id(r), u.ID)
	if err != nil {
		return err
	}
	return send(w, true)
}
func (a *App) forgot(w http.ResponseWriter, r *http.Request) error {
	if err := repeatLimit(a, r, "forgot", 8, 15*time.Minute); err != nil {
		return err
	}
	var b struct{ Email string }
	if err := decode(w, r, &b); err != nil {
		return err
	}
	email := strings.ToLower(strings.TrimSpace(b.Email))
	if !validEmail(email) {
		return bad("Укажите корректный email")
	}
	if os.Getenv("SMTP_ADDR") == "" || a.origin == "" {
		return problem{503, "Восстановление по почте временно недоступно"}
	}
	raw := token()
	tag, err := a.db.Exec(r.Context(), `INSERT INTO password_resets(token,user_id,expires_at) SELECT $1,id,now()+interval '30 minutes' FROM users WHERE email=$2`, hash(raw), email)
	if err != nil {
		return err
	}
	if tag.RowsAffected() > 0 {
		go func() {
			if err := accountMail(email, "Doska password reset", "Восстановление пароля (30 минут)", a.origin+"/reset/"+raw); err != nil {
				fmt.Printf("SMTP delivery failed: %v\n", err)
			}
		}()
	}
	return send(w, true)
}
func accountMail(email, subject, intro, link string) error {
	address := os.Getenv("SMTP_ADDR")
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return err
	}
	conn, err := net.DialTimeout("tcp", address, 8*time.Second)
	if err != nil {
		return err
	}
	defer conn.Close()
	if err = conn.SetDeadline(time.Now().Add(20 * time.Second)); err != nil {
		return err
	}
	client, err := smtp.NewClient(conn, host)
	if err != nil {
		return err
	}
	defer client.Close()
	if supported, _ := client.Extension("STARTTLS"); supported {
		if err = client.StartTLS(&tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}); err != nil {
			return err
		}
	} else if env("SMTP_REQUIRE_TLS", "true") == "true" {
		return fmt.Errorf("SMTP STARTTLS is required")
	}
	if u := os.Getenv("SMTP_USER"); u != "" {
		if err = client.Auth(smtp.PlainAuth("", u, os.Getenv("SMTP_PASSWORD"), host)); err != nil {
			return err
		}
	}
	from := os.Getenv("SMTP_FROM")
	if !validEmail(from) {
		return fmt.Errorf("invalid SMTP_FROM")
	}
	if err = client.Mail(from); err != nil {
		return err
	}
	if err = client.Rcpt(email); err != nil {
		return err
	}
	writer, err := client.Data()
	if err != nil {
		return err
	}
	if _, err = fmt.Fprintf(writer, "From: %s\r\nTo: %s\r\nSubject: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n%s\r\n%s\r\n", from, email, subject, intro, link); err != nil {
		return err
	}
	if err = writer.Close(); err != nil {
		return err
	}
	return client.Quit()
}
func (a *App) reset(w http.ResponseWriter, r *http.Request) error {
	if err := repeatLimit(a, r, "reset", 12, 15*time.Minute); err != nil {
		return err
	}
	var b struct{ Token, Password string }
	if err := decode(w, r, &b); err != nil {
		return err
	}
	if len(b.Token) != 64 || !validPassword(b.Password) {
		return bad("Некорректная ссылка или пароль")
	}
	enc, err := bcrypt.GenerateFromPassword([]byte(b.Password), 12)
	if err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var u string
	err = tx.QueryRow(ctx, `SELECT p.user_id FROM password_resets p JOIN users u ON u.id=p.user_id WHERE p.token=$1 AND p.expires_at>now() FOR UPDATE OF u`, hash(b.Token)).Scan(&u)
	if errors.Is(err, pgx.ErrNoRows) {
		return bad("Ссылка устарела")
	}
	if err != nil {
		return err
	}
	result, err := tx.Exec(ctx, "DELETE FROM password_resets WHERE token=$1 AND user_id=$2 AND expires_at>now()", hash(b.Token), u)
	if err != nil {
		return err
	}
	if result.RowsAffected() != 1 {
		return bad("Ссылка устарела")
	}
	if _, err = tx.Exec(ctx, "UPDATE users SET password=$1,email_verified=true WHERE id=$2", string(enc), u); err != nil {
		return err
	}
	for _, q := range []string{"DELETE FROM password_resets WHERE user_id=$1", "DELETE FROM sessions WHERE user_id=$1", "DELETE FROM access_grants WHERE user_id=$1 AND session_key <> 'student:' || user_id::text"} {
		if _, err = tx.Exec(ctx, q, u); err != nil {
			return err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, true)
}
func (a *App) users(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	if u.Role != "admin" {
		return denied()
	}
	return a.jsonQuery(w, r, `SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM (SELECT id,email,name,role,created_at FROM users ORDER BY created_at DESC LIMIT 1000) t`)
}
func (a *App) setRole(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	if u.Role != "admin" || u.ID == id(r) {
		return denied()
	}
	var b struct{ Role string }
	if err = decode(w, r, &b); err != nil {
		return err
	}
	if b.Role != "admin" && b.Role != "teacher" && b.Role != "student" {
		return bad("Роль не поддерживается")
	}
	tag, err := a.db.Exec(r.Context(), "UPDATE users SET role=$1 WHERE id=$2", b.Role, id(r))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return missing()
	}
	return send(w, true)
}
