package attendance

import (
	"context"
	"time"
)

// memo holds the company-wide values monthDays reads, for one request's transaction:
// the correction window, the company's time zone and the attendance rules with their
// versions. The flag and overtime lists call monthDays for every employee and month
// (about 550 round trips for 25 people over two months, 2026-12-25 baseline); within one
// transaction these values cannot change, so reading them once is exact, not a cache.
// A memo lives only in the context of the request that made it (withMemo); nothing is
// shared between requests or tenants.
type memo struct {
	window *int
	zone   *time.Location
	rules  *rulesOn
	// today is leave.BusinessDate, offs the company's weekly off days, and batch the
	// per-employee inputs of the list being built (prefetch.go).
	today *time.Time
	offs  map[time.Weekday]bool
	batch *batch
}

type memoKey struct{}

// withMemo gives ctx a memo for the rest of the request (no-op if it already has one).
func withMemo(ctx context.Context) context.Context {
	if _, ok := ctx.Value(memoKey{}).(*memo); ok {
		return ctx
	}
	return context.WithValue(ctx, memoKey{}, &memo{})
}

func memoOf(ctx context.Context) *memo {
	m, _ := ctx.Value(memoKey{}).(*memo)
	return m
}
