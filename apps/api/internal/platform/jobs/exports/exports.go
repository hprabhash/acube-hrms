// Package exports runs background exports (Z-09a; owner decision D-08; KL-27, KL-90): the API
// starts one in the caller's bound transaction (Start), and the worker's Handler makes the file.
//
// The rules live in the database (migration 00112): each export needs its own export permission,
// never a view permission; at most export_max_rows rows; one running export a company;
// export_daily_starts starts a person a day; the file is private to the starter and deleted
// export_file_seconds after it is made. The job binds to its company and person through a job
// token tied to its own River job (app.bind_job, KL-40), never through its arguments.
//
// Logs carry the export and file IDs only, never parameters or contents.
package exports

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"hash"
	"io"
	"log/slog"
	"os"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// Kind is the River job kind of every export (app.job_kinds export_run); the export's own kind
// (audit_export) is the token's purpose.
const Kind = "export_run"

// Purpose is the file purpose of every export file (files.ServerFiles).
const Purpose = "export"

// Outcomes of Start besides OK.
const (
	OK      = "ok"
	Running = "export_running"
	Limit   = "export_limit"
)

// Args are the job's arguments: the token, the export and its kind. The database trusts none of
// them alone: the token must be the one its own running job carries, and the export must belong
// to the token's company and person.
type Args struct {
	JobToken string `json:"job_token"`
	ExportID string `json:"export_id"`
	Purpose  string `json:"purpose"`
}

// Start records an export of kind with params in the caller's bound transaction and queues its job
// there, so both exist only if the transaction commits. It returns the outcome and, for OK, the
// export's ID.
func Start(ctx context.Context, tx db.Tx, tenantID, kind string, params map[string]any) (string, string, error) {
	ptx, ok := tx.(pgx.Tx)
	if !ok {
		return "", "", errors.New("exports: not a database transaction")
	}
	p, err := json.Marshal(params)
	if err != nil {
		return "", "", err
	}
	var outcome string
	var id, token *string
	if err := tx.QueryRow(ctx, `SELECT outcome, export_id::text, job_token FROM app.start_export($1, $2::jsonb)`, kind, string(p)).
		Scan(&outcome, &id, &token); err != nil {
		return "", "", err
	}
	if outcome != OK {
		return outcome, "", nil
	}
	if id == nil || token == nil {
		return "", "", errors.New("exports: a started export has no ID or token")
	}
	args, err := json.Marshal(Args{JobToken: *token, ExportID: *id, Purpose: kind})
	if err != nil {
		return "", "", err
	}
	if _, err := (&jobs.Queue{}).EnqueueTx(ctx, ptx, queue.Job{Kind: Kind, TenantID: tenantID, Args: args, MaxAttempts: jobs.MaxAttempts}); err != nil {
		return "", "", fmt.Errorf("exports: enqueue: %w", err)
	}
	return OK, *id, nil
}

// Handler is the worker side, over an acube_worker pool and the file storage.
type Handler struct {
	Pool  *pgxpool.Pool
	Store storage.Storage
	Log   *slog.Logger
	// MaxAttempts is the job's attempt limit; on the last attempt a failure is recorded.
	MaxAttempts int
}

// NewHandler returns the export handler.
func NewHandler(pool *pgxpool.Pool, store storage.Storage, log *slog.Logger) *Handler {
	return &Handler{Pool: pool, Store: store, Log: log, MaxAttempts: jobs.MaxAttempts}
}

// Kind implements queue.Handler.
func (h *Handler) Kind() string { return Kind }

// Timeout is one export's limit: 100,000 rows take far less.
func (h *Handler) Timeout() time.Duration { return 10 * time.Minute }

var errNotBound = errors.New("exports: the job token did not bind")

// Handle implements queue.Handler.
func (h *Handler) Handle(ctx context.Context, d queue.Delivery) error {
	var a Args
	if err := json.Unmarshal(d.Args, &a); err != nil || a.JobToken == "" || a.ExportID == "" || a.Purpose == "" || d.TenantID == "" {
		return queue.Permanent(errors.New("exports: unreadable job arguments"))
	}
	jobID, err := strconv.ParseInt(d.ID, 10, 64)
	if err != nil {
		return queue.Permanent(errors.New("exports: unreadable job ID"))
	}
	err = h.run(ctx, d.TenantID, jobID, a)
	switch {
	case err == nil:
		return nil
	case errors.Is(err, errNotBound):
		// Spent, expired or not this job's: the export is closed by the maintenance purge.
		return queue.Permanent(err)
	}
	if d.Attempt >= h.MaxAttempts {
		if ferr := h.fail(ctx, d.TenantID, jobID, a, "failed"); ferr != nil {
			h.Log.Warn("export failure not recorded", "export_id", a.ExportID)
		}
	}
	return err
}

