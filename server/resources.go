package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type Scope struct{ Course, Lesson, Board, Owner string }

func (a *App) scope(r *http.Request, kind, key string) (Scope, error) {
	var q string
	switch kind {
	case "folders":
		q = "SELECT c.id,'','',c.owner_id FROM student_folders f JOIN live_courses c ON c.id=f.course_id WHERE c.id=$1"
	case "courses":
		q = "SELECT id,'','',owner_id FROM live_courses WHERE id=$1"
	case "lessons":
		q = "SELECT c.id,l.id,'',c.owner_id FROM lessons l JOIN live_courses c ON c.id=l.course_id WHERE l.id=$1"
	case "boards":
		q = "SELECT c.id,l.id,b.id,c.owner_id FROM live_boards b JOIN lessons l ON l.id=b.lesson_id JOIN live_courses c ON c.id=l.course_id WHERE b.id=$1"
	default:
		return Scope{}, missing()
	}
	var s Scope
	err := a.db.QueryRow(r.Context(), q, key).Scan(&s.Course, &s.Lesson, &s.Board, &s.Owner)
	return s, err
}

const activeLinks = ` FROM access_grants g JOIN live_share_links l ON l.id=g.link_id
 WHERE g.session_key=$1 AND g.expires_at>now() AND NOT l.revoked AND (l.expires_at IS NULL OR l.expires_at>now()) `

const grantExpiry = "least(g.expires_at, coalesce(l.expires_at, 'infinity'::timestamptz))"

func (a *App) access(r *http.Request, s Scope) (string, error) {
	permission, _, _, err := accessWith(r, s, a.db)
	return permission, err
}

func accessWith(r *http.Request, s Scope, q queryRower) (string, time.Time, User, error) {
	u, k, err := userKeyWith(r, q)
	if err != nil {
		return "", time.Time{}, u, err
	}
	until := time.Now().Add(24 * time.Hour)
	if u.ID != "" && u.SessionExpiry.Before(until) {
		until = u.SessionExpiry
	}
	if u.ID == s.Owner || u.Role == "admin" {
		return "manage", until, u, nil
	}
	if k == "" {
		return "", time.Time{}, u, denied()
	}
	var perm string
	var expires time.Time
	err = q.QueryRow(r.Context(), `SELECT p.permission,p.expires FROM (
 SELECT l.permission,`+grantExpiry+` AS expires`+activeLinks+` AND (l.course_id=$2 OR l.lesson_id=nullif($3,'')::uuid OR l.board_id=nullif($4,'')::uuid)
 UNION ALL SELECT f.student_permission,$6::timestamptz FROM student_folders f JOIN live_courses c ON c.id=f.course_id
 WHERE f.course_id=$2 AND f.student_id=nullif($5,'')::uuid AND $7
 ) p ORDER BY (p.permission='edit') DESC,p.expires DESC LIMIT 1`, k, s.Course, s.Lesson, s.Board, u.ID, until, u.Role == "student").Scan(&perm, &expires)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", time.Time{}, u, denied()
	}
	if expires.Before(until) {
		until = expires
	}
	return perm, until, u, err
}

