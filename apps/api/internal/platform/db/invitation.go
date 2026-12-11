package db

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// InvitationSummary is what an invitee sees before accepting (app.auth_inspect_invitation).
type InvitationSummary struct {
	OrganizationName, Email, DisplayName string
	ExpiresAt                            time.Time
	Methods                              []string
}

// InspectInvitation returns the open invitation's summary, or nil when the token names none.
func (a *Auth) InspectInvitation(ctx context.Context, token string) (*InvitationSummary, error) {
	var s InvitationSummary
	err := a.pool.QueryRow(ctx, `SELECT organization_name, email, display_name, expires_at, sign_in_methods
		FROM app.auth_inspect_invitation($1)`, token).Scan(&s.OrganizationName, &s.Email, &s.DisplayName, &s.ExpiresAt, &s.Methods)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: inspect invitation: %w", err)
	}
	return &s, nil
}

// InvitationContext returns the open invitation's company minimum and invitee email
// (app.auth_invitation_context, 00016), or nil. It reuses PasswordResetContext's shape.
func (a *Auth) InvitationContext(ctx context.Context, token string) (*PasswordResetContext, error) {
	var c PasswordResetContext
	err := a.pool.QueryRow(ctx, `SELECT min_length, email FROM app.auth_invitation_context($1)`, token).Scan(&c.MinLength, &c.Email)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: invitation context: %w", err)
	}
	return &c, nil
}

// AcceptInvitation sets the first password, activates the account and opens a session
// (app.auth_accept_invitation: single use under the company lock, grants re-checked, audited).
// "" means refused.
func (a *Auth) AcceptInvitation(ctx context.Context, token, passwordHash, ip, userAgent string) (string, error) {
	var tok *string
	if err := a.pool.QueryRow(ctx, `SELECT app.auth_accept_invitation($1, $2, $3::inet, $4)`,
		token, passwordHash, nullable(ip), nullable(userAgent)).Scan(&tok); err != nil {
		return "", fmt.Errorf("db: accept invitation: %w", err)
	}
	if tok == nil {
		return "", nil
	}
	return *tok, nil
}
