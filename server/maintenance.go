package main

import (
	"context"
	"errors"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/minio/minio-go/v7"
)

func (a *App) storageMaintenance() {
	ticker := time.NewTicker(45 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		for i := 0; i < 16; i++ {
			if !a.removeOneObject() {
				break
			}
		}
	}
}

func (a *App) removeOneObject() bool {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return false
	}
	defer tx.Rollback(ctx)
	var key string
	err = tx.QueryRow(ctx, `SELECT key FROM storage_deletions WHERE retry_after<=now()
 ORDER BY retry_after LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&key)
	if errors.Is(err, pgx.ErrNoRows) {
		return false
	}
	if err != nil {
		log.Printf("S3 cleanup queue: %v", err)
		return false
	}
	if err = a.store.RemoveObject(ctx, a.bucket, key, minio.RemoveObjectOptions{}); err != nil {
		log.Printf("Removing a stored material: %v", err)
		// Retry with a fresh database deadline when the S3 request timed out.
		retryCtx, stop := context.WithTimeout(context.Background(), 4*time.Second)
		defer stop()
		_ = tx.Rollback(retryCtx)
		_, _ = a.db.Exec(retryCtx, `UPDATE storage_deletions SET attempts=attempts+1,
   retry_after=now()+make_interval(secs=>least(3600,power(2,least(attempts+1,12)))*1.0)
   WHERE key=$1`, key)
		return false
	}
	if _, err = tx.Exec(ctx, "DELETE FROM storage_deletions WHERE key=$1", key); err != nil {
		return false
	}
	return tx.Commit(ctx) == nil
}