func (a *App) readScope(r *http.Request, kind string) (Scope, string, time.Time, error) {
	s, err := a.scope(r, kind, id(r))
	if err != nil {
		return s, "", time.Time{}, err
	}
	p, until, _, err := accessWith(r, s, a.db)
	return s, p, until, err
}
func (a *App) check(r *http.Request, kind, need string) (Scope, string, error) {
	s, err := a.scope(r, kind, id(r))
	if err != nil {
		return s, "", err
	}
	p, err := a.access(r, s)
	if err != nil {
		return s, p, err
	}
	if need == "manage" && p != "manage" || need == "edit" && p == "view" {
		return s, p, denied()
	}
	return s, p, nil
}
func (a *App) jsonQuery(w http.ResponseWriter, r *http.Request, q string, args ...any) error {
	var raw json.RawMessage
	if err := a.db.QueryRow(r.Context(), q, args...).Scan(&raw); err != nil {
		return err
	}
	return send(w, raw)
}
func (a *App) workspace(w http.ResponseWriter, r *http.Request) error {
	u, k, err := a.userKey(r)
	if err != nil {
		return err
	}
	until := time.Now().Add(24 * time.Hour)
	if u.ID != "" && u.SessionExpiry.Before(until) {
		until = u.SessionExpiry
	}
	return a.jsonQuery(w, r, `WITH grants AS (SELECT l.*,`+grantExpiry+` AS offline_expiry`+activeLinks+`), allowed_courses AS (
  SELECT c.*, (c.owner_id=nullif($2,'')::uuid OR $3) IS TRUE AS managed FROM live_courses c WHERE c.owner_id=nullif($2,'')::uuid OR $3 OR c.id IN (SELECT course_id FROM grants) OR ($5 AND c.id IN (SELECT course_id FROM student_folders WHERE student_id=nullif($2,'')::uuid))
 ), allowed_lessons AS (
  SELECT l.*,c.name AS course_name,coalesce(l.discipline_override,c.discipline) AS discipline,(c.owner_id=nullif($2,'')::uuid OR $3) IS TRUE AS managed FROM live_lessons l JOIN courses c ON c.id=l.course_id
  WHERE l.course_id IN (SELECT id FROM allowed_courses) OR l.id IN (SELECT lesson_id FROM grants)
 ), allowed_boards AS (
  SELECT b.*,l.archived,c.personal,(SELECT f.course_id FROM student_folders f JOIN allowed_courses ac ON ac.id=f.course_id WHERE f.course_id=c.id) AS folder_id,(c.owner_id=nullif($2,'')::uuid) IS TRUE AS owned,coalesce((SELECT op.created_at FROM board_operations op WHERE op.board_id=b.id ORDER BY op.revision DESC LIMIT 1),b.created_at) AS touched_at
  FROM live_boards b JOIN lessons l ON l.id=b.lesson_id JOIN courses c ON c.id=l.course_id
  WHERE b.lesson_id IN (SELECT id FROM allowed_lessons) OR b.id IN (SELECT board_id FROM grants)
 )
 SELECT jsonb_build_object('offline_until',least($4::timestamptz,(SELECT min(offline_expiry) FROM grants)),'courses',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at DESC) FROM allowed_courses c WHERE NOT c.personal AND NOT EXISTS(SELECT 1 FROM student_folders f WHERE f.course_id=c.id)),'[]'),
 'folders',coalesce((SELECT jsonb_agg(to_jsonb(c)||jsonb_build_object('student_name',CASE WHEN c.managed THEN u.name END) ORDER BY lower(c.name),c.id) FROM allowed_courses c JOIN student_folders f ON f.course_id=c.id LEFT JOIN users u ON u.id=f.student_id),'[]'),
 'lessons',coalesce((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.created_at DESC) FROM allowed_lessons l WHERE NOT EXISTS(SELECT 1 FROM student_folders f WHERE f.homework_lesson_id=l.id) AND NOT EXISTS(SELECT 1 FROM courses c WHERE c.id=l.course_id AND c.personal)),'[]'),
 'materials',CASE WHEN $5 THEN coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.created_at DESC,m.id) FROM (
    SELECT m.id,m.name,m.category,m.content_type,m.external_url,m.size,m.created_at,
      coalesce(l.course_name || ' · ' || l.name,c.name) AS scope_name
    FROM materials m LEFT JOIN allowed_courses c ON c.id=m.course_id LEFT JOIN allowed_lessons l ON l.id=m.lesson_id
    WHERE c.id IS NOT NULL OR l.id IS NOT NULL
 ) m),'[]') ELSE '[]'::jsonb END,
 'assignments',CASE WHEN $5 THEN coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY (t.submission IS NOT NULL),t.due_date NULLS LAST,t.name,t.id) FROM (
    SELECT a.id,a.name,a.body,a.due_date,s.body AS submission,
      CASE WHEN f.course_id IS NULL THEN l.course_name || ' · ' || l.name ELSE l.course_name END AS scope_name
    FROM assignments a JOIN allowed_lessons l ON l.id=a.lesson_id
    LEFT JOIN student_folders f ON f.homework_lesson_id=l.id
    LEFT JOIN submissions s ON s.assignment_id=a.id AND s.user_id=nullif($2,'')::uuid
 ) t),'[]') ELSE '[]'::jsonb END,
 'boards',coalesce((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.touched_at DESC,b.id) FROM allowed_boards b),'[]'))`, k, u.ID, u.Role == "admin", until, u.Role == "student")
}

