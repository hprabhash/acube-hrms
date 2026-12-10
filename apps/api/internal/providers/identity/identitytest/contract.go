// Package identitytest is the contract every identity.Provider adapter must pass.
// The fake runs it in CI; the Google adapter runs it against a local
// deterministic OIDC provider (docs/architecture/AUTHENTICATION_AND_GOOGLE_LOGIN.md).
package identitytest

import (
	"context"
	"errors"
	"net/url"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity"
)

// Tamper names a defect the driver puts into the provider's response.
type Tamper int

const (
	WrongNonce Tamper = iota + 1
	WrongAudience
	WrongIssuer
	Expired
	BadSignature
)

// User is a test identity at the provider.
type User struct {
	Subject       string
	Email         string
	EmailVerified bool
}

// Driver plays the user and the provider's login page for a test.
type Driver interface {
	// Authorize returns the callback the provider would send after the user signs in.
	Authorize(t *testing.T, s identity.Start, u User) identity.Callback
	// AuthorizeTampered returns a callback whose token carries the defect.
	AuthorizeTampered(t *testing.T, s identity.Start, u User, d Tamper) identity.Callback
	// Issuer is the issuer the provider's tokens must carry.
	Issuer() string
}

// Factory builds a fresh provider, with the given redirect allowlist, and its driver.
type Factory func(t *testing.T, allowedRedirects []string) (identity.Provider, Driver)

const redirect = "https://hr.example/api/v1/auth/oidc/test/callback"

