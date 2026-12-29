package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/netip"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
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

// RecordUnknownSignIn reports a sign-in for an account that does not exist, by client address,
// for the platform's unknown-account alert (Z-09c, D-08). The database keeps the address hashed.
func (a *Auth) RecordUnknownSignIn(ctx context.Context, addr string) error {
	if _, err := a.pool.Exec(ctx, `SELECT app.auth_record_unknown_sign_in($1)`, addr); err != nil {
		return fmt.Errorf("db: record unknown sign-in: %w", err)
	}
	return nil
}

// RecordDenial reports a signed-in session's refused request and its client address, for the
// company's repeated-denials alert (Z-09c, D-08). An unknown or ended session is not counted.
func (a *Auth) RecordDenial(ctx context.Context, token, addr string) error {
	if _, err := a.pool.Exec(ctx, `SELECT app.auth_record_denial($1, $2)`, token, addr); err != nil {
		return fmt.Errorf("db: record denial: %w", err)
	}
	return nil
}

// RecordBindingRefusal reports a request the database refused across companies, for the
// platform's urgent alert (Z-09c, D-08).
func (a *Auth) RecordBindingRefusal(ctx context.Context, token string) error {
	if _, err := a.pool.Exec(ctx, `SELECT app.auth_record_binding_refusal($1)`, token); err != nil {
		return fmt.Errorf("db: record binding refusal: %w", err)
	}
	return nil
}

// RehashPassword stores a stronger hash of the same password after a password sign-in (KL-46),
// with the sign-in's rehash proof. false: the database refused (a change since the sign-in, a
// used proof); nothing changed.
func (a *Auth) RehashPassword(ctx context.Context, proof identity.Assertion, hash string) (bool, error) {
	var ok bool
	args := append(assertionArgs(proof), hash)
	if err := a.pool.QueryRow(ctx, `SELECT app.auth_rehash_password(`+assertionRow+`, $13::text)`, args...).Scan(&ok); err != nil {
		return false, fmt.Errorf("db: rehash password: %w", err)
	}
	return ok, nil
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
	ManagesTeam                bool // a current direct report (D-01, app.bound_user_manages_team)
	TwoStepRequired            bool // the user's roles require two-step (Z-13, app.bound_user_requires_two_step)
	IdleExpiresAt              time.Time
	AbsoluteExpiresAt          time.Time
	// FormerUntil is when a former employee's read-only access closes (Z-27f); nil otherwise.
	FormerUntil *time.Time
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
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_manages_team(), app.bound_user_requires_two_step()`).Scan(&v.ManagesTeam, &v.TwoStepRequired); err != nil {
		return SessionView{}, fmt.Errorf("db: load session team and two-step: %w", err)
	}
	if b.Former {
		// Z-27f: a former employee holds no permission and no team; the menus show their own
		// records only, and every other call is refused at the binding (authn.FormerAllowed).
		var until time.Time
		if err := tx.QueryRow(ctx, `SELECT max(expires_at) FROM former_employee_access
			WHERE tenant_id = $1::uuid AND user_id = $2::uuid AND ended_at IS NULL AND expires_at > now()`, b.TenantID, b.UserID).Scan(&until); err != nil {
			return SessionView{}, fmt.Errorf("db: load former access: %w", err)
		}
		until = until.UTC()
		v.FormerUntil, v.Permissions, v.ManagesTeam, v.TwoStepRequired = &until, nil, false, false
	}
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

// RecordAuditDetails is RecordAudit with details, such as the reason a user gave. Details
// never hold secrets or the sensitive values themselves.
func RecordAuditDetails(ctx context.Context, tx Tx, b Binding, action, entityType, entityID, requestID string, details map[string]string) error {
	d, err := json.Marshal(details)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, request_id, details)
		VALUES ($1::uuid, 'user', $2::uuid, $3, $4, $5::uuid, $6, $7::jsonb)`, b.TenantID, b.UserID, action, entityType, nullable(entityID), nullable(requestID), string(d))
	return err
}

