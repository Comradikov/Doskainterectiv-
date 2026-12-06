package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

//go:embed migrations/*.sql
var migrations embed.FS

type App struct {
	db             *pgxpool.Pool
	store          *minio.Client
	bucket, origin string
	trustedProxy   string
	secure         bool
	hub            Hub
	limitMu        sync.Mutex
	limits         map[string]limit
}
type limit struct {
	count int
	until time.Time
}
type handler func(http.ResponseWriter, *http.Request) error
type problem struct {
	code int
	msg  string
}

func (e problem) Error() string { return e.msg }
func bad(msg string) error      { return problem{400, msg} }
func denied() error             { return problem{403, "Недостаточно прав"} }
func missing() error            { return problem{404, "Объект не найден"} }
func env(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}

var uuidPattern = regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`)

func id(r *http.Request) string { return r.PathValue("id") }
func token() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
func hash(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }
func send(w http.ResponseWriter, v any) error {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	return json.NewEncoder(w).Encode(v)
}
func decode(w http.ResponseWriter, r *http.Request, v any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	d := json.NewDecoder(r.Body)
	if d.Decode(v) != nil {
		return bad("Некорректные данные")
	}
	if d.Decode(new(any)) != io.EOF {
		return bad("Некорректные данные")
	}
	return nil
}
func validName(s string) bool { return strings.TrimSpace(s) != "" && len(s) <= 400 }

// The HTTPS Compose proxy overwrites X-Real-IP with the TCP peer address.
func (a *App) clientIP(r *http.Request) string {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	forwarded := net.ParseIP(r.Header.Get("X-Real-IP"))
	if a.trustedProxy == "" || forwarded == nil {
		return host
	}
	ctx, cancel := context.WithTimeout(r.Context(), 500*time.Millisecond)
	defer cancel()
	proxies, err := net.DefaultResolver.LookupIPAddr(ctx, a.trustedProxy)
	if err == nil {
		peer := net.ParseIP(host)
		for _, proxy := range proxies {
			if proxy.IP.Equal(peer) {
				return forwarded.String()
			}
		}
	}
	return host
}
func repeatLimit(a *App, r *http.Request, key string, max int, window time.Duration) error {
	key += ":" + a.clientIP(r)
	now := time.Now()
	a.limitMu.Lock()
	defer a.limitMu.Unlock()
	if len(a.limits) > 10000 {
		for k, l := range a.limits {
			if now.After(l.until) {
				delete(a.limits, k)
			}
		}
	}
	l := a.limits[key]
	if !now.Before(l.until) {
		l = limit{until: now.Add(window)}
	}
	l.count++
	a.limits[key] = l
	if l.count > max {
		return problem{429, "Слишком много запросов. Попробуйте позже"}
	}
	return nil
}
func (a *App) wrap(h handler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		for _, key := range []string{"id", "child"} {
			if v := r.PathValue(key); v != "" && !uuidPattern.MatchString(v) {
				http.Error(w, "Not found", 404)
				return
			}
		}
		if r.Method != "GET" && r.Method != "HEAD" && !a.sameOrigin(r) {
			http.Error(w, "Forbidden", 403)
			return
		}
		if err := h(w, r); err != nil {
			var p problem
			switch {
			case errors.As(err, &p):
			case errors.Is(err, pgx.ErrNoRows):
				p = problem{404, "Объект не найден"}
			default:
				log.Printf("%s: %v", r.Pattern, err)
				p = problem{500, "Ошибка сервера"}
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(p.code)
			_ = send(w, map[string]string{"error": p.msg})
		}
	}
}
func (a *App) sameOrigin(r *http.Request) bool {
	origin, err := url.Parse(r.Header.Get("Origin"))
	if err != nil || origin.Host == "" {
		return false
	}
	if a.origin != "" {
		return origin.String() == a.origin
	}
	return origin.Host == r.Host && (origin.Scheme == "http" || origin.Scheme == "https")
}
func migrate(ctx context.Context, pool *pgxpool.Pool) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(1450083156); CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY)`); err != nil {
		return err
	}
	entries, err := fs.ReadDir(migrations, "migrations")
	if err != nil {
		return err
	}
	for _, entry := range entries {
		var done bool
		if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE name=$1)", entry.Name()).Scan(&done); err != nil {
			return err
		}
		if done {
			continue
		}
		data, err := migrations.ReadFile("migrations/" + entry.Name())
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, string(data)); err != nil {
			return fmt.Errorf("%s: %w", entry.Name(), err)
		}
		if _, err = tx.Exec(ctx, "INSERT INTO schema_migrations VALUES($1)", entry.Name()); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	if len(os.Args) == 2 && os.Args[1] == "hash-password" {
		hash, err := teacherHashFromInput(os.Stdin)
		if err != nil {
			log.Fatal(err)
		}
		fmt.Println(hash)
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "vapid" {
		generateVAPID()
		return
	}
	pool, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	defer pool.Close()
	if err = migrate(ctx, pool); err != nil {
		log.Fatal(err)
	}
	if len(os.Args) == 3 && os.Args[1] == "promote" {
		result, err := pool.Exec(ctx, "UPDATE users SET role='admin' WHERE email=$1", strings.ToLower(os.Args[2]))
		if err != nil {
			log.Fatal(err)
		}
		if result.RowsAffected() != 1 {
			log.Fatal("user not found")
		}
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "create-teacher" {
		hash, err := teacherHashFromInput(os.Stdin)
		if err != nil {
			log.Fatal(err)
		}
		if err = provisionTeacher(ctx, pool, os.Args[2], hash); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) != 1 {
		log.Fatal("команды: hash-password, create-teacher EMAIL, promote EMAIL, vapid")
	}
	email, teacherHash := os.Getenv("BOOTSTRAP_TEACHER_EMAIL"), os.Getenv("BOOTSTRAP_TEACHER_PASSWORD_HASH")
	if email != "" || teacherHash != "" {
		if err = provisionTeacher(ctx, pool, email, teacherHash); err != nil {
			log.Fatal(err)
		}
	}
	if os.Getenv("S3_ACCESS_KEY") == "" || os.Getenv("S3_SECRET_KEY") == "" {
		log.Fatal("S3 credentials are required")
	}
	store, err := minio.New(env("S3_ENDPOINT", "127.0.0.1:9000"), &minio.Options{Creds: credentials.NewStaticV4(os.Getenv("S3_ACCESS_KEY"), os.Getenv("S3_SECRET_KEY"), ""), Secure: env("S3_TLS", "false") == "true"})
	if err != nil {
		log.Fatal(err)
	}
	a := &App{db: pool, store: store, bucket: env("S3_BUCKET", "doska"), origin: strings.TrimRight(os.Getenv("APP_ORIGIN"), "/"), secure: env("COOKIE_SECURE", "false") == "true", limits: make(map[string]limit), trustedProxy: os.Getenv("TRUSTED_PROXY_HOST")}
	for {
		exists, e := store.BucketExists(ctx, a.bucket)
		if e == nil && exists {
			break
		}
		if e == nil {
			e = store.MakeBucket(ctx, a.bucket, minio.MakeBucketOptions{})
			if e == nil {
				break
			}
		}
		if ctx.Err() != nil {
			log.Fatalf("S3: %v", e)
		}
		time.Sleep(time.Second)
	}
	go a.storageMaintenance()
	mux := http.NewServeMux()
	a.routes(mux)
	dir := env("STATIC_DIR", "dist")
	file := http.FileServer(http.Dir(dir))
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			http.NotFound(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public,max-age=31536000,immutable")
		}
		if r.URL.Path == "/sw.js" || r.URL.Path == "/" {
			w.Header().Set("Cache-Control", "no-cache")
		}
		if _, err := os.Stat(dir + r.URL.Path); err != nil && !strings.Contains(r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:], ".") {
			w.Header().Set("Cache-Control", "no-cache")
			http.ServeFile(w, r, dir+"/index.html")
			return
		}
		file.ServeHTTP(w, r)
	})
	address := env("LISTEN_ADDR", ":8080")
	srv := &http.Server{Addr: address, ReadHeaderTimeout: 8 * time.Second, ReadTimeout: 120 * time.Second, IdleTimeout: 75 * time.Second, MaxHeaderBytes: 32 << 10, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
		mux.ServeHTTP(w, r)
	})}
	log.Printf("Listening on %s", address)
	log.Fatal(srv.ListenAndServe())
}
func (a *App) health(w http.ResponseWriter, r *http.Request) error {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	if err := a.db.Ping(ctx); err != nil {
		return problem{503, "PostgreSQL не отвечает"}
	}
	exists, err := a.store.BucketExists(ctx, a.bucket)
	if err != nil || !exists {
		return problem{503, "Хранилище материалов не отвечает"}
	}
	return send(w, map[string]bool{"ok": true})
}

