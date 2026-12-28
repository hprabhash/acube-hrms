package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
)

// Platform runs the platform zone's functions on the acube_platform pool (ADR-008, X-14; design
// sections 8 and 11.3). acube_platform holds no table privilege: every call is a SECURITY DEFINER
// function that checks the raw platform session token itself and writes the platform audit. No
// call binds a tenant session, and nothing here reads a company's people (X-23, PLAT-004).
// Each call is one statement, so each commits on its own: the E10 failure outcomes are committed
// with their counter and audit (U-10).
type Platform struct{ pool *pgxpool.Pool }

// NewPlatform wraps an acube_platform pool configured with Configure.
func NewPlatform(pool *pgxpool.Pool) *Platform { return &Platform{pool: pool} }

// PlatformAccount is app.platform_find_account's row, in the identity package's form.
func (p *Platform) FindAccount(ctx context.Context, email string) (*identity.PasswordAccount, error) {
	var a identity.PasswordAccount
	err := p.pool.QueryRow(ctx, `SELECT admin_id::text, status, coalesce(password_hash, ''), locked_until FROM app.platform_find_account($1)`, email).
		Scan(&a.UserID, &a.Status, &a.PasswordHash, &a.LockedUntil)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: platform account: %w", err)
	}
	return &a, nil
}

// RecordUnknownSignIn reports a platform sign-in for an account that does not exist, by client
// address, for the platform's unknown-account alert (Z-09c, D-08).
func (p *Platform) RecordUnknownSignIn(ctx context.Context, addr string) error {
	if _, err := p.pool.Exec(ctx, `SELECT app.platform_record_unknown_sign_in($1)`, addr); err != nil {
		return fmt.Errorf("db: record unknown platform sign-in: %w", err)
	}
	return nil
}

// RecordSignInFailure counts a wrong password against the platform admin (D22 lockout) and
// writes platform.sign_in_failed.
func (p *Platform) RecordSignInFailure(ctx context.Context, adminID string) error {
	if _, err := p.pool.Exec(ctx, `SELECT app.platform_record_sign_in_failure($1::uuid)`, adminID); err != nil {
		return fmt.Errorf("db: platform sign-in failure: %w", err)
	}
	return nil
}

// SignIn consumes a platform_sign_in assertion and opens an unverified platform session.
// ErrSignInRefused: the database refused (a lock, a disabled admin, a used assertion).
func (p *Platform) SignIn(ctx context.Context, x identity.Assertion, ip netip.Addr, userAgent string) (string, error) {
	args := append(assertionArgs(x), addr(ip), nullable(userAgent))
	var tok string
	err := p.pool.QueryRow(ctx, `SELECT session_token FROM app.platform_sign_in(`+assertionRow+`, $13::inet, $14::text)`, args...).Scan(&tok)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrSignInRefused
	}
	if err != nil {
		return "", fmt.Errorf("db: platform sign in: %w", err)
	}
	return tok, nil
}

// PlatformSessionView is the calling platform session (app.platform_session).
type PlatformSessionView struct {
	SessionID, AdminID, Email, DisplayName string
	Verified, Enrolled                     bool
	IdleExpiresAt, AbsoluteExpiresAt       time.Time
}

// Session reads a live platform session, or nil (none, revoked, expired, a disabled admin).
func (p *Platform) Session(ctx context.Context, token string) (*PlatformSessionView, error) {
	var v PlatformSessionView
	err := p.pool.QueryRow(ctx, `SELECT session_id::text, admin_id::text, email, display_name, two_step_verified, authenticator_confirmed,
		idle_expires_at, absolute_expires_at FROM app.platform_session($1)`, token).
		Scan(&v.SessionID, &v.AdminID, &v.Email, &v.DisplayName, &v.Verified, &v.Enrolled, &v.IdleExpiresAt, &v.AbsoluteExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: platform session: %w", err)
	}
	return &v, nil
}

