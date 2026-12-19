package db

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
)

// OIDCFlow is one Google sign-in between its start and its callback (oidc_sign_in_flows, 00004):
// the state and nonce as hashes, the sealed start (verifier, nonce and where to return), the
// purpose, and for an acceptance the sealed invitation token, for a link the session.
type OIDCFlow struct {
	StateHash, NonceHash []byte
	Sealed               []byte
	Purpose              string // sign_in, accept_invitation or link_identity
	Invitation           []byte
	LinkingSessionID     string
	ExpiresAt            time.Time
}

// CreateOIDCFlow stores a flow, first clearing expired ones.
func (a *Auth) CreateOIDCFlow(ctx context.Context, f OIDCFlow) error {
	if _, err := a.pool.Exec(ctx, `DELETE FROM oidc_sign_in_flows WHERE expires_at <= now()`); err != nil {
		return fmt.Errorf("db: clear oidc flows: %w", err)
	}
	_, err := a.pool.Exec(ctx, `INSERT INTO oidc_sign_in_flows (state_hash, nonce_hash, pkce_verifier_ciphertext, purpose,
		invitation_token_ciphertext, linking_session_id, expires_at) VALUES ($1, $2, $3, $4, $5, $6::uuid, $7)`,
		f.StateHash, f.NonceHash, f.Sealed, f.Purpose, f.Invitation, nullable(f.LinkingSessionID), f.ExpiresAt)
	if err != nil {
		return fmt.Errorf("db: create oidc flow: %w", err)
	}
	return nil
}

// ConsumeOIDCFlow deletes and returns the live flow for a state hash: a flow is used once, even
// when the callback then fails. nil means none.
func (a *Auth) ConsumeOIDCFlow(ctx context.Context, stateHash []byte) (*OIDCFlow, error) {
	var f OIDCFlow
	var sid *string
	err := a.pool.QueryRow(ctx, `DELETE FROM oidc_sign_in_flows WHERE state_hash = $1
		RETURNING state_hash, nonce_hash, pkce_verifier_ciphertext, purpose, invitation_token_ciphertext, linking_session_id::text, expires_at`,
		stateHash).Scan(&f.StateHash, &f.NonceHash, &f.Sealed, &f.Purpose, &f.Invitation, &sid, &f.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: consume oidc flow: %w", err)
	}
	if !f.ExpiresAt.After(time.Now()) {
		return nil, nil
	}
	if sid != nil {
		f.LinkingSessionID = *sid
	}
	return &f, nil
}

// FindGoogleAccount returns the active user a Google identity is linked to, in an active company
// that allows Google sign-in (app.find_external_identity), or nil.
func (a *Auth) FindGoogleAccount(ctx context.Context, issuer, subject, email, hostedDomain string) (*identity.GoogleAccount, error) {
	rows, err := a.pool.Query(ctx, `SELECT user_id::text, linked_epoch FROM app.find_google_account($1, $2, $3, $4)`, issuer, subject, email, nullable(hostedDomain))
	if err != nil {
		return nil, fmt.Errorf("db: find google account: %w", err)
	}
	accts, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (identity.GoogleAccount, error) {
		var g identity.GoogleAccount
		return g, r.Scan(&g.UserID, &g.LinkedEpoch)
	})
	if err != nil {
		return nil, fmt.Errorf("db: find google account: %w", err)
	}
	if len(accts) != 1 { // issuer and subject are unique; anything else is no account
		return nil, nil
	}
	return &accts[0], nil
}

// InvitationGoogle is the invitee an accept_invitation flow is for.
type InvitationGoogle struct{ UserID, Email string }

// InvitationGoogleContext returns the open invitation's invitee and email while the company allows
// Google (app.auth_invitation_google_context), or nil.
func (a *Auth) InvitationGoogleContext(ctx context.Context, token string) (*InvitationGoogle, error) {
	var c InvitationGoogle
	err := a.pool.QueryRow(ctx, `SELECT user_id::text, email FROM app.auth_invitation_google_context($1)`, token).Scan(&c.UserID, &c.Email)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: invitation google context: %w", err)
	}
	return &c, nil
}

