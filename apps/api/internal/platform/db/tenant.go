// Package db is the only way the API reaches tenant data (design section 7;
// ROADMAP §4 item 1). Every tenant call opens a read-write transaction whose
// first statement is app.bind_session with the raw session cookie as a bound
// parameter; the database then decides the company and user. There is no other
// exported way to obtain a tenant connection.
package db

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNoSession means the token names no valid session: unknown, revoked or
// expired, a disabled user or a suspended company. Callers answer 401.
var ErrNoSession = errors.New("db: no valid session")

// Mode states whether a call may change data.
type Mode int

const (
	// Read rolls the transaction back even on success: nothing it did persists,
	// and no commit flush is paid (design section 7, step 4).
	Read Mode = iota
	// Write commits when the function returns nil.
	Write
)

// Tx is what a tenant function may do with its transaction: run statements.
// It cannot commit, roll back or reach the connection. It matches the DBTX
// interface sqlc generates for pgx v5.
type Tx interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Binding is what app.bind_session returned: the database's decision.
type Binding struct {
	TenantID          string
	UserID            string
	SessionID         string
	MFAVerifiedAt     *time.Time
	KeepSignedIn      bool
	IdleExpiresAt     time.Time
	AbsoluteExpiresAt time.Time
	// Former is a former employee's read-only access (Z-27f, D-14 (3)): their last working day
	// has ended and HR gave them access for a limited time (app.bound_session_former).
	Former bool
	// ReadOnly is a company past its trial and 14 days of grace (Z-50b, D-33 (3);
	// app.current_tenant_read_only): changes are refused until a platform administrator extends
	// or clears the trial.
	ReadOnly bool
}

// Session tokens are 64 lowercase hex characters (app.token_hash).
var tokenRE = regexp.MustCompile(`\A[0-9a-f]{64}\z`)

// Tenant runs functions bound to a session, on the acube_app pool.
type Tenant struct{ pool *pgxpool.Pool }

// NewTenant wraps an acube_app pool configured with Configure.
func NewTenant(pool *pgxpool.Pool) *Tenant { return &Tenant{pool: pool} }

const bindSQL = `SELECT tenant_id::text, user_id::text, session_id::text, mfa_verified_at,
	keep_signed_in, idle_expires_at, absolute_expires_at, app.bound_session_former(), app.current_tenant_read_only() FROM app.bind_session($1)`

// deliveryBindSQL binds a scheduled report's delivery session (Z-92a2; owner decision D-40;
// ADR-014): one use, by the worker, never a sign-in session.
const deliveryBindSQL = `SELECT tenant_id::text, user_id::text, session_id::text, mfa_verified_at,
	keep_signed_in, idle_expires_at, absolute_expires_at, false, app.current_tenant_read_only() FROM app.bind_report_delivery($1)`

// Do binds a transaction to the session named by token and runs fn in it. A
// malformed token is refused without a database call. fn's error is returned
// as is, after a rollback; a panic rolls back and propagates.
func (t *Tenant) Do(ctx context.Context, token string, mode Mode, fn func(context.Context, Tx, Binding) error) (err error) {
	return t.do(ctx, bindSQL, token, mode, fn)
}

// DoDelivery binds a transaction to a scheduled report's delivery session and runs fn in it, then
// commits (Z-92a2, ADR-014). The database refuses the token unless it is an unused delivery session
// of a recipient who still needs no two-step verification; a sign-in token is refused too.
func (t *Tenant) DoDelivery(ctx context.Context, token string, fn func(context.Context, Tx, Binding) error) error {
	return t.do(ctx, deliveryBindSQL, token, Write, fn)
}

func (t *Tenant) do(ctx context.Context, bind, token string, mode Mode, fn func(context.Context, Tx, Binding) error) (err error) {
	if !tokenRE.MatchString(token) {
		return ErrNoSession
	}
	tx, err := t.pool.BeginTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadWrite})
	if err != nil {
		return fmt.Errorf("db: begin: %w", err)
	}
	finished := false
	defer func() {
		if !finished {
			// A panic, or an early return below: never leave the transaction open.
			_ = tx.Rollback(context.WithoutCancel(ctx))
		}
	}()

	var b Binding
	if err := tx.QueryRow(ctx, bind, token).Scan(&b.TenantID, &b.UserID, &b.SessionID,
		&b.MFAVerifiedAt, &b.KeepSignedIn, &b.IdleExpiresAt, &b.AbsoluteExpiresAt, &b.Former, &b.ReadOnly); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			// A refused binding may have ended the user's access (AUTH-013, migration 00055:
			// their sessions revoked and the end audited); keep what the database decided.
			finished = true
			if err := tx.Commit(ctx); err != nil {
				return fmt.Errorf("db: commit refused binding: %w", err)
			}
			return ErrNoSession
		}
		return fmt.Errorf("db: bind session: %w", err)
	}
	if err := fn(ctx, tx, b); err != nil {
		return err
	}
	if mode == Write {
		if err := markIdempotency(ctx, tx); err != nil {
			return err
		}
		finished = true
		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("db: commit: %w", err)
		}
		return nil
	}
	finished = true
	if err := tx.Rollback(ctx); err != nil {
		return fmt.Errorf("db: rollback: %w", err)
	}
	return nil
}

// Configure prepares a pool configuration for any API role (acube_app,
// acube_auth, acube_platform). It replaces PrepareConn and AfterRelease, and
// keeps AfterConnect.
//   - No statement or description cache, and describe-exec mode, so no named
//     prepared statement outlives a request and DISCARD ALL cannot break a cache.
//   - DISCARD ALL before a connection is handed out: settings, prepared
//     statements, temporary state and advisory locks from earlier use are gone
//     (design G4).
//   - A connection released inside a transaction is destroyed, never reused.
func Configure(cfg *pgxpool.Config) {
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeDescribeExec
	cfg.ConnConfig.StatementCacheCapacity = 0
	cfg.ConnConfig.DescriptionCacheCapacity = 0
	cfg.PrepareConn = func(ctx context.Context, c *pgx.Conn) (bool, error) {
		if _, err := c.Exec(ctx, "DISCARD ALL"); err != nil {
			return false, nil // destroy it; the pool retries on a new connection
		}
		return true, nil
	}
	cfg.AfterRelease = func(c *pgx.Conn) bool {
		return !c.IsClosed() && c.PgConn().TxStatus() == 'I'
	}
}