// Touch records activity: the idle expiry moves on once half the window has passed.
func (p *Platform) Touch(ctx context.Context, token string) error {
	if _, err := p.pool.Exec(ctx, `SELECT app.platform_touch_session($1)`, token); err != nil {
		return fmt.Errorf("db: platform touch: %w", err)
	}
	return nil
}

// SignOut revokes the session (audited platform.signed_out).
func (p *Platform) SignOut(ctx context.Context, token string) error {
	if _, err := p.pool.Exec(ctx, `SELECT app.platform_sign_out($1)`, token); err != nil {
		return fmt.Errorf("db: platform sign out: %w", err)
	}
	return nil
}

// Enrolment outcomes of app.platform_start_totp_enrolment (E10, r5 C.2).
const (
	EnrolOK          = "ok"
	EnrolInvalidCode = "invalid_code"
	EnrolLocked      = "locked"
	EnrolConfirmed   = "confirmed"
	EnrolNoSession   = "no_session"
)

// StartEnrolment stores a pending authenticator secret if the enrolment code is the stored one;
// otherwise the outcome says why, and lockedUntil the lock's end when locked.
func (p *Platform) StartEnrolment(ctx context.Context, token, code string, ciphertext []byte) (outcome string, lockedUntil *time.Time, err error) {
	err = p.pool.QueryRow(ctx, `SELECT outcome, locked_until FROM app.platform_start_totp_enrolment($1, $2, $3)`, token, code, ciphertext).
		Scan(&outcome, &lockedUntil)
	if err != nil {
		return "", nil, fmt.Errorf("db: platform start enrolment: %w", err)
	}
	return outcome, lockedUntil, nil
}

// PlatformPendingTOTP is the pending authenticator of the session bound to the enrolment.
type PlatformPendingTOTP struct {
	AdminID          string
	SecretCiphertext []byte
	LockedUntil      *time.Time
}

// Pending reads the pending secret for the bound session, or nil.
func (p *Platform) Pending(ctx context.Context, token string) (*PlatformPendingTOTP, error) {
	var v PlatformPendingTOTP
	err := p.pool.QueryRow(ctx, `SELECT admin_id::text, secret_ciphertext, locked_until FROM app.platform_pending_totp($1)`, token).
		Scan(&v.AdminID, &v.SecretCiphertext, &v.LockedUntil)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: platform pending authenticator: %w", err)
	}
	return &v, nil
}

// ConfirmEnrolment consumes a platform_totp_enrol assertion: a new verified session and the
// recovery codes, or ErrSignInRefused.
func (p *Platform) ConfirmEnrolment(ctx context.Context, token string, x identity.Assertion) (string, []string, error) {
	var tok string
	var codes []string
	err := p.pool.QueryRow(ctx, `SELECT session_token, codes FROM app.platform_confirm_totp_enrolment($13, `+assertionRow+`)`,
		append(assertionArgs(x), token)...).Scan(&tok, &codes)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil, ErrSignInRefused
	}
	if err != nil {
		return "", nil, fmt.Errorf("db: platform confirm enrolment: %w", err)
	}
	return tok, codes, nil
}

// PlatformTwoStep is a confirmed authenticator's secret and lock (app.platform_two_step_context).
type PlatformTwoStep struct {
	SecretCiphertext []byte
	LockedUntil      *time.Time
}

// TwoStepContext reads the session's admin's confirmed authenticator, or nil.
func (p *Platform) TwoStepContext(ctx context.Context, token string) (*PlatformTwoStep, error) {
	var v PlatformTwoStep
	err := p.pool.QueryRow(ctx, `SELECT secret_ciphertext, locked_until FROM app.platform_two_step_context($1)`, token).
		Scan(&v.SecretCiphertext, &v.LockedUntil)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: platform two-step context: %w", err)
	}
	return &v, nil
}

// RecordTwoStepFailure counts a wrong authenticator code (D22) and writes platform.two_step_failed.
func (p *Platform) RecordTwoStepFailure(ctx context.Context, token string) error {
	if _, err := p.pool.Exec(ctx, `SELECT app.platform_record_two_step_failure($1)`, token); err != nil {
		return fmt.Errorf("db: platform two-step failure: %w", err)
	}
	return nil
}

