//go:build integration

package testdb

import (
	"context"
	"errors"
	"testing"
)

// awayResolver plays a hosts file that points every name at a remote address.
func awayResolver(context.Context, string) ([]string, error) { return []string{"192.0.2.7"}, nil }

// It swaps the package resolver, so it must never call t.Parallel, and no test in
// this package may run in parallel with it (Codex re-review, CX-P1018-3).
func TestEveryConnectionUsesTheLoopbackOnlyResolver(t *testing.T) {
	ctx := context.Background()
	cfg := ConfigFromEnv()
	cfg.Host = "localhost" // a name, so it must be resolved

	db := New(t) // opened with the real resolver
	saved := pgxLookup
	pgxLookup = LoopbackOnly(awayResolver)
	t.Cleanup(func() { pgxLookup = saved })

	if _, err := Open(ctx, cfg); !errors.Is(err, ErrRefused) {
		t.Fatalf("Open with localhost resolving away = %v, want ErrRefused", err)
	}
	db.cfg.Host = "localhost"
	err := db.Pool(t, App).QueryRow(ctx, "SELECT 1").Scan(new(int))
	if !errors.Is(err, ErrRefused) {
		t.Fatalf("pool connection with localhost resolving away = %v, want ErrRefused", err)
	}
	pgxLookup = saved // the cleanup drop must reach the real server
}
