package db

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
)

// TrustedDevice is one of the bound user's trusted browsers.
type TrustedDevice struct {
	ID                   string
	CreatedAt, ExpiresAt time.Time
	UserAgent            *string
}

// ListTrustedDevices returns the bound user's browsers that still skip two-step: neither
// revoked nor expired, newest first. Row-level security limits the read to the bound company.
func ListTrustedDevices(ctx context.Context, tx Tx, b Binding) ([]TrustedDevice, error) {
	rows, err := tx.Query(ctx, `SELECT id::text, created_at, expires_at, user_agent FROM trusted_devices
		WHERE tenant_id = $1::uuid AND user_id = $2::uuid AND revoked_at IS NULL AND expires_at > now()
		ORDER BY created_at DESC, id DESC`, b.TenantID, b.UserID)
	if err != nil {
		return nil, fmt.Errorf("db: list trusted devices: %w", err)
	}
	ds, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (TrustedDevice, error) {
		var d TrustedDevice
		return d, r.Scan(&d.ID, &d.CreatedAt, &d.ExpiresAt, &d.UserAgent)
	})
	if err != nil {
		return nil, fmt.Errorf("db: list trusted devices: %w", err)
	}
	return ds, nil
}

// ForgetTrustedDevice revokes one of the bound user's live trusted browsers
// (app_forget_trusted_device) and reports whether this transaction revoked it. The function
// stamps revoked_at with the transaction time, so a device another user owns, an unknown one,
// and one already revoked (including by a concurrent call, which waits on the row) all
// report false. An expired device is not listed, so it is not found either (the caller rolls
// back). Two calls starting in the same microsecond could both report true (Low, CX-S2W4b-R1 #3,
// recorded). The caller commits.
func ForgetTrustedDevice(ctx context.Context, tx Tx, b Binding, deviceID string) (bool, error) {
	if _, err := tx.Exec(ctx, `SELECT app.app_forget_trusted_device($1::uuid)`, deviceID); err != nil {
		return false, fmt.Errorf("db: forget trusted device: %w", err)
	}
	var mine bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM trusted_devices
		WHERE id = $1::uuid AND tenant_id = $2::uuid AND user_id = $3::uuid AND revoked_at = now() AND expires_at > now())`,
		deviceID, b.TenantID, b.UserID).Scan(&mine)
	if err != nil {
		return false, fmt.Errorf("db: forget trusted device: %w", err)
	}
	return mine, nil
}

// RegenerateRecoveryCodes replaces the bound user's recovery codes
// (app_regenerate_recovery_codes, which also audits). It returns nil when the user has no
// confirmed authenticator or the session is not two-step verified. The caller commits.
func RegenerateRecoveryCodes(ctx context.Context, tx Tx) ([]string, error) {
	var codes []string
	if err := tx.QueryRow(ctx, `SELECT app.app_regenerate_recovery_codes()`).Scan(&codes); err != nil {
		return nil, fmt.Errorf("db: regenerate recovery codes: %w", err)
	}
	return codes, nil
}

// TwoStepEnabled reports whether the bound user has a confirmed authenticator.
func TwoStepEnabled(ctx context.Context, tx Tx, b Binding) (bool, error) {
	var on bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM mfa_totp_factors
		WHERE tenant_id = $1::uuid AND user_id = $2::uuid AND confirmed_at IS NOT NULL)`, b.TenantID, b.UserID).Scan(&on)
	if err != nil {
		return false, fmt.Errorf("db: two-step enabled: %w", err)
	}
	return on, nil
}

// UserEmail is the bound user's sign-in email.
func UserEmail(ctx context.Context, tx Tx, b Binding) (string, error) {
	var email string
	if err := tx.QueryRow(ctx, `SELECT email FROM users WHERE tenant_id = $1::uuid AND id = $2::uuid`, b.TenantID, b.UserID).Scan(&email); err != nil {
		return "", fmt.Errorf("db: user email: %w", err)
	}
	return email, nil
}

// StartTOTPEnrolment stores a new unconfirmed authenticator secret for the bound user,
// replacing an earlier unconfirmed one (app_start_totp_enrolment). It reports false when the
// user has a confirmed authenticator, which the function leaves untouched; the check after the
// call runs under the company lock the function took, so a concurrent confirmation is seen.
// The caller commits only on true.
func StartTOTPEnrolment(ctx context.Context, tx Tx, b Binding, ciphertext []byte) (bool, error) {
	if _, err := tx.Exec(ctx, `SELECT app.app_start_totp_enrolment($1)`, ciphertext); err != nil {
		return false, fmt.Errorf("db: start totp enrolment: %w", err)
	}
	on, err := TwoStepEnabled(ctx, tx, b)
	return !on && err == nil, err
}