// CompleteTwoStep consumes a platform_two_step assertion: a new verified session token, or
// ErrSignInRefused.
func (p *Platform) CompleteTwoStep(ctx context.Context, token string, x identity.Assertion) (string, error) {
	var tok *string
	err := p.pool.QueryRow(ctx, `SELECT app.platform_complete_two_step($13, `+assertionRow+`)`, append(assertionArgs(x), token)...).Scan(&tok)
	if err != nil {
		return "", fmt.Errorf("db: platform two-step: %w", err)
	}
	if tok == nil {
		return "", ErrSignInRefused
	}
	return *tok, nil
}

// CompleteTwoStepRecovery spends a recovery code (a wrong one is counted and audited by the
// database): a new verified session token, or ErrSignInRefused.
func (p *Platform) CompleteTwoStepRecovery(ctx context.Context, token, code string) (string, error) {
	var tok *string
	if err := p.pool.QueryRow(ctx, `SELECT app.platform_complete_two_step_recovery($1, $2)`, token, code).Scan(&tok); err != nil {
		return "", fmt.Errorf("db: platform recovery code: %w", err)
	}
	if tok == nil {
		return "", ErrSignInRefused
	}
	return *tok, nil
}

// RegenerateRecoveryCodes replaces the admin's recovery codes (verified sessions only); nil when refused.
func (p *Platform) RegenerateRecoveryCodes(ctx context.Context, token string) ([]string, error) {
	var codes []string
	if err := p.pool.QueryRow(ctx, `SELECT app.platform_regenerate_recovery_codes($1)`, token).Scan(&codes); err != nil {
		return nil, fmt.Errorf("db: platform recovery codes: %w", err)
	}
	return codes, nil
}

// TenantRecord is a company as the platform sees it: its record only.
type TenantRecord struct {
	ID, Name, Slug, Prefix, Status, Timezone string
	LegalName                                *string
	SuspendedAt                              *time.Time
	CreatedAt                                time.Time
	Demo                                     bool // D-86: a demo company, marked when created
}

const tenantCols = `id::text, name, legal_name, slug, employee_id_prefix, status, timezone, suspended_at, created_at, demo`

func scanTenant(r pgx.Row) (TenantRecord, error) {
	var t TenantRecord
	err := r.Scan(&t.ID, &t.Name, &t.LegalName, &t.Slug, &t.Prefix, &t.Status, &t.Timezone, &t.SuspendedAt, &t.CreatedAt, &t.Demo)
	return t, err
}

// ListTenants pages companies by ID (verified sessions only).
func (p *Platform) ListTenants(ctx context.Context, token string, status *string, afterID *string, size int) ([]TenantRecord, error) {
	rows, err := p.pool.Query(ctx, `SELECT `+tenantCols+` FROM app.platform_list_tenants($1, $2, $3::uuid, $4)`, token, status, afterID, size)
	if err != nil {
		return nil, fmt.Errorf("db: platform list tenants: %w", err)
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (TenantRecord, error) { return scanTenant(r) })
	if err != nil {
		return nil, fmt.Errorf("db: platform list tenants: %w", err)
	}
	return out, nil
}