func (a *App) routes(m *http.ServeMux) {
	routes := map[string]handler{
		"GET /api/health":         a.health,
		"POST /api/auth/register": a.register, "POST /api/auth/login": a.login, "POST /api/auth/logout": a.logout,
		"GET /api/auth/me": a.me, "PATCH /api/auth/me": a.profile, "GET /api/auth/sessions": a.sessions, "DELETE /api/auth/sessions/{id}": a.revokeSession,
		"POST /api/auth/verify/request": a.requestVerification, "POST /api/auth/verify": a.verifyEmail,
		"POST /api/auth/forgot": a.forgot, "POST /api/auth/reset": a.reset, "GET /api/admin/users": a.users, "GET /api/admin/directory": a.directory, "DELETE /api/admin/users/{id}/sessions": a.endUserSessions, "PATCH /api/admin/users/{id}": a.setRole,
		"GET /api/trash": a.trashList, "DELETE /api/{kind}/{id}": a.changeTrash, "POST /api/trash/{kind}/{id}/restore": a.changeTrash,
		"PUT /api/folders/{id}/paper": a.folderPaper, "POST /api/drafts/{id}/import": a.importDraft, "GET /api/folder-students": a.folderStudents, "POST /api/folders": a.saveFolder, "PATCH /api/folders/{id}": a.saveFolder, "GET /api/folders/{id}": a.folder, "POST /api/folders/{id}/boards": a.folderBoard,
		"POST /api/boards/{id}/template": a.saveTemplate,
		"GET /api/workspace":             a.workspace, "POST /api/courses": a.createCourse, "PATCH /api/courses/{id}": a.updateCourse,
		"GET /api/courses/{id}": a.courseDetails, "GET /api/lessons/{id}": a.lessonDetails,
		"POST /api/courses/{id}/lessons": a.createLesson, "PATCH /api/lessons/{id}": a.updateLesson, "POST /api/lessons/{id}/duplicate": a.duplicateLesson,
		"POST /api/boards": a.createPersonalBoard, "POST /api/lessons/{id}/boards": a.createBoard, "PATCH /api/boards/{id}": a.renameBoard,
		"GET /api/boards/{id}": a.board, "POST /api/boards/{id}/operations": a.operation, "GET /api/boards/{id}/history": a.history, "GET /api/boards/{id}/socket": a.socket,
		"GET /api/{scope}/{id}/links": a.links, "POST /api/{scope}/{id}/links": a.createLink, "PATCH /api/links/{id}": a.updateLink,
		"GET /api/share/{token}": a.shareInfo, "POST /api/share/{token}": a.redeem,
		"POST /api/{scope}/{id}/materials": a.createMaterial, "PATCH /api/materials/{id}": a.updateMaterial, "DELETE /api/materials/{id}": a.deleteMaterial, "GET /api/materials/{id}/file": a.file,
		"POST /api/lessons/{id}/assignments": a.createAssignment, "GET /api/assignments/{id}/submissions": a.submissions, "PUT /api/assignments/{id}/submission": a.submit,
		"GET /api/notifications": a.notifications, "POST /api/notifications/read": a.readNotifications, "GET /api/push": a.pushKey, "POST /api/push": a.subscribe,
	}
	for p, h := range routes {
		m.HandleFunc(p, a.wrap(h))
	}
}
