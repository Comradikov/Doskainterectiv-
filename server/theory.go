package main

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

type noteInput struct {
	Title, Subject, Level, Body, Example, Exercise, Answer string
	Files                                                  []string
	Version                                                int64
}

func (n *noteInput) validate() error {
	for _, s := range []*string{&n.Title, &n.Subject, &n.Level, &n.Body, &n.Example, &n.Exercise, &n.Answer} {
		*s = strings.TrimSpace(*s)
		if strings.ContainsRune(*s, 0) {
			return bad("Проверьте текст конспекта")
		}
	}
	if n.Title == "" || utf8.RuneCountInString(n.Title) > 200 {
		return bad("Введите название до 200 символов")
	}
	if utf8.RuneCountInString(n.Subject) > 80 || utf8.RuneCountInString(n.Level) > 80 {
		return bad("Предмет и уровень — до 80 символов каждый")
	}
	if utf8.RuneCountInString(n.Body) > 60000 || utf8.RuneCountInString(n.Example) > 20000 || utf8.RuneCountInString(n.Exercise) > 20000 || utf8.RuneCountInString(n.Answer) > 20000 {
		return bad("Сократите текст раздела")
	}
	if n.Body == "" && n.Example == "" && n.Exercise == "" && len(n.Files) == 0 {
		return bad("Добавьте объяснение, пример, задание или файл")
	}
	if n.Answer != "" && n.Exercise == "" {
		return bad("Добавьте задание для решения")
	}
	if len(n.Files) > 30 {
		return bad("К конспекту можно прикрепить до 30 файлов")
	}
	seen := make(map[string]bool)
	for _, id := range n.Files {
		if !uuidPattern.MatchString(id) || seen[id] {
			return bad("Проверьте список материалов")
		}
		seen[id] = true
	}
	return nil
}

func (a *App) theoryList(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	p := r.URL.Query()
	q := strings.TrimSpace(p.Get("q"))
	subject := p.Get("subject")
	page := 0
	if p.Has("page") {
		page, err = strconv.Atoi(p.Get("page"))
	}
	if err != nil || page < 0 || page > 100000 || len(q) > 800 || len(subject) > 320 {
		return bad("Проверьте параметры поиска")
	}
	return a.jsonQuery(w, r, `WITH scope AS NOT MATERIALIZED (SELECT * FROM theory_notes WHERE owner_id=$1 AND (archived_at IS NOT NULL)=$2),
  matches AS NOT MATERIALIZED (SELECT n.* FROM scope n WHERE ($3='' OR n.subject=$3) AND ($4='' OR
  position(lower($4 COLLATE "und-x-icu") in lower((title||' '||subject||' '||level||' '||body||' '||example||' '||exercise) COLLATE "und-x-icu"))>0 OR EXISTS
  (SELECT 1 FROM theory_files l JOIN library_files f ON f.id=l.file_id WHERE l.note_id=n.id AND f.trashed_at IS NULL AND position(lower($4 COLLATE "und-x-icu") in lower(f.name COLLATE "und-x-icu"))>0))),
  items AS (SELECT id,title,subject,level,left(body,180) AS excerpt,updated_at,
  (SELECT count(*) FROM theory_files l JOIN library_files f ON f.id=l.file_id WHERE l.note_id=n.id AND f.trashed_at IS NULL) AS file_count
  FROM matches n ORDER BY updated_at DESC,id LIMIT 24 OFFSET $5)
  SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY updated_at DESC,id) FROM items i),'[]'),
  'total',(SELECT count(*) FROM matches),'all_count',(SELECT count(*) FROM scope),
  'subjects',coalesce((SELECT jsonb_agg(s ORDER BY s) FROM (SELECT DISTINCT subject AS s FROM scope WHERE subject<>'') names),'[]'))`,
		u.ID, p.Get("archived") == "1", subject, q, page*24)
}

func (a *App) theoryRead(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	return a.jsonQuery(w, r, `SELECT (to_jsonb(n)-'owner_id')||jsonb_build_object('files',coalesce((
  SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'content_type',f.content_type,'size',f.size,'description',f.description,'tags',f.tags,'trashed_at',f.trashed_at) ORDER BY l.position)
  FROM theory_files l JOIN library_files f ON f.id=l.file_id WHERE l.note_id=n.id),'[]')) FROM theory_notes n WHERE n.id=$1 AND n.owner_id=$2`, id(r), u.ID)
}