// GetTenant reads one company, or nil.
func (p *Platform) GetTenant(ctx context.Context, token, id string) (*TenantRecord, error) {
	t, err := scanTenant(p.pool.QueryRow(ctx, `SELECT `+tenantCols+` FROM app.platform_get_tenant($1, $2::uuid)`, token, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: platform get tenant: %w", err)
	}
	return &t, nil
}

// PlatformNewTenant is createTenant's input.
type PlatformNewTenant struct {
	Name, Slug, Prefix, Timezone, AdminEmail, AdminName string
	LegalName                                           *string
	Demo                                                bool // D-86
}

// CreateTenant creates a company with its common data (D-85) and its first admin's invitation
// (app.platform_create_tenant); Demo marks it a demo company (D-86).
// Errors keep their SQL state for the handler: 23505 (slug or prefix in use, with the constraint
// name), ACB04 (refused, for example the first admin's address), 22023, ACB02.
func (p *Platform) CreateTenant(ctx context.Context, token string, t PlatformNewTenant) (string, error) {
	var id string
	err := p.pool.QueryRow(ctx, `SELECT app.platform_create_tenant($1, $2, $3, $4, $5, $6, $7, $8, $9)::text`,
		token, t.Name, t.LegalName, t.Slug, t.Prefix, t.Timezone, t.AdminEmail, t.AdminName, t.Demo).Scan(&id)
	if err != nil {
		return "", fmt.Errorf("db: platform create tenant: %w", err)
	}
	return id, nil
}

// StatusChange suspends or reactivates a company (app.platform_suspend_tenant or
// app.platform_reactivate_tenant): the typed outcome (done, or conflict no_change).
func (p *Platform) StatusChange(ctx context.Context, token, id, reason string, suspend bool) (outcome, code string, err error) {
	fn := "app.platform_reactivate_tenant"
	if suspend {
		fn = "app.platform_suspend_tenant"
	}
	var rc *string
	err = p.pool.QueryRow(ctx, `SELECT (o).outcome::text, (o).reason_code::text FROM (SELECT `+fn+`($1, $2::uuid, $3) AS o OFFSET 0) AS r`,
		token, id, reason).Scan(&outcome, &rc)
	if err != nil {
		return "", "", fmt.Errorf("db: platform status change: %w", err)
	}
	if rc != nil {
		code = *rc
	}
	return outcome, code, nil
}

// ReissueFirstAdmin re-issues the first admin's invitation; ACB04 when any condition is not met.
func (p *Platform) ReissueFirstAdmin(ctx context.Context, token, id string) error {
	if _, err := p.pool.Exec(ctx, `SELECT app.platform_reissue_first_admin_invitation($1, $2::uuid)`, token, id); err != nil {
		return fmt.Errorf("db: platform re-issue: %w", err)
	}
	return nil
}

// CompanyHealth is one company's overview row: the record's status and dates and counts only.
type CompanyHealth struct {
	ID, Name, Status                 string
	CreatedAt                        time.Time
	SuspendedAt, ReissueAvailableAt  *time.Time
	Employees, ActiveUsers, OpenReqs int64
	LastSignInOn                     *time.Time
	FirstAdminPending                bool
}

// Overview reads every company's aggregates (verified sessions only).
func (p *Platform) Overview(ctx context.Context, token string) ([]CompanyHealth, error) {
	rows, err := p.pool.Query(ctx, `SELECT id::text, name, status, created_at, suspended_at, employees, active_users, last_sign_in_on,
		open_requests, first_admin_pending, reissue_available_at FROM app.platform_overview($1)`, token)
	if err != nil {
		return nil, fmt.Errorf("db: platform overview: %w", err)
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (CompanyHealth, error) {
		var c CompanyHealth
		err := r.Scan(&c.ID, &c.Name, &c.Status, &c.CreatedAt, &c.SuspendedAt, &c.Employees, &c.ActiveUsers, &c.LastSignInOn,
			&c.OpenReqs, &c.FirstAdminPending, &c.ReissueAvailableAt)
		return c, err
	})
	if err != nil {
		return nil, fmt.Errorf("db: platform overview: %w", err)
	}
	return out, nil
}

// Posture is the platform's own accounts' security state.
type Posture struct{ Admins, WithTwoStep, Locked, FailedSignIns24h, Alerts24h, UrgentAlerts24h int64 }

// SecurityPosture reads it (verified sessions only); nil when refused.
func (p *Platform) SecurityPosture(ctx context.Context, token string) (*Posture, error) {
	var v Posture
	err := p.pool.QueryRow(ctx, `SELECT admins, admins_with_two_step, locked_admins, failed_sign_ins_24h, alerts_24h, urgent_alerts_24h
		FROM app.platform_security_posture($1)`, token).
		Scan(&v.Admins, &v.WithTwoStep, &v.Locked, &v.FailedSignIns24h, &v.Alerts24h, &v.UrgentAlerts24h)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: platform posture: %w", err)
	}
	return &v, nil
}

