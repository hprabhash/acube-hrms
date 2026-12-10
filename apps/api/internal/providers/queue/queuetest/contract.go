// Package queuetest is the contract every queue adapter must pass.
// The fake runs it in CI; the River adapter (Prompt 09) runs it against the
// local PostgreSQL test database.
package queuetest

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
)

// Runner drives a worker deterministically in tests.
type Runner interface {
	Register(h queue.Handler)
	// RunDue works every job due at or before now, once each, and returns when done.
	RunDue(ctx context.Context, now time.Time) error
	// Dead lists jobs that will not run again.
	Dead() []queue.Delivery
}

// Transactions plays the caller's database transaction. An adapter's harness
// must begin real transactions on the same store the adapter writes to (for
// River, a pgx.Tx on the test database), never a stand-in the adapter can
// ignore: the commit and rollback tests below prove ADR-009's transactional
// enqueue only if the transaction is the one that controls visibility.
type Transactions[Tx any] interface {
	Begin(t *testing.T) Tx
	Commit(t *testing.T, tx Tx)
	Rollback(t *testing.T, tx Tx)
}

// Factory builds a fresh, empty queue, its runner and its transactions.
type Factory[Tx any] func(t *testing.T) (queue.JobQueue[Tx], Runner, Transactions[Tx])

const tenant = "0193a1b2-0000-7000-8000-000000000001"

type handler struct {
	kind string
	mu   sync.Mutex
	got  []queue.Delivery
	fn   func(d queue.Delivery) error
}

func (h *handler) Kind() string { return h.kind }
func (h *handler) Handle(_ context.Context, d queue.Delivery) error {
	h.mu.Lock()
	h.got = append(h.got, d)
	h.mu.Unlock()
	if h.fn == nil {
		return nil
	}
	return h.fn(d)
}

