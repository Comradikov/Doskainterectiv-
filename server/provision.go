package main

import (
	"context"
	"errors"
	"io"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

var bcryptHash = regexp.MustCompile(`^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$`)

func teacherHashFromInput(r io.Reader) (string, error) {
	raw, err := io.ReadAll(io.LimitReader(r, 75))
	if err != nil {
		return "", err
	}
	password := strings.TrimSuffix(strings.TrimSuffix(string(raw), "\n"), "\r")
	if len([]rune(password)) < 8 || len(password) > 72 || strings.ContainsAny(password, "\r\n") {
		return "", errors.New("пароль преподавателя должен содержать минимум 8 символов и не более 72 байт")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 12)
	return string(hash), err
}

// Reapplying the deployment configuration never changes existing credentials or roles.
func provisionTeacher(ctx context.Context, db *pgxpool.Pool, email, hash string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	cost, err := bcrypt.Cost([]byte(hash))
	if !validEmail(email) || !bcryptHash.MatchString(hash) || err != nil || cost < 10 {
		return errors.New("укажите корректный email и bcrypt-хеш преподавателя (стоимость от 10)")
	}
	tag, err := db.Exec(ctx, `INSERT INTO users(name,email,password,role,email_verified,provisioned_teacher)
		VALUES('Преподаватель',$1,$2,'teacher',true,true) ON CONFLICT(email) DO NOTHING`, email, hash)
	if err != nil || tag.RowsAffected() == 1 {
		return err
	}
	var provisioned bool
	if err = db.QueryRow(ctx, "SELECT provisioned_teacher FROM users WHERE email=$1", email).Scan(&provisioned); err != nil {
		return err
	}
	if !provisioned {
		return errors.New("email преподавателя уже занят существующим аккаунтом")
	}
	return nil
}
