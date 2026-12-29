package testdb

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net"
	"os"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Tracer, when a test sets it before its pools are made, traces every query on them. It is for
// measurement only (the perf package counts and times the statements of each request); nothing
// else sets it, and a nil Tracer leaves the pools as they are.
var Tracer pgx.QueryTracer

// Role is a database role a test connects as.
type Role int

// The runtime roles of db/bootstrap/roles.sql, and the migration owner.
const (
	App Role = iota
	Platform
	Auth
	OwnerRole
	// Worker and Mailer are the P09 roles (migration 00012).
	Worker
	Mailer
)

func (r Role) String() string {
	switch r {
	case App:
		return "acube_app"
	case Platform:
		return "acube_platform"
	case Auth:
		return "acube_auth"
	case OwnerRole:
		return "acube_owner"
	case Worker:
		return "acube_worker"
	case Mailer:
		return "acube_mailer"
	}
	return "role(" + strconv.Itoa(int(r)) + ")"
}

// DefaultTemplate is the migrated template db/scripts/go-test-template.sh builds.
const DefaultTemplate = "acube_test_go_template"

// Config locates the local cluster. The password comes from the libpq password
// file (%APPDATA%\postgresql\pgpass.conf), never from code.
type Config struct {
	Host     string
	Port     uint16
	User     string // a superuser that may create and drop databases
	Template string
}

// ConfigFromEnv reads PGHOST, PGPORT, PGUSER and ACUBE_GO_TEST_TEMPLATE, with the
// documented local defaults.
func ConfigFromEnv() Config {
	cfg := Config{Host: "localhost", Port: LocalPort, User: "postgres", Template: DefaultTemplate}
	if v := os.Getenv("PGHOST"); v != "" {
		cfg.Host = v
	}
	if v := os.Getenv("PGPORT"); v != "" {
		if p, err := strconv.ParseUint(v, 10, 16); err == nil {
			cfg.Port = uint16(p)
		} else {
			cfg.Port = 0 // refused by CheckEndpoint
		}
	}
	if v := os.Getenv("PGUSER"); v != "" {
		cfg.User = v
	}
	if v := os.Getenv("ACUBE_GO_TEST_TEMPLATE"); v != "" {
		cfg.Template = v
	}
	return cfg
}

// DB is one fresh database copied from the migrated template.
type DB struct {
	cfg   Config
	name  string
	mu    sync.Mutex
	pools map[Role]*pgxpool.Pool
}

// Name is the database's name.
func (d *DB) Name() string { return d.name }

func (c Config) connString(db string, role string) string {
	s := fmt.Sprintf("host=%s port=%d user=%s dbname=%s sslmode=disable connect_timeout=5", c.Host, c.Port, c.User, db)
	if role != "" {
		s += " options='-c role=" + role + "'"
	}
	return s
}

// pgxLookup is the only resolver the harness's connections use.
var pgxLookup pgconn.LookupFunc = LoopbackOnly(net.DefaultResolver.LookupHost)

// checkedAdmin connects to the maintenance database and verifies the server.
func checkedAdmin(ctx context.Context, cfg Config) (*pgx.Conn, error) {
	if err := CheckEndpoint(cfg.Host, cfg.Port); err != nil {
		return nil, err
	}
	cc, err := pgx.ParseConfig(cfg.connString("postgres", ""))
	if err != nil {
		return nil, refuse("bad connection settings: %v", err)
	}
	cc.LookupFunc = pgxLookup
	conn, err := pgx.ConnectConfig(ctx, cc)
	if err != nil {
		return nil, refuse("cannot connect to verify the server: %v", err)
	}
	var s Server
	err = conn.QueryRow(ctx, `SELECT coalesce(host(inet_server_addr()), ''),
		current_setting('server_version_num')::int, current_setting('data_directory')`).Scan(&s.Addr, &s.VersionNum, &s.DataDir)
	if err == nil {
		err = CheckServer(s, ExpectedDataDir())
	} else {
		err = refuse("cannot read the server's address, version and data directory: %v", err)
	}
	if err != nil {
		_ = conn.Close(ctx)
		return nil, err
	}
	return conn, nil
}

// Open creates a fresh database from the template, after every guard check.
func Open(ctx context.Context, cfg Config) (*DB, error) {
	if err := CheckName(cfg.Template); err != nil {
		return nil, err
	}
	admin, err := checkedAdmin(ctx, cfg)
	if err != nil {
		return nil, err
	}
	defer func() { _ = admin.Close(ctx) }()

	var ok bool
	if err := admin.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)", cfg.Template).Scan(&ok); err != nil {
		return nil, err
	}
	if !ok {
		return nil, fmt.Errorf("template %s does not exist: run db/scripts/go-test-template.sh", cfg.Template)
	}

	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return nil, err
	}
	name := "acube_test_go_" + hex.EncodeToString(b[:])
	if err := CheckName(name); err != nil {
		return nil, err
	}
	ident := pgx.Identifier{name}.Sanitize()
	if _, err := admin.Exec(ctx, fmt.Sprintf("CREATE DATABASE %s TEMPLATE %s OWNER acube_owner",
		ident, pgx.Identifier{cfg.Template}.Sanitize())); err != nil {
		return nil, fmt.Errorf("create %s from %s: %w", name, cfg.Template, err)
	}
	d := &DB{cfg: cfg, name: name, pools: map[Role]*pgxpool.Pool{}}
	// Database privileges are not copied from a template: re-apply those of
	// db/bootstrap/database.sql (schema privileges are copied with the schema).
	if _, err := admin.Exec(ctx, fmt.Sprintf(
		"REVOKE TEMPORARY, CONNECT ON DATABASE %[1]s FROM PUBLIC; GRANT CONNECT ON DATABASE %[1]s TO acube_app, acube_platform, acube_auth", ident)); err != nil {
		_ = d.Close(ctx)
		return nil, fmt.Errorf("apply database privileges: %w", err)
	}
	if err := d.refreshFixtureSessions(ctx); err != nil {
		_ = d.Close(ctx)
		return nil, fmt.Errorf("refresh fixture sessions: %w", err)
	}
	return d, nil
}

