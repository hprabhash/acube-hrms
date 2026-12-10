package db

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/netip"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
)

// Auth runs the unauthenticated identity functions on the acube_auth pool, never bound
// (db/queries/identity.sql; TENANT_CONTEXT_DESIGN §11.2). acube_auth holds no tenant-table
// privilege, so every call is a SECURITY DEFINER function.
type Auth struct{ pool *pgxpool.Pool }

// NewAuth wraps an acube_auth pool configured with Configure.
func NewAuth(pool *pgxpool.Pool) *Auth { return &Auth{pool: pool} }

const findSignInAccountSQL = `SELECT user_id::text, user_status, coalesce(password_hash, ''), coalesce(set_epoch, 0), locked_until
	FROM app.find_sign_in_account($1)`

// FindSignInAccounts returns every account the identifier names in an active company. The
// identifiers are unique across the platform (BR-AUTH-004), so a caller treats anything but
// exactly one row as no account.
func (a *Auth) FindSignInAccounts(ctx context.Context, identifier string) ([]identity.PasswordAccount, error) {
	rows, err := a.pool.Query(ctx, findSignInAccountSQL, identifier)
	if err != nil {
		return nil, fmt.Errorf("db: find sign-in account: %w", err)
	}
	accts, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (identity.PasswordAccount, error) {
		var p identity.PasswordAccount
		err := r.Scan(&p.UserID, &p.Status, &p.PasswordHash, &p.SetEpoch, &p.LockedUntil)
		return p, err
	})
	if err != nil {
		return nil, fmt.Errorf("db: find sign-in account: %w", err)
	}
	return accts, nil
}

// RecordSignInFailure counts a failed attempt against the account, applies the company's
// lockout and writes auth.sign_in_failed (Gate 1 F2). An unknown account records nothing.
func (a *Auth) RecordSignInFailure(ctx context.Context, userID, requestID string) error {
	if _, err := a.pool.Exec(ctx, `SELECT app.auth_record_sign_in_failure($1::uuid, $2::text)`, userID, nullable(requestID)); err != nil {
		return fmt.Errorf("db: record sign-in failure: %w", err)
	}
	return nil
}

// SignInOutcome is app.auth_sign_in's decision.
type SignInOutcome struct {
	Session           bool // false: a two-step challenge
	SessionToken      string
	ChallengeToken    string
	TwoStepVerified   bool
	EnrolmentRequired bool
}

// ErrSignInRefused means the database refused the assertion or the account: auth_sign_in
// returned no row.
var ErrSignInRefused = errors.New("db: sign-in refused")

const signInSQL = `SELECT outcome, coalesce(session_token, ''), coalesce(challenge_token, ''), two_step_verified, enrolment_required
	FROM app.auth_sign_in(` + assertionRow + `, $13, $14::text, $15::inet, $16::text)`

// assertionRow passes an identity.Assertion as app.assertion (parameters $1 to $12).
const assertionRow = `ROW($1::int, $2::text, $3::uuid, $4::uuid, $5::text, $6::text, $7::text, $8::text, $9::text, $10::bigint, $11::bigint, $12::bytea)::app.assertion`

func assertionArgs(x identity.Assertion) []any {
	return []any{x.V, x.Kid, x.AID, x.Sub, x.AMR, x.CV, x.Aud, x.Purpose, x.Ctx, x.Iat, x.Exp, x.MAC}
}

// SignIn consumes a sign-in assertion and creates a session or a two-step challenge.
func (a *Auth) SignIn(ctx context.Context, x identity.Assertion, keep bool, trustedDevice string, ip netip.Addr, userAgent string) (SignInOutcome, error) {
	args := append(assertionArgs(x), keep, nullable(trustedDevice), addr(ip), nullable(userAgent))
	var o SignInOutcome
	var outcome string
	err := a.pool.QueryRow(ctx, signInSQL, args...).Scan(&outcome, &o.SessionToken, &o.ChallengeToken, &o.TwoStepVerified, &o.EnrolmentRequired)
	if errors.Is(err, pgx.ErrNoRows) {
		return SignInOutcome{}, ErrSignInRefused
	}
	if err != nil {
		return SignInOutcome{}, fmt.Errorf("db: sign in: %w", err)
	}
	o.Session = outcome == "session"
	return o, nil
}

func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func addr(a netip.Addr) any {
	if !a.IsValid() {
		return nil
	}
	return a.String()
}

// SessionView is what the session body (contract Session) needs from the database, read
// under the session's own binding.
type SessionView struct {
	UserID, Email, DisplayName string
	Employee                   *PersonRef
	OrganizationName, Timezone string
	Permissions                []Grant
	TwoStepEnabled             bool
	IdleExpiresAt              time.Time
	AbsoluteExpiresAt          time.Time
}

// PersonRef is an employee's display fields.
type PersonRef struct{ ID, EmployeeCode, DisplayName string }

// Grant is one effective permission. Scope is "all" or "branch" (with BranchIDs): the
// database records branch scope only (IMP-048).
type Grant struct {
	Code      string
	Scope     string
	BranchIDs []string
}

