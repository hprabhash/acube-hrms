package google_test

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/google"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/google/googlefake"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/identitytest"
)

const (
	clientID = "acube-test-client.apps.example"
	secret   = "fake-client-secret-for-tests-only"
	redirect = "https://hr.example/api/v1/auth/oidc/google/callback"
)

// driver plays the person at the local provider for the contract suite.
type driver struct{ f *googlefake.Server }

var tampers = map[identitytest.Tamper]googlefake.Tamper{
	identitytest.WrongNonce: googlefake.WrongNonce, identitytest.WrongAudience: googlefake.WrongAudience,
	identitytest.WrongIssuer: googlefake.WrongIssuer, identitytest.Expired: googlefake.Expired,
	identitytest.BadSignature: googlefake.BadSignature,
}

func (d driver) Authorize(t *testing.T, s identity.Start, u identitytest.User) identity.Callback {
	return d.grant(t, s, googlefake.User{Subject: u.Subject, Email: u.Email, EmailVerified: u.EmailVerified}, googlefake.None)
}

func (d driver) AuthorizeTampered(t *testing.T, s identity.Start, u identitytest.User, x identitytest.Tamper) identity.Callback {
	return d.grant(t, s, googlefake.User{Subject: u.Subject, Email: u.Email, EmailVerified: u.EmailVerified}, tampers[x])
}

func (d driver) grant(t *testing.T, s identity.Start, u googlefake.User, x googlefake.Tamper) identity.Callback {
	t.Helper()
	code, state, err := d.f.Grant(s.URL, u, x)
	if err != nil {
		t.Fatal(err)
	}
	return identity.Callback{State: state, Code: code}
}

// Issuer is the issuer the adapter reports: Google's, whatever the discovery URL (00004 CHECK).
func (d driver) Issuer() string { return google.Issuer }

func start(t *testing.T) *googlefake.Server {
	t.Helper()
	f, err := googlefake.Start(clientID, secret)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(f.Close)
	return f
}