// PlatformEvent is one platform audit event.
type PlatformEvent struct {
	ID, Action           string
	OccurredAt           time.Time
	AdminID, AdminName   *string
	TenantID, TenantName *string
	Details              map[string]any
}

// AuditEvents pages the platform audit log, newest first (verified sessions only).
func (p *Platform) AuditEvents(ctx context.Context, token string, beforeID *string, size int) ([]PlatformEvent, error) {
	rows, err := p.pool.Query(ctx, `SELECT id::text, occurred_at, platform_user_id::text, admin_display_name, action,
		target_tenant_id::text, target_tenant_name, details FROM app.platform_list_audit_events($1, $2::uuid, $3)`, token, beforeID, size)
	if err != nil {
		return nil, fmt.Errorf("db: platform audit: %w", err)
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (PlatformEvent, error) {
		var e PlatformEvent
		var raw []byte
		if err := r.Scan(&e.ID, &e.OccurredAt, &e.AdminID, &e.AdminName, &e.Action, &e.TenantID, &e.TenantName, &raw); err != nil {
			return e, err
		}
		e.Details = map[string]any{}
		if len(raw) > 0 {
			if err := json.Unmarshal(raw, &e.Details); err != nil {
				return e, err
			}
		}
		return e, nil
	})
	if err != nil {
		return nil, fmt.Errorf("db: platform audit: %w", err)
	}
	return out, nil
}

// TenantLimits is a company's trial and seats (Z-50a; D-33): the state, the trial's last day and
// grace's, the seat limit and the seats used.
type TenantLimits struct {
	State                    string
	TrialEndsOn, GraceEndsOn *time.Time
	SeatLimit                *int
	SeatsUsed                int
}

// GetTenantLimits reads a company's limits (app.platform_tenant_limits); ACB04 when refused or absent.
func (p *Platform) GetTenantLimits(ctx context.Context, token, id string) (TenantLimits, error) {
	var l TenantLimits
	err := p.pool.QueryRow(ctx, `SELECT state, trial_ends_on, grace_ends_on, seat_limit, seats_used FROM app.platform_tenant_limits($1, $2::uuid)`, token, id).
		Scan(&l.State, &l.TrialEndsOn, &l.GraceEndsOn, &l.SeatLimit, &l.SeatsUsed)
	if err != nil {
		return l, fmt.Errorf("db: platform tenant limits: %w", err)
	}
	return l, nil
}

// SetTenantLimits sets both limits with a reason (app.platform_set_tenant_limits); 22023 for a
// value refused, ACB04 when refused or absent.
func (p *Platform) SetTenantLimits(ctx context.Context, token, id string, trialEndsOn *time.Time, seatLimit *int, reason string) error {
	if _, err := p.pool.Exec(ctx, `SELECT app.platform_set_tenant_limits($1, $2::uuid, $3::date, $4, $5)`, token, id, trialEndsOn, seatLimit, reason); err != nil {
		return fmt.Errorf("db: platform set tenant limits: %w", err)
	}
	return nil
}

// SecondAdminRequestRow is an open second-admin request as the platform sees it (KL-116): never
// the recipient's email or name.
type SecondAdminRequestRow struct {
	ID, TenantID, TenantName string
	CreatedAt, ExpiresAt     time.Time
}

// ListSecondAdminRequests reads open, unexpired requests after afterID (app.platform_list_second_admin_requests).
func (p *Platform) ListSecondAdminRequests(ctx context.Context, token string, afterID *string, size int) ([]SecondAdminRequestRow, error) {
	rows, err := p.pool.Query(ctx, `SELECT request_id::text, tenant_id::text, tenant_name, created_at, expires_at
		FROM app.platform_list_second_admin_requests($1, $2::uuid, $3)`, token, afterID, size)
	if err != nil {
		return nil, fmt.Errorf("db: platform list second-admin requests: %w", err)
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (SecondAdminRequestRow, error) {
		var x SecondAdminRequestRow
		err := r.Scan(&x.ID, &x.TenantID, &x.TenantName, &x.CreatedAt, &x.ExpiresAt)
		return x, err
	})
	if err != nil {
		return nil, fmt.Errorf("db: platform list second-admin requests: %w", err)
	}
	return out, nil
}

