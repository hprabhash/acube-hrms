//go:build integration

package jobs

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"
	"github.com/riverqueue/river/rivershared/riversharedtest"
	"github.com/riverqueue/river/rivertest"
	"github.com/riverqueue/river/rivertype"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue/queuetest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// The provider contract, run against migration 00012 with acube_app enqueueing and River's
// own executor, completer and retry policy working each job as acube_worker (rivertest).
func TestRiverPassesTheQueueContract(t *testing.T) {
	queuetest.Run(t, func(t *testing.T) (queue.JobQueue[pgx.Tx], queuetest.Runner, queuetest.Transactions[pgx.Tx]) {
		d := testdb.New(t)
		app := d.Pool(t, testdb.App)
		return NewQueue(app), &runner{t: t, pool: d.Pool(t, testdb.Worker), handlers: map[string]queue.Handler{}}, appTxs{app}
	})
}

type appTxs struct{ pool *pgxpool.Pool }

func (a appTxs) Begin(t *testing.T) pgx.Tx {
	tx, err := a.pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	// A failing test must not leave the connection checked out (the pool would never close).
	t.Cleanup(func() { _ = tx.Rollback(context.Background()) })
	return tx
}
func (appTxs) Commit(t *testing.T, tx pgx.Tx) {
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
}
func (appTxs) Rollback(t *testing.T, tx pgx.Tx) {
	if err := tx.Rollback(context.Background()); err != nil && !errors.Is(err, pgx.ErrTxClosed) {
		t.Fatal(err)
	}
}

// runner works due jobs deterministically: virtual time through River's time stub, each job
// worked once by rivertest.Worker in its own acube_worker transaction.
type runner struct {
	t        *testing.T
	pool     *pgxpool.Pool
	handlers map[string]queue.Handler
}

func (r *runner) Register(h queue.Handler) { r.handlers[h.Kind()] = h }

type unknownKind struct{ kind string }

func (u unknownKind) Kind() string { return u.kind }
func (u unknownKind) Handle(context.Context, queue.Delivery) error {
	return &river.UnknownJobKindError{Kind: u.kind}
}

func (r *runner) RunDue(ctx context.Context, now time.Time) error {
	rows, err := r.pool.Query(ctx, `SELECT id FROM river.river_job WHERE state IN ('available', 'scheduled', 'retryable')
		AND scheduled_at <= $1 ORDER BY scheduled_at, id`, now)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return err
	}
	stub := &riversharedtest.TimeStub{}
	stub.StubNow(now)
	cfg := BaseConfig(slog.New(slog.DiscardHandler))
	cfg.Test.Time = stub
	driver := riverpgxv5.New(r.pool)
	for _, id := range ids {
		err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
			job, err := driver.UnwrapExecutor(tx).JobGetByID(ctx, &riverdriver.JobGetByIDParams{ID: id, Schema: Schema})
			if err != nil {
				return err
			}
			h, ok := r.handlers[job.Kind]
			if !ok {
				h = unknownKind{job.Kind}
			}
			w := rivertest.NewWorker(r.t, driver, cfg, river.Worker[rawArgs](&handlerWorker{h: h}))
			// A result means River processed the job, whatever the outcome (a handler error is a
			// job failure for River's retry policy, not a runner failure).
			if res, err := w.WorkJob(ctx, r.t, tx, job); res == nil && err != nil {
				return err
			}
			return nil
		})
		if err != nil {
			return err
		}
	}
	return nil
}

func (r *runner) Dead() []queue.Delivery {
	rows, err := r.pool.Query(context.Background(), `SELECT id, kind, attempt, args, metadata FROM river.river_job
		WHERE state IN ('discarded', 'cancelled') ORDER BY id`)
	if err != nil {
		r.t.Fatal(err)
	}
	defer rows.Close()
	var out []queue.Delivery
	for rows.Next() {
		var row rivertype.JobRow
		if err := rows.Scan(&row.ID, &row.Kind, &row.Attempt, &row.EncodedArgs, &row.Metadata); err != nil {
			r.t.Fatal(err)
		}
		d, err := deliveryFrom(&row)
		if err != nil {
			r.t.Fatal(err)
		}
		out = append(out, d)
	}
	return out
}

