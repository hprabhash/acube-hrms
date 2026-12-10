// Package identityfake is a deterministic, in-process identity provider for tests.
// It models what the contract checks: PKCE binding, single-use codes, the
// redirect URI, and ID-token claims (issuer, audience, expiry, nonce, signature).
// It is never wired into a production build.
package identityfake

import (
	"context"
	"crypto/subtle"
	"fmt"
	"net/url"
	"sync"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/identitytest"
)

type token struct {
	issuer, audience, nonce string
	expires                 time.Time
	signed                  bool
	user                    identitytest.User
}

type grant struct {
	challenge, redirect string
	tok                 token
}

// Provider is the fake. It also acts as the contract's Driver.
type Provider struct {
	issuer, clientID string
	allow            identity.RedirectAllowlist
	now              func() time.Time

	mu     sync.Mutex
	grants map[string]grant
}

// New builds a fake provider for the issuer and client ID.
func New(issuer, clientID string, allowedRedirects []string) (*Provider, error) {
	a, err := identity.NewRedirectAllowlist(allowedRedirects)
	if err != nil {
		return nil, err
	}
	return &Provider{issuer: issuer, clientID: clientID, allow: a, now: time.Now, grants: map[string]grant{}}, nil
}

// Name implements identity.Provider.
func (p *Provider) Name() string { return "fake" }

// Begin implements identity.Provider.
func (p *Provider) Begin(ctx context.Context, redirectURI string) (identity.Start, error) {
	if err := ctx.Err(); err != nil {
		return identity.Start{}, fmt.Errorf("%w: %v", identity.ErrUnavailable, err)
	}
	if err := p.allow.Check(redirectURI); err != nil {
		return identity.Start{}, err
	}
	var s identity.Start
	var err error
	if s.State, err = identity.NewSecret(); err != nil {
		return identity.Start{}, err
	}
	if s.Nonce, err = identity.NewSecret(); err != nil {
		return identity.Start{}, err
	}
	if s.CodeVerifier, err = identity.NewSecret(); err != nil {
		return identity.Start{}, err
	}
	s.RedirectURI = redirectURI
	q := url.Values{
		"response_type":         {"code"},
		"client_id":             {p.clientID},
		"redirect_uri":          {redirectURI},
		"scope":                 {"openid email"},
		"state":                 {s.State},
		"nonce":                 {s.Nonce},
		"code_challenge":        {identity.PKCEChallenge(s.CodeVerifier)},
		"code_challenge_method": {"S256"},
	}
	s.URL = p.issuer + "/authorize?" + q.Encode()
	return s, nil
}

// Complete implements identity.Provider.
func (p *Provider) Complete(ctx context.Context, s identity.Start, cb identity.Callback) (identity.Identity, error) {
	if err := ctx.Err(); err != nil {
		return identity.Identity{}, fmt.Errorf("%w: %v", identity.ErrUnavailable, err)
	}
	if s.State == "" || subtle.ConstantTimeCompare([]byte(cb.State), []byte(s.State)) != 1 {
		return identity.Identity{}, identity.ErrStateMismatch
	}
	if cb.Error != "" {
		return identity.Identity{}, identity.ErrProviderDenied
	}
	p.mu.Lock()
	g, ok := p.grants[cb.Code]
	delete(p.grants, cb.Code) // a code is single use, even when the exchange fails
	p.mu.Unlock()
	if !ok || g.redirect != s.RedirectURI ||
		subtle.ConstantTimeCompare([]byte(g.challenge), []byte(identity.PKCEChallenge(s.CodeVerifier))) != 1 {
		return identity.Identity{}, identity.ErrInvalidToken
	}
	t := g.tok
	if !t.signed || t.issuer != p.issuer || t.audience != p.clientID || !p.now().Before(t.expires) ||
		subtle.ConstantTimeCompare([]byte(t.nonce), []byte(s.Nonce)) != 1 {
		return identity.Identity{}, identity.ErrInvalidToken
	}
	return identity.Identity{Issuer: t.issuer, Subject: t.user.Subject, Email: t.user.Email, EmailVerified: t.user.EmailVerified}, nil
}

// Issuer implements identitytest.Driver.
func (p *Provider) Issuer() string { return p.issuer }

// Authorize implements identitytest.Driver.
func (p *Provider) Authorize(t *testing.T, s identity.Start, u identitytest.User) identity.Callback {
	return p.AuthorizeTampered(t, s, u, 0)
}

// AuthorizeTampered implements identitytest.Driver.
func (p *Provider) AuthorizeTampered(t *testing.T, s identity.Start, u identitytest.User, d identitytest.Tamper) identity.Callback {
	t.Helper()
	ur, err := url.Parse(s.URL)
	if err != nil {
		t.Fatal(err)
	}
	q := ur.Query()
	tok := token{issuer: p.issuer, audience: p.clientID, nonce: q.Get("nonce"), expires: p.now().Add(5 * time.Minute), signed: true, user: u}
	switch d {
	case identitytest.WrongNonce:
		tok.nonce += "x"
	case identitytest.WrongAudience:
		tok.audience = "another-client"
	case identitytest.WrongIssuer:
		tok.issuer = "https://evil.test"
	case identitytest.Expired:
		tok.expires = p.now().Add(-time.Second)
	case identitytest.BadSignature:
		tok.signed = false
	}
	code, err := identity.NewSecret()
	if err != nil {
		t.Fatal(err)
	}
	p.mu.Lock()
	p.grants[code] = grant{challenge: q.Get("code_challenge"), redirect: q.Get("redirect_uri"), tok: tok}
	p.mu.Unlock()
	return identity.Callback{State: q.Get("state"), Code: code}
}
