package httpx

import (
	"context"
	"testing"
	"time"
)

func TestHoldUntilWaitsForTheTimeOrTheContext(t *testing.T) {
	start := time.Now()
	HoldUntil(context.Background(), start.Add(80*time.Millisecond))
	if d := time.Since(start); d < 80*time.Millisecond {
		t.Fatalf("returned after %v", d)
	}
	start = time.Now()
	HoldUntil(context.Background(), start.Add(-time.Second))
	if d := time.Since(start); d > 20*time.Millisecond {
		t.Fatalf("a past time waited %v", d)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	start = time.Now()
	HoldUntil(ctx, start.Add(time.Hour))
	if d := time.Since(start); d > 50*time.Millisecond {
		t.Fatalf("an ended request waited %v", d)
	}
}