// RecordSensitiveRead is RecordAuditDetails for a read of bank details, PAN, Aadhaar, salary, a
// payslip or a document (owner decision D-80 (4)): the event is marked with kind unless subject,
// the employee read, is the caller themself; an empty subject is a read of other people's records
// (a list), always marked. The database lets only the read actions of app.sensitive_read_actions
// carry each kind. details may be nil.
func RecordSensitiveRead(ctx context.Context, tx Tx, b Binding, action, entityType, entityID, requestID, kind, subject string, details map[string]string) error {
	if details == nil {
		details = map[string]string{}
	}
	d, err := json.Marshal(details)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, request_id, details, sensitive)
		VALUES ($1::uuid, 'user', $2::uuid, $3, $4, $5::uuid, $6, $7::jsonb,
		        CASE WHEN $9::uuid IS NOT NULL AND EXISTS (SELECT 1 FROM employees e WHERE e.id = $9::uuid AND e.user_id = $2::uuid) THEN NULL ELSE $8 END)`,
		b.TenantID, b.UserID, action, entityType, nullable(entityID), nullable(requestID), string(d), kind, nullable(subject))
	if err != nil {
		return fmt.Errorf("db: record sensitive read: %w", err)
	}
	return nil
}

// AuditChange is one field of a company settings change, with its value before and after; never a
// person's data, a secret or a sensitive value.
type AuditChange struct {
	Field  string `json:"field"`
	Before any    `json:"before"`
	After  any    `json:"after"`
}

// RecordAuditChanges is RecordAuditDetails with the changed settings' values (audit_events.changes).
func RecordAuditChanges(ctx context.Context, tx Tx, b Binding, action, entityType, entityID, requestID string, details map[string]string, changes []AuditChange) error {
	if len(changes) == 0 {
		return RecordAuditDetails(ctx, tx, b, action, entityType, entityID, requestID, details)
	}
	if details == nil {
		details = map[string]string{}
	}
	d, err := json.Marshal(details)
	if err != nil {
		return err
	}
	c, err := json.Marshal(changes)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, request_id, details, changes)
		VALUES ($1::uuid, 'user', $2::uuid, $3, $4, $5::uuid, $6, $7::jsonb, $8::jsonb)`,
		b.TenantID, b.UserID, action, entityType, nullable(entityID), nullable(requestID), string(d), string(c))
	if err != nil {
		return fmt.Errorf("db: record audit changes: %w", err)
	}
	return nil
}

// TouchDue reports whether the bound session's idle expiry should be extended: more than half
// of the company's longer idle window has passed. app_touch_session picks the user's own
// window, which is never longer, so this touches at least as often as the design asks
// (TENANT_CONTEXT_DESIGN §8, `app_touch_session`; IMP-049).
//
// presence says whether the user's last activity (user_presence, D-80 (2)) is over 2 minutes old
// or unknown, so that NotePresence is due: one query answers both, and a read writes neither in
// all but one request in 2 minutes.
func TouchDue(ctx context.Context, tx Tx, b Binding) (touch, presence bool, err error) {
	err = tx.QueryRow(ctx, `SELECT $2::timestamptz - now() <
		make_interval(mins => greatest(idle_timeout_minutes, idle_timeout_privileged_minutes)) / 2,
		coalesce((SELECT p.seen_at < now() - interval '2 minutes' FROM user_presence p
		          WHERE p.tenant_id = $1::uuid AND p.user_id = app.current_user_id()), true)
		FROM organization_settings WHERE tenant_id = $1::uuid`, b.TenantID, b.IdleExpiresAt).Scan(&touch, &presence)
	if err != nil {
		return false, false, fmt.Errorf("db: touch due: %w", err)
	}
	return touch, presence, nil
}

