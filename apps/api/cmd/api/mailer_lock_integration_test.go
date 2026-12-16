//go:build integration

package main

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// IMP-173 (Codex finding): one mailer per deployment. The acube_mailer advisory lock is held by
// one replica at a time; released, the next replica takes it.
func TestOneMailerHoldsTheLock(t *testing.T) {
	ctx := context.Background()
	d := testdb.New(t)
	// Two replicas: two pools of their own.
	a := &pgMailerLock{pool: d.Pool(t, testdb.Mailer)}
	b := &pgMailerLock{pool: newMailerPool(t, d)}

	if ok, err := a.Acquire(ctx); err != nil || !ok {
		t.Fatalf("first replica: ok=%v err=%v, want the lock", ok, err)
	}
	if err := a.Held(ctx); err != nil {
		t.Fatalf("held: %v", err)
	}
	if ok, err := b.Acquire(ctx); err != nil || ok {
		t.Fatalf("second replica: ok=%v err=%v, want no lock while the first holds it", ok, err)
	}
	if err := b.Held(ctx); err == nil {
		t.Fatal("a replica without the lock reports it held")
	}
	a.Release()
	if ok, err := b.Acquire(ctx); err != nil || !ok {
		t.Fatalf("second replica after release: ok=%v err=%v, want the lock", ok, err)
	}
	b.Release()
}

func newMailerPool(t *testing.T, d *testdb.DB) *pgxpool.Pool {
	t.Helper()
	p, err := pgxpool.NewWithConfig(context.Background(), d.PoolConfig(t, testdb.Mailer))
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	t.Cleanup(p.Close)
	return p
}
