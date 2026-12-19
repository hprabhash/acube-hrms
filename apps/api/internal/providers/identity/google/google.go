// Package google is the Google sign-in adapter (IMP-148; ADR-007; AUTH-002, AUTH-003). It is an
// OpenID Connect relying party: discovery and a cached key set (refreshed on an unknown key ID),
// the Authorization Code flow with S256 PKCE, state and nonce, and RS256 ID tokens checked for
// signature, issuer, audience, expiry and nonce. It asks for "openid email" and lets the person
// choose the account (prompt=select_account). The hosted-domain claim is never read: an email
// domain never grants anything (AUTH-003). Vendor types stay here; the caller sees only
// identity.Identity, whose issuer is always Issuer (the 00004 CHECK wants https).
//
// Real client credentials are an owner action (KL-28): nothing here holds one. Tests run the
// adapter against googlefake, a local provider with its own keys.
package google

import (
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity"
)

// Issuer is Google's issuer, and the issuer of every identity this adapter returns.
const Issuer = "https://accounts.google.com"

// Config is the adapter's configuration. DiscoveryIssuer is empty for Google itself; tests and
// development may point it at a local provider (an http URL only on a loopback host).
type Config struct {
	ClientID        string
	ClientSecret    string
	RedirectURIs    []string
	DiscoveryIssuer string
	HTTPClient      *http.Client
	Now             func() time.Time
}

const (
	maxBody      = 1 << 20
	discoveryTTL = time.Hour
)

type discovery struct {
	Issuer                string `json:"issuer"`
	AuthorizationEndpoint string `json:"authorization_endpoint"`
	TokenEndpoint         string `json:"token_endpoint"`
	JWKSURI               string `json:"jwks_uri"`
}

// Provider is the Google adapter.
type Provider struct {
	clientID, secret, issuer string
	allow                    identity.RedirectAllowlist
	http                     *http.Client
	now                      func() time.Time

	mu    sync.Mutex
	doc   *discovery
	docAt time.Time
	keys  map[string]*rsa.PublicKey
}

// New checks the configuration; it makes no network call.
func New(c Config) (*Provider, error) {
	if strings.TrimSpace(c.ClientID) == "" || strings.TrimSpace(c.ClientSecret) == "" {
		return nil, errors.New("google: the client ID and secret are required")
	}
	allow, err := identity.NewRedirectAllowlist(c.RedirectURIs)
	if err != nil {
		return nil, fmt.Errorf("google: %w", err)
	}
	iss := c.DiscoveryIssuer
	if iss == "" {
		iss = Issuer
	}
	u, err := url.Parse(iss)
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" ||
		!(u.Scheme == "https" || (u.Scheme == "http" && loopback(u.Hostname()))) {
		return nil, errors.New("google: the discovery issuer must be an https URL (http only on a loopback host)")
	}
	p := &Provider{clientID: c.ClientID, secret: c.ClientSecret, issuer: iss, allow: allow, http: c.HTTPClient, now: c.Now}
	if p.http == nil {
		p.http = &http.Client{Timeout: 10 * time.Second}
	}
	if p.now == nil {
		p.now = time.Now
	}
	return p, nil
}

