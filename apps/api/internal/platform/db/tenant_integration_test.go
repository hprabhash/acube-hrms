//go:build integration

package db_test

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// tenantPool builds the application pool the way production will, on a fresh database.
func tenantPool(t *testing.T, tdb *testdb.DB, maxConns int32) *db.Tenant {
	t.Helper()
	cfg := tdb.PoolConfig(t, testdb.App)
	db.Configure(cfg)
	cfg.MaxConns = maxConns
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return db.NewTenant(pool)
}

func displayName(t *testing.T, tdb *testdb.DB, user string) string {
	t.Helper()
	var n string
	if err := tdb.Owner(t).QueryRow(context.Background(), "SELECT display_name FROM users WHERE id = $1", user).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestDoBindsTheSessionsCompanyAndUser(t *testing.T) {
	ctx := context.Background()
	tdb := testdb.New(t)
	tn := tenantPool(t, tdb, 2)
	err := tn.Do(ctx, testdb.TokenA, db.Read, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if b.TenantID != testdb.TenantA || b.UserID != testdb.UserA || b.SessionID != testdb.SessionA {
			return fmt.Errorf("binding = %+v", b)
		}
		if b.IdleExpiresAt.IsZero() || b.AbsoluteExpiresAt.IsZero() {
			return fmt.Errorf("expiries missing: %+v", b)
		}
		var tenant string
		var employees int
		if err := tx.QueryRow(ctx, "SELECT app.current_tenant_id()::text, (SELECT count(*) FROM employees)").Scan(&tenant, &employees); err != nil {
			return err
		}
		if tenant != testdb.TenantA || employees != 1 {
			return fmt.Errorf("bound to %s and sees %d employees, want %s and 1", tenant, employees, testdb.TenantA)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestDoRefusesAnUnknownSessionWithoutCallingTheFunction(t *testing.T) {
	tdb := testdb.New(t)
	tn := tenantPool(t, tdb, 2)
	called := false
	err := tn.Do(context.Background(), strings.Repeat("c", 64), db.Write, func(context.Context, db.Tx, db.Binding) error { called = true; return nil })
	if !errors.Is(err, db.ErrNoSession) || called {
		t.Fatalf("Do with an unknown token = %v (called %v), want ErrNoSession and no call", err, called)
	}
}

func TestReadIntentNeverCommits(t *testing.T) {
	ctx := context.Background()
	tdb := testdb.New(t)
	tn := tenantPool(t, tdb, 2)
	before := displayName(t, tdb, testdb.UserA)
	if err := tn.Do(ctx, testdb.TokenA, db.Read, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		_, err := tx.Exec(ctx, "UPDATE users SET display_name = 'changed' WHERE tenant_id = $1 AND id = $2", b.TenantID, b.UserID)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	if got := displayName(t, tdb, testdb.UserA); got != before {
		t.Fatalf("a Read call committed: display name %q, want %q", got, before)
	}
}

func TestWriteIntentCommitsOnSuccess(t *testing.T) {
	ctx := context.Background()
	tdb := testdb.New(t)
	tn := tenantPool(t, tdb, 2)
	if err := tn.Do(ctx, testdb.TokenA, db.Write, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		_, err := tx.Exec(ctx, "UPDATE users SET display_name = 'Asha Committed' WHERE tenant_id = $1 AND id = $2", b.TenantID, b.UserID)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	if got := displayName(t, tdb, testdb.UserA); got != "Asha Committed" {
		t.Fatalf("display name %q after a Write call", got)
	}
}

func TestAnErrorRollsBackAndIsReturned(t *testing.T) {
	ctx := context.Background()
	tdb := testdb.New(t)
	tn := tenantPool(t, tdb, 2)
	before := displayName(t, tdb, testdb.UserA)
	boom := errors.New("boom")
	err := tn.Do(ctx, testdb.TokenA, db.Write, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if _, err := tx.Exec(ctx, "UPDATE users SET display_name = 'x' WHERE tenant_id = $1 AND id = $2", b.TenantID, b.UserID); err != nil {
			return err
		}
		return boom
	})
	if !errors.Is(err, boom) {
		t.Fatalf("Do = %v, want the function's error", err)
	}
	if got := displayName(t, tdb, testdb.UserA); got != before {
		t.Fatalf("a failed Write committed: %q", got)
	}
}

func TestAPanicRollsBackAndTheConnectionIsReusable(t *testing.T) {
	ctx := context.Background()
	tdb := testdb.New(t)
	tn := tenantPool(t, tdb, 1)
	before := displayName(t, tdb, testdb.UserA)
	func() {
		defer func() {
			if recover() == nil {
				t.Fatal("the panic was swallowed")
			}
		}()
		_ = tn.Do(ctx, testdb.TokenA, db.Write, func(ctx context.Context, tx db.Tx, b db.Binding) error {
			_, _ = tx.Exec(ctx, "UPDATE users SET display_name = 'x' WHERE tenant_id = $1 AND id = $2", b.TenantID, b.UserID)
			panic("handler bug")
		})
	}()
	if got := displayName(t, tdb, testdb.UserA); got != before {
		t.Fatalf("a panicking Write committed: %q", got)
	}
	if err := tn.Do(ctx, testdb.TokenB, db.Read, func(context.Context, db.Tx, db.Binding) error { return nil }); err != nil {
		t.Fatalf("the only connection is unusable after a panic: %v", err)
	}
}

func TestAReusedConnectionCarriesNothingOver(t *testing.T) {
	// One connection, so the second call must reuse it (design G4; ROADMAP §4 item 1).
	ctx := context.Background()
	tdb := testdb.New(t)
	tn := tenantPool(t, tdb, 1)
	if err := tn.Do(ctx, testdb.TokenA, db.Read, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		_, err := tx.Exec(ctx, "SELECT set_config('application_name', 'leaked', false), set_config('app.leak', 'tenant-a', false)")
		if err == nil {
			_, err = tx.Exec(ctx, "PREPARE leaked_stmt AS SELECT 1")
		}
		return err
	}); err != nil {
		t.Fatal(err)
	}
	err := tn.Do(ctx, testdb.TokenB, db.Read, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var app, leak, tenant string
		var prepared int
		if err := tx.QueryRow(ctx, `SELECT current_setting('application_name'), coalesce(current_setting('app.leak', true), ''),
			app.current_tenant_id()::text, (SELECT count(*) FROM pg_prepared_statements WHERE name = 'leaked_stmt')`).Scan(&app, &leak, &tenant, &prepared); err != nil {
			return err
		}
		if app == "leaked" || leak != "" || prepared != 0 {
			return fmt.Errorf("session state carried over: application_name %q, app.leak %q, prepared %d", app, leak, prepared)
		}
		if tenant != testdb.TenantB || b.TenantID != testdb.TenantB {
			return fmt.Errorf("bound to %s, want %s", tenant, testdb.TenantB)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestConcurrentCallsNeverSeeAnotherCompany(t *testing.T) {
	ctx := context.Background()
	tdb := testdb.New(t)
	tn := tenantPool(t, tdb, 4)
	var wg sync.WaitGroup
	errs := make(chan error, 64)
	for i := 0; i < 64; i++ {
		tok, want := testdb.TokenA, testdb.EmployeeA
		if i%2 == 1 {
			tok, want = testdb.TokenB, testdb.EmployeeB
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs <- tn.Do(ctx, tok, db.Read, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
				rows, err := tx.Query(ctx, "SELECT id::text FROM employees")
				if err != nil {
					return err
				}
				defer rows.Close()
				var ids []string
				for rows.Next() {
					var id string
					if err := rows.Scan(&id); err != nil {
						return err
					}
					ids = append(ids, id)
				}
				if len(ids) != 1 || ids[0] != want {
					return fmt.Errorf("token %s… sees %v, want [%s]", tok[:1], ids, want)
				}
				return rows.Err()
			})
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
}
