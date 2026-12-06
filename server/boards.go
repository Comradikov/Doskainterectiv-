package main

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/jackc/pgx/v5"
)

type BoardObject struct {
	ID      string          `json:"id"`
	Version int64           `json:"version"`
	Value   json.RawMessage `json:"value"`
}
type Operation struct {
	ID       string          `json:"id"`
	ObjectID string          `json:"objectId"`
	Base     int64           `json:"base"`
	Value    json.RawMessage `json:"value"`
}
type Change struct {
	BoardObject
	Revision int64 `json:"revision"`
}
type Hub struct {
	mu    sync.Mutex
	rooms map[string]map[chan struct{}]struct{}
}

func (h *Hub) join(board string) (chan struct{}, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.rooms == nil {
		h.rooms = make(map[string]map[chan struct{}]struct{})
	}
	if h.rooms[board] == nil {
		h.rooms[board] = make(map[chan struct{}]struct{})
	}
	events := make(chan struct{}, 1)
	h.rooms[board][events] = struct{}{}
	return events, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		delete(h.rooms[board], events)
		if len(h.rooms[board]) == 0 {
			delete(h.rooms, board)
		}
	}
}
func (h *Hub) publish(board string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.rooms[board] {
		select {
		case c <- struct{}{}:
		default:
		}
	}
}
func (a *App) notifyScope(ctx context.Context, s Scope) {
	if s.Board != "" {
		a.hub.publish(s.Board)
		return
	}
	rows, err := a.db.Query(ctx, `SELECT b.id FROM boards b JOIN lessons l ON l.id=b.lesson_id
 WHERE l.course_id=$1 AND ($2='' OR b.lesson_id=nullif($2,'')::uuid)`, s.Course, s.Lesson)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var board string
		if rows.Scan(&board) == nil {
			a.hub.publish(board)
		}
	}
}
func (a *App) board(w http.ResponseWriter, r *http.Request) error {
	s, p, until, err := a.readScope(r, "boards")
	if errors.Is(err, pgx.ErrNoRows) {
		u, session, identityErr := a.userKey(r)
		if identityErr != nil {
			return identityErr
		}
		if session != "" {
			var trashed bool
			if lookup := a.db.QueryRow(r.Context(), `SELECT EXISTS(
               SELECT 1 FROM boards b JOIN lessons l ON l.id=b.lesson_id JOIN courses c ON c.id=l.course_id
               WHERE b.id=$1 AND (c.trashed_at IS NOT NULL OR b.trashed_at IS NOT NULL)
               AND (c.owner_id=nullif($2,'')::uuid OR $3 OR EXISTS (
                 SELECT 1 FROM student_folders f WHERE f.course_id=c.id AND f.student_id=nullif($2,'')::uuid AND f.student_permission='edit' AND $5
               ) OR EXISTS (
                 SELECT 1 FROM access_grants g JOIN access_links a ON a.id=g.link_id
                 WHERE g.session_key=$4 AND g.expires_at>now() AND NOT a.revoked AND a.permission='edit'
                 AND (a.expires_at IS NULL OR a.expires_at>now()) AND (a.course_id=c.id OR a.lesson_id=l.id OR a.board_id=b.id))))`, id(r), u.ID, u.Role == "admin", session, u.Role == "student").Scan(&trashed); lookup != nil {
				return lookup
			}
			if trashed {
				return problem{410, "Доска в корзине. Владелец может восстановить её или папку ученика."}
			}
		}
	}
	if err != nil {
		return err
	}
	after := int64(-1)
	if raw := r.URL.Query().Get("after"); raw != "" {
		after, err = strconv.ParseInt(raw, 10, 64)
		if err != nil || after < 0 {
			return bad("Некорректная версия доски")
		}
	}
	return a.jsonQuery(w, r, `WITH version AS (
  SELECT b.*,$4::bigint>=0 AND $4::bigint<=b.revision AND b.revision-$4::bigint<=1600 AS delta FROM live_boards b WHERE b.id=$1
 ), objects AS (
  SELECT o.id,o.version,o.value FROM board_objects o JOIN version b ON b.id=o.board_id WHERE NOT b.delta
  UNION ALL
  SELECT latest.id,latest.version,latest.value FROM (
   SELECT DISTINCT ON(o.object_id) o.object_id AS id,o.version,o.value
   FROM board_operations o JOIN version b ON b.id=o.board_id
   WHERE b.delta AND o.revision>$4 ORDER BY o.object_id,o.revision DESC
  ) latest
 )
 SELECT jsonb_build_object('id',b.id,'name',b.name,'lesson_id',l.id,'lesson_name',l.name,'course_id',c.id,'course_name',c.name,'discipline',coalesce(l.discipline_override,c.discipline),'is_template',b.is_template,
 'personal',c.personal,'permission',$2::text,'offline_until',$3::timestamptz,'revision',b.revision,'delta',b.delta,
 'objects',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'version',version,'value',value)) FROM objects),'[]'))
 FROM version b JOIN lessons l ON l.id=b.lesson_id JOIN courses c ON c.id=l.course_id`, s.Board, p, until, after)
}
func (a *App) history(w http.ResponseWriter, r *http.Request) error {
	if _, _, err := a.check(r, "boards", "view"); err != nil {
		return err
	}
	return a.jsonQuery(w, r, `SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM (
 SELECT revision,object_id,version,value,actor,created_at,(SELECT prev.value FROM board_operations prev WHERE prev.board_id=o.board_id AND prev.object_id=o.object_id AND prev.revision<o.revision ORDER BY prev.revision DESC LIMIT 1) AS previous
 FROM board_operations o WHERE board_id=$1 ORDER BY revision DESC LIMIT 100) t`, id(r))
}