// NotePresence records that the bound user is active now (app_note_presence; D-80 (2)); the
// caller commits.
func NotePresence(ctx context.Context, tx Tx) error {
	if _, err := tx.Exec(ctx, `SELECT app.app_note_presence()`); err != nil {
		return fmt.Errorf("db: note presence: %w", err)
	}
	return nil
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

// TwoStepContext is a live challenge's authenticator, from app.auth_two_step_context.
type TwoStepContext struct {
	ChallengeID      string
	UserID           string
	SecretCiphertext []byte
	LockedUntil      *time.Time
	ConfirmedEpoch   int64
}

// TwoStepDone is a completed challenge: a two-step-verified session, and a trusted-device
// token when one was asked for and the company allows it.
type TwoStepDone struct {
	SessionToken       string
	TrustedDeviceToken string
}

// CompleteTwoStepRecovery completes a challenge with a recovery code
// (auth_complete_two_step_recovery). A wrong code is counted and audited by the database.
func (a *Auth) CompleteTwoStepRecovery(ctx context.Context, challenge, code string, trust bool, ip netip.Addr, userAgent, requestID string) (TwoStepDone, error) {
	return a.complete(ctx, `SELECT session_token, coalesce(trusted_device_token, '') FROM app.auth_complete_two_step_recovery($1, $2, $3, $4, $5, $6)`,
		[]any{challenge, code, trust, addr(ip), nullable(userAgent), nullable(requestID)})
}

func (a *Auth) complete(ctx context.Context, sql string, args []any) (TwoStepDone, error) {
	var d TwoStepDone
	err := a.pool.QueryRow(ctx, sql, args...).Scan(&d.SessionToken, &d.TrustedDeviceToken)
	if errors.Is(err, pgx.ErrNoRows) {
		return TwoStepDone{}, ErrSignInRefused
	}
	if err != nil {
		return TwoStepDone{}, fmt.Errorf("db: complete two-step: %w", err)
	}
	return d, nil
}

// TwoStepLockClass is the advisory-lock class serialising one user's TOTP attempts
// (pg_advisory_xact_lock(TwoStepLockClass, hashtext(user_id))). No other advisory lock exists.
const TwoStepLockClass int32 = 0x2f51

// TwoStepVerdict is the caller's judgement of a code against a challenge's authenticator.
type TwoStepVerdict int

const (
	// CodeValid: the assertion is signed; the database consumes it.
	CodeValid TwoStepVerdict = iota
	// CodeWrong: counted and audited (auth_record_two_step_failure).
	CodeWrong
	// SecretUnusable: refused without counting against the user.
	SecretUnusable
)

type querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

func twoStepContext(ctx context.Context, q querier, challenge string) (*TwoStepContext, error) {
	var c TwoStepContext
	err := q.QueryRow(ctx, `SELECT challenge_id::text, user_id::text, secret_ciphertext, locked_until, confirmed_epoch
		FROM app.auth_two_step_context($1)`, challenge).Scan(&c.ChallengeID, &c.UserID, &c.SecretCiphertext, &c.LockedUntil, &c.ConfirmedEpoch)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: two-step context: %w", err)
	}
	return &c, nil
}