// Run runs the contract.
func Run(t *testing.T, newProvider Factory) {
	ctx := context.Background()
	alice := User{Subject: "1001", Email: "alice@example.com", EmailVerified: true}

	t.Run("begin refuses a redirect outside the allowlist", func(t *testing.T) {
		p, _ := newProvider(t, []string{redirect})
		if _, err := p.Begin(ctx, redirect+"x"); !errors.Is(err, identity.ErrRedirectNotAllowed) {
			t.Fatalf("Begin = %v, want ErrRedirectNotAllowed", err)
		}
	})

	t.Run("begin issues fresh state, nonce and PKCE verifier", func(t *testing.T) {
		p, _ := newProvider(t, []string{redirect})
		a, err := p.Begin(ctx, redirect)
		if err != nil {
			t.Fatal(err)
		}
		b, err := p.Begin(ctx, redirect)
		if err != nil {
			t.Fatal(err)
		}
		for _, s := range []identity.Start{a, b} {
			if len(s.State) < 43 || len(s.Nonce) < 43 || len(s.CodeVerifier) < 43 {
				t.Fatalf("secrets shorter than 256 bits: %+v", s)
			}
			if s.RedirectURI != redirect {
				t.Fatalf("RedirectURI = %q", s.RedirectURI)
			}
			u, err := url.Parse(s.URL)
			if err != nil {
				t.Fatal(err)
			}
			q := u.Query()
			if q.Get("state") != s.State || q.Get("nonce") != s.Nonce ||
				q.Get("code_challenge") != identity.PKCEChallenge(s.CodeVerifier) ||
				q.Get("code_challenge_method") != "S256" || q.Get("response_type") != "code" ||
				q.Get("redirect_uri") != redirect {
				t.Fatalf("authorization URL lacks state, nonce, S256 PKCE or redirect: %s", s.URL)
			}
			if q.Get("code_verifier") != "" {
				t.Fatal("the verifier must never leave the server")
			}
		}
		if a.State == b.State || a.Nonce == b.Nonce || a.CodeVerifier == b.CodeVerifier {
			t.Fatal("two starts share a secret")
		}
	})

	t.Run("complete returns issuer and subject for a valid sign-in", func(t *testing.T) {
		p, d := newProvider(t, []string{redirect})
		s, err := p.Begin(ctx, redirect)
		if err != nil {
			t.Fatal(err)
		}
		id, err := p.Complete(ctx, s, d.Authorize(t, s, alice))
		if err != nil {
			t.Fatal(err)
		}
		if id.Issuer != d.Issuer() || id.Subject != alice.Subject || id.Email != alice.Email || !id.EmailVerified {
			t.Fatalf("identity = %+v", id)
		}
	})

	t.Run("an unverified email is reported, not hidden", func(t *testing.T) {
		p, d := newProvider(t, []string{redirect})
		s, _ := p.Begin(ctx, redirect)
		bob := User{Subject: "1002", Email: "bob@example.com", EmailVerified: false}
		id, err := p.Complete(ctx, s, d.Authorize(t, s, bob))
		if err != nil {
			t.Fatal(err)
		}
		if id.EmailVerified {
			t.Fatal("EmailVerified true for an unverified email")
		}
	})

	t.Run("a state mismatch is refused", func(t *testing.T) {
		p, d := newProvider(t, []string{redirect})
		s, _ := p.Begin(ctx, redirect)
		cb := d.Authorize(t, s, alice)
		cb.State = cb.State[:len(cb.State)-1] + flip(cb.State[len(cb.State)-1])
		if _, err := p.Complete(ctx, s, cb); !errors.Is(err, identity.ErrStateMismatch) {
			t.Fatalf("Complete = %v, want ErrStateMismatch", err)
		}
	})

	t.Run("a provider error is refused", func(t *testing.T) {
		p, _ := newProvider(t, []string{redirect})
		s, _ := p.Begin(ctx, redirect)
		cb := identity.Callback{State: s.State, Error: "access_denied"}
		if _, err := p.Complete(ctx, s, cb); !errors.Is(err, identity.ErrProviderDenied) {
			t.Fatalf("Complete = %v, want ErrProviderDenied", err)
		}
	})

	t.Run("a callback used for another start is refused", func(t *testing.T) {
		p, d := newProvider(t, []string{redirect})
		s1, _ := p.Begin(ctx, redirect)
		s2, _ := p.Begin(ctx, redirect)
		cb := d.Authorize(t, s1, alice)
		cb.State = s2.State
		if _, err := p.Complete(ctx, s2, cb); !errors.Is(err, identity.ErrInvalidToken) {
			t.Fatalf("Complete = %v, want ErrInvalidToken (code bound to another verifier and nonce)", err)
		}
	})

	t.Run("a stolen code without its PKCE verifier is refused", func(t *testing.T) {
		p, d := newProvider(t, []string{redirect})
		s, _ := p.Begin(ctx, redirect)
		cb := d.Authorize(t, s, alice)
		forged := s
		var err error
		if forged.CodeVerifier, err = identity.NewSecret(); err != nil {
			t.Fatal(err)
		}
		if _, err := p.Complete(ctx, forged, cb); !errors.Is(err, identity.ErrInvalidToken) {
			t.Fatalf("Complete = %v, want ErrInvalidToken", err)
		}
	})

	t.Run("a code issued for another redirect URI is refused", func(t *testing.T) {
		other := redirect + "2"
		p, d := newProvider(t, []string{redirect, other})
		s, _ := p.Begin(ctx, redirect)
		cb := d.Authorize(t, s, alice)
		moved := s
		moved.RedirectURI = other
		if _, err := p.Complete(ctx, moved, cb); !errors.Is(err, identity.ErrInvalidToken) {
			t.Fatalf("Complete = %v, want ErrInvalidToken", err)
		}
	})

	t.Run("a code is accepted once", func(t *testing.T) {
		p, d := newProvider(t, []string{redirect})
		s, _ := p.Begin(ctx, redirect)
		cb := d.Authorize(t, s, alice)
		if _, err := p.Complete(ctx, s, cb); err != nil {
			t.Fatal(err)
		}
		if _, err := p.Complete(ctx, s, cb); !errors.Is(err, identity.ErrInvalidToken) {
			t.Fatalf("replay = %v, want ErrInvalidToken", err)
		}
	})

	for _, c := range []struct {
		name string
		d    Tamper
	}{
		{"wrong nonce", WrongNonce}, {"wrong audience", WrongAudience}, {"wrong issuer", WrongIssuer},
		{"expired token", Expired}, {"bad signature", BadSignature},
	} {
		t.Run("a token with a "+c.name+" is refused", func(t *testing.T) {
			p, d := newProvider(t, []string{redirect})
			s, _ := p.Begin(ctx, redirect)
			if _, err := p.Complete(ctx, s, d.AuthorizeTampered(t, s, alice, c.d)); !errors.Is(err, identity.ErrInvalidToken) {
				t.Fatalf("Complete = %v, want ErrInvalidToken", err)
			}
		})
	}
}

func flip(c byte) string {
	if c == 'A' {
		return "B"
	}
	return "A"
}