type objectShape struct {
	Kind, Page, Material, Text, Color, Fill, Group, From, To, URL string
	X, Y, W, H, Weight                                            float64
	PDFPage                                                       int
	Points                                                        [][]float64
	Data                                                          json.RawMessage
}

func validateOperation(o Operation) (objectShape, error) {
	var b objectShape
	if !uuidPattern.MatchString(o.ID) || !uuidPattern.MatchString(o.ObjectID) || o.Base < 0 || len(o.Value) == 0 || len(o.Value) > 500000 {
		return b, bad("Некорректная операция")
	}
	if string(o.Value) == "null" {
		return b, nil
	}
	if json.Unmarshal(o.Value, &b) != nil {
		return b, bad("Некорректный объект")
	}
	switch b.Kind {
	case "page", "link", "pen", "pencil", "marker", "rectangle", "ellipse", "triangle", "line", "arrow", "text", "note", "image", "pdf", "formula", "plot", "geometry", "solid":
	default:
		return b, bad("Неизвестный тип объекта")
	}
	if b.Kind != "page" && b.Page != "main" && !uuidPattern.MatchString(b.Page) {
		return b, bad("Некорректная страница")
	}
	if (b.Kind == "pdf" || b.Kind == "image") && !uuidPattern.MatchString(b.Material) {
		return b, bad("Некорректный материал")
	}
	if b.Material != "" && b.Kind != "pdf" && b.Kind != "image" {
		return b, bad("Лишний материал")
	}
	if b.Group != "" && !uuidPattern.MatchString(b.Group) || b.From != "" && !uuidPattern.MatchString(b.From) || b.To != "" && !uuidPattern.MatchString(b.To) {
		return b, bad("Некорректная связь")
	}
	if b.W < 0 || b.H < 0 || math.Abs(b.X) > 1e8 || math.Abs(b.Y) > 1e8 || b.W > 1e6 || b.H > 1e6 || len(b.Points) > 8000 || len(b.Text) > 32000 {
		return b, bad("Объект превышает допустимый размер")
	}
	for _, p := range b.Points {
		if len(p) < 2 || len(p) > 3 || math.Abs(p[0]) > 1e8 || math.Abs(p[1]) > 1e8 || (len(p) == 3 && (p[2] < 0 || p[2] > 1)) {
			return b, bad("Некорректная точка")
		}
	}
	if !validData(b) {
		return b, bad("Некорректные свойства объекта")
	}
	return b, nil
}
func (a *App) operation(w http.ResponseWriter, r *http.Request) error {
	s, _, err := a.check(r, "boards", "edit")
	if err != nil {
		return err
	}
	if err = repeatLimit(a, r, "operations", 1200, time.Minute); err != nil {
		return err
	}
	var input Operation
	if err = decode(w, r, &input); err != nil {
		return err
	}
	b, err := validateOperation(input)
	if err != nil {
		return err
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var rev int64
	if err = tx.QueryRow(ctx, `SELECT b.revision FROM boards b JOIN lessons l ON l.id=b.lesson_id JOIN courses c ON c.id=l.course_id WHERE b.id=$1 AND c.trashed_at IS NULL AND b.trashed_at IS NULL FOR SHARE OF c FOR UPDATE OF b`, s.Board).Scan(&rev); err != nil {
		return err
	}
	permission, _, u, err := accessWith(r, s, tx)
	if err != nil {
		return err
	}
	if permission == "view" {
		return denied()
	}
	actor := u.Name
	if actor == "" {
		actor = "Гость"
	}
	var c Change
	c.ID = input.ObjectID
	err = tx.QueryRow(ctx, "SELECT object_id,version,value,revision FROM board_operations WHERE board_id=$1 AND op_id=$2", s.Board, input.ID).Scan(&c.ID, &c.Version, &c.Value, &c.Revision)
	if err == nil {
		return send(w, c)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if b.Material != "" {
		var attached bool
		var lesson string
		err = tx.QueryRow(ctx, `SELECT coalesce(m.lesson_id::text,''),
        EXISTS(SELECT 1 FROM board_objects o WHERE o.board_id=$5 AND o.value->>'material'=m.id::text)
        FROM materials m WHERE m.id=$1 AND (m.course_id=$2 OR m.lesson_id=$3)
        AND (($4='pdf' AND m.content_type='application/pdf') OR ($4='image' AND m.content_type LIKE 'image/%'))`,
			b.Material, s.Course, s.Lesson, b.Kind, s.Board).Scan(&lesson, &attached)
		if errors.Is(err, pgx.ErrNoRows) {
			return denied()
		}
		if err != nil {
			return err
		}
		if !attached && permission != "manage" {
			if _, _, _, err = accessWith(r, Scope{Course: s.Course, Lesson: lesson, Owner: s.Owner}, tx); err != nil {
				return err
			}
		}
	}
	err = tx.QueryRow(ctx, "SELECT version,value FROM board_objects WHERE board_id=$1 AND id=$2", s.Board, c.ID).Scan(&c.Version, &c.Value)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if c.Version != input.Base {
		c.Revision = rev
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusConflict)
		return send(w, c)
	}
	if c.Version == 0 {
		var n int
		if err = tx.QueryRow(ctx, "SELECT count(*) FROM board_objects WHERE board_id=$1", s.Board).Scan(&n); err != nil {
			return err
		}
		if n >= 30000 {
			return bad("Достигнут лимит объектов доски")
		}
	}
	c.Version++
	c.Revision = rev + 1
	c.Value = input.Value
	if _, err = tx.Exec(ctx, `INSERT INTO board_objects(board_id,id,version,value) VALUES($1,$2,$3,$4) ON CONFLICT(board_id,id) DO UPDATE SET version=excluded.version,value=excluded.value`, s.Board, c.ID, c.Version, c.Value); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO board_operations(board_id,revision,op_id,object_id,version,value,user_id,actor) VALUES($1,$2,$3,$4,$5,$6,nullif($7,'')::uuid,$8)`, s.Board, c.Revision, input.ID, c.ID, c.Version, c.Value, u.ID, actor); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "UPDATE boards SET revision=$2 WHERE id=$1", s.Board, c.Revision); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	a.hub.publish(s.Board)
	return send(w, c)
}
func (a *App) socket(w http.ResponseWriter, r *http.Request) error {
	s, _, err := a.check(r, "boards", "view")
	if err != nil {
		return err
	}
	if err = repeatLimit(a, r, "socket", 100, time.Minute); err != nil {
		return err
	}
	upgrader := websocket.Upgrader{CheckOrigin: a.sameOrigin, HandshakeTimeout: 5 * time.Second}
	ws, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return nil
	}
	defer ws.Close()
	events, leave := a.hub.join(s.Board)
	defer leave()
	closed := make(chan struct{})
	ws.SetReadLimit(1024)
	_ = ws.SetReadDeadline(time.Now().Add(65 * time.Second))
	ws.SetPongHandler(func(string) error { return ws.SetReadDeadline(time.Now().Add(65 * time.Second)) })
	go func() {
		defer close(closed)
		for {
			if _, _, e := ws.ReadMessage(); e != nil {
				return
			}
		}
	}()
	tick := time.NewTicker(8 * time.Second)
	defer tick.Stop()
	publish := func() bool {
		permission, err := a.access(r, s)
		if err != nil {
			_ = ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.ClosePolicyViolation, "access expired"), time.Now().Add(time.Second))
			return false
		}
		var rev int64
		var name string
		if a.db.QueryRow(r.Context(), "SELECT revision,name FROM live_boards WHERE id=$1", s.Board).Scan(&rev, &name) != nil {
			_ = ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.ClosePolicyViolation, "board unavailable"), time.Now().Add(time.Second))
			return false
		}
		_ = ws.SetWriteDeadline(time.Now().Add(4 * time.Second))
		return ws.WriteJSON(map[string]any{"revision": rev, "permission": permission, "name": name}) == nil
	}
	if !publish() {
		return nil
	}
	for {
		select {
		case <-closed:
			return nil
		case <-r.Context().Done():
			return nil
		case <-events:
			if !publish() {
				return nil
			}
		case <-tick.C:
			if !publish() || ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(2*time.Second)) != nil {
				return nil
			}
		}
	}
}
