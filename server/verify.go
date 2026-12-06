package main

import (
	"errors"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
)

func (a *App) requestVerification(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	if u.EmailVerified {
		return send(w, true)
	}
	if err = repeatLimit(a, r, "verify-request:"+u.ID, 4, 30*time.Minute); err != nil {
		return err
	}
	if os.Getenv("SMTP_ADDR") == "" || a.origin == "" {
		return problem{503, "Отправка писем пока недоступна"}
	}
	raw := token()
	_, err = a.db.Exec(r.Context(), `INSERT INTO email_verifications(token,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour') ON CONFLICT(user_id) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at`, hash(raw), u.ID)
	if err != nil {
		return err
	}
	go func() {
		if err := accountMail(u.Email, "Doska email confirmation", "Подтверждение email (1 час)", a.origin+"/verify/"+raw); err != nil {
			log.Printf("Email confirmation: %v", err)
		}
	}()
	return send(w, true)
}

func (a *App) verifyEmail(w http.ResponseWriter, r *http.Request) error {
	if err := repeatLimit(a, r, "verify", 12, 15*time.Minute); err != nil {
		return err
	}
	var b struct{ Token string }
	if err := decode(w, r, &b); err != nil {
		return err
	}
	if len(b.Token) != 64 {
		return bad("Ссылка недействительна")
	}
	var userID string
	err := a.db.QueryRow(r.Context(), `WITH used AS (DELETE FROM email_verifications WHERE token=$1 AND expires_at>now() RETURNING user_id)
 UPDATE users SET email_verified=true WHERE id=(SELECT user_id FROM used) RETURNING id`, hash(b.Token)).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return bad("Ссылка уже использована или истекла")
	}
	if err != nil {
		return err
	}
	return send(w, true)
}