// FulfilSecondAdmin fulfils a request (app.platform_fulfil_second_admin_request): ACB04 when any
// condition is not met, ACB02 when a lifetime or the mailer key is not configured.
func (p *Platform) FulfilSecondAdmin(ctx context.Context, token, requestID string) error {
	if _, err := p.pool.Exec(ctx, `SELECT app.platform_fulfil_second_admin_request($1, $2::uuid)`, token, requestID); err != nil {
		return fmt.Errorf("db: platform fulfil second admin: %w", err)
	}
	return nil
}

// SuspensionRequestRow is a company suspension request as the platform sees it (KL-116): never
// who filed it or whom it concerns.
type SuspensionRequestRow struct {
	ID, TenantID, TenantName, ReasonCode, Status string
	CreatedAt                                    time.Time
}

// ListSuspensionRequests reads requests after afterID (app.platform_list_suspension_requests).
func (p *Platform) ListSuspensionRequests(ctx context.Context, token string, afterID *string, size int) ([]SuspensionRequestRow, error) {
	rows, err := p.pool.Query(ctx, `SELECT request_id::text, tenant_id::text, tenant_name, reason_code, created_at, status
		FROM app.platform_list_suspension_requests($1, $2::uuid, $3)`, token, afterID, size)
	if err != nil {
		return nil, fmt.Errorf("db: platform list suspension requests: %w", err)
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (SuspensionRequestRow, error) {
		var x SuspensionRequestRow
		err := r.Scan(&x.ID, &x.TenantID, &x.TenantName, &x.ReasonCode, &x.CreatedAt, &x.Status)
		return x, err
	})
	if err != nil {
		return nil, fmt.Errorf("db: platform list suspension requests: %w", err)
	}
	return out, nil
}

// DecideSuspension suspends the company from a request or dismisses it
// (app.platform_action_suspension_request or app.platform_dismiss_suspension_request): the typed
// outcome (done, or conflict already_decided or no_longer_eligible); ACB04 for an unknown request.
func (p *Platform) DecideSuspension(ctx context.Context, token, requestID string, suspend bool) (outcome, code string, err error) {
	fn := "app.platform_dismiss_suspension_request"
	if suspend {
		fn = "app.platform_action_suspension_request"
	}
	var rc *string
	err = p.pool.QueryRow(ctx, `SELECT (o).outcome::text, (o).reason_code::text FROM (SELECT `+fn+`($1, $2::uuid) AS o OFFSET 0) AS r`,
		token, requestID).Scan(&outcome, &rc)
	if err != nil {
		return "", "", fmt.Errorf("db: platform decide suspension: %w", err)
	}
	if rc != nil {
		code = *rc
	}
	return outcome, code, nil
}

// DisableIPAllowlist turns a company's IP allow-list off (D-52 part 2, IMP-394;
// app.platform_disable_ip_allowlist): the typed outcome, done or conflict not_enabled; ACB04 for an
// unknown company or session; 22023 for a reason outside 3 to 500 characters.
func (p *Platform) DisableIPAllowlist(ctx context.Context, token, tenantID, reason string) (outcome, code string, err error) {
	var rc *string
	err = p.pool.QueryRow(ctx, `SELECT (o).outcome::text, (o).reason_code::text FROM (SELECT app.platform_disable_ip_allowlist($1, $2::uuid, $3) AS o OFFSET 0) AS r`,
		token, tenantID, reason).Scan(&outcome, &rc)
	if err != nil {
		return "", "", fmt.Errorf("db: platform disable ip allow-list: %w", err)
	}
	if rc != nil {
		code = *rc
	}
	return outcome, code, nil
}