// ConfirmTOTPEnrolment consumes a totp_enrol assertion (app_confirm_totp_enrolment): the
// authenticator is confirmed, the session verified, the user's other unverified sessions
// revoked, and new recovery codes returned (audited by the database). nil means refused.
func ConfirmTOTPEnrolment(ctx context.Context, tx Tx, x identity.Assertion) ([]string, error) {
	var codes []string
	if err := tx.QueryRow(ctx, `SELECT app.app_confirm_totp_enrolment(`+assertionRow+`)`, assertionArgs(x)...).Scan(&codes); err != nil {
		return nil, fmt.Errorf("db: confirm totp enrolment: %w", err)
	}
	return codes, nil
}

// PendingTOTP is a live session's unconfirmed authenticator (app.auth_pending_totp, 00014).
type PendingTOTP struct {
	UserID           string
	SecretCiphertext []byte
}

// PendingTOTP returns the session user's unconfirmed authenticator, or nil. It reads outside
// the caller's bound transaction; that is safe because app_confirm_totp_enrolment re-checks the
// assertion against the row it locks.
func (a *Auth) PendingTOTP(ctx context.Context, sessionToken string) (*PendingTOTP, error) {
	var p PendingTOTP
	err := a.pool.QueryRow(ctx, `SELECT user_id::text, secret_ciphertext FROM app.auth_pending_totp($1)`, sessionToken).Scan(&p.UserID, &p.SecretCiphertext)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: pending totp: %w", err)
	}
	return &p, nil
}

// ReauthContext is a live session's credentials from app.auth_reauth_context (00014). The
// authenticator secret is still encrypted (D4).
type ReauthContext struct {
	SessionID, UserID    string
	PasswordHash         string
	SetEpoch             int64
	PasswordLockedUntil  *time.Time
	TOTPSecretCiphertext []byte
	TOTPConfirmedEpoch   int64
	TOTPLockedUntil      *time.Time
}

// ReauthContext returns the session user's credentials for re-authentication, or nil when the
// token names no live session.
func (a *Auth) ReauthContext(ctx context.Context, sessionToken string) (*ReauthContext, error) {
	var c ReauthContext
	var hash *string
	var setEpoch, totpEpoch *int64
	err := a.pool.QueryRow(ctx, `SELECT session_id::text, user_id::text, password_hash, set_epoch, password_locked_until,
		totp_secret_ciphertext, totp_confirmed_epoch, totp_locked_until FROM app.auth_reauth_context($1)`, sessionToken).
		Scan(&c.SessionID, &c.UserID, &hash, &setEpoch, &c.PasswordLockedUntil, &c.TOTPSecretCiphertext, &totpEpoch, &c.TOTPLockedUntil)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: reauth context: %w", err)
	}
	if hash != nil {
		c.PasswordHash = *hash
	}
	if setEpoch != nil {
		c.SetEpoch = *setEpoch
	}
	if totpEpoch != nil {
		c.TOTPConfirmedEpoch = *totpEpoch
	}
	return &c, nil
}

// RecentlyVerified reports whether the bound session was two-step verified within the
// company's privileged idle window, the condition app_remove_totp applies.
func RecentlyVerified(ctx context.Context, tx Tx, b Binding) (bool, error) {
	var ok bool
	err := tx.QueryRow(ctx, `SELECT coalesce(s.mfa_verified_at >= now() - make_interval(mins => o.idle_timeout_privileged_minutes), false)
		FROM sessions s JOIN organization_settings o ON o.tenant_id = s.tenant_id
		WHERE s.id = $1::uuid AND s.tenant_id = $2::uuid`, b.SessionID, b.TenantID).Scan(&ok)
	if err != nil {
		return false, fmt.Errorf("db: recently verified: %w", err)
	}
	return ok, nil
}

// RemoveTOTP consumes a reauth assertion and removes the bound user's authenticator and
// recovery codes (app_remove_totp, which audits). false means refused. The caller commits.
func RemoveTOTP(ctx context.Context, tx Tx, x identity.Assertion) (bool, error) {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT app.app_remove_totp(`+assertionRow+`)`, assertionArgs(x)...).Scan(&ok); err != nil {
		return false, fmt.Errorf("db: remove totp: %w", err)
	}
	return ok, nil
}

// SessionFresh reports whether the bound session began within the last minutes (D-04).
func SessionFresh(ctx context.Context, tx Tx, minutes int) (bool, error) {
	var fresh bool
	if err := tx.QueryRow(ctx, `SELECT app.app_session_fresh($1)`, minutes).Scan(&fresh); err != nil {
		return false, fmt.Errorf("db: session fresh: %w", err)
	}
	return fresh, nil
}
