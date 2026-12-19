// Package identity is ACUBE's contract for external sign-in providers (OIDC).
//
// Rules every adapter keeps (docs/architecture/AUTHENTICATION_AND_GOOGLE_LOGIN.md):
//   - Authorization Code flow with PKCE (S256), state and nonce, each 256 random bits.
//   - The redirect URI must match an allowlist entry exactly.
//   - The ID token's signature, issuer, audience, expiry and nonce are verified.
//   - The account key is the provider's issuer plus subject, never the email.
//   - Signing in never creates an account or grants a role: the caller links an
//     identity only through an invitation or a signed-in session (BR-AUTH-003).
//
// Vendor types never leave the adapter.
package identity

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strings"
)

// Errors returned by providers. Only ErrUnavailable is worth retrying.
var (
	ErrRedirectNotAllowed = errors.New("identity: redirect URI not allowed")
	ErrStateMismatch      = errors.New("identity: state mismatch")
	ErrProviderDenied     = errors.New("identity: the provider returned an error")
	ErrInvalidToken       = errors.New("identity: invalid code or token")
	ErrUnavailable        = errors.New("identity: provider unavailable")
)

// Start is what Begin hands back. The caller keeps State, Nonce and CodeVerifier
// server-side (a short-lived, HttpOnly, signed cookie or a database row) and
// sends the browser to URL. CodeVerifier must never reach the browser.
type Start struct {
	URL          string
	State        string
	Nonce        string
	CodeVerifier string
	RedirectURI  string
}

// Callback holds the query parameters of the provider's redirect.
type Callback struct {
	State string
	Code  string
	Error string
}

// Identity is a verified provider identity. Issuer plus Subject is the stable key.
type Identity struct {
	Issuer        string
	Subject       string
	Email         string
	EmailVerified bool
	// HostedDomain is Google's hd claim: present only for an account managed by a Google
	// Workspace organization, naming its domain. D-36b checks it against the company's list.
	HostedDomain string
}

// Provider is one external sign-in provider.
type Provider interface {
	// Name is the stable provider key, for example "google".
	Name() string
	// Begin starts a sign-in for an allowed redirect URI.
	Begin(ctx context.Context, redirectURI string) (Start, error)
	// Complete checks the callback against its Start, exchanges the code with the
	// verifier, and verifies the ID token.
	Complete(ctx context.Context, s Start, cb Callback) (Identity, error)
}

// NewSecret returns 256 random bits as unpadded base64url: 43 characters from the
// PKCE unreserved set, usable as state, nonce or code verifier.
func NewSecret() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", fmt.Errorf("identity: random source: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// PKCEChallenge returns the S256 code challenge for a verifier (RFC 7636).
func PKCEChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

// RedirectAllowlist holds the exact redirect URIs a provider may use.
type RedirectAllowlist struct {
	allowed map[string]struct{}
}

// NewRedirectAllowlist validates the entries: absolute https URLs (http only for
// loopback hosts in development), no user info, fragment or wildcard.
func NewRedirectAllowlist(entries []string) (RedirectAllowlist, error) {
	if len(entries) == 0 {
		return RedirectAllowlist{}, errors.New("identity: empty redirect allowlist")
	}
	a := RedirectAllowlist{allowed: make(map[string]struct{}, len(entries))}
	for _, e := range entries {
		u, err := url.Parse(e)
		if err != nil || !u.IsAbs() || u.Host == "" || u.Opaque != "" {
			return RedirectAllowlist{}, fmt.Errorf("identity: redirect %q is not an absolute URL", e)
		}
		if u.User != nil || u.Fragment != "" || strings.Contains(e, "#") || strings.Contains(u.Host, "*") {
			return RedirectAllowlist{}, fmt.Errorf("identity: redirect %q has user info, a fragment or a wildcard", e)
		}
		// Canonical form only, so an allowlist entry has one spelling (CX-P17-L1).
		if u.RawQuery != "" || u.ForceQuery || u.Host != strings.ToLower(u.Host) ||
			(u.Scheme == "https" && u.Port() == "443") || (u.Scheme == "http" && u.Port() == "80") {
			return RedirectAllowlist{}, fmt.Errorf("identity: redirect %q has a query, upper-case host or default port", e)
		}
		switch u.Scheme {
		case "https":
		case "http":
			if !isLoopback(u.Hostname()) {
				return RedirectAllowlist{}, fmt.Errorf("identity: redirect %q uses http on a non-loopback host", e)
			}
		default:
			return RedirectAllowlist{}, fmt.Errorf("identity: redirect %q has scheme %q", e, u.Scheme)
		}
		a.allowed[e] = struct{}{}
	}
	return a, nil
}

// Check accepts only an exact, byte-for-byte match.
func (a RedirectAllowlist) Check(redirectURI string) error {
	if _, ok := a.allowed[redirectURI]; !ok {
		return ErrRedirectNotAllowed
	}
	return nil
}

func isLoopback(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