func adapter(t *testing.T, f *googlefake.Server, redirects []string) *google.Provider {
	t.Helper()
	p, err := google.New(google.Config{ClientID: clientID, ClientSecret: secret, RedirectURIs: redirects,
		DiscoveryIssuer: f.URL, HTTPClient: f.Client()})
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// The provider contract, against the real adapter and the local provider (IMP-148).
func TestContract(t *testing.T) {
	identitytest.Run(t, func(t *testing.T, allowed []string) (identity.Provider, identitytest.Driver) {
		f := start(t)
		return adapter(t, f, allowed), driver{f}
	})
}

func TestConfigIsChecked(t *testing.T) {
	for name, c := range map[string]google.Config{
		"no client ID":     {ClientSecret: secret, RedirectURIs: []string{redirect}},
		"no client secret": {ClientID: clientID, RedirectURIs: []string{redirect}},
		"no redirect":      {ClientID: clientID, ClientSecret: secret},
		"http redirect":    {ClientID: clientID, ClientSecret: secret, RedirectURIs: []string{"http://hr.example/cb"}},
		"http issuer":      {ClientID: clientID, ClientSecret: secret, RedirectURIs: []string{redirect}, DiscoveryIssuer: "http://idp.example"},
	} {
		if _, err := google.New(c); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	p, err := google.New(google.Config{ClientID: clientID, ClientSecret: secret, RedirectURIs: []string{redirect}})
	if err != nil || p.Name() != "google" {
		t.Fatalf("Google itself: %v", err)
	}
}

func TestBeginAsksGoogleForOpenIDEmailAndAccountChoice(t *testing.T) {
	f := start(t)
	s, err := adapter(t, f, []string{redirect}).Begin(context.Background(), redirect)
	if err != nil {
		t.Fatal(err)
	}
	u, _ := url.Parse(s.URL)
	q := u.Query()
	if !strings.HasPrefix(s.URL, f.URL+"/authorize?") || q.Get("scope") != "openid email" || q.Get("prompt") != "select_account" ||
		q.Get("client_id") != clientID || q.Get("hd") != "" || q.Get("client_secret") != "" {
		t.Fatalf("authorization URL: %s", s.URL)
	}
}

func complete(t *testing.T, f *googlefake.Server, p *google.Provider, u googlefake.User, x googlefake.Tamper) (identity.Identity, error) {
	t.Helper()
	s, err := p.Begin(context.Background(), redirect)
	if err != nil {
		t.Fatal(err)
	}
	code, state, err := f.Grant(s.URL, u, x)
	if err != nil {
		t.Fatal(err)
	}
	return p.Complete(context.Background(), s, identity.Callback{State: state, Code: code})
}

var gita = googlefake.User{Subject: "1001", Email: "gita@tenant-a.example", EmailVerified: true}

// AUTH-003 and D-36b (owner, 2026-12-20): the identity is still the issuer and subject; the
// hosted-domain claim is carried through as it came, for the company's domain check, and an
// account without it (a personal account) carries none. The claim alone never decides access.
func TestTheHostedDomainIsCarriedNotTrusted(t *testing.T) {
	f := start(t)
	p := adapter(t, f, []string{redirect})
	withHD := gita
	withHD.HD = "tenant-a.example"
	a, err := complete(t, f, p, withHD, googlefake.None)
	if err != nil {
		t.Fatal(err)
	}
	b, err := complete(t, f, p, gita, googlefake.None)
	if err != nil {
		t.Fatal(err)
	}
	if a.Issuer != google.Issuer || a.Subject != "1001" || a.HostedDomain != "tenant-a.example" {
		t.Fatalf("with hd %+v", a)
	}
	if b.Issuer != a.Issuer || b.Subject != a.Subject || b.Email != a.Email || b.HostedDomain != "" {
		t.Fatalf("without hd %+v", b)
	}
}

func TestTokenDefectsAreRefused(t *testing.T) {
	f := start(t)
	p := adapter(t, f, []string{redirect})
	for name, x := range map[string]googlefake.Tamper{
		"alg none": googlefake.AlgNone, "alg HS256": googlefake.AlgHS256, "unpublished key": googlefake.UnknownKey,
		"second audience chosen": googlefake.SecondAudience,
	} {
		if _, err := complete(t, f, p, gita, x); !errors.Is(err, identity.ErrInvalidToken) {
			t.Errorf("%s: %v, want ErrInvalidToken", name, err)
		}
	}
}

// Google rotates its keys: an unknown key ID refreshes the key set once.
func TestAKeyRotationRefreshesTheKeySet(t *testing.T) {
	f := start(t)
	p := adapter(t, f, []string{redirect})
	if _, err := complete(t, f, p, gita, googlefake.None); err != nil {
		t.Fatal(err)
	}
	before := f.JWKSFetches()
	if _, err := complete(t, f, p, gita, googlefake.None); err != nil {
		t.Fatal(err)
	}
	if f.JWKSFetches() != before {
		t.Fatalf("the key set was fetched again without a new key ID (%d to %d)", before, f.JWKSFetches())
	}
	if err := f.Rotate(); err != nil {
		t.Fatal(err)
	}
	if _, err := complete(t, f, p, gita, googlefake.None); err != nil {
		t.Fatalf("after rotation: %v", err)
	}
	if f.JWKSFetches() != before+1 {
		t.Fatalf("key set fetches %d, want %d", f.JWKSFetches(), before+1)
	}
}

func TestAWrongClientSecretIsRefused(t *testing.T) {
	f := start(t)
	p, err := google.New(google.Config{ClientID: clientID, ClientSecret: "not-the-secret", RedirectURIs: []string{redirect},
		DiscoveryIssuer: f.URL, HTTPClient: f.Client()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := complete(t, f, p, gita, googlefake.None); !errors.Is(err, identity.ErrInvalidToken) {
		t.Fatalf("Complete = %v, want ErrInvalidToken", err)
	}
}

func TestAnOutageIsRetryableAndNamesNoSecret(t *testing.T) {
	f := start(t)
	p := adapter(t, f, []string{redirect})
	s, err := p.Begin(context.Background(), redirect)
	if err != nil {
		t.Fatal(err)
	}
	code, state, err := f.Grant(s.URL, gita, googlefake.None)
	if err != nil {
		t.Fatal(err)
	}
	f.Down(true)
	_, err = p.Complete(context.Background(), s, identity.Callback{State: state, Code: code})
	if !errors.Is(err, identity.ErrUnavailable) {
		t.Fatalf("Complete = %v, want ErrUnavailable", err)
	}
	for _, v := range []string{secret, code, s.CodeVerifier, s.Nonce} {
		if strings.Contains(err.Error(), v) {
			t.Fatalf("the error names a secret value: %v", err)
		}
	}
	// A fresh adapter cannot even begin while discovery is down.
	if _, err := adapter(t, f, []string{redirect}).Begin(context.Background(), redirect); !errors.Is(err, identity.ErrUnavailable) {
		t.Fatalf("Begin = %v, want ErrUnavailable", err)
	}
}

// Discovery must name the configured issuer, so a look-alike document is refused.
func TestDiscoveryMustNameTheIssuer(t *testing.T) {
	f := start(t)
	other := start(t)
	p, err := google.New(google.Config{ClientID: clientID, ClientSecret: secret, RedirectURIs: []string{redirect},
		DiscoveryIssuer: f.URL + "/", HTTPClient: other.Client()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.Begin(context.Background(), redirect); !errors.Is(err, identity.ErrUnavailable) {
		t.Fatalf("Begin = %v, want ErrUnavailable for an issuer mismatch", err)
	}
}