// Run runs the contract.
func Run[Tx any](t *testing.T, newQueue Factory[Tx]) {
	ctx := context.Background()
	t0 := time.Date(2026, 12, 10, 6, 0, 0, 0, time.UTC)
	job := func() queue.Job {
		return queue.Job{Kind: "contract.echo", TenantID: tenant, Args: []byte(`{"n":1}`), RunAt: t0, MaxAttempts: 3}
	}

	t.Run("invalid jobs are refused", func(t *testing.T) {
		q, _, _ := newQueue(t)
		for name, mutate := range map[string]func(*queue.Job){
			"no kind":              func(j *queue.Job) { j.Kind = "" },
			"kind with space":      func(j *queue.Job) { j.Kind = "contract echo" },
			"bad tenant":           func(j *queue.Job) { j.TenantID = "tenant-1" },
			"no company":           func(j *queue.Job) { j.TenantID = "" },
			"company and platform": func(j *queue.Job) { j.Platform = true },
			"args not JSON":        func(j *queue.Job) { j.Args = []byte("{") },
			"args not object":      func(j *queue.Job) { j.Args = []byte(`[1]`) },
			"no attempts":          func(j *queue.Job) { j.MaxAttempts = 0 },
		} {
			j := job()
			mutate(&j)
			if _, err := q.Enqueue(ctx, j); !errors.Is(err, queue.ErrInvalidJob) {
				t.Errorf("%s: Enqueue = %v, want ErrInvalidJob", name, err)
			}
		}
	})

	t.Run("a company job is delivered with its company and not as a platform job", func(t *testing.T) {
		q, r, _ := newQueue(t)
		h := &handler{kind: "contract.echo"}
		r.Register(h)
		if _, err := q.Enqueue(ctx, job()); err != nil {
			t.Fatal(err)
		}
		_ = r.RunDue(ctx, t0)
		if len(h.got) != 1 || h.got[0].TenantID != tenant || h.got[0].Platform {
			t.Fatalf("deliveries = %+v", h.got)
		}
	})

	t.Run("a job runs once, with its company and arguments intact", func(t *testing.T) {
		q, r, _ := newQueue(t)
		h := &handler{kind: "contract.echo"}
		r.Register(h)
		res, err := q.Enqueue(ctx, job())
		if err != nil || res.ID == "" || res.Duplicate {
			t.Fatalf("Enqueue = %+v, %v", res, err)
		}
		if err := r.RunDue(ctx, t0); err != nil {
			t.Fatal(err)
		}
		if err := r.RunDue(ctx, t0.Add(time.Hour)); err != nil {
			t.Fatal(err)
		}
		if len(h.got) != 1 || h.got[0].TenantID != tenant || string(h.got[0].Args) != `{"n":1}` || h.got[0].Attempt != 1 || h.got[0].ID != res.ID {
			t.Fatalf("deliveries = %+v", h.got)
		}
	})

	t.Run("a job enqueued in a transaction runs only after the commit", func(t *testing.T) {
		q, r, txs := newQueue(t)
		h := &handler{kind: "contract.echo"}
		r.Register(h)
		tx := txs.Begin(t)
		if _, err := q.EnqueueTx(ctx, tx, job()); err != nil {
			t.Fatal(err)
		}
		_ = r.RunDue(ctx, t0)
		if len(h.got) != 0 {
			t.Fatal("a job ran before its transaction committed")
		}
		txs.Commit(t, tx)
		_ = r.RunDue(ctx, t0)
		if len(h.got) != 1 {
			t.Fatalf("%d runs after the commit, want 1", len(h.got))
		}
	})

	t.Run("a job enqueued in a rolled-back transaction never runs", func(t *testing.T) {
		q, r, txs := newQueue(t)
		h := &handler{kind: "contract.echo"}
		r.Register(h)
		tx := txs.Begin(t)
		if _, err := q.EnqueueTx(ctx, tx, job()); err != nil {
			t.Fatal(err)
		}
		txs.Rollback(t, tx)
		now := t0
		for i := 0; i < 3; i++ {
			_ = r.RunDue(ctx, now)
			now = now.Add(24 * time.Hour)
		}
		if len(h.got) != 0 || len(r.Dead()) != 0 {
			t.Fatalf("%d runs, %d dead after a rollback", len(h.got), len(r.Dead()))
		}
	})

	t.Run("an enqueue into a finished transaction is refused", func(t *testing.T) {
		q, r, txs := newQueue(t)
		h := &handler{kind: "contract.echo"}
		r.Register(h)
		committed := txs.Begin(t)
		txs.Commit(t, committed)
		if _, err := q.EnqueueTx(ctx, committed, job()); !errors.Is(err, queue.ErrTxDone) {
			t.Fatalf("EnqueueTx after commit = %v, want ErrTxDone", err)
		}
		rolledBack := txs.Begin(t)
		txs.Rollback(t, rolledBack)
		if _, err := q.EnqueueTx(ctx, rolledBack, job()); !errors.Is(err, queue.ErrTxDone) {
			t.Fatalf("EnqueueTx after rollback = %v, want ErrTxDone", err)
		}
		_ = r.RunDue(ctx, t0)
		if len(h.got) != 0 {
			t.Fatalf("%d runs from a finished transaction, want 0", len(h.got))
		}
	})

	t.Run("an invalid job is refused inside a transaction too", func(t *testing.T) {
		q, _, txs := newQueue(t)
		tx := txs.Begin(t)
		defer txs.Rollback(t, tx)
		j := job()
		j.TenantID = "tenant-1"
		if _, err := q.EnqueueTx(ctx, tx, j); !errors.Is(err, queue.ErrInvalidJob) {
			t.Fatalf("EnqueueTx = %v, want ErrInvalidJob", err)
		}
	})

	t.Run("a platform job has no company", func(t *testing.T) {
		q, r, _ := newQueue(t)
		h := &handler{kind: "contract.platform"}
		r.Register(h)
		j := job()
		j.Kind, j.TenantID, j.Platform = "contract.platform", "", true
		if _, err := q.Enqueue(ctx, j); err != nil {
			t.Fatal(err)
		}
		if err := r.RunDue(ctx, t0); err != nil {
			t.Fatal(err)
		}
		if len(h.got) != 1 || h.got[0].TenantID != "" || !h.got[0].Platform {
			t.Fatalf("deliveries = %+v", h.got)
		}
	})

	t.Run("a scheduled job waits for its time", func(t *testing.T) {
		q, r, _ := newQueue(t)
		h := &handler{kind: "contract.echo"}
		r.Register(h)
		j := job()
		j.RunAt = t0.Add(time.Hour)
		if _, err := q.Enqueue(ctx, j); err != nil {
			t.Fatal(err)
		}
		_ = r.RunDue(ctx, t0.Add(59*time.Minute))
		if len(h.got) != 0 {
			t.Fatal("ran before its time")
		}
		_ = r.RunDue(ctx, t0.Add(time.Hour))
		if len(h.got) != 1 {
			t.Fatalf("%d runs at its time", len(h.got))
		}
	})

	t.Run("a unique key enqueues once while the job is pending", func(t *testing.T) {
		q, r, _ := newQueue(t)
		h := &handler{kind: "contract.echo"}
		r.Register(h)
		j := job()
		j.UniqueKey = "invite:0193a1b2"
		a, err := q.Enqueue(ctx, j)
		if err != nil {
			t.Fatal(err)
		}
		b, err := q.Enqueue(ctx, j)
		if err != nil {
			t.Fatal(err)
		}
		// A duplicate names the pending job, or no job at all when the adapter's role may not
		// read the queue (P09 D-2: acube_app holds INSERT only; IMP-046). Never another job.
		if !b.Duplicate || (b.ID != "" && b.ID != a.ID) {
			t.Fatalf("second enqueue = %+v, want a duplicate of %s", b, a.ID)
		}
		_ = r.RunDue(ctx, t0)
		if len(h.got) != 1 {
			t.Fatalf("%d runs, want 1", len(h.got))
		}
	})

	t.Run("a failing job is retried, later, until it succeeds", func(t *testing.T) {
		q, r, _ := newQueue(t)
		calls := 0
		h := &handler{kind: "contract.echo", fn: func(queue.Delivery) error {
			calls++
			if calls < 3 {
				return errors.New("temporary")
			}
			return nil
		}}
		r.Register(h)
		if _, err := q.Enqueue(ctx, job()); err != nil {
			t.Fatal(err)
		}
		now := t0
		for i := 0; i < 10 && calls < 3; i++ {
			_ = r.RunDue(ctx, now)
			now = now.Add(24 * time.Hour)
		}
		if calls != 3 || h.got[2].Attempt != 3 || len(r.Dead()) != 0 {
			t.Fatalf("calls %d, attempts %+v, dead %d", calls, h.got, len(r.Dead()))
		}
	})

	t.Run("a retry waits for its backoff", func(t *testing.T) {
		q, r, _ := newQueue(t)
		h := &handler{kind: "contract.echo", fn: func(queue.Delivery) error { return errors.New("temporary") }}
		r.Register(h)
		if _, err := q.Enqueue(ctx, job()); err != nil {
			t.Fatal(err)
		}
		_ = r.RunDue(ctx, t0)
		_ = r.RunDue(ctx, t0)
		if len(h.got) != 1 {
			t.Fatalf("%d runs at the same instant, want 1: a failed job must not be retried at once", len(h.got))
		}
	})

	t.Run("a permanent failure is not retried", func(t *testing.T) {
		q, r, _ := newQueue(t)
		h := &handler{kind: "contract.echo", fn: func(queue.Delivery) error { return queue.Permanent(errors.New("bad args")) }}
		r.Register(h)
		if _, err := q.Enqueue(ctx, job()); err != nil {
			t.Fatal(err)
		}
		_ = r.RunDue(ctx, t0)
		_ = r.RunDue(ctx, t0.Add(72*time.Hour))
		if len(h.got) != 1 || len(r.Dead()) != 1 {
			t.Fatalf("%d runs, %d dead", len(h.got), len(r.Dead()))
		}
	})

	t.Run("a job that keeps failing stops after its attempts", func(t *testing.T) {
		q, r, _ := newQueue(t)
		h := &handler{kind: "contract.echo", fn: func(queue.Delivery) error { return errors.New("down") }}
		r.Register(h)
		if _, err := q.Enqueue(ctx, job()); err != nil {
			t.Fatal(err)
		}
		now := t0
		for i := 0; i < 10; i++ {
			_ = r.RunDue(ctx, now)
			now = now.Add(24 * time.Hour)
		}
		if len(h.got) != 3 || len(r.Dead()) != 1 || r.Dead()[0].Attempt != 3 {
			t.Fatalf("%d runs, dead %+v", len(h.got), r.Dead())
		}
	})

	t.Run("a job with no handler is not lost silently", func(t *testing.T) {
		q, r, _ := newQueue(t)
		j := job()
		j.Kind = "contract.unknown"
		if _, err := q.Enqueue(ctx, j); err != nil {
			t.Fatal(err)
		}
		now := t0
		for i := 0; i < 10; i++ {
			_ = r.RunDue(ctx, now)
			now = now.Add(24 * time.Hour)
		}
		if len(r.Dead()) != 1 || r.Dead()[0].Kind != "contract.unknown" {
			t.Fatalf("dead = %+v", r.Dead())
		}
	})
}