// AcceptInvitationGoogle links the verified identity to the invitee, activates the account and
// opens a session (app.auth_accept_invitation_google). "" means refused.
func (a *Auth) AcceptInvitationGoogle(ctx context.Context, token, issuer, subject, email, hostedDomain string, x identity.Assertion, ip, userAgent string) (string, error) {
	args := append([]any{token, issuer, subject, email, nullable(hostedDomain)}, assertionArgs(x)...)
	args = append(args, nullable(ip), nullable(userAgent))
	var tok *string
	err := a.pool.QueryRow(ctx, `SELECT app.auth_accept_invitation_google($1, $2, $3, $4, $5,
		ROW($6::int, $7::text, $8::uuid, $9::uuid, $10::text, $11::text, $12::text, $13::text, $14::text, $15::bigint, $16::bigint, $17::bytea)::app.assertion,
		$18::inet, $19)`, args...).Scan(&tok)
	if err != nil {
		return "", fmt.Errorf("db: accept invitation with google: %w", err)
	}
	if tok == nil {
		return "", nil
	}
	return *tok, nil
}

// RecordOIDCFailure records a refused Google sign-in of a known account, without the email
// (auth.oidc_sign_in_failed, unauthenticated actor).
func (a *Auth) RecordOIDCFailure(ctx context.Context, userID, requestID string) error {
	if _, err := a.pool.Exec(ctx, `SELECT app.auth_record_unauthenticated_event('auth.oidc_sign_in_failed', $1::uuid, $2::text)`,
		userID, nullable(requestID)); err != nil {
		return fmt.Errorf("db: record google failure: %w", err)
	}
	return nil
}

// LinkGoogle links a verified identity to the bound user (app_link_google, which audits and tells
// the person). false means refused. The caller commits.
func LinkGoogle(ctx context.Context, tx Tx, issuer, subject, email, hostedDomain string, x identity.Assertion) (bool, error) {
	args := append([]any{issuer, subject, nullable(email), nullable(hostedDomain)}, assertionArgs(x)...)
	var ok bool
	err := tx.QueryRow(ctx, `SELECT app.app_link_google($1, $2, $3, $4,
		ROW($5::int, $6::text, $7::uuid, $8::uuid, $9::text, $10::text, $11::text, $12::text, $13::text, $14::bigint, $15::bigint, $16::bytea)::app.assertion)`,
		args...).Scan(&ok)
	if err != nil {
		return false, fmt.Errorf("db: link google: %w", err)
	}
	return ok, nil
}

// UnlinkGoogle consumes a reauth assertion and removes the bound user's Google link
// (app_unlink_google): "unlinked", or "refused", "not_linked" or "last_method". The caller commits.
func UnlinkGoogle(ctx context.Context, tx Tx, x identity.Assertion) (string, error) {
	var out string
	if err := tx.QueryRow(ctx, `SELECT app.app_unlink_google(`+assertionRow+`)`, assertionArgs(x)...).Scan(&out); err != nil {
		return "", fmt.Errorf("db: unlink google: %w", err)
	}
	return out, nil
}

// GoogleLink is the bound user's Google link, if any, and whether the company allows Google.
type GoogleLink struct {
	Linked      bool
	EmailAtLink *string
	LinkedAt    *time.Time
	Allowed     bool
}

// MyGoogleLink reads the bound user's own link (row-level security shows only their own) and the
// company's switch.
func MyGoogleLink(ctx context.Context, tx Tx, b Binding) (GoogleLink, error) {
	var g GoogleLink
	err := tx.QueryRow(ctx, `SELECT x.email_at_link, x.linked_at FROM external_identities x
		WHERE x.tenant_id = $1::uuid AND x.user_id = $2::uuid`, b.TenantID, b.UserID).Scan(&g.EmailAtLink, &g.LinkedAt)
	switch {
	case err == nil:
		g.Linked = true
	case !errors.Is(err, pgx.ErrNoRows):
		return GoogleLink{}, fmt.Errorf("db: my google link: %w", err)
	}
	g.Allowed, err = GoogleAllowed(ctx, tx, b)
	return g, err
}

// GoogleAllowed reads the company's switch.
func GoogleAllowed(ctx context.Context, tx Tx, b Binding) (bool, error) {
	var on bool
	// D-36b: with no company domain listed, Google is unavailable.
	if err := tx.QueryRow(ctx, `SELECT google_sign_in_allowed AND cardinality(google_sign_in_domains) > 0 FROM organization_settings WHERE tenant_id = $1::uuid`, b.TenantID).Scan(&on); err != nil {
		return false, fmt.Errorf("db: google allowed: %w", err)
	}
	return on, nil
}