// refreshFixtureSessions gives the two fixture sessions the lifetimes the
// fixtures give them at load time, measured from now: the template may be hours old.
func (d *DB) refreshFixtureSessions(ctx context.Context) error {
	cc, err := pgx.ParseConfig(d.cfg.connString(d.name, OwnerRole.String()))
	if err != nil {
		return err
	}
	cc.LookupFunc = pgxLookup
	conn, err := pgx.ConnectConfig(ctx, cc)
	if err != nil {
		return err
	}
	defer func() { _ = conn.Close(ctx) }()
	tag, err := conn.Exec(ctx, `UPDATE sessions SET idle_expires_at = now() + interval '8 hours',
		absolute_expires_at = now() + interval '12 hours' WHERE id IN ($1, $2)`, SessionA, SessionB)
	if err == nil && tag.RowsAffected() != 2 {
		err = fmt.Errorf("refreshed %d of 2 fixture sessions", tag.RowsAffected())
	}
	return err
}

// New opens a fresh database for one test and drops it when the test ends.
func New(t testing.TB) *DB {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	d, err := Open(ctx, ConfigFromEnv())
	if err != nil {
		t.Fatalf("testdb: %v", err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		defer cancel()
		if err := d.Close(ctx); err != nil {
			t.Errorf("testdb: %v", err)
		}
	})
	return d
}

// Pool returns a pool whose sessions run as role. The pool checks current_user
// on every new connection, so a test can never run as the superuser by mistake.
func (d *DB) Pool(t testing.TB, role Role) *pgxpool.Pool {
	t.Helper()
	if role < App || role > Mailer {
		t.Fatalf("testdb: unknown role %v", role)
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if p, ok := d.pools[role]; ok {
		return p
	}
	p, err := pgxpool.NewWithConfig(context.Background(), d.PoolConfig(t, role))
	if err != nil {
		t.Fatalf("testdb: %v", err)
	}
	d.pools[role] = p
	return p
}

// PoolConfig is a pool configuration for role on this database: the pinned
// loopback resolver, and a current_user check on every new connection. Callers
// may add their own hooks (the data-access layer adds its connection reset);
// an AfterConnect they set must call the one returned here.
func (d *DB) PoolConfig(t testing.TB, role Role) *pgxpool.Config {
	t.Helper()
	if role < App || role > Mailer {
		t.Fatalf("testdb: unknown role %v", role)
	}
	pc, err := pgxpool.ParseConfig(d.cfg.connString(d.name, role.String()))
	if err != nil {
		t.Fatalf("testdb: %v", err)
	}
	pc.ConnConfig.LookupFunc = pgxLookup
	if Tracer != nil {
		pc.ConnConfig.Tracer = Tracer
	}
	want := role.String()
	pc.AfterConnect = func(ctx context.Context, c *pgx.Conn) error {
		var got string
		if err := c.QueryRow(ctx, "SELECT current_user").Scan(&got); err != nil {
			return err
		}
		if got != want {
			return fmt.Errorf("testdb: connection runs as %q, want %q", got, want)
		}
		return nil
	}
	return pc
}

// Owner is Pool(t, OwnerRole): the migration owner, for setup through owner functions.
func (d *DB) Owner(t testing.TB) *pgxpool.Pool { return d.Pool(t, OwnerRole) }

// Close closes the pools and drops the database, after the guard checks again.
func (d *DB) Close(ctx context.Context) error {
	d.mu.Lock()
	for r, p := range d.pools {
		p.Close()
		delete(d.pools, r)
	}
	d.mu.Unlock()
	if err := CheckName(d.name); err != nil {
		return err
	}
	admin, err := checkedAdmin(ctx, d.cfg)
	if err != nil {
		return err
	}
	defer func() { _ = admin.Close(ctx) }()
	if _, err := admin.Exec(ctx, fmt.Sprintf("DROP DATABASE IF EXISTS %s WITH (FORCE)", pgx.Identifier{d.name}.Sanitize())); err != nil {
		return fmt.Errorf("drop %s: %w", d.name, err)
	}
	return nil
}

// Exists reports whether a database exists on the verified local cluster.
func Exists(t testing.TB, name string) bool {
	t.Helper()
	ctx := context.Background()
	admin, err := checkedAdmin(ctx, ConfigFromEnv())
	if err != nil {
		t.Fatalf("testdb: %v", err)
	}
	defer func() { _ = admin.Close(ctx) }()
	var ok bool
	if err := admin.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)", name).Scan(&ok); err != nil {
		t.Fatalf("testdb: %v", err)
	}
	return ok
}