type courseForm struct{ Name, Subject, Description, Discipline string }

func validCourse(b courseForm) bool {
	return validName(b.Name) && len(b.Subject) <= 400 && len(b.Description) <= 16000 &&
		(b.Discipline == "" || b.Discipline == "algebra" || b.Discipline == "geometry" || b.Discipline == "other")
}
func (a *App) createCourse(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	var allowed bool
	if err = a.db.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM role_permissions WHERE role=$1 AND permission='courses.create')", u.Role).Scan(&allowed); err != nil {
		return err
	}
	if !allowed {
		return denied()
	}
	var b courseForm
	if err = decode(w, r, &b); err != nil {
		return err
	}
	if !validCourse(b) {
		return bad("Проверьте название и описание курса")
	}
	return a.jsonQuery(w, r, `WITH t AS (INSERT INTO courses(owner_id,name,subject,description,discipline) VALUES($1,$2,$3,$4,coalesce(nullif($5,''),'other')) RETURNING *) SELECT to_jsonb(t) FROM t`, u.ID, b.Name, b.Subject, b.Description, b.Discipline)
}
func (a *App) updateCourse(w http.ResponseWriter, r *http.Request) error {
	if _, _, err := a.check(r, "courses", "manage"); err != nil {
		return err
	}
	var b courseForm
	if err := decode(w, r, &b); err != nil {
		return err
	}
	if !validCourse(b) {
		return bad("Проверьте название и описание курса")
	}
	return a.jsonQuery(w, r, `WITH t AS (UPDATE courses SET name=$2,subject=$3,description=$4,discipline=coalesce(nullif($5,''),discipline) WHERE id=$1 RETURNING *) SELECT to_jsonb(t) FROM t`, id(r), b.Name, b.Subject, b.Description, b.Discipline)
}

const materialColumns = "id,course_id,lesson_id,name,category,content_type,external_url,size,created_at"

func (a *App) courseDetails(w http.ResponseWriter, r *http.Request) error {
	_, p, until, err := a.readScope(r, "courses")
	if err != nil {
		return err
	}
	return a.jsonQuery(w, r, `SELECT to_jsonb(c)||jsonb_build_object('permission',$2::text,'offline_until',$3::timestamptz,'materials',coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.created_at DESC) FROM (SELECT `+materialColumns+` FROM materials WHERE course_id=c.id) m),'[]')) FROM courses c WHERE c.id=$1`, id(r), p, until)
}

type lessonForm struct {
	Name, Description, Date string
	Archived                bool
}