func (a *App) theorySave(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	var n noteInput
	if err = decode(w, r, &n); err != nil {
		return err
	}
	if err = n.validate(); err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	key := id(r)
	var version int64
	if key == "" {
		err = tx.QueryRow(ctx, `INSERT INTO theory_notes(owner_id,title,subject,level,body,example,exercise,answer) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,version`, u.ID, n.Title, n.Subject, n.Level, n.Body, n.Example, n.Exercise, n.Answer).Scan(&key, &version)
	} else {
		var archived bool
		err = tx.QueryRow(ctx, `SELECT version,archived_at IS NOT NULL FROM theory_notes WHERE owner_id=$1 AND id=$2 FOR UPDATE`, u.ID, key).Scan(&version, &archived)
		if err != nil {
			return err
		}
		if archived || version != n.Version {
			return problem{409, "Конспект уже изменён. Ваш текст остался в редакторе. Можно сохранить отдельный вариант."}
		}
		err = tx.QueryRow(ctx, `UPDATE theory_notes SET title=$3,subject=$4,level=$5,body=$6,example=$7,exercise=$8,answer=$9,version=version+1,updated_at=now() WHERE owner_id=$1 AND id=$2 RETURNING version`, u.ID, key, n.Title, n.Subject, n.Level, n.Body, n.Example, n.Exercise, n.Answer).Scan(&version)
	}
	if err != nil {
		return err
	}
	// Existing links to trashed files survive edits. New attachments must be active and owned by the tutor.
	for _, file := range n.Files {
		var exists string
		err = tx.QueryRow(ctx, `SELECT f.id FROM library_files f WHERE f.owner_id=$1 AND f.id=$2 AND
      (f.trashed_at IS NULL OR EXISTS(SELECT 1 FROM theory_files l WHERE l.note_id=$3 AND l.file_id=f.id)) FOR SHARE`, u.ID, file, key).Scan(&exists)
		if errors.Is(err, pgx.ErrNoRows) {
			return problem{404, "Один из материалов недоступен. Проверьте вложения."}
		}
		if err != nil {
			return err
		}
	}
	if _, err = tx.Exec(ctx, "DELETE FROM theory_files WHERE note_id=$1", key); err != nil {
		return err
	}
	if len(n.Files) > 0 {
		_, err = tx.Exec(ctx, `INSERT INTO theory_files(owner_id,note_id,file_id,position) SELECT $1,$2,f.id,f.ord FROM unnest($3::uuid[]) WITH ORDINALITY AS f(id,ord)`, u.ID, key, n.Files)
		if err != nil {
			return err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, map[string]any{"id": key, "version": version})
}

func (a *App) theoryArchive(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	var b struct {
		Archived *bool
		Version  int64
	}
	if err = decode(w, r, &b); err != nil {
		return err
	}
	if b.Archived == nil || b.Version < 1 {
		return bad("Проверьте состояние конспекта")
	}
	tag, err := a.db.Exec(r.Context(), `UPDATE theory_notes SET archived_at=CASE WHEN $3 THEN now() ELSE NULL END,version=version+1,updated_at=now() WHERE id=$1 AND owner_id=$2 AND version=$4`, id(r), u.ID, *b.Archived, b.Version)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		var exists bool
		if err = a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM theory_notes WHERE id=$1 AND owner_id=$2)", id(r), u.ID).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return missing()
		}
		return problem{409, "Конспект изменился. Откройте его заново."}
	}
	return send(w, true)
}

// Import a tutor's collection in one transaction. Each file remains a single library item.
func (a *App) theoryImport(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	var b struct {
		Subject, Level string
		Files          []string
		RequestID      string `json:"request_id"`
	}
	if err = decode(w, r, &b); err != nil {
		return err
	}
	n := noteInput{Title: "Импорт", Subject: b.Subject, Level: b.Level, Files: b.Files}
	if len(n.Files) == 0 || !uuidPattern.MatchString(b.RequestID) {
		return bad("Выберите файлы для импорта")
	}
	if err = n.validate(); err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE", u.ID); err != nil {
		return err
	}
	signature := hash("theory-import\x00" + n.Subject + "\x00" + n.Level + "\x00" + strings.Join(n.Files, ","))
	var prior string
	var ids []string
	err = tx.QueryRow(ctx, `SELECT fingerprint,result_ids FROM library_operation_receipts WHERE owner_id=$1 AND request_id=$2`, u.ID, b.RequestID).Scan(&prior, &ids)
	if err == nil {
		if prior != signature {
			return problem{409, "Состав импорта изменился"}
		}
		return send(w, map[string]any{"ids": ids})
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	for _, f := range n.Files {
		var name string
		err = tx.QueryRow(ctx, "SELECT name FROM library_files WHERE owner_id=$1 AND id=$2 AND trashed_at IS NULL FOR SHARE", u.ID, f).Scan(&name)
		if err != nil {
			return err
		}
		if dot := strings.LastIndex(name, "."); dot > 0 {
			name = name[:dot]
		}
		name = strings.TrimSpace(strings.ReplaceAll(name, "_", " "))
		if name == "" {
			name = "Материал"
		}
		title := []rune(name)
		var key string
		err = tx.QueryRow(ctx, `INSERT INTO theory_notes(owner_id,title,subject,level) VALUES($1,$2,$3,$4) RETURNING id`, u.ID, string(title[:min(200, len(title))]), n.Subject, n.Level).Scan(&key)
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO theory_files(owner_id,note_id,file_id,position) VALUES($1,$2,$3,1)`, u.ID, key, f); err != nil {
			return err
		}
		ids = append(ids, key)
	}
	if _, err = tx.Exec(ctx, `DELETE FROM library_operation_receipts WHERE owner_id=$1 AND created_at<now()-interval '7 days'`, u.ID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO library_operation_receipts(owner_id,request_id,fingerprint,result_ids) VALUES($1,$2,$3,$4::uuid[])`, u.ID, b.RequestID, signature, ids); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, map[string]any{"ids": ids})
}
