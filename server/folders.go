package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// A tutor can browse their own pupils and find a new pupil by exact email.
func (a *App) folderStudents(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	if u.Role != "teacher" && u.Role != "admin" {
		return denied()
	}
	search := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	if len(search) > 254 {
		return bad("Слишком длинная строка поиска")
	}
	if err = repeatLimit(a, r, "folder-students:"+u.ID, 180, time.Minute); err != nil {
		return err
	}
	return a.jsonQuery(w, r, `WITH known AS (
		SELECT f.student_id AS id FROM student_folders f JOIN live_courses c ON c.id=f.course_id WHERE c.owner_id=$1 AND f.student_id IS NOT NULL
		UNION
		SELECT g.user_id FROM access_grants g JOIN live_share_links a ON a.id=g.link_id
		LEFT JOIN boards b ON b.id=a.board_id LEFT JOIN lessons l ON l.id=coalesce(a.lesson_id,b.lesson_id)
		JOIN live_courses c ON c.id=coalesce(a.course_id,l.course_id)
		WHERE c.owner_id=$1 AND g.user_id IS NOT NULL AND g.expires_at>now() AND NOT a.revoked AND (a.expires_at IS NULL OR a.expires_at>now())
	), candidates AS (
		SELECT u.id,u.name,u.email FROM users u JOIN known k ON k.id=u.id
		WHERE u.role='student' AND ($2='' OR strpos(lower(u.name),$2)>0 OR strpos(u.email,$2)>0)
		UNION SELECT id,name,email FROM users WHERE role='student' AND email=$2
	), results AS (SELECT * FROM candidates ORDER BY (email=$2) DESC,lower(name),email LIMIT 25)
	SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY (r.email=$2) DESC,lower(r.name),r.email),'[]') FROM results r`, u.ID, search)
}

type folderForm struct {
	courseForm
	StudentID         *string `json:"student_id"`
	StudentPermission string  `json:"student_permission"`
	PreviousStudentID *string `json:"previous_student_id"`
}

