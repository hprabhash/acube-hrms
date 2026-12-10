package identity_test

import (
	"errors"
	"regexp"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity"
)

// RFC 7636 appendix B.
func TestPKCEChallengeMatchesRFC7636(t *testing.T) {
	got := identity.PKCEChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")
	if want := "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"; got != want {
		t.Fatalf("PKCEChallenge = %q, want %q", got, want)
	}
}

var unreserved = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

func TestNewSecretIsLongUnreservedAndUnique(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 64; i++ {
		s, err := identity.NewSecret()
		if err != nil {
			t.Fatal(err)
		}
		if !unreserved.MatchString(s) {
			t.Fatalf("secret %q is not 43 base64url characters (256 bits)", s)
		}
		if seen[s] {
			t.Fatalf("secret repeated: %q", s)
		}
		seen[s] = true
	}
}

func TestRedirectAllowlistIsExact(t *testing.T) {
	allow, err := identity.NewRedirectAllowlist([]string{"https://hr.example/api/v1/auth/oidc/google/callback"})
	if err != nil {
		t.Fatal(err)
	}
	if err := allow.Check("https://hr.example/api/v1/auth/oidc/google/callback"); err != nil {
		t.Fatalf("exact match refused: %v", err)
	}
	for _, bad := range []string{
		"https://hr.example/api/v1/auth/oidc/google/callback/",
		"https://hr.example/api/v1/auth/oidc/google/callback?x=1",
		"https://HR.example/api/v1/auth/oidc/google/callback",
		"http://hr.example/api/v1/auth/oidc/google/callback",
		"https://hr.example.evil/api/v1/auth/oidc/google/callback",
		"https://hr.example/api/v1/auth/oidc/google/callback#f",
		"",
	} {
		if err := allow.Check(bad); !errors.Is(err, identity.ErrRedirectNotAllowed) {
			t.Errorf("Check(%q) = %v, want ErrRedirectNotAllowed", bad, err)
		}
	}
}

func TestRedirectAllowlistRejectsUnsafeEntries(t *testing.T) {
	for _, bad := range [][]string{
		nil,
		{"not a url"},
		{"https://hr.example/cb#fragment"},
		{"https://user:pw@hr.example/cb"},
		{"javascript:alert(1)"},
		{"https://*.example/cb"},
		{"https://hr.example/cb?next=/home"},
		{"https://HR.example/cb"},
		{"https://hr.example:443/cb"},
		{"http://localhost:80/cb"},
	} {
		if _, err := identity.NewRedirectAllowlist(bad); err == nil {
			t.Errorf("NewRedirectAllowlist(%q) accepted an unsafe entry", bad)
		}
	}
	// Plain http is allowed only for loopback development hosts.
	if _, err := identity.NewRedirectAllowlist([]string{"http://localhost:3000/cb"}); err != nil {
		t.Errorf("loopback http refused: %v", err)
	}
	if _, err := identity.NewRedirectAllowlist([]string{"http://hr.example/cb"}); err == nil {
		t.Error("non-loopback http accepted")
	}
}