func validLesson(b lessonForm) bool {
	if !validName(b.Name) || len(b.Description) > 16000 {
		return false
	}
	if b.Date != "" {
		_, err := time.Parse("2006-01-02", b.Date)
		return err == nil
	}
	return true
}
func (a *App) createLesson(w http.ResponseWriter, r *http.Request) error {
	if _, _, err := a.check(r, "courses", "manage"); err != nil {
		return err
	}
	var b lessonForm
	if err := decode(w, r, &b); err != nil {
		return err
	}
	if !validLesson(b) {
		return bad("Проверьте название, описание и дату")
	}
	return a.jsonQuery(w, r, `WITH l AS (INSERT INTO lessons(course_id,name,description,lesson_date) VALUES($1,$2,$3,nullif($4,'')::date) RETURNING *),
 b AS (INSERT INTO boards(lesson_id,name) SELECT id,'Основная доска' FROM l RETURNING id)
 SELECT to_jsonb(l)||jsonb_build_object('board_id',b.id) FROM l,b`, id(r), b.Name, b.Description, b.Date)
}
func (a *App) updateLesson(w http.ResponseWriter, r *http.Request) error {
	if _, _, err := a.check(r, "lessons", "manage"); err != nil {
		return err
	}
	var b lessonForm
	if err := decode(w, r, &b); err != nil {
		return err
	}
	if !validLesson(b) {
		return bad("Проверьте название, описание и дату")
	}
	return a.jsonQuery(w, r, `WITH t AS(UPDATE lessons SET name=$2,description=$3,lesson_date=nullif($4,'')::date,archived=$5 WHERE id=$1 RETURNING *) SELECT to_jsonb(t) FROM t`, id(r), b.Name, b.Description, b.Date, b.Archived)
}
func (a *App) lessonDetails(w http.ResponseWriter, r *http.Request) error {
	s, p, until, err := a.readScope(r, "lessons")
	if err != nil {
		return err
	}
	u, _, err := a.identity(r)
	if err != nil {
		return err
	}
	return a.jsonQuery(w, r, `SELECT to_jsonb(l)||jsonb_build_object(
 'permission',$2::text,'offline_until',$4::timestamptz,'course_name',(SELECT name FROM courses WHERE id=l.course_id),
 'discipline',coalesce(l.discipline_override,(SELECT discipline FROM courses WHERE id=l.course_id)),
 'materials',coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.created_at DESC) FROM (SELECT `+materialColumns+` FROM materials WHERE lesson_id=l.id) m),'[]'),
 'assignments',coalesce((SELECT jsonb_agg(to_jsonb(a)||jsonb_build_object('submission',(SELECT body FROM submissions WHERE user_id=nullif($3,'')::uuid AND assignment_id=a.id)) ORDER BY a.id) FROM assignments a WHERE a.lesson_id=l.id),'[]'),
 'boards',coalesce((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.created_at) FROM live_boards b WHERE b.lesson_id=l.id),'[]')) FROM lessons l WHERE l.id=$1`, s.Lesson, p, u.ID, until)
}
func (a *App) duplicateLesson(w http.ResponseWriter, r *http.Request) error {
	if _, _, err := a.check(r, "lessons", "manage"); err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var lesson string
	if err = tx.QueryRow(ctx, `INSERT INTO lessons(course_id,name,description,lesson_date,discipline_override) SELECT course_id,name||' (копия)',description,lesson_date,discipline_override FROM lessons WHERE id=$1 RETURNING id`, id(r)).Scan(&lesson); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `CREATE TEMP TABLE board_map (old_id uuid, new_id uuid,name text) ON COMMIT DROP`); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO board_map SELECT id,gen_random_uuid(),name FROM live_boards WHERE lesson_id=$1`, id(r)); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO boards(id,lesson_id,name) SELECT new_id,$1,name FROM board_map`, lesson); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `WITH material_map AS MATERIALIZED (SELECT id,gen_random_uuid() AS new_id FROM materials WHERE lesson_id=$1),
 copied AS (INSERT INTO materials(id,lesson_id,name,category,content_type,object_key,external_url,size)
 SELECT mm.new_id,$2,m.name,m.category,m.content_type,m.object_key,m.external_url,m.size FROM materials m JOIN material_map mm USING(id) RETURNING id)
 INSERT INTO board_objects(board_id,id,version,value)
 SELECT bm.new_id,o.id,1,CASE WHEN mm.new_id IS NULL THEN o.value ELSE jsonb_set(o.value,'{material}',to_jsonb(mm.new_id)) END
 FROM board_objects o JOIN board_map bm ON bm.old_id=o.board_id LEFT JOIN material_map mm ON mm.id::text=o.value->>'material' WHERE o.value IS NOT NULL`, id(r), lesson); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO assignments(lesson_id,name,body,due_date) SELECT $2,name,body,due_date FROM assignments WHERE lesson_id=$1`, id(r), lesson); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, map[string]string{"id": lesson})
}

// A separate lesson per personal board keeps its uploads and access grants isolated.
func (a *App) createPersonalBoard(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	if u.Role != "teacher" && u.Role != "admin" {
		return denied()
	}
	var b struct{ Name string }
	if err := decode(w, r, &b); err != nil {
		return err
	}
	name := strings.TrimSpace(b.Name)
	if name == "" {
		name = "Без названия"
	}
	if !validName(name) {
		return bad("Проверьте название доски")
	}
	return a.jsonQuery(w, r, `WITH collection AS (
	 INSERT INTO courses(owner_id,name,personal) VALUES($1,'Личные доски',true)
	 ON CONFLICT (owner_id) WHERE personal DO UPDATE SET personal=true RETURNING id
	), lesson AS (
	 INSERT INTO lessons(course_id,name) SELECT id,$2 FROM collection RETURNING id
	), board AS (
	 INSERT INTO boards(lesson_id,name) SELECT id,$2 FROM lesson RETURNING *
	) SELECT to_jsonb(board) FROM board`, u.ID, name)
}
func (a *App) createBoard(w http.ResponseWriter, r *http.Request) error {
	if _, _, err := a.check(r, "lessons", "manage"); err != nil {
		return err
	}
	var b struct{ Name string }
	if err := decode(w, r, &b); err != nil {
		return err
	}
	if !validName(b.Name) {
		return bad("Введите название доски")
	}
	return a.jsonQuery(w, r, `WITH t AS (INSERT INTO boards(lesson_id,name) VALUES($1,$2) RETURNING *) SELECT to_jsonb(t) FROM t`, id(r), b.Name)
}
func (a *App) renameBoard(w http.ResponseWriter, r *http.Request) error {
	if _, _, err := a.check(r, "boards", "manage"); err != nil {
		return err
	}
	var b struct{ Name string }
	if err := decode(w, r, &b); err != nil {
		return err
	}
	if !validName(b.Name) {
		return bad("Введите название доски")
	}
	return a.jsonQuery(w, r, `WITH t AS(UPDATE boards SET name=$2 WHERE id=$1 RETURNING *) SELECT to_jsonb(t) FROM t`, id(r), b.Name)
}
func (a *App) createAssignment(w http.ResponseWriter, r *http.Request) error {
	s, _, err := a.check(r, "lessons", "manage")
	if err != nil {
		return err
	}
	var b struct{ Name, Body, Date string }
	if err = decode(w, r, &b); err != nil {
		return err
	}
	if !validLesson(lessonForm{Name: b.Name, Description: b.Body, Date: b.Date}) || strings.TrimSpace(b.Body) == "" {
		return bad("Проверьте задание и срок")
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var v json.RawMessage
	if err = tx.QueryRow(ctx, `WITH t AS(INSERT INTO assignments(lesson_id,name,body,due_date) VALUES($1,$2,$3,nullif($4,'')::date) RETURNING *) SELECT to_jsonb(t) FROM t`, s.Lesson, b.Name, b.Body, b.Date).Scan(&v); err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `INSERT INTO notifications(user_id,title,body)
 SELECT uid,$3,$4 FROM (SELECT g.user_id AS uid FROM access_grants g JOIN access_links l ON l.id=g.link_id WHERE g.user_id IS NOT NULL AND g.expires_at>now() AND NOT l.revoked AND (l.expires_at IS NULL OR l.expires_at>now()) AND (l.lesson_id=$1 OR l.course_id=$2)
 UNION SELECT f.student_id FROM student_folders f JOIN users u ON u.id=f.student_id AND u.role='student' WHERE f.course_id=$2) recipients RETURNING user_id`, s.Lesson, s.Course, "Новое домашнее задание", b.Name)
	if err != nil {
		return err
	}
	users, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	if len(users) > 0 {
		go a.notifyPush(users, "/lessons/"+s.Lesson)
	}
	return send(w, v)
}
func (a *App) assignmentScope(r *http.Request) (Scope, error) {
	var lesson string
	if err := a.db.QueryRow(r.Context(), "SELECT lesson_id FROM assignments WHERE id=$1", id(r)).Scan(&lesson); err != nil {
		return Scope{}, err
	}
	return a.scope(r, "lessons", lesson)
}
func (a *App) submit(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	s, err := a.assignmentScope(r)
	if err != nil {
		return err
	}
	if _, err = a.access(r, s); err != nil {
		return err
	}
	var b struct{ Body string }
	if err = decode(w, r, &b); err != nil {
		return err
	}
	if strings.TrimSpace(b.Body) == "" || len(b.Body) > 32000 {
		return bad("Введите ответ")
	}
	_, err = a.db.Exec(r.Context(), `INSERT INTO submissions(assignment_id,user_id,body) VALUES($1,$2,$3) ON CONFLICT(assignment_id,user_id) DO UPDATE SET body=excluded.body,updated_at=now()`, id(r), u.ID, b.Body)
	if err != nil {
		return err
	}
	return send(w, true)
}
func (a *App) submissions(w http.ResponseWriter, r *http.Request) error {
	s, err := a.assignmentScope(r)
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
	return a.jsonQuery(w, r, `SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.updated_at DESC),'[]') FROM (SELECT u.name,u.email,s.body,s.updated_at FROM submissions s JOIN users u ON u.id=s.user_id WHERE s.assignment_id=$1) q`, id(r))
}