// 00012 writes River's tables by hand; they must equal what River's own migrator creates.
func TestTheRiverSchemaMatchesRiversOwnMigrations(t *testing.T) {
	d := testdb.New(t)
	ctx := context.Background()
	owner := d.Owner(t)
	if _, err := owner.Exec(ctx, `CREATE SCHEMA river_reference`); err != nil {
		t.Fatal(err)
	}
	m, err := rivermigrate.New(riverpgxv5.New(owner), &rivermigrate.Config{Schema: "river_reference", Logger: slog.New(slog.DiscardHandler)})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.Migrate(ctx, rivermigrate.DirectionUp, nil); err != nil {
		t.Fatal(err)
	}
	describe := func(schema string) string {
		var s string
		err := owner.QueryRow(ctx, `SELECT string_agg(x, E'\n' ORDER BY x) FROM (
  SELECT 'column ' || c.relname || '.' || a.attnum || ' ' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
         || ' ' || a.attnotnull || ' ' || coalesce(pg_get_expr(ad.adbin, ad.adrelid), '-') AS x
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
   WHERE n.nspname = $1 AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
  UNION ALL SELECT 'table ' || c.relname || ' ' || c.relpersistence::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = $1 AND c.relkind = 'r'
  -- River's migration 005 renames the old river_migration, so its constraint and index names
  -- gain a '1'; and ALTER TYPE ADD VALUE leaves a fractional sort key. Both are normalised.
  UNION ALL SELECT 'constraint ' || t.relname || ' ' || CASE WHEN t.relname = 'river_migration' THEN regexp_replace(o.conname, '1$', '') ELSE o.conname END
         || ' ' || pg_get_constraintdef(o.oid)
    FROM pg_constraint o JOIN pg_class t ON t.oid = o.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace WHERE n.nspname = $1
  UNION ALL SELECT 'index ' || regexp_replace(replace(i.indexdef, $1 || '.', ''), 'river_migration_pkey1', 'river_migration_pkey')
    FROM pg_indexes i WHERE i.schemaname = $1
  UNION ALL SELECT 'enum ' || row_number() OVER (PARTITION BY e.enumtypid ORDER BY e.enumsortorder) || ' ' || e.enumlabel FROM pg_enum e JOIN pg_type ty ON ty.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = ty.typnamespace WHERE n.nspname = $1
  UNION ALL SELECT 'function ' || p.proname || ' ' || pg_get_function_arguments(p.oid) || ' ' || regexp_replace(p.prosrc, '\s+', ' ', 'g')
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = $1
  UNION ALL SELECT 'trigger ' || tg.tgname FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND NOT tg.tgisinternal
  UNION ALL SELECT 'migration ' || line || ' ' || version FROM `+pgx.Identifier{schema, "river_migration"}.Sanitize()+`
) s`, schema).Scan(&s)
		if err != nil {
			t.Fatal(err)
		}
		return strings.ReplaceAll(strings.ReplaceAll(s, schema+".", ""), "'"+schema+"'", "")
	}
	ours, theirs := describe("river"), describe("river_reference")
	if ours != theirs {
		only := func(a, b string) []string {
			in := map[string]bool{}
			for _, l := range strings.Split(b, "\n") {
				in[l] = true
			}
			var out []string
			for _, l := range strings.Split(a, "\n") {
				if !in[l] {
					out = append(out, l)
				}
			}
			return out
		}
		t.Fatalf("schema river differs from River's migrations.\nonly in river:\n  %s\nonly in River v0.51.2:\n  %s",
			strings.Join(only(ours, theirs), "\n  "), strings.Join(only(theirs, ours), "\n  "))
	}
	// River's migrator, run as acube_worker, finds nothing to do and could not do it anyway.
	mw, err := rivermigrate.New(riverpgxv5.New(d.Pool(t, testdb.Worker)), &rivermigrate.Config{Schema: Schema, Logger: slog.New(slog.DiscardHandler)})
	if err != nil {
		t.Fatal(err)
	}
	if v, err := mw.Validate(ctx, nil); err != nil || !v.OK {
		t.Fatalf("Validate = %+v, %v", v, err)
	}
}

