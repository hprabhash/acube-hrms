package httpx

import (
	"context"
	"time"
)

// HoldUntil waits until t, or until ctx ends. A refusal that must not reveal by its timing which
// check failed answers no sooner than a fixed time after the request began (KL-47).
func HoldUntil(ctx context.Context, t time.Time) {
	wait := time.Until(t)
	if wait <= 0 {
		return
	}
	timer := time.NewTimer(wait)
	defer timer.Stop()
	select {
	case <-timer.C:
	case <-ctx.Done():
	}
}
