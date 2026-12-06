package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
)

func generateVAPID() {
	private, public, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		panic(err)
	}
	fmt.Printf("VAPID_PUBLIC_KEY=%s\nVAPID_PRIVATE_KEY=%s\n", public, private)
}
func (a *App) notifications(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	return a.jsonQuery(w, r, `SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM (SELECT id,title,body,read_at,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100) t`, u.ID)
}
func (a *App) readNotifications(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	if _, err = a.db.Exec(r.Context(), "UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL", u.ID); err != nil {
		return err
	}
	return send(w, true)
}
func (a *App) pushKey(w http.ResponseWriter, r *http.Request) error {
	if _, err := a.require(r); err != nil {
		return err
	}
	return send(w, map[string]string{"key": os.Getenv("VAPID_PUBLIC_KEY")})
}
func validPushEndpoint(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" || len(raw) > 2048 {
		return false
	}
	h := u.Hostname()
	return h == "fcm.googleapis.com" || h == "updates.push.services.mozilla.com" || h == "web.push.apple.com" || strings.HasSuffix(h, ".notify.windows.com")
}
func (a *App) subscribe(w http.ResponseWriter, r *http.Request) error {
	u, err := a.require(r)
	if err != nil {
		return err
	}
	if os.Getenv("VAPID_PUBLIC_KEY") == "" {
		return problem{503, "Push-уведомления не настроены"}
	}
	var sub webpush.Subscription
	if err = decode(w, r, &sub); err != nil {
		return err
	}
	if !validPushEndpoint(sub.Endpoint) || len(sub.Keys.Auth) > 128 || len(sub.Keys.Auth) < 10 || len(sub.Keys.P256dh) > 256 || len(sub.Keys.P256dh) < 40 {
		return bad("Некорректная подписка")
	}
	_, err = a.db.Exec(r.Context(), `INSERT INTO push_subscriptions(endpoint,user_id,data) VALUES($1,$2,$3) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,data=excluded.data`, sub.Endpoint, u.ID, sub)
	if err != nil {
		return err
	}
	return send(w, true)
}
func (a *App) notifyPush(users []string, path string) {
	if os.Getenv("VAPID_PUBLIC_KEY") == "" || os.Getenv("VAPID_PRIVATE_KEY") == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	rows, err := a.db.Query(ctx, "SELECT endpoint,data FROM push_subscriptions WHERE user_id=ANY($1::text[]::uuid[])", users)
	if err != nil {
		return
	}
	type entry struct {
		key string
		sub webpush.Subscription
	}
	var all []entry
	for rows.Next() {
		var e entry
		if rows.Scan(&e.key, &e.sub) == nil {
			all = append(all, e)
		}
	}
	rows.Close()
	payload, _ := json.Marshal(map[string]string{"title": "Доска", "body": "Новое домашнее задание", "path": path})
	client := &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	for _, e := range all {
		if !validPushEndpoint(e.key) {
			continue
		}
		res, err := webpush.SendNotificationWithContext(ctx, payload, &e.sub, &webpush.Options{HTTPClient: client, Subscriber: os.Getenv("VAPID_SUBJECT"), VAPIDPublicKey: os.Getenv("VAPID_PUBLIC_KEY"), VAPIDPrivateKey: os.Getenv("VAPID_PRIVATE_KEY"), TTL: 300})
		if err == nil {
			res.Body.Close()
			if res.StatusCode == 404 || res.StatusCode == 410 {
				_, _ = a.db.Exec(ctx, "DELETE FROM push_subscriptions WHERE endpoint=$1", e.key)
			}
		}
	}
}
