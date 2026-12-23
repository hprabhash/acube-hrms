package db

import (
	"context"

	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
)

// RequestPasswordReset asks the database to issue a reset token and queue its email when the
// identifier names exactly one active account (auth_request_password_reset). It writes the
// audit itself (KL-43) and returns nothing, whatever the outcome.
func (a *Auth) RequestPasswordReset(ctx context.Context, identifier, requestID string) error {
	if _, err := a.pool.Exec(ctx, `SELECT app.auth_request_password_reset($1, $2)`, identifier, nullable(requestID)); err != nil {
		return fmt.Errorf("db: request password reset: %w", err)
	}
	return nil
}

// ConfirmPasswordReset sets the password from a raw reset token (auth_confirm_password_reset):
// single use, revokes every session and trusted browser, audited. false means refused.
func (a *Auth) ConfirmPasswordReset(ctx context.Context, token, passwordHash string) (bool, error) {
	var ok bool
	if err := a.pool.QueryRow(ctx, `SELECT app.auth_confirm_password_reset($1, $2)`, token, passwordHash).Scan(&ok); err != nil {
		return false, fmt.Errorf("db: confirm password reset: %w", err)
	}
	return ok, nil
}

// PasswordMinLength is the bound company's minimum password length (BR-SEC-001, 12 or more).
func PasswordMinLength(ctx context.Context, tx Tx, b Binding) (int, error) {
	var n int
	if err := tx.QueryRow(ctx, `SELECT password_min_length FROM organization_settings WHERE tenant_id = $1::uuid`, b.TenantID).Scan(&n); err != nil {
		return 0, fmt.Errorf("db: password minimum: %w", err)
	}
	return n, nil
}

// ChangePassword consumes a reauth assertion and sets the bound user's password
// (app_change_password): every session and trusted browser is revoked and a new session,
// returned, replaces the calling one; audited. "" means refused. The caller commits.
func ChangePassword(ctx context.Context, tx Tx, newHash string, x identity.Assertion) (string, error) {
	var tok *string
	args := append(assertionArgs(x), newHash)
	if err := tx.QueryRow(ctx, `SELECT app.app_change_password($13, `+assertionRow+`)`, args...).Scan(&tok); err != nil {
		return "", fmt.Errorf("db: change password: %w", err)
	}
	if tok == nil {
		return "", nil
	}
	return *tok, nil
}

// SessionRow is one of the bound user's sessions.
type SessionRow struct {
	ID                    string
	CreatedAt, LastSeenAt time.Time
	KeepSignedIn          bool
	UserAgent             *string
}

// ListSessions returns the bound user's live sessions, most recently used first.
func ListSessions(ctx context.Context, tx Tx, b Binding) ([]SessionRow, error) {
	rows, err := tx.Query(ctx, `SELECT id::text, created_at, last_seen_at, keep_signed_in, user_agent FROM sessions
		WHERE tenant_id = $1::uuid AND user_id = $2::uuid AND revoked_at IS NULL AND purpose = 'web'
		  AND idle_expires_at > now() AND absolute_expires_at > now()
		ORDER BY last_seen_at DESC, id DESC`, b.TenantID, b.UserID)
	if err != nil {
		return nil, fmt.Errorf("db: list sessions: %w", err)
	}
	ss, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (SessionRow, error) {
		var s SessionRow
		return s, r.Scan(&s.ID, &s.CreatedAt, &s.LastSeenAt, &s.KeepSignedIn, &s.UserAgent)
	})
	if err != nil {
		return nil, fmt.Errorf("db: list sessions: %w", err)
	}
	return ss, nil
}

// RevokeSession revokes one of the bound user's live sessions (app_revoke_my_session) and
// reports whether this transaction revoked it, as ForgetTrustedDevice does. The caller commits.
func RevokeSession(ctx context.Context, tx Tx, b Binding, sessionID string) (bool, error) {
	if _, err := tx.Exec(ctx, `SELECT app.app_revoke_my_session($1::uuid)`, sessionID); err != nil {
		return false, fmt.Errorf("db: revoke session: %w", err)
	}
	var mine bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM sessions WHERE id = $1::uuid AND tenant_id = $2::uuid
		AND user_id = $3::uuid AND revoked_at = now() AND idle_expires_at > now() AND absolute_expires_at > now())`,
		sessionID, b.TenantID, b.UserID).Scan(&mine)
	if err != nil {
		return false, fmt.Errorf("db: revoke session: %w", err)
	}
	return mine, nil
}

// PasswordResetContext is what BR-SEC-001 needs to judge a new password on reset
// (app.auth_password_reset_context, 00015).
type PasswordResetContext struct {
	MinLength int
	Email     string
}

// PasswordResetContext returns the live reset token's company minimum and account email, or nil.
func (a *Auth) PasswordResetContext(ctx context.Context, token string) (*PasswordResetContext, error) {
	var c PasswordResetContext
	err := a.pool.QueryRow(ctx, `SELECT min_length, email FROM app.auth_password_reset_context($1)`, token).Scan(&c.MinLength, &c.Email)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: password reset context: %w", err)
	}
	return &c, nil
}