// bind begins the job's transaction with its token as the first statement.
func (h *Handler) bind(ctx context.Context, tenantID string, jobID int64, a Args) (pgx.Tx, error) {
	tx, err := h.Pool.BeginTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadWrite})
	if err != nil {
		return nil, err
	}
	var t, u string
	if err := tx.QueryRow(ctx, `SELECT tenant_id::text, user_id::text FROM app.bind_job($1, $2, $3, $4::uuid, $5)`,
		a.JobToken, Kind, a.Purpose, tenantID, jobID).Scan(&t, &u); err != nil {
		_ = tx.Rollback(context.WithoutCancel(ctx))
		if db.SQLState(err) == db.StateNotPermitted {
			return nil, errNotBound
		}
		return nil, err
	}
	return tx, nil
}

func (h *Handler) fail(ctx context.Context, tenantID string, jobID int64, a Args, code string) error {
	tx, err := h.bind(ctx, tenantID, jobID, a)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.WithoutCancel(ctx))
	if _, err := tx.Exec(ctx, `SELECT app.export_job_fail($1, $2)`, a.ExportID, code); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (h *Handler) run(ctx context.Context, tenantID string, jobID int64, a Args) error {
	tx, err := h.bind(ctx, tenantID, jobID, a)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.WithoutCancel(ctx))
	var kind string
	var max int
	if err := tx.QueryRow(ctx, `SELECT kind, max_rows FROM app.export_job_begin($1)`, a.ExportID).Scan(&kind, &max); err != nil {
		return err
	}
	f, err := os.CreateTemp("", "acube-export-*.csv")
	if err != nil {
		return err
	}
	defer func() { f.Close(); os.Remove(f.Name()) }()
	out := newCounted(f)
	var n int
	switch kind {
	case "audit_export":
		n, err = writeAudit(ctx, tx, a.ExportID, max, out)
	default:
		return queue.Permanent(fmt.Errorf("exports: unknown kind"))
	}
	if errors.Is(err, errTooMany) {
		if _, err := tx.Exec(ctx, `SELECT app.export_job_fail($1, 'too_many_rows')`, a.ExportID); err != nil {
			return err
		}
		h.Log.Info("export refused: too many rows", "export_id", a.ExportID)
		return tx.Commit(ctx)
	} else if err != nil {
		return err
	}
	if err := out.Flush(); err != nil {
		return err
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	var fileID string
	if err := tx.QueryRow(ctx, `SELECT uuidv7()::text`).Scan(&fileID); err != nil {
		return err
	}
	key, err := storage.FileKey(tenantID, Purpose, fileID)
	if err != nil {
		return err
	}
	var sum [32]byte
	copy(sum[:], out.h.Sum(nil))
	if err := h.Store.Put(ctx, key, "text/csv", out.n, sum, f); err != nil {
		return fmt.Errorf("exports: store: %w", err)
	}
	name := "audit-log-" + time.Now().UTC().Format("2006-01-02") + ".csv"
	if _, err := tx.Exec(ctx, `SELECT app.export_job_finish($1, $2, $3, $4, $5, $6)`, a.ExportID, fileID, name, out.n, sum[:], n); err != nil {
		_ = h.Store.Delete(context.WithoutCancel(ctx), key)
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		_ = h.Store.Delete(context.WithoutCancel(ctx), key)
		return err
	}
	h.Log.Info("export made", "export_id", a.ExportID, "file_id", fileID, "rows", n)
	return nil
}

// counted writes through a buffer while counting the bytes and hashing them.
type counted struct {
	*bufio.Writer
	h hash.Hash
	n int64
}

type sink struct {
	w io.Writer
	c *counted
}

func (s sink) Write(p []byte) (int, error) {
	n, err := s.w.Write(p)
	s.c.h.Write(p[:n])
	s.c.n += int64(n)
	return n, err
}

func newCounted(w io.Writer) *counted {
	c := &counted{h: sha256.New()}
	c.Writer = bufio.NewWriter(sink{w: w, c: c})
	return c
}
