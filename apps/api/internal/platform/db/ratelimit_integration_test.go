//go:build integration

package db_test

import (
	"bytes"
	"context"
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

// Failure-only rules across two servers: reads never count, failures are shared
// (D7 P3; migration 00011).
func TestFailureOnlyRulesShareFailuresAcrossServers(t *testing.T) {
	d := testdb.New(t)
	ctx := context.Background()
	a := ratelimit.New(bytes.Repeat([]byte{9}, 32), db.NewRateLimitCounter(d.Pool(t, testdb.Auth)))
	b := ratelimit.New(bytes.Repeat([]byte{9}, 32), db.NewRateLimitCounter(d.Pool(t, testdb.Auth)))
	p := ratelimit.Policy{Name: "sign-in", Rule: "failed-per-address", Limit: 2, Window: time.Minute, Counting: ratelimit.FailuresOnly} // synthetic
	for range 3 {
		if dec, err := a.Blocked(ctx, p, "198.51.100.7"); err != nil || !dec.Allowed {
			t.Fatalf("before any failure: %+v %v", dec, err)
		}
	}
	if err := a.Fail(ctx, p, "198.51.100.7"); err != nil {
		t.Fatal(err)
	}
	if dec, err := b.Blocked(ctx, p, "198.51.100.7"); err != nil || !dec.Allowed || dec.Remaining != 1 {
		t.Fatalf("after one failure: %+v %v", dec, err)
	}
	if err := b.Fail(ctx, p, "198.51.100.7"); err != nil {
		t.Fatal(err)
	}
	dec, err := a.Blocked(ctx, p, "198.51.100.7")
	if err != nil || dec.Allowed || dec.RetryAfter < 55 || dec.RetryAfter > 61 {
		t.Fatalf("at the limit: %+v %v", dec, err)
	}
}
