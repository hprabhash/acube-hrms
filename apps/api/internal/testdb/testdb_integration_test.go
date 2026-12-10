//go:build integration

package testdb_test

import (
	"context"
	"errors"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

func sqlState(err error) string {
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		return pg.Code
	}
	return ""
}

func TestNewGivesAFreshMigratedDatabaseAndDropsIt(t *testing.T) {
	ctx := context.Background()
	var name string
	t.Run("inside", func(t *testing.T) {
		db := testdb.New(t)
		name = db.Name()
		if err := testdb.CheckName(name); err != nil {
			t.Fatal(err)
		}
		var version int64
		if err := db.Owner(t).QueryRow(ctx, "SELECT max(version_id) FROM goose_db_version").Scan(&version); err != nil {
			t.Fatal(err)
		}
		if version < 9 {
			t.Fatalf("migrated to version %d, want at least 9", version)
		}
	})
	if testdb.Exists(t, name) {
		t.Fatalf("database %s still exists after its test ended", name)
	}
}

func TestEachTestGetsItsOwnDatabase(t *testing.T) {
	a, b := testdb.New(t), testdb.New(t)
	if a.Name() == b.Name() {
		t.Fatalf("two tests share database %s", a.Name())
	}
}

func TestRuntimeRolesAreTheRealRoles(t *testing.T) {
	ctx := context.Background()
	db := testdb.New(t)
	for role, want := range map[testdb.Role]string{
		testdb.App: "acube_app", testdb.Platform: "acube_platform", testdb.Auth: "acube_auth", testdb.OwnerRole: "acube_owner",
	} {
		var got string
		if err := db.Pool(t, role).QueryRow(ctx, "SELECT current_user").Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("role %v runs as %q, want %q", role, got, want)
		}
	}
}

func TestUnboundAppSessionSeesNoTenantRows(t *testing.T) {
	ctx := context.Background()
	db := testdb.New(t)
	// The template holds the committed fixtures (db/tests/_fixtures.sql). The owner
	// is not subject to row-level security (enabled, not forced, by design), so it
	// sees them; an acube_app session without a binding must see none.
	var owner, app int
	if err := db.Owner(t).QueryRow(ctx, "SELECT count(*) FROM employees").Scan(&owner); err != nil {
		t.Fatal(err)
	}
	if owner == 0 {
		t.Fatal("the template has no fixture employees")
	}
	if err := db.Pool(t, testdb.App).QueryRow(ctx, "SELECT count(*) FROM employees").Scan(&app); err != nil {
		t.Fatal(err)
	}
	if app != 0 {
		t.Fatalf("an unbound acube_app session sees %d of %d employees, want 0", app, owner)
	}
}

func TestBindSessionMustBeFirstInTheTransaction(t *testing.T) {
	ctx := context.Background()
	db := testdb.New(t)
	tx, err := db.Pool(t, testdb.App).Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, "SELECT pg_current_xact_id()"); err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, "SELECT * FROM app.bind_session('not-a-token')")
	if got := sqlState(err); got != "ACB01" {
		t.Fatalf("bind_session after another statement: SQLSTATE %q (%v), want ACB01", got, err)
	}
}

func TestDatabaseLevelPrivilegesAreApplied(t *testing.T) {
	// CREATE DATABASE ... TEMPLATE does not copy database privileges, so the harness
	// must re-apply db/bootstrap/database.sql's: no TEMPORARY for runtime roles.
	ctx := context.Background()
	db := testdb.New(t)
	_, err := db.Pool(t, testdb.App).Exec(ctx, "CREATE TEMPORARY TABLE shadow (x int)")
	if got := sqlState(err); got != "42501" {
		t.Fatalf("acube_app CREATE TEMPORARY TABLE: SQLSTATE %q (%v), want 42501", got, err)
	}
}

func TestOpenRefusesANonLocalTarget(t *testing.T) {
	cfg := testdb.ConfigFromEnv()
	cfg.Port = 5432
	if _, err := testdb.Open(context.Background(), cfg); !errors.Is(err, testdb.ErrRefused) {
		t.Fatalf("Open on port 5432 = %v, want ErrRefused", err)
	}
	cfg = testdb.ConfigFromEnv()
	cfg.Template = "acube_hrms"
	if _, err := testdb.Open(context.Background(), cfg); !errors.Is(err, testdb.ErrRefused) {
		t.Fatalf("Open from template acube_hrms = %v, want ErrRefused", err)
	}
}

func TestFixtureSessionsAreFreshInEveryCopy(t *testing.T) {
	// The template's fixture sessions expire hours after it was built; every copy
	// must start with them valid, or session tests would fail later in the day.
	ctx := context.Background()
	db := testdb.New(t)
	var fresh int
	if err := db.Owner(t).QueryRow(ctx, `SELECT count(*) FROM sessions
		WHERE id IN ($1, $2) AND idle_expires_at > now() + interval '7 hours'
		  AND absolute_expires_at > now() + interval '11 hours' AND revoked_at IS NULL`,
		testdb.SessionA, testdb.SessionB).Scan(&fresh); err != nil {
		t.Fatal(err)
	}
	if fresh != 2 {
		t.Fatalf("%d of 2 fixture sessions are fresh", fresh)
	}
}

func TestPoolConfigRunsAsTheRole(t *testing.T) {
	ctx := context.Background()
	db := testdb.New(t)
	pool, err := pgxpool.NewWithConfig(ctx, db.PoolConfig(t, testdb.Auth))
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var got string
	if err := pool.QueryRow(ctx, "SELECT current_user").Scan(&got); err != nil || got != "acube_auth" {
		t.Fatalf("PoolConfig(Auth) runs as %q (%v)", got, err)
	}
}