// TwoStepAttempt runs one TOTP attempt serialised per user (CX-S2W4-1). In one transaction on
// the acube_auth pool it tries the user's advisory lock (refusing at once if another attempt
// holds it), re-reads the challenge's authenticator
// under it (so failures committed by parallel attempts, and a lock they set, are seen), lets
// check judge the code, then records a failure or has the database consume the assertion
// (auth_complete_two_step). Parallel guesses therefore cannot outrun the 3-attempt lock.
// ErrSignInRefused covers every refusal.
func (a *Auth) TwoStepAttempt(ctx context.Context, challenge, requestID string, trust bool, ip netip.Addr, userAgent string,
	check func(*TwoStepContext) (identity.Assertion, TwoStepVerdict)) (TwoStepDone, error) {
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return TwoStepDone{}, fmt.Errorf("db: begin two-step: %w", err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()

	c, err := twoStepContext(ctx, tx, challenge)
	if err != nil || c == nil {
		return TwoStepDone{}, refusedOr(err)
	}
	// Try, never wait: an attempt that finds the user's lock held is refused at once, so
	// parallel submissions cannot queue up holding pool connections (CX-S2W4-3).
	var locked bool
	if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock($1, hashtext($2))`, TwoStepLockClass, c.UserID).Scan(&locked); err != nil {
		return TwoStepDone{}, fmt.Errorf("db: two-step lock: %w", err)
	}
	if !locked {
		return TwoStepDone{}, ErrSignInRefused
	}
	if c, err = twoStepContext(ctx, tx, challenge); err != nil || c == nil {
		return TwoStepDone{}, refusedOr(err)
	}
	x, verdict := check(c)
	switch verdict {
	case CodeWrong:
		if _, err := tx.Exec(ctx, `SELECT app.auth_record_two_step_failure($1, $2)`, challenge, nullable(requestID)); err != nil {
			return TwoStepDone{}, fmt.Errorf("db: record two-step failure: %w", err)
		}
		if err := tx.Commit(ctx); err != nil {
			return TwoStepDone{}, fmt.Errorf("db: commit two-step failure: %w", err)
		}
		return TwoStepDone{}, ErrSignInRefused
	case SecretUnusable:
		return TwoStepDone{}, ErrSignInRefused
	}
	args := append(assertionArgs(x), challenge, trust, addr(ip), nullable(userAgent))
	var d TwoStepDone
	err = tx.QueryRow(ctx, `SELECT session_token, coalesce(trusted_device_token, '') FROM app.auth_complete_two_step($13, `+assertionRow+`, $14, $15, $16)`,
		args...).Scan(&d.SessionToken, &d.TrustedDeviceToken)
	if errors.Is(err, pgx.ErrNoRows) {
		return TwoStepDone{}, ErrSignInRefused
	}
	if err != nil {
		return TwoStepDone{}, fmt.Errorf("db: complete two-step: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return TwoStepDone{}, fmt.Errorf("db: commit two-step: %w", err)
	}
	return d, nil
}

func refusedOr(err error) error {
	if err != nil {
		return err
	}
	return ErrSignInRefused
}

// RecordReauthFailure counts a wrong re-authentication of a live session toward the account's
// lockout (D-04): "password" toward the sign-in counter, "totp" toward the authenticator's. It
// reports whether the failure started a lock, in which case every session of the person has been
// revoked.
func (a *Auth) RecordReauthFailure(ctx context.Context, sessionToken, method, requestID string) (bool, error) {
	var locked bool
	if err := a.pool.QueryRow(ctx, `SELECT app.auth_record_reauth_failure($1, $2, $3)`, sessionToken, method, nullable(requestID)).Scan(&locked); err != nil {
		return false, fmt.Errorf("db: record re-authentication failure: %w", err)
	}
	return locked, nil
}

// IPAllowed reports whether the user's company lets a web session start from ip (D-52, IMP-393;
// app.auth_ip_allowed): true unless the company's IP allow-list is on and no range covers it.
func (a *Auth) IPAllowed(ctx context.Context, userID string, ip netip.Addr) (bool, error) {
	var ok bool
	if err := a.pool.QueryRow(ctx, `SELECT app.auth_ip_allowed($1::uuid, $2::inet)`, userID, addr(ip)).Scan(&ok); err != nil {
		return false, fmt.Errorf("db: ip allowed: %w", err)
	}
	return ok, nil
}

// RecordNetworkRefusal records a sign-in refused for its address (auth.sign_in_network_refused,
// unauthenticated actor; D-52).
func (a *Auth) RecordNetworkRefusal(ctx context.Context, userID, requestID string) error {
	if _, err := a.pool.Exec(ctx, `SELECT app.auth_record_unauthenticated_event('auth.sign_in_network_refused', $1::uuid, $2::text)`,
		userID, nullable(requestID)); err != nil {
		return fmt.Errorf("db: record network refusal: %w", err)
	}
	return nil
}
