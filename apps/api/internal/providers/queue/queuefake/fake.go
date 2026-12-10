// Package queuefake is an in-memory queue with a deterministic runner for tests.
// Time is supplied by the caller of RunDue, so retries and schedules are tested
// without sleeping.
package queuefake

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"sync"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
)

type entry struct {
	job     queue.Job
	id      string
	seq     int
	attempt int
	due     time.Time
	running bool
}

// Queue is the fake queue and runner.
type Queue struct {
	mu       sync.Mutex
	seq      int
	pending  map[string]*entry
	handlers map[string]queue.Handler
	dead     []queue.Delivery
}

// New returns an empty queue.
func New() *Queue {
	return &Queue{pending: map[string]*entry{}, handlers: map[string]queue.Handler{}}
}

// Backoff is the delay before attempt n+1 after attempt n failed: 1, 2, 4 …
// minutes, capped at one hour. It is an engineering default, not a business rule.
func Backoff(attempt int) time.Duration {
	if attempt < 1 {
		attempt = 1
	}
	if attempt > 6 {
		return time.Hour
	}
	return time.Duration(1<<attempt) * time.Minute / 2
}

// Tx is the fake's transaction: jobs enqueued in it become pending on Commit and
// are discarded on Rollback.
type Tx struct {
	jobs []*entry
	done bool
}

// Begin starts a transaction.
func (q *Queue) Begin() *Tx { return &Tx{} }

// Commit makes the transaction's jobs pending.
func (q *Queue) Commit(tx *Tx) error {
	q.mu.Lock()
	defer q.mu.Unlock()
	if tx.done {
		return queue.ErrTxDone
	}
	tx.done = true
	for _, e := range tx.jobs {
		if q.duplicate(e.job, nil) == nil {
			q.pending[e.id] = e
		}
	}
	tx.jobs = nil
	return nil
}

// Rollback discards the transaction's jobs.
func (q *Queue) Rollback(tx *Tx) {
	q.mu.Lock()
	defer q.mu.Unlock()
	tx.done = true
	tx.jobs = nil
}

// Enqueue implements queue.JobQueue.
func (q *Queue) Enqueue(ctx context.Context, j queue.Job) (queue.EnqueueResult, error) {
	return q.enqueue(ctx, nil, j)
}

// EnqueueTx implements queue.JobQueue.
func (q *Queue) EnqueueTx(ctx context.Context, tx *Tx, j queue.Job) (queue.EnqueueResult, error) {
	if tx == nil {
		return queue.EnqueueResult{}, queue.ErrTxDone
	}
	return q.enqueue(ctx, tx, j)
}

// duplicate returns the pending (or same-transaction) job with j's unique key.
func (q *Queue) duplicate(j queue.Job, tx *Tx) *entry {
	if j.UniqueKey == "" {
		return nil
	}
	same := func(e *entry) bool { return e.job.Kind == j.Kind && e.job.UniqueKey == j.UniqueKey }
	for _, e := range q.pending {
		if same(e) {
			return e
		}
	}
	if tx != nil {
		for _, e := range tx.jobs {
			if same(e) {
				return e
			}
		}
	}
	return nil
}

func (q *Queue) enqueue(ctx context.Context, tx *Tx, j queue.Job) (queue.EnqueueResult, error) {
	if err := ctx.Err(); err != nil {
		return queue.EnqueueResult{}, err
	}
	if err := j.Validate(); err != nil {
		return queue.EnqueueResult{}, err
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	if tx != nil && tx.done {
		return queue.EnqueueResult{}, queue.ErrTxDone
	}
	if d := q.duplicate(j, tx); d != nil {
		return queue.EnqueueResult{ID: d.id, Duplicate: true}, nil
	}
	q.seq++
	e := &entry{job: j, id: fmt.Sprintf("job-%06d", q.seq), seq: q.seq, due: j.RunAt}
	e.job.Args = append([]byte(nil), j.Args...)
	if tx != nil {
		tx.jobs = append(tx.jobs, e)
	} else {
		q.pending[e.id] = e
	}
	return queue.EnqueueResult{ID: e.id}, nil
}

// Register adds a handler for its kind.
func (q *Queue) Register(h queue.Handler) {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.handlers[h.Kind()] = h
}

var errNoHandler = errors.New("queuefake: no handler registered for this kind")

// RunDue works every job due at or before now, once each, in enqueue order.
func (q *Queue) RunDue(ctx context.Context, now time.Time) error {
	// Claim due jobs under the lock, so concurrent runners never work one job twice.
	q.mu.Lock()
	var due []*entry
	for _, e := range q.pending {
		if !e.running && !e.due.After(now) {
			e.running = true
			due = append(due, e)
		}
	}
	sort.Slice(due, func(a, b int) bool { return due[a].seq < due[b].seq })
	q.mu.Unlock()

	for i, e := range due {
		if err := ctx.Err(); err != nil {
			q.mu.Lock()
			for _, rest := range due[i:] {
				rest.running = false
			}
			q.mu.Unlock()
			return err
		}
		q.mu.Lock()
		e.attempt++
		d := queue.Delivery{ID: e.id, Kind: e.job.Kind, TenantID: e.job.TenantID, Platform: e.job.Platform, Args: append([]byte(nil), e.job.Args...), Attempt: e.attempt}
		h := q.handlers[e.job.Kind]
		q.mu.Unlock()
		err := errNoHandler
		if h != nil {
			err = h.Handle(ctx, d)
		}
		q.mu.Lock()
		switch {
		case err == nil:
			delete(q.pending, e.id)
		case queue.IsPermanent(err) || e.attempt >= e.job.MaxAttempts:
			delete(q.pending, e.id)
			q.dead = append(q.dead, d)
		default:
			e.due = now.Add(Backoff(e.attempt))
		}
		e.running = false
		q.mu.Unlock()
	}
	return nil
}

// Dead lists jobs that will not run again.
func (q *Queue) Dead() []queue.Delivery {
	q.mu.Lock()
	defer q.mu.Unlock()
	return append([]queue.Delivery(nil), q.dead...)
}