// LoadSession reads the bound user's session body. Row-level security limits every read to
// the bound company.
func LoadSession(ctx context.Context, tx Tx, b Binding) (SessionView, error) {
	v := SessionView{UserID: b.UserID, IdleExpiresAt: b.IdleExpiresAt, AbsoluteExpiresAt: b.AbsoluteExpiresAt}
	err := tx.QueryRow(ctx, `SELECT u.email, u.display_name, t.name, t.timezone,
	       EXISTS (SELECT 1 FROM mfa_totp_factors m WHERE m.tenant_id = u.tenant_id AND m.user_id = u.id AND m.confirmed_at IS NOT NULL)
	  FROM users u JOIN tenants t ON t.id = u.tenant_id
	 WHERE u.tenant_id = $1::uuid AND u.id = $2::uuid`, b.TenantID, b.UserID).
		Scan(&v.Email, &v.DisplayName, &v.OrganizationName, &v.Timezone, &v.TwoStepEnabled)
	if err != nil {
		return SessionView{}, fmt.Errorf("db: load session user: %w", err)
	}
	var e PersonRef
	err = tx.QueryRow(ctx, `SELECT id::text, employee_code,
	       coalesce(nullif(btrim(preferred_name), ''), first_name || ' ' || last_name)
	  FROM employees WHERE tenant_id = $1::uuid AND user_id = $2::uuid`, b.TenantID, b.UserID).Scan(&e.ID, &e.EmployeeCode, &e.DisplayName)
	switch {
	case err == nil:
		v.Employee = &e
	case !errors.Is(err, pgx.ErrNoRows):
		return SessionView{}, fmt.Errorf("db: load session employee: %w", err)
	}
	rows, err := tx.Query(ctx, `SELECT rp.permission_code, ur.all_branches,
	       coalesce(array_agg(urb.branch_id::text) FILTER (WHERE urb.branch_id IS NOT NULL), '{}')
	  FROM user_roles ur
	  JOIN role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
	  LEFT JOIN user_role_branches urb ON urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
	 WHERE ur.tenant_id = $1::uuid AND ur.user_id = $2::uuid AND rp.grant_kind = 'use'
	 GROUP BY rp.permission_code, ur.id, ur.all_branches`, b.TenantID, b.UserID)
	if err != nil {
		return SessionView{}, fmt.Errorf("db: load session grants: %w", err)
	}
	grants, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (rawGrant, error) {
		var g rawGrant
		return g, r.Scan(&g.Code, &g.All, &g.Branches)
	})
	if err != nil {
		return SessionView{}, fmt.Errorf("db: load session grants: %w", err)
	}
	v.Permissions = mergeGrants(grants)
	return v, nil
}

// rawGrant is one role's grant of one permission.
type rawGrant struct {
	Code     string
	All      bool
	Branches []string
}

// mergeGrants combines one permission held through several roles: "all" wins, otherwise the
// union of branches. Codes and branches are sorted, for a stable body.
func mergeGrants(in []rawGrant) []Grant {
	all := map[string]bool{}
	branches := map[string]map[string]bool{}
	for _, g := range in {
		if branches[g.Code] == nil {
			branches[g.Code] = map[string]bool{}
		}
		all[g.Code] = all[g.Code] || g.All
		for _, b := range g.Branches {
			branches[g.Code][b] = true
		}
	}
	out := make([]Grant, 0, len(branches))
	for code, bs := range branches {
		g := Grant{Code: code, Scope: "all", BranchIDs: []string{}}
		if !all[code] {
			g.Scope = "branch"
			g.BranchIDs = append([]string{}, slices.Sorted(maps.Keys(bs))...) // never nil: branchIds is a required array
		}
		out = append(out, g)
	}
	slices.SortFunc(out, func(a, b Grant) int { return strings.Compare(a.Code, b.Code) })
	return out
}

// RecordAudit writes an application audit event as the bound user (RecordAudit in
// db/queries/audit.sql). The database sets the ID, time and address; it refuses names it
// writes itself and any actor but the bound user.
func RecordAudit(ctx context.Context, tx Tx, b Binding, action, entityType, entityID, requestID string) error {
	_, err := tx.Exec(ctx, `INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, request_id, details)
		VALUES ($1::uuid, 'user', $2::uuid, $3, $4, $5::uuid, $6, '{}')`, b.TenantID, b.UserID, action, entityType, nullable(entityID), nullable(requestID))
	if err != nil {
		return fmt.Errorf("db: record audit: %w", err)
	}
	return nil
}

// TouchDue reports whether the bound session's idle expiry should be extended: more than half
// of the company's longer idle window has passed. app_touch_session picks the user's own
// window, which is never longer, so this touches at least as often as the design asks
// (TENANT_CONTEXT_DESIGN §8, `app_touch_session`; IMP-049).
func TouchDue(ctx context.Context, tx Tx, b Binding) (bool, error) {
	var due bool
	err := tx.QueryRow(ctx, `SELECT $2::timestamptz - now() <
		make_interval(mins => greatest(idle_timeout_minutes, idle_timeout_privileged_minutes)) / 2
		FROM organization_settings WHERE tenant_id = $1::uuid`, b.TenantID, b.IdleExpiresAt).Scan(&due)
	if err != nil {
		return false, fmt.Errorf("db: touch due: %w", err)
	}
	return due, nil
}

// TouchSession extends the bound session's idle expiry (app_touch_session); the caller commits.
func TouchSession(ctx context.Context, tx Tx) error {
	if _, err := tx.Exec(ctx, `SELECT app.app_touch_session()`); err != nil {
		return fmt.Errorf("db: touch session: %w", err)
	}
	return nil
}

// SignOut revokes the bound session (app_sign_out); the caller commits.
func SignOut(ctx context.Context, tx Tx) error {
	if _, err := tx.Exec(ctx, `SELECT app.app_sign_out()`); err != nil {
		return fmt.Errorf("db: sign out: %w", err)
	}
	return nil
}