func loopback(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// Name implements identity.Provider.
func (p *Provider) Name() string { return "google" }

// unavailable never wraps the cause's text: it can hold a URL with a code.
func unavailable(what string) error {
	return fmt.Errorf("%w: google %s", identity.ErrUnavailable, what)
}

func invalid(what string) error { return fmt.Errorf("%w: google %s", identity.ErrInvalidToken, what) }

func (p *Provider) get(ctx context.Context, rawURL string, v any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	res, err := p.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("status %d", res.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(res.Body, maxBody)).Decode(v)
}

// endpointOK accepts https, or http on a loopback host only when the issuer is one.
func (p *Provider) endpointOK(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil {
		return false
	}
	return u.Scheme == "https" || (u.Scheme == "http" && loopback(u.Hostname()) && strings.HasPrefix(p.issuer, "http://"))
}

func (p *Provider) discover(ctx context.Context) (*discovery, error) {
	p.mu.Lock()
	if p.doc != nil && p.now().Sub(p.docAt) < discoveryTTL {
		d := p.doc
		p.mu.Unlock()
		return d, nil
	}
	p.mu.Unlock()
	var d discovery
	if err := p.get(ctx, strings.TrimSuffix(p.issuer, "/")+"/.well-known/openid-configuration", &d); err != nil {
		return nil, unavailable("discovery")
	}
	if d.Issuer != p.issuer || !p.endpointOK(d.AuthorizationEndpoint) || !p.endpointOK(d.TokenEndpoint) || !p.endpointOK(d.JWKSURI) {
		return nil, unavailable("discovery document")
	}
	p.mu.Lock()
	p.doc, p.docAt = &d, p.now()
	p.mu.Unlock()
	return &d, nil
}

// Begin implements identity.Provider.
func (p *Provider) Begin(ctx context.Context, redirectURI string) (identity.Start, error) {
	if err := ctx.Err(); err != nil {
		return identity.Start{}, unavailable("request cancelled")
	}
	if err := p.allow.Check(redirectURI); err != nil {
		return identity.Start{}, err
	}
	d, err := p.discover(ctx)
	if err != nil {
		return identity.Start{}, err
	}
	var s identity.Start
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
		"prompt":                {"select_account"},
	}
	sep := "?"
	if strings.Contains(d.AuthorizationEndpoint, "?") {
		sep = "&"
	}
	s.URL = d.AuthorizationEndpoint + sep + q.Encode()
	return s, nil
}

// Complete implements identity.Provider.
func (p *Provider) Complete(ctx context.Context, s identity.Start, cb identity.Callback) (identity.Identity, error) {
	if err := ctx.Err(); err != nil {
		return identity.Identity{}, unavailable("request cancelled")
	}
	if s.State == "" || subtle.ConstantTimeCompare([]byte(cb.State), []byte(s.State)) != 1 {
		return identity.Identity{}, identity.ErrStateMismatch
	}
	if cb.Error != "" {
		return identity.Identity{}, identity.ErrProviderDenied
	}
	if cb.Code == "" || s.Nonce == "" || s.CodeVerifier == "" || p.allow.Check(s.RedirectURI) != nil {
		return identity.Identity{}, invalid("callback")
	}
	d, err := p.discover(ctx)
	if err != nil {
		return identity.Identity{}, err
	}
	raw, err := p.exchange(ctx, d, s, cb.Code)
	if err != nil {
		return identity.Identity{}, err
	}
	return p.verify(ctx, d, raw, s.Nonce)
}

