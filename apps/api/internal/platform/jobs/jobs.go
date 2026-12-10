// Package jobs is the River adapter for queue.JobQueue (ADR-009; P09 proposal D-1 to D-6,
// approved 2026-12-10, IMP-045).
//
// Two sides, two database roles:
//   - Queue enqueues as acube_app, which holds INSERT on river.river_job and nothing else
//     (D-2). It never uses River's client to insert, because every River insert path but COPY
//     reads the row back; it writes the row itself with an ID drawn from the job sequence.
//     A duplicate unique job therefore reports Duplicate without the existing job's ID,
//     which acube_app may not read.
//   - The worker (NewWorkerClient) runs River as acube_worker, which holds River's client
//     privileges on schema river and nothing on tenant tables (D-1). Handlers are
//     queue.Handler values; River types never leave this package.
//
// Logs carry the job kind and ID only, never arguments, metadata or error text (D-6).
package jobs

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
)

const (
	// Schema holds River's tables (migration 00012).
	Schema = "river"
	// MaxAttempts is the approved retry limit (D-5).
	MaxAttempts = 5
	// JobTimeout is the approved default per job (D-5); a handler may set its own.
	JobTimeout = 60 * time.Second
	// DefaultQueue takes every application job; Maintenance takes the purges.
	DefaultQueue = "default"
	Maintenance  = "maintenance"
	// uniqueStates marks River's unfinished states, in river_job_state_in_bitmask's bit
	// order (scheduled, running, retryable, pending, discarded, completed, cancelled,
	// available from the left): a unique job blocks duplicates only while unfinished.
	uniqueStates byte = 0b1111_0001
)

func validate(j queue.Job) error {
	if err := j.Validate(); err != nil {
		return err
	}
	if j.MaxAttempts > MaxAttempts {
		return fmt.Errorf("%w: max attempts above the approved %d (D-5)", queue.ErrInvalidJob, MaxAttempts)
	}
	return nil
}

type metadata struct {
	TenantID string `json:"acube_tenant_id,omitempty"`
	Platform bool   `json:"acube_platform,omitempty"`
}

// Queue enqueues jobs as acube_app.
type Queue struct{ pool *pgxpool.Pool }

// NewQueue returns the enqueue side over an acube_app pool.
func NewQueue(pool *pgxpool.Pool) *Queue { return &Queue{pool: pool} }

var _ queue.JobQueue[pgx.Tx] = (*Queue)(nil)

// Enqueue stores a job in its own transaction.
func (q *Queue) Enqueue(ctx context.Context, j queue.Job) (queue.EnqueueResult, error) {
	if err := validate(j); err != nil {
		return queue.EnqueueResult{}, err
	}
	var res queue.EnqueueResult
	err := pgx.BeginFunc(ctx, q.pool, func(tx pgx.Tx) error {
		var err error
		res, err = q.EnqueueTx(ctx, tx, j)
		return err
	})
	return res, err
}

const insertSQL = `INSERT INTO river.river_job (id, args, kind, max_attempts, metadata, queue, scheduled_at, state, unique_key, unique_states)
VALUES ($1, $2, $3, $4, $5, $6, coalesce($7, now()),
        CASE WHEN coalesce($7, now()) <= now() THEN 'available' ELSE 'scheduled' END::river.river_job_state,
        $8, $9::bit(8))
ON CONFLICT DO NOTHING`

// EnqueueTx stores a job in the caller's transaction (ADR-009): it exists only if that
// transaction commits.
func (q *Queue) EnqueueTx(ctx context.Context, tx pgx.Tx, j queue.Job) (queue.EnqueueResult, error) {
	if err := validate(j); err != nil {
		return queue.EnqueueResult{}, err
	}
	meta, err := json.Marshal(metadata{TenantID: j.TenantID, Platform: j.Platform})
	if err != nil {
		return queue.EnqueueResult{}, err
	}
	var runAt *time.Time
	if !j.RunAt.IsZero() {
		runAt = &j.RunAt
	}
	var key []byte
	var states *string
	if j.UniqueKey != "" {
		sum := sha256.Sum256([]byte(j.Kind + "\x00" + j.UniqueKey))
		key = sum[:]
		s := fmt.Sprintf("%08b", uniqueStates)
		states = &s
	}
	var id int64
	if err := tx.QueryRow(ctx, `SELECT nextval('river.river_job_id_seq')`).Scan(&id); err != nil {
		return queue.EnqueueResult{}, txErr(err)
	}
	tag, err := tx.Exec(ctx, insertSQL, id, j.Args, j.Kind, j.MaxAttempts, meta, DefaultQueue, runAt, key, states)
	if err != nil {
		return queue.EnqueueResult{}, txErr(err)
	}
	if tag.RowsAffected() == 0 {
		return queue.EnqueueResult{Duplicate: true}, nil
	}
	return queue.EnqueueResult{ID: strconv.FormatInt(id, 10)}, nil
}

func txErr(err error) error {
	if errors.Is(err, pgx.ErrTxClosed) {
		return queue.ErrTxDone
	}
	return fmt.Errorf("jobs: enqueue failed: %w", err)
}

// rawArgs carries a job's JSON arguments to a queue.Handler unchanged.
type rawArgs struct {
	kind string
	raw  json.RawMessage
}

func (a rawArgs) Kind() string { return a.kind }

