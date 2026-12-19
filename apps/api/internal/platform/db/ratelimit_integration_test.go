//go:build integration

package db_test

import (
	"bytes"
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

func TestSharedCountersAcrossServers(t *testing.T) {
	d := testdb.New(t)
	ctx := context.Background()
	// Two pools stand for two API servers; both count against the same row.
	a := ratelimit.New(bytes.Repeat([]byte{9}, 32), db.NewRateLimitCounter(d.Pool(t, testdb.Auth)))
	b := ratelimit.New(bytes.Repeat([]byte{9}, 32), db.NewRateLimitCounter(d.Pool(t, testdb.Auth)))
	p := ratelimit.Policy{Name: "sign-in", Limit: 3, Window: time.Minute} // synthetic, not a D7 value
	var allowed []bool
	for i, l := range []*ratelimit.Limiter{a, b, a, b} {
		dec, err := l.Check(ctx, p, "user@example.com", "198.51.100.7")
		if err != nil {
			t.Fatalf("hit %d: %v", i+1, err)
		}
		allowed = append(allowed, dec.Allowed)
		if dec.RetryAfter < 55 || dec.RetryAfter > 61 {
			t.Fatalf("hit %d: retry after %d", i+1, dec.RetryAfter)
		}
	}
	if allowed[0] != true || allowed[1] != true || allowed[2] != true || allowed[3] != false {
		t.Fatalf("allowed %v, want [true true true false]", allowed)
	}
	var stored int
	if err := d.Owner(t).QueryRow(ctx, `SELECT count(*) FROM app.rate_limit_counters WHERE position('user' in encode(key, 'escape')) > 0`).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if stored != 0 {
		t.Fatal("a counter key contains the identifier")
	}
}

func TestOnlyTheAuthRoleCanCount(t *testing.T) {
	d := testdb.New(t)
	c := db.NewRateLimitCounter(d.Pool(t, testdb.App))
	if _, _, err := c.Hit(context.Background(), [32]byte{1}, time.Minute); err == nil {
		t.Fatal("acube_app counted; only acube_auth may")
	}
	if _, _, err := db.NewRateLimitCounter(d.Pool(t, testdb.Auth)).Hit(context.Background(), [32]byte{1}, 1500*time.Millisecond); err == nil {
		t.Fatal("a fractional window was accepted")
	}
}

// Failure-only rules across two servers: a success is refunded, failures are shared, and parallel
// attempts never pass the limit (D7 P3; KL-35, KL-50, KL-54; migration 00107).
func TestFailureOnlyRulesShareFailuresAcrossServers(t *testing.T) {
	d := testdb.New(t)
	a := ratelimit.New(bytes.Repeat([]byte{9}, 32), db.NewRateLimitCounter(d.Pool(t, testdb.Auth)))
	b := ratelimit.New(bytes.Repeat([]byte{9}, 32), db.NewRateLimitCounter(d.Pool(t, testdb.Auth)))
	p := ratelimit.Policy{Name: "sign-in", Rule: "failed-per-address", Limit: 2, Window: time.Minute, Counting: ratelimit.FailuresOnly} // synthetic
	attempt := func(l *ratelimit.Limiter, fail bool) ratelimit.Decision {
		t.Helper()
		ctx, settle := ratelimit.WithLedger(context.Background())
		dec, err := l.Blocked(ctx, p, "198.51.100.7")
		if err != nil {
			t.Fatal(err)
		}
		if fail && dec.Allowed {
			if err := l.Fail(ctx, p, "198.51.100.7"); err != nil {
				t.Fatal(err)
			}
		}
		if err := settle(context.Background()); err != nil {
			t.Fatal(err)
		}
		return dec
	}
	for range 3 {
		if dec := attempt(a, false); !dec.Allowed {
			t.Fatalf("before any failure: %+v", dec)
		}
	}
	if dec := attempt(a, true); !dec.Allowed {
		t.Fatalf("the first failure: %+v", dec)
	}
	if dec := attempt(b, true); !dec.Allowed || dec.Remaining != 0 {
		t.Fatalf("the second failure, on the other server: %+v", dec)
	}
	dec := attempt(a, false)
	if dec.Allowed || dec.RetryAfter < 55 || dec.RetryAfter > 61 {
		t.Fatalf("at the limit: %+v", dec)
	}
	if n := ownerInt(t, d, `SELECT hit_count FROM app.rate_limit_counters`); n != 2 {
		t.Fatalf("refused attempts are refunded: %d", n)
	}

	// Parallel attempts on a fresh key: exactly the limit passes.
	q := ratelimit.Policy{Name: "two-step", Rule: "failed-per-address", Limit: 3, Window: time.Minute, Counting: ratelimit.FailuresOnly}
	var wg sync.WaitGroup
	var passed atomic.Int32
	for i := range 12 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			l := a
			if i%2 == 1 {
				l = b
			}
			ctx, _ := ratelimit.WithLedger(context.Background()) // still in flight
			if dec, err := l.Blocked(ctx, q, "198.51.100.9"); err == nil && dec.Allowed {
				passed.Add(1)
			}
		}()
	}
	wg.Wait()
	if passed.Load() != 3 {
		t.Fatalf("%d parallel attempts passed a limit of 3", passed.Load())
	}
}

// A refund names its window: after the window ends it does not touch the next one.
func TestARefundNeverReachesTheNextWindow(t *testing.T) {
	d := testdb.New(t)
	c := db.NewRateLimitCounter(d.Pool(t, testdb.Auth))
	ctx := context.Background()
	key := [32]byte{7}
	_, first, err := c.Hit(ctx, key, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.Owner(t).Exec(ctx, `UPDATE app.rate_limit_counters SET reset_at = clock_timestamp() - interval '1 second'`); err != nil {
		t.Fatal(err)
	}
	if _, _, err := c.Hit(ctx, key, time.Minute); err != nil { // a new window
		t.Fatal(err)
	}
	if err := c.Refund(ctx, key, first); err != nil {
		t.Fatal(err)
	}
	if n := ownerInt(t, d, `SELECT hit_count FROM app.rate_limit_counters`); n != 1 {
		t.Fatalf("a stale refund changed the new window: %d", n)
	}
	_, second, _ := c.Hit(ctx, key, time.Minute)
	_ = c.Refund(ctx, key, second)
	_ = c.Refund(ctx, key, second)
	if n := ownerInt(t, d, `SELECT count(*)::int FROM app.rate_limit_counters`); n != 0 {
		t.Fatalf("the last refund removes the row: %d", n)
	}
}

func ownerInt(t *testing.T, d *testdb.DB, q string) int {
	t.Helper()
	var n int
	if err := d.Owner(t).QueryRow(context.Background(), q).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}
