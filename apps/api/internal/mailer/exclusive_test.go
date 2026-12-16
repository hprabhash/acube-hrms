package mailer

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/emailfake"
)

// fakeLock is a deployment-wide lock (IMP-173 Codex finding): canAcquire says whether Acquire
// succeeds; lostAfter ends a held lock after that many Held checks (0: never).
type fakeLock struct {
	mu         sync.Mutex
	canAcquire bool
	lostAfter  int
	checks     int
	held       bool
	acquired   int
	released   atomic.Bool
}

func (l *fakeLock) Acquire(context.Context) (bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !l.canAcquire {
		return false, nil
	}
	l.held, l.acquired = true, l.acquired+1
	l.released.Store(false)
	return true, nil
}

func (l *fakeLock) Held(context.Context) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.checks++
	if l.lostAfter > 0 && l.checks >= l.lostAfter {
		l.held, l.canAcquire = false, false // the session ended; another replica took the lock
		return errors.New("lock lost")
	}
	return nil
}

func (l *fakeLock) Release() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.held = false
	l.released.Store(true)
}

// countingStore counts claims and notes any claim made after the lock was released (the loop
// stops before the release, so a claim after it would run without the lock).
type countingStore struct {
	lock     *fakeLock
	claims   atomic.Int64
	unlocked atomic.Int64
}

func (s *countingStore) Claim(context.Context) (*Claim, error) {
	s.claims.Add(1)
	if s.lock.released.Load() {
		s.unlocked.Add(1)
	}
	return nil, nil
}

func (s *countingStore) MarkSent(context.Context, string, string) (bool, error) { return true, nil }

func runExclusiveFor(t *testing.T, lock *fakeLock, st *countingStore, d time.Duration) {
	t.Helper()
	m, _ := newMailer(st, plain{}, &emailfake.Sender{})
	ctx, cancel := context.WithTimeout(context.Background(), d)
	defer cancel()
	if err := m.RunExclusive(ctx, lock, 2*time.Millisecond); err != nil {
		t.Fatalf("RunExclusive: %v", err)
	}
}

// Only the holder of the deployment-wide lock works the outbox, so the per-minute rate holds
// across API replicas: a replica without the lock never claims.
func TestAMailerWithoutTheLockNeverClaims(t *testing.T) {
	lock := &fakeLock{}
	st := &countingStore{lock: lock}
	runExclusiveFor(t, lock, st, 60*time.Millisecond)
	if n := st.claims.Load(); n != 0 {
		t.Fatalf("claims without the lock = %d, want 0", n)
	}
}

// The holder works the outbox and releases the lock when it stops.
func TestTheLockHolderClaimsAndReleasesOnStop(t *testing.T) {
	lock := &fakeLock{canAcquire: true}
	st := &countingStore{lock: lock}
	runExclusiveFor(t, lock, st, 60*time.Millisecond)
	if st.claims.Load() == 0 {
		t.Fatal("the lock holder never claimed")
	}
	if !lock.released.Load() {
		t.Fatal("the lock was not released on stop")
	}
	if n := st.unlocked.Load(); n != 0 {
		t.Fatalf("claims while not holding the lock = %d, want 0", n)
	}
}

// A lost lock (its session ended) stops the loop: no claim follows the loss.
func TestALostLockStopsTheMailer(t *testing.T) {
	lock := &fakeLock{canAcquire: true, lostAfter: 2}
	st := &countingStore{lock: lock}
	runExclusiveFor(t, lock, st, 80*time.Millisecond)
	if n := st.unlocked.Load(); n != 0 {
		t.Fatalf("claims after the lock was lost = %d, want 0", n)
	}
	if lock.acquired != 1 {
		t.Fatalf("acquired %d times, want 1 (the other replica holds it now)", lock.acquired)
	}
}

// Codex re-review: the lock is checked right before each send, not only on a timer, so a
// replica whose session ended sends nothing more once another may hold the lock.
func TestALostLockIsCheckedBeforeEachSend(t *testing.T) {
	lock := &fakeLock{canAcquire: true, lostAfter: 1}
	q := &fakeStore{queue: []Claim{claim("password_reset", secretToken)}}
	snd := emailfake.New()
	m, _ := newMailer(q, plain{}, snd)
	ctx, cancel := context.WithTimeout(context.Background(), 80*time.Millisecond)
	defer cancel()
	// A long check period: only the check before the send can catch the loss.
	if err := m.RunExclusive(ctx, lock, time.Hour); err != nil {
		t.Fatalf("RunExclusive: %v", err)
	}
	if n := len(snd.Sent()); n != 0 {
		t.Fatalf("sent %d messages after the lock was lost, want 0", n)
	}
	if len(q.marked) != 0 {
		t.Fatalf("marked %v, want nothing", q.marked)
	}
}