func (a *rawArgs) UnmarshalJSON(b []byte) error { a.raw = append(a.raw[:0], b...); return nil }

func (a rawArgs) MarshalJSON() ([]byte, error) {
	if a.raw == nil {
		return []byte("{}"), nil
	}
	return a.raw, nil
}

// handlerWorker runs a queue.Handler as a River worker.
type handlerWorker struct {
	river.WorkerDefaults[rawArgs]
	h queue.Handler
}

// Register adds h to River's workers under h.Kind().
func Register(workers *river.Workers, h queue.Handler) {
	river.AddWorkerArgs(workers, rawArgs{kind: h.Kind()}, river.Worker[rawArgs](&handlerWorker{h: h}))
}

func (w *handlerWorker) Work(ctx context.Context, job *river.Job[rawArgs]) error {
	d, err := deliveryFrom(job.JobRow)
	if err != nil {
		return river.JobCancel(err)
	}
	err = w.h.Handle(ctx, d)
	if err != nil && queue.IsPermanent(err) {
		return river.JobCancel(err)
	}
	return err
}

// Timeout lets a handler declare its own limit (D-5: per kind in the job catalogue).
func (w *handlerWorker) Timeout(*river.Job[rawArgs]) time.Duration {
	if t, ok := w.h.(interface{ Timeout() time.Duration }); ok {
		return t.Timeout()
	}
	return 0
}

// deliveryFrom builds the provider-neutral delivery. The scope must be exactly one of a
// company or the platform mark, as queue.Job.Validate required at enqueue.
func deliveryFrom(row *rivertype.JobRow) (queue.Delivery, error) {
	var m metadata
	if err := json.Unmarshal(row.Metadata, &m); err != nil {
		return queue.Delivery{}, errors.New("jobs: unreadable job metadata")
	}
	if (m.TenantID == "") == !m.Platform {
		return queue.Delivery{}, errors.New("jobs: a job must name exactly one scope")
	}
	var args bytes.Buffer
	if err := json.Compact(&args, row.EncodedArgs); err != nil {
		return queue.Delivery{}, errors.New("jobs: unreadable job arguments")
	}
	return queue.Delivery{ID: strconv.FormatInt(row.ID, 10), Kind: row.Kind, TenantID: m.TenantID, Platform: m.Platform,
		Args: args.Bytes(), Attempt: row.Attempt}, nil
}

// BaseConfig is the River configuration shared by the worker and its tests.
func BaseConfig(log *slog.Logger) *river.Config {
	return &river.Config{
		Schema:      Schema,
		MaxAttempts: MaxAttempts,
		JobTimeout:  JobTimeout,
		// acube_worker owns no index, and River's migrator never runs (00012).
		ReindexerIndexNames: []string{},
		ReindexerSchedule:   river.NeverSchedule(),
		Logger:              SafeLogger(log),
		ErrorHandler:        errorHandler{log: log},
	}
}

// errorHandler records failures by kind, ID and attempt. The error text and a panic's
// value are left out: either could quote arguments or personal data.
type errorHandler struct{ log *slog.Logger }

func (e errorHandler) HandleError(_ context.Context, job *rivertype.JobRow, err error) *river.ErrorHandlerResult {
	e.log.Warn("job failed", "job_id", job.ID, "kind", job.Kind, "attempt", job.Attempt, "permanent", queue.IsPermanent(err))
	return nil
}

func (e errorHandler) HandlePanic(_ context.Context, job *rivertype.JobRow, _ any, _ string) *river.ErrorHandlerResult {
	e.log.Error("job panicked", "job_id", job.ID, "kind", job.Kind, "attempt", job.Attempt)
	return nil
}

// SafeLogger drops every attribute that could carry job arguments or metadata.
func SafeLogger(log *slog.Logger) *slog.Logger { return slog.New(safeHandler{log.Handler()}) }

type safeHandler struct{ next slog.Handler }

func (h safeHandler) Enabled(ctx context.Context, l slog.Level) bool { return h.next.Enabled(ctx, l) }

func (h safeHandler) Handle(ctx context.Context, r slog.Record) error {
	out := slog.NewRecord(r.Time, r.Level, r.Message, r.PC)
	r.Attrs(func(a slog.Attr) bool {
		if keep, ok := clean(a); ok {
			out.AddAttrs(keep)
		}
		return true
	})
	return h.next.Handle(ctx, out)
}

func (h safeHandler) WithAttrs(as []slog.Attr) slog.Handler {
	kept := make([]slog.Attr, 0, len(as))
	for _, a := range as {
		if keep, ok := clean(a); ok {
			kept = append(kept, keep)
		}
	}
	return safeHandler{h.next.WithAttrs(kept)}
}

func (h safeHandler) WithGroup(name string) slog.Handler { return safeHandler{h.next.WithGroup(name)} }

func clean(a slog.Attr) (slog.Attr, bool) {
	k := strings.ToLower(a.Key)
	if strings.Contains(k, "arg") || strings.Contains(k, "metadata") || strings.Contains(k, "token") || k == "err" || k == "error" {
		return slog.Attr{}, false
	}
	if a.Value.Kind() == slog.KindGroup {
		var kept []any
		for _, g := range a.Value.Group() {
			if c, ok := clean(g); ok {
				kept = append(kept, c)
			}
		}
		return slog.Group(a.Key, kept...), true
	}
	return a, true
}