// A real worker: the River client as acube_worker picks up a job acube_app enqueued, retries
// a failure, runs the maintenance purge on start, and never logs arguments or error text.
func TestTheWorkerRunsJobsAndKeepsSecretsOutOfItsLog(t *testing.T) {
	d := testdb.New(t)
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	if _, err := d.Owner(t).Exec(ctx, `INSERT INTO app.rate_limit_counters VALUES (decode(repeat('c3', 32), 'hex'), 1, now() - interval '1 minute')`); err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	var logBuf bytes.Buffer
	log := slog.New(slog.NewJSONHandler(lockedWriter{&mu, &logBuf}, &slog.HandlerOptions{Level: slog.LevelDebug}))
	done := make(chan queue.Delivery, 2)
	h := &flaky{done: done}
	worker := d.Pool(t, testdb.Worker)
	client, err := NewWorkerClient(worker, log, h)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := NewQueue(d.Pool(t, testdb.App)).Enqueue(ctx, queue.Job{Kind: "test.flaky", TenantID: "0193a1b2-0000-7000-8000-000000000001",
		Args: []byte(`{"token":"s3cret-token"}`), MaxAttempts: 5}); err != nil {
		t.Fatal(err)
	}
	if err := client.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = client.Stop(context.Background()) }()
	var firstAt time.Time
	select {
	case first := <-done:
		firstAt = time.Now()
		if first.Attempt != 1 {
			t.Fatalf("first delivery attempt %d", first.Attempt)
		}
	case <-ctx.Done():
		t.Fatal("the worker never ran the job")
	}
	// The failed attempt is retried later, not at once: River's backoff (D-5).
	select {
	case second := <-done:
		if second.Attempt != 2 || second.TenantID != "0193a1b2-0000-7000-8000-000000000001" {
			t.Fatalf("second delivery %+v", second)
		}
		if gap := time.Since(firstAt); gap < 500*time.Millisecond {
			t.Fatalf("retried after %s: a failed job must wait for its backoff", gap)
		}
	case <-ctx.Done():
		t.Fatal("the job was not retried")
	}
	waitFor(t, ctx, func() bool {
		var state string
		_ = worker.QueryRow(ctx, `SELECT state FROM river.river_job WHERE kind = 'test.flaky'`).Scan(&state)
		return state == "completed"
	})
	waitFor(t, ctx, func() bool {
		var n int
		_ = d.Owner(t).QueryRow(ctx, `SELECT count(*) FROM app.rate_limit_counters`).Scan(&n)
		return n == 0
	})
	st, err := ReadStats(ctx, worker)
	if err != nil {
		t.Fatal(err)
	}
	LogStats(log, st)
	_ = client.Stop(context.Background())
	mu.Lock()
	out := logBuf.String()
	mu.Unlock()
	if strings.Contains(out, "s3cret") {
		t.Fatalf("a secret reached the worker log:\n%s", out)
	}
	for _, want := range []string{`"msg":"job failed"`, `"kind":"test.flaky"`, `"msg":"maintenance purge"`, `"rate_limit_windows":1`, `"second_admin_companies":`, `"expired_exports":`, `"msg":"queue stats"`} {
		if !strings.Contains(out, want) {
			t.Errorf("log lacks %s:\n%s", want, out)
		}
	}
}

type flaky struct {
	mu    sync.Mutex
	calls int
	done  chan queue.Delivery
}

func (*flaky) Kind() string { return "test.flaky" }
func (f *flaky) Handle(_ context.Context, d queue.Delivery) error {
	f.mu.Lock()
	f.calls++
	n := f.calls
	f.mu.Unlock()
	f.done <- d
	if n == 1 {
		return errors.New("failed while holding s3cret-token for user@example.com")
	}
	return nil
}

type lockedWriter struct {
	mu *sync.Mutex
	b  *bytes.Buffer
}

func (w lockedWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.b.Write(p)
}

func waitFor(t *testing.T, ctx context.Context, ok func() bool) {
	t.Helper()
	for !ok() {
		select {
		case <-ctx.Done():
			t.Fatal("timed out")
		case <-time.After(100 * time.Millisecond):
		}
	}
}
