// Package queue is ACUBE's contract for background jobs (ADR-009).
//
// Rules every adapter keeps (docs/architecture/QUEUE_AND_WORKERS.md):
//   - A job carries its company ID, or is explicitly marked as a platform job. The
//     worker binds that company before touching tenant data; it never infers it.
//   - Arguments are a JSON object of identifiers, never personal data or secrets:
//     the worker loads what it needs from the database under the company's binding.
//   - Delivery is at least once, so handlers are idempotent.
//   - A failed job is retried later with backoff, up to MaxAttempts; a permanent
//     failure, or the last attempt, moves it to the dead set for an operator.
//
// Vendor types never leave the adapter.
package queue

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"time"
)

// ErrInvalidJob is returned for a job that fails validation.
var ErrInvalidJob = errors.New("queue: invalid job")

// Job is a unit of background work.
type Job struct {
	Kind string
	// TenantID is the company the job works for. It is required unless Platform
	// is set, and a platform job has none: the scope is always explicit (CX-P17-H3).
	TenantID string
	Platform bool
	Args     []byte
	// RunAt is the earliest run time; zero means now.
	RunAt       time.Time
	MaxAttempts int
	// UniqueKey, when set, makes Enqueue a no-op while a job with the same kind
	// and key is still pending.
	UniqueKey string
}

// EnqueueResult reports the job's ID, and whether it duplicated a pending job.
type EnqueueResult struct {
	ID        string
	Duplicate bool
}

// Delivery is one attempt at a job.
type Delivery struct {
	ID       string
	Kind     string
	TenantID string
	Platform bool
	Args     []byte
	Attempt  int
	// RequestID is the ID of the request that queued the job, or "" (NFR-009).
	RequestID string
}

// JobQueue accepts jobs (ADR-009). Tx is the adapter's transaction type: pgx.Tx
// for the River adapter.
type JobQueue[Tx any] interface {
	// Enqueue stores a job on its own.
	Enqueue(ctx context.Context, j Job) (EnqueueResult, error)
	// EnqueueTx stores a job in the caller's transaction, so it exists only if
	// the data change commits: no dual write, and no job for a rolled-back change.
	EnqueueTx(ctx context.Context, tx Tx, j Job) (EnqueueResult, error)
}

// ErrTxDone is returned for an enqueue into a finished transaction.
var ErrTxDone = errors.New("queue: transaction already committed or rolled back")

// Handler works one kind of job.
type Handler interface {
	Kind() string
	Handle(ctx context.Context, d Delivery) error
}

var (
	kindRE   = regexp.MustCompile(`^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$`)
	uuidRE   = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	uniqueRE = regexp.MustCompile(`^[A-Za-z0-9._:-]{1,128}$`)
)

// Validate checks a job before it is stored.
func (j Job) Validate() error {
	fail := func(why string) error { return fmt.Errorf("%w: %s", ErrInvalidJob, why) }
	switch {
	case len(j.Kind) > 64 || !kindRE.MatchString(j.Kind):
		return fail("kind")
	case j.Platform && j.TenantID != "":
		return fail("a platform job has no company ID")
	case !j.Platform && !uuidRE.MatchString(j.TenantID):
		return fail("company ID required (or mark the job as a platform job)")
	case !json.Valid(j.Args):
		return fail("arguments must be JSON")
	case !bytes.HasPrefix(bytes.TrimSpace(j.Args), []byte("{")):
		return fail("arguments must be a JSON object")
	case j.MaxAttempts < 1:
		return fail("max attempts")
	case j.UniqueKey != "" && !uniqueRE.MatchString(j.UniqueKey):
		return fail("unique key")
	}
	return nil
}

type permanent struct{ err error }

func (p permanent) Error() string { return "permanent: " + p.err.Error() }
func (p permanent) Unwrap() error { return p.err }

// Permanent marks a handler error as not worth retrying.
func Permanent(err error) error {
	if err == nil {
		return nil
	}
	return permanent{err}
}

// IsPermanent reports whether err was marked with Permanent.
func IsPermanent(err error) bool {
	var p permanent
	return errors.As(err, &p)
}
