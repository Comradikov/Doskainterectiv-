package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/minio/minio-go/v7"
)

const uploadMax = 80 << 20

func (a *App) createMaterial(w http.ResponseWriter, r *http.Request) error {
	kind := r.PathValue("scope")
	if kind != "courses" && kind != "lessons" {
		return missing()
	}
	s, _, err := a.check(r, kind, "manage")
	if err != nil {
		return err
	}
	if err = repeatLimit(a, r, "materials", 60, time.Hour); err != nil {
		return err
	}
	if kind == "lessons" {
		s.Course = ""
	}
	ctx := r.Context()
	var name, category, ct, key, external, requestID string
	var file io.Reader
	var size int64
	if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data") {
		r.Body = http.MaxBytesReader(w, r.Body, uploadMax+(1<<20))
		if err = r.ParseMultipartForm(2 << 20); err != nil {
			return bad("Некорректная загрузка или файл больше 80 МБ")
		}
		defer r.MultipartForm.RemoveAll()
		f, h, err := r.FormFile("file")
		if err != nil {
			return bad("Выберите файл")
		}
		defer f.Close()
		name = h.Filename
		category = r.FormValue("category")
		requestID = r.FormValue("request_id")
		size = h.Size
		if !validName(name) || len(category) > 400 || size <= 0 || size > uploadMax {
			return bad("Недопустимое имя или размер файла")
		}
		reader := bufio.NewReader(f)
		data, _ := reader.Peek(512)
		ct = materialType(name, data)
		if ct == "" {
			return bad("Формат файла не поддерживается")
		}
		file = reader
	} else {
		var b struct {
			Name, Category, URL string
			RequestID           string `json:"request_id"`
		}
		if err = decode(w, r, &b); err != nil {
			return err
		}
		u, e := url.Parse(b.URL)
		if e != nil || u.Hostname() == "" || u.User != nil || (u.Scheme != "https" && u.Scheme != "http") || len(b.URL) > 4000 || !validName(b.Name) || len(b.Category) > 400 {
			return bad("Укажите корректный адрес http или https")
		}
		external, name, category, requestID = b.URL, b.Name, b.Category, b.RequestID
	}
	if requestID != "" && !uuidPattern.MatchString(requestID) {
		return bad("Некорректный идентификатор загрузки")
	}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if requestID != "" {
		// The browser can safely repeat a publication after losing its response.
		if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", id(r)+requestID); err != nil {
			return err
		}
		var existing json.RawMessage
		err = tx.QueryRow(ctx, "SELECT to_jsonb(m) FROM (SELECT "+materialColumns+" FROM materials WHERE request_id=$1 AND (course_id=nullif($2,'')::uuid OR lesson_id=nullif($3,'')::uuid)) m", requestID, s.Course, s.Lesson).Scan(&existing)
		if err == nil {
			return send(w, existing)
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
	}
	if file != nil {
		key = token()
		if _, err = a.store.PutObject(ctx, a.bucket, key, file, size, minio.PutObjectOptions{ContentType: ct}); err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, "INSERT INTO storage_objects(key) VALUES($1)", key); err != nil {
			return err
		}
	}
	var material string
	err = tx.QueryRow(ctx, `INSERT INTO materials(course_id,lesson_id,name,category,content_type,object_key,external_url,size,request_id) VALUES(nullif($1,'')::uuid,nullif($2,'')::uuid,$3,$4,$5,nullif($6,''),nullif($7,''),$8,nullif($9,'')::uuid) RETURNING id`, s.Course, s.Lesson, name, category, ct, key, external, size, requestID).Scan(&material)
	if err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return a.jsonQuery(w, r, "SELECT to_jsonb(m) FROM (SELECT "+materialColumns+" FROM materials WHERE id=$1) m", material)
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
func (a *App) materialScope(r *http.Request) (Scope, error) {
	var c, l *string
	err := a.db.QueryRow(r.Context(), "SELECT course_id,lesson_id FROM materials WHERE id=$1", id(r)).Scan(&c, &l)
	if err != nil {
		return Scope{}, err
	}
	if c != nil {
		return a.scope(r, "courses", *c)
	}
	return a.scope(r, "lessons", *l)
}
func (a *App) updateMaterial(w http.ResponseWriter, r *http.Request) error {
	s, err := a.materialScope(r)
	if err != nil {
		return err
	}
	p, err := a.access(r, s)
	if err != nil {
		return err
	}
	if p != "manage" {
		return denied()
	}
	var b struct{ Name, Category string }
	if err = decode(w, r, &b); err != nil {
		return err
	}
	if !validName(b.Name) || len(b.Category) > 400 {
		return bad("Введите корректное имя и категорию")
	}
	return a.jsonQuery(w, r, `WITH t AS (UPDATE materials SET name=$2,category=$3 WHERE id=$1 RETURNING `+materialColumns+`) SELECT to_jsonb(t) FROM t`, id(r), b.Name, b.Category)
}
func (a *App) deleteMaterial(w http.ResponseWriter, r *http.Request) error {
	s, err := a.materialScope(r)
	if err != nil {
		return err
	}
	p, err := a.access(r, s)
	if err != nil {
		return err
	}
	if p != "manage" {
		return denied()
	}
	_, err = a.db.Exec(r.Context(), "DELETE FROM materials WHERE id=$1", id(r))
	if err != nil {
		return err
	}
	return send(w, true)
}
func (a *App) file(w http.ResponseWriter, r *http.Request) error {
	s, err := a.materialScope(r)
	if err != nil {
		return err
	}
	_, until, _, err := accessWith(r, s, a.db)
	if err != nil {
		var p problem
		board := r.URL.Query().Get("board")
		if !errors.As(err, &p) || p.code != 403 || !uuidPattern.MatchString(board) {
			return err
		}
		bs, err := a.scope(r, "boards", board)
		if err != nil {
			return err
		}
		if bs.Course != s.Course || s.Lesson != "" && bs.Lesson != s.Lesson {
			return denied()
		}
		if _, until, _, err = accessWith(r, bs, a.db); err != nil {
			return err
		}
		var linked bool
		if err = a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM board_objects WHERE board_id=$1 AND value->>'material'=$2)", board, id(r)).Scan(&linked); err != nil {
			return err
		}
		if !linked {
			return denied()
		}
	}
	var key, name, ct string
	err = a.db.QueryRow(r.Context(), "SELECT object_key,name,content_type FROM materials WHERE id=$1 AND object_key IS NOT NULL", id(r)).Scan(&key, &name, &ct)
	if errors.Is(err, pgx.ErrNoRows) {
		return missing()
	}
	if err != nil {
		return err
	}
	f, err := a.store.GetObject(r.Context(), a.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return missing()
	}
	disposition := "inline"
	if r.URL.Query().Get("download") == "1" || strings.HasPrefix(ct, "application/vnd.") {
		disposition = "attachment"
	}
	w.Header().Set("X-Doska-Offline-Until", until.Format(time.RFC3339Nano))
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Content-Disposition", mime.FormatMediaType(disposition, map[string]string{"filename": name}))
	http.ServeContent(w, r, name, info.LastModified, f)
	return nil
}