func (p *Provider) exchange(ctx context.Context, d *discovery, s identity.Start, code string) (string, error) {
	form := url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"redirect_uri":  {s.RedirectURI},
		"client_id":     {p.clientID},
		"client_secret": {p.secret},
		"code_verifier": {s.CodeVerifier},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, d.TokenEndpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return "", unavailable("token request")
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	res, err := p.http.Do(req)
	if err != nil {
		return "", unavailable("token endpoint")
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode >= 500:
		return "", unavailable("token endpoint")
	case res.StatusCode != http.StatusOK:
		return "", invalid("code exchange")
	}
	var body struct {
		IDToken string `json:"id_token"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, maxBody)).Decode(&body); err != nil || body.IDToken == "" {
		return "", invalid("token response")
	}
	return body.IDToken, nil
}

type claims struct {
	Iss           string          `json:"iss"`
	Aud           json.RawMessage `json:"aud"`
	Azp           string          `json:"azp"`
	Sub           string          `json:"sub"`
	Email         string          `json:"email"`
	EmailVerified json.RawMessage `json:"email_verified"`
	Nonce         string          `json:"nonce"`
	Hd            string          `json:"hd"`
	Exp           json.Number     `json:"exp"`
	Iat           json.Number     `json:"iat"`
}

func (p *Provider) verify(ctx context.Context, d *discovery, raw, nonce string) (identity.Identity, error) {
	parts := strings.Split(raw, ".")
	if len(parts) != 3 {
		return identity.Identity{}, invalid("token form")
	}
	var head struct {
		Alg string `json:"alg"`
		Kid string `json:"kid"`
	}
	if err := decodeSegment(parts[0], &head); err != nil || head.Alg != "RS256" || head.Kid == "" {
		return identity.Identity{}, invalid("token header")
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || len(sig) == 0 {
		return identity.Identity{}, invalid("token signature")
	}
	key, err := p.key(ctx, d, head.Kid)
	if err != nil {
		return identity.Identity{}, err
	}
	sum := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if rsa.VerifyPKCS1v15(key, crypto.SHA256, sum[:], sig) != nil {
		return identity.Identity{}, invalid("token signature")
	}
	var c claims
	if err := decodeSegment(parts[1], &c); err != nil {
		return identity.Identity{}, invalid("token claims")
	}
	if !p.issuerOK(d, c.Iss) || !p.audienceOK(c.Aud, c.Azp) {
		return identity.Identity{}, invalid("token issuer or audience")
	}
	exp, err1 := c.Exp.Int64()
	iat, err2 := c.Iat.Int64()
	now := p.now()
	if err1 != nil || err2 != nil || !now.Before(time.Unix(exp, 0)) || time.Unix(iat, 0).After(now.Add(5*time.Minute)) {
		return identity.Identity{}, invalid("token lifetime")
	}
	if c.Nonce == "" || subtle.ConstantTimeCompare([]byte(c.Nonce), []byte(nonce)) != 1 {
		return identity.Identity{}, invalid("token nonce")
	}
	if c.Sub == "" || len(c.Sub) > 255 || len(c.Email) > 320 || len(c.Hd) > 253 {
		return identity.Identity{}, invalid("token subject")
	}
	return identity.Identity{Issuer: Issuer, Subject: c.Sub, Email: c.Email, EmailVerified: verified(c.EmailVerified), HostedDomain: c.Hd}, nil
}

func decodeSegment(seg string, v any) error {
	b, err := base64.RawURLEncoding.DecodeString(seg)
	if err != nil {
		return err
	}
	dec := json.NewDecoder(strings.NewReader(string(b)))
	dec.UseNumber()
	return dec.Decode(v)
}

// issuerOK accepts the discovered issuer and, for Google, its scheme-less spelling.
func (p *Provider) issuerOK(d *discovery, iss string) bool {
	return iss != "" && (iss == d.Issuer || (d.Issuer == Issuer && iss == "accounts.google.com"))
}

// audienceOK wants this client as the audience; with several audiences, this client must also be
// the authorized party.
func (p *Provider) audienceOK(raw json.RawMessage, azp string) bool {
	var one string
	if json.Unmarshal(raw, &one) == nil {
		return one == p.clientID && (azp == "" || azp == p.clientID)
	}
	var many []string
	if json.Unmarshal(raw, &many) != nil {
		return false
	}
	found := false
	for _, a := range many {
		found = found || a == p.clientID
	}
	return found && (len(many) == 1 && (azp == "" || azp == p.clientID) || azp == p.clientID)
}

func verified(raw json.RawMessage) bool {
	var b bool
	if json.Unmarshal(raw, &b) == nil {
		return b
	}
	var s string
	return json.Unmarshal(raw, &s) == nil && s == "true"
}

// key returns the signing key for kid, refreshing the key set once when the key ID is unknown
// (Google rotates its keys). Tokens come only from the token endpoint over the server's own
// connection, so a refresh happens at most once per code exchange.
func (p *Provider) key(ctx context.Context, d *discovery, kid string) (*rsa.PublicKey, error) {
	p.mu.Lock()
	k, ok := p.keys[kid]
	p.mu.Unlock()
	if ok {
		return k, nil
	}
	var set struct {
		Keys []struct {
			Kty, Kid, N, E, Alg, Use string
		} `json:"keys"`
	}
	if err := p.get(ctx, d.JWKSURI, &set); err != nil {
		return nil, unavailable("key set")
	}
	keys := map[string]*rsa.PublicKey{}
	for _, j := range set.Keys {
		if j.Kty != "RSA" || j.Kid == "" || (j.Alg != "" && j.Alg != "RS256") || (j.Use != "" && j.Use != "sig") {
			continue
		}
		n, err1 := base64.RawURLEncoding.DecodeString(j.N)
		e, err2 := base64.RawURLEncoding.DecodeString(j.E)
		if err1 != nil || err2 != nil || len(n) < 256 || len(e) == 0 || len(e) > 4 {
			continue
		}
		ev := int(new(big.Int).SetBytes(e).Int64())
		if ev < 3 {
			continue
		}
		keys[j.Kid] = &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: ev}
	}
	p.mu.Lock()
	p.keys = keys
	k, ok = keys[kid]
	p.mu.Unlock()
	if !ok {
		return nil, invalid("token key")
	}
	return k, nil
}