func (a *App) saveFolder(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	if u.Role != "admin" && u.Role != "teacher" {
		return denied()
	}
	var b folderForm
	if err = decode(w, r, &b); err != nil {
		return err
	}
	b.Name = strings.TrimSpace(b.Name)
	if !validCourse(b.courseForm) {
		return bad("Проверьте название папки и предмет")
	}
	student := ""
	if b.StudentID != nil {
		student = *b.StudentID
	}
	if b.StudentPermission == "" {
		b.StudentPermission = "view"
	}
	if student != "" && !uuidPattern.MatchString(student) || b.StudentPermission != "view" && b.StudentPermission != "edit" {
		return bad("Проверьте выбранного ученика и права на доску")
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var folderID, oldStudent, owner string
	editing := r.Method == http.MethodPatch
	if editing {
		folderID = id(r)
		err = tx.QueryRow(ctx, `SELECT c.owner_id,coalesce(f.student_id::text,'') FROM courses c JOIN student_folders f ON f.course_id=c.id
			WHERE c.id=$1 AND c.trashed_at IS NULL FOR UPDATE OF c,f`, folderID).Scan(&owner, &oldStudent)
		if err != nil {
			return err
		}
		if owner != u.ID && u.Role != "admin" {
			return denied()
		}
		if b.PreviousStudentID != nil && *b.PreviousStudentID != oldStudent {
			return problem{409, "Ученик папки уже изменился. Откройте настройки заново."}
		}
	}
	if student != "" {
		var valid string
		err = tx.QueryRow(ctx, "SELECT id FROM users WHERE id=$1 AND role='student' FOR SHARE", student).Scan(&valid)
		if errors.Is(err, pgx.ErrNoRows) {
			return bad("Аккаунт ученика недоступен. Выберите другого ученика.")
		}
		if err != nil {
			return err
		}
	}
	var course json.RawMessage
	if editing {
		err = tx.QueryRow(ctx, `WITH c AS (UPDATE courses SET name=$2,subject=$3,discipline=coalesce(nullif($4,''),discipline),description=$5 WHERE id=$1 RETURNING *)
			SELECT to_jsonb(c) FROM c`, folderID, b.Name, strings.TrimSpace(b.Subject), b.Discipline, b.Description).Scan(&course)
		if err != nil {
			return err
		}
		if b.StudentID != nil {
			_, err = tx.Exec(ctx, "UPDATE student_folders SET student_id=nullif($2,'')::uuid,student_permission=$3 WHERE course_id=$1", folderID, student, b.StudentPermission)
		}
	} else {
		err = tx.QueryRow(ctx, `WITH c AS (
			INSERT INTO courses(owner_id,name,subject,discipline,description) VALUES($1,$2,$3,coalesce(nullif($4,''),'other'),$5) RETURNING *
		), l AS (INSERT INTO lessons(course_id,name) SELECT id,'Домашние задания' FROM c RETURNING id,course_id),
		f AS (INSERT INTO student_folders(course_id,homework_lesson_id,student_id,student_permission) SELECT course_id,id,nullif($6,'')::uuid,$7 FROM l RETURNING course_id)
		SELECT to_jsonb(c) FROM c JOIN f ON c.id=f.course_id`, u.ID, b.Name, strings.TrimSpace(b.Subject), b.Discipline, b.Description, student, b.StudentPermission).Scan(&course)
	}
	if err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	if editing && b.StudentID != nil {
		a.notifyScope(ctx, Scope{Course: folderID})
	}
	return send(w, course)
}

func (a *App) folder(w http.ResponseWriter, r *http.Request) error {
	s, permission, until, err := a.readScope(r, "folders")
	if err != nil {
		return err
	}
	u, _, err := a.identity(r)
	if err != nil {
		return err
	}
	return a.jsonQuery(w, r, `WITH sessions AS (SELECT id,name,lesson_date,archived,coalesce(discipline_override,c.discipline) AS discipline FROM lessons CROSS JOIN LATERAL (SELECT discipline FROM courses WHERE id=$1)c WHERE course_id=$1),
 folder_boards AS (SELECT b.*,s.name AS lesson_name,s.archived,s.lesson_date,s.discipline,coalesce((SELECT created_at FROM board_operations o WHERE o.board_id=b.id ORDER BY revision DESC LIMIT 1),b.created_at) AS touched_at FROM live_boards b JOIN sessions s ON s.id=b.lesson_id),
 files AS (SELECT m.id,m.name,m.category,m.content_type,m.external_url,m.size,m.created_at,m.lesson_id,s.name AS lesson_name,coalesce('Занятие · ' || s.name,'Вся папка') AS scope_name FROM materials m LEFT JOIN sessions s ON s.id=m.lesson_id WHERE m.course_id=$1 OR s.id IS NOT NULL),
 tasks AS (SELECT a.*,(SELECT body FROM submissions WHERE user_id=nullif($4,'')::uuid AND assignment_id=a.id) AS submission FROM assignments a JOIN sessions s ON s.id=a.lesson_id)
 SELECT to_jsonb(c)||jsonb_build_object('permission',$2::text,'offline_until',$3::timestamptz, 'homework_lesson_id',f.homework_lesson_id,
 'student',CASE WHEN $2='manage' AND u.id IS NOT NULL THEN jsonb_build_object('id',u.id,'name',u.name,'email',u.email) END,
 'student_permission',CASE WHEN $2='manage' THEN f.student_permission END,
 'boards',coalesce((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.touched_at DESC,b.id) FROM folder_boards b),'[]'),
 'materials',coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.created_at DESC) FROM files m),'[]'),
 'assignments',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.due_date NULLS LAST,t.name) FROM tasks t),'[]'))
 FROM courses c JOIN student_folders f ON c.id=f.course_id LEFT JOIN users u ON u.id=f.student_id WHERE c.id=$1`, s.Course, permission, until, u.ID)
}

type folderBoardForm struct{ Name, Date, Source, Discipline string }

func (a *App) folderBoard(w http.ResponseWriter, r *http.Request) error {
	s, _, err := a.check(r, "folders", "manage")
	if err != nil {
		return err
	}
	var b folderBoardForm
	if err = decode(w, r, &b); err != nil {
		return err
	}
	if !validLesson(lessonForm{Name: b.Name, Date: b.Date}) || !validCourse(courseForm{Name: b.Name, Discipline: b.Discipline}) {
		return bad("Проверьте название, дату и предмет занятия")
	}
	if b.Source != "" {
		if !uuidPattern.MatchString(b.Source) {
			return bad("Выберите исходную доску")
		}
		source, err := a.scope(r, "boards", b.Source)
		if err != nil {
			return err
		}
		p, err := a.access(r, source)
		if err != nil {
			return err
		}
		if p != "manage" {
			return denied()
		}
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	board, err := createBoardCopy(ctx, tx, s.Course, b, false)
	if err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, map[string]string{"id": board})
}

func (a *App) saveTemplate(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	if u.Role != "teacher" && u.Role != "admin" {
		return denied()
	}
	if _, _, err = a.check(r, "boards", "manage"); err != nil {
		return err
	}
	var b struct{ Name string }
	if err = decode(w, r, &b); err != nil {
		return err
	}
	if !validName(b.Name) {
		return bad("Введите название шаблона")
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var collection string
	err = tx.QueryRow(ctx, `INSERT INTO courses(owner_id,name,personal) VALUES($1,'Личные доски',true)
 ON CONFLICT(owner_id) WHERE personal DO UPDATE SET personal=true RETURNING id`, u.ID).Scan(&collection)
	if err != nil {
		return err
	}
	board, err := createBoardCopy(ctx, tx, collection, folderBoardForm{Name: b.Name, Source: id(r)}, true)
	if err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	return send(w, map[string]string{"id": board})
}

// Copies the current canvas only. Material rows are private to the destination
// lesson, while their immutable blobs may safely share a storage key.
func createBoardCopy(ctx context.Context, tx pgx.Tx, course string, b folderBoardForm, template bool) (string, error) {
	var lesson, board string
	err := tx.QueryRow(ctx, `WITH l AS (INSERT INTO lessons(course_id,name,lesson_date,discipline_override) VALUES($1,$2,nullif($3,'')::date,nullif($4,'')) RETURNING id)
 INSERT INTO boards(lesson_id,name,is_template) SELECT id,$2,$5 FROM l RETURNING lesson_id,id`, course, strings.TrimSpace(b.Name), b.Date, b.Discipline, template).Scan(&lesson, &board)
	if err != nil {
		return "", err
	}
	if b.Source == "" {
		_, err = tx.Exec(ctx, `INSERT INTO board_objects(board_id,id,version,value)
  SELECT $1,'39ea740f-ee1f-477d-83be-e412a6ae7eba',1,jsonb_build_object('kind','page','page','main','x',0,'y',0,'w',0,'h',0,'text','Страница 1','data',jsonb_build_object('background',paper->>'background','paper',paper))
  FROM student_folders WHERE course_id=$2 AND paper IS NOT NULL`, board, course)
		return board, err
	}
	_, err = tx.Exec(ctx, `WITH objects AS MATERIALIZED (SELECT o.id,o.value FROM board_objects o WHERE o.board_id=$1 AND o.value IS NOT NULL),
 mapped AS MATERIALIZED (SELECT m.*,gen_random_uuid() AS target FROM materials m JOIN (SELECT DISTINCT value->>'material' AS id FROM objects) refs ON refs.id=m.id::text),
 files AS (INSERT INTO materials(id,lesson_id,name,category,content_type,external_url,size,object_key) SELECT target,$2,name,category,content_type,external_url,size,object_key FROM mapped)
 INSERT INTO board_objects(board_id,id,version,value) SELECT $3,o.id,1,CASE WHEN m.target IS NULL THEN o.value ELSE jsonb_set(o.value,'{material}',to_jsonb(m.target)) END
 FROM objects o LEFT JOIN mapped m ON m.id::text=o.value->>'material'`, b.Source, lesson, board)
	return board, err
}

func (a *App) folderPaper(w http.ResponseWriter, r *http.Request) error {
	s, _, err := a.check(r, "folders", "manage")
	if err != nil {
		return err
	}
	var p Paper
	if err = decode(w, r, &p); err != nil {
		return err
	}
	if !p.valid() {
		return bad("Проверьте параметры листа")
	}
	raw, err := json.Marshal(p)
	if err != nil {
		return err
	}
	_, err = a.db.Exec(r.Context(), "UPDATE student_folders SET paper=$2::jsonb WHERE course_id=$1", s.Course, raw)
	if err != nil {
		return err
	}
	return send(w, true)
}
