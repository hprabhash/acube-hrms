package jobs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const (
	// RetentionInterval is how often the retention job looks for companies whose day has not run
	// (IMP-185). An operational DEFAULT: each company runs once a day in its own time zone, and an
	// hourly pass finishes a day the batch limit cut short. The periods are the companies' settings.
	RetentionInterval = time.Hour
	// retentionBatch bounds each category per company per pass (the function accepts 1 to 100000).
	retentionBatch = 10000
	// retentionTimeout is the job's own timeout: a pass walks every company.
	retentionTimeout = 5 * time.Minute
	// SweepInterval is how often the storage sweeper removes the stored objects of deleted files.
	SweepInterval = 15 * time.Minute
	// sweepBatch bounds one sweep (the queue function answers at most 1000).
	sweepBatch = 500
)

// retentionArgs is the retention job (IMP-185; F7, BR-DATA-001). It takes no company:
// app.retention_due_companies, granted to acube_worker alone, names the companies whose day has not
// run, and app.retention_run_company runs one: the Aadhaar rule at exit + 1 year, then each category a
// company turned on, audited retention.purged with counts. Nothing goes while every category is off.
type retentionArgs struct{}

func (retentionArgs) Kind() string { return "retention.run" }

func (retentionArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type retentionWorker struct {
	river.WorkerDefaults[retentionArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *retentionWorker) Timeout(*river.Job[retentionArgs]) time.Duration { return retentionTimeout }

func (w *retentionWorker) Work(ctx context.Context, _ *river.Job[retentionArgs]) error {
	r, err := Retention(ctx, w.pool, time.Now())
	w.log.Info("retention", "companies", r.Companies, "rows", r.Rows, "failed", r.Failed)
	return err
}

// RetentionResult is one pass: how many companies ran, how many rows they removed in all, and how
// many companies failed (each runs in its own transaction, so one failing stops no other).
type RetentionResult struct {
	Companies, Rows, Failed int
}

// Retention runs every due company's retention at now, as acube_worker. A company whose day is
// complete is not due; a company cut short by the batch limit runs again on the next pass that day.
func Retention(ctx context.Context, pool *pgxpool.Pool, now time.Time) (RetentionResult, error) {
	var res RetentionResult
	rows, err := pool.Query(ctx, `SELECT c::text FROM app.retention_due_companies($1) c`, now)
	if err != nil {
		return res, fmt.Errorf("jobs: retention companies failed: %w", err)
	}
	var due []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return res, fmt.Errorf("jobs: retention companies failed: %w", err)
		}
		due = append(due, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return res, fmt.Errorf("jobs: retention companies failed: %w", err)
	}
	var errs []error
	for _, id := range due {
		if err := ctx.Err(); err != nil {
			errs = append(errs, err)
			break
		}
		var counts []byte
		if err := pool.QueryRow(ctx, `SELECT app.retention_run_company($1::uuid, $2, $3)`, id, now, retentionBatch).Scan(&counts); err != nil {
			res.Failed++
			errs = append(errs, fmt.Errorf("jobs: retention of a company failed: %w", err))
			continue
		}
		if counts == nil {
			continue
		}
		var m map[string]int
		if err := json.Unmarshal(counts, &m); err != nil {
			res.Failed++
			errs = append(errs, fmt.Errorf("jobs: retention counts unreadable: %w", err))
			continue
		}
		res.Companies++
		for _, n := range m {
			res.Rows += n
		}
	}
	return res, errors.Join(errs...)
}

// sweepArgs is the storage sweeper (IMP-185; KL-147): it removes the stored object of each file row
// the Aadhaar rules, the retention job or an erasure deleted, then its queue row. It runs only when
// the worker has storage settings.
type sweepArgs struct{}

func (sweepArgs) Kind() string { return "retention.sweep" }

func (sweepArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type sweepWorker struct {
	river.WorkerDefaults[sweepArgs]
	pool  *pgxpool.Pool
	store storage.Storage
	log   *slog.Logger
}

func (w *sweepWorker) Work(ctx context.Context, _ *river.Job[sweepArgs]) error {
	removed, failed, err := SweepObjects(ctx, w.pool, w.store, sweepBatch)
	w.log.Info("object sweep", "removed", removed, "failed", failed)
	return err
}

// SweepObjects removes up to limit queued objects from the store, as acube_worker: the file's
// object and its quarantine copy, then the queue row. A key that is malformed or names another
// company than its row is never deleted; it and any store failure count an attempt, and after 10
// attempts the row waits for an operator (app.file_object_purges_due).
func SweepObjects(ctx context.Context, pool *pgxpool.Pool, store storage.Storage, limit int) (removed, failed int, err error) {
	if store == nil {
		return 0, 0, errors.New("jobs: the sweeper has no store")
	}
	rows, err := pool.Query(ctx, `SELECT tenant_id::text, object_key FROM app.file_object_purges_due($1)`, limit)
	if err != nil {
		return 0, 0, fmt.Errorf("jobs: object sweep failed: %w", err)
	}
	type item struct{ tenant, key string }
	var due []item
	for rows.Next() {
		var it item
		if err := rows.Scan(&it.tenant, &it.key); err != nil {
			rows.Close()
			return 0, 0, fmt.Errorf("jobs: object sweep failed: %w", err)
		}
		due = append(due, it)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, 0, fmt.Errorf("jobs: object sweep failed: %w", err)
	}
	var errs []error
	for _, it := range due {
		if err := ctx.Err(); err != nil {
			errs = append(errs, err)
			break
		}
		if deleteObject(ctx, store, it.tenant, it.key) {
			if _, err := pool.Exec(ctx, `SELECT app.file_object_purge_done($1::uuid, $2)`, it.tenant, it.key); err != nil {
				errs = append(errs, fmt.Errorf("jobs: object sweep failed: %w", err))
				continue
			}
			removed++
			continue
		}
		if err := ctx.Err(); err != nil {
			// Shutting down: the store call failed for that, not the object; no attempt is counted.
			errs = append(errs, err)
			break
		}
		failed++
		if _, err := pool.Exec(ctx, `SELECT app.file_object_purge_failed($1::uuid, $2)`, it.tenant, it.key); err != nil {
			errs = append(errs, fmt.Errorf("jobs: object sweep failed: %w", err))
		}
	}
	return removed, failed, errors.Join(errs...)
}

// deleteObject deletes a file's object and its quarantine copy. The key must be a file key of the
// row's own company; Delete is idempotent, so an object already gone counts as removed.
func deleteObject(ctx context.Context, store storage.Storage, tenant, raw string) bool {
	k, err := storage.ParseKey(raw)
	if err != nil || k.TenantID() != tenant || strings.HasPrefix(raw, "quarantine/") {
		return false
	}
	parts := strings.Split(raw, "/") // tenants/{company}/{purpose}/{file}
	if len(parts) != 4 {
		return false
	}
	final, err := storage.FileKey(tenant, parts[2], parts[3])
	if err != nil || final.String() != raw {
		return false
	}
	quarantine, err := storage.QuarantineKey(tenant, parts[2], parts[3])
	if err != nil {
		return false
	}
	for _, key := range []storage.Key{final, quarantine} {
		if err := store.Delete(ctx, key); err != nil && !errors.Is(err, storage.ErrNotFound) {
			return false
		}
	}
	return true
}
