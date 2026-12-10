package queuefake_test

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue/queuefake"
)

type slow struct{ calls atomic.Int32 }

func (*slow) Kind() string { return "x.slow" }
func (s *slow) Handle(context.Context, queue.Delivery) error {
	s.calls.Add(1)
	time.Sleep(20 * time.Millisecond)
	return nil
}

func TestBackoffStartsAtOneMinuteAndIsCapped(t *testing.T) {
	for attempt, want := range map[int]time.Duration{-1: time.Minute, 0: time.Minute, 1: time.Minute, 2: 2 * time.Minute, 3: 4 * time.Minute, 7: time.Hour, 50: time.Hour} {
		if got := queuefake.Backoff(attempt); got != want {
			t.Errorf("Backoff(%d) = %s, want %s", attempt, got, want)
		}
	}
}

func TestConcurrentRunnersNeverWorkAJobTwice(t *testing.T) {
	f := queuefake.New()
	h := &slow{}
	f.Register(h)
	for i := 0; i < 5; i++ {
		if _, err := f.Enqueue(context.Background(), queue.Job{Kind: "x.slow", Platform: true, Args: []byte(`{}`), MaxAttempts: 1}); err != nil {
			t.Fatal(err)
		}
	}
	now := time.Now()
	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); _ = f.RunDue(context.Background(), now) }()
	}
	wg.Wait()
	if got := h.calls.Load(); got != 5 {
		t.Fatalf("%d handler calls for 5 jobs", got)
	}
}
