package config

import (
	"errors"
	"strings"
	"testing"
)

// IMP-148: Google sign-in is off unless the operator sets all three values; real credentials are
// an operator action.
func TestGoogleIsOffWithoutConfiguration(t *testing.T) {
	c, err := Load(env(nil))
	if err != nil {
		t.Fatal(err)
	}
	if c.Google != nil {
		t.Fatalf("Google = %+v, want nil", c.Google)
	}
}

func TestGoogleNeedsAllThreeValues(t *testing.T) {
	for _, over := range []map[string]string{
		{"ACUBE_OIDC_GOOGLE_CLIENT_ID": "id.apps.example"},
		{"ACUBE_OIDC_GOOGLE_CLIENT_ID": "id.apps.example", "ACUBE_OIDC_GOOGLE_CLIENT_SECRET": "s3cret-value"},
		{"ACUBE_OIDC_GOOGLE_REDIRECT_URL": "http://localhost:3000/api/v1/auth/oidc/google/callback"},
	} {
		_, err := Load(env(over))
		if !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), "ACUBE_OIDC_GOOGLE") {
			t.Errorf("%v: err = %v", over, err)
		}
		if err != nil && strings.Contains(err.Error(), "s3cret-value") {
			t.Errorf("the secret was printed: %v", err)
		}
	}
}

func TestGoogleConfiguration(t *testing.T) {
	c, err := Load(env(map[string]string{
		"ACUBE_OIDC_GOOGLE_CLIENT_ID":     "id.apps.example",
		"ACUBE_OIDC_GOOGLE_CLIENT_SECRET": "s3cret-value",
		"ACUBE_OIDC_GOOGLE_REDIRECT_URL":  "http://localhost:3000/api/v1/auth/oidc/google/callback",
	}))
	if err != nil {
		t.Fatal(err)
	}
	g := c.Google
	if g == nil || g.ClientID != "id.apps.example" || g.ClientSecret.Reveal() != "s3cret-value" ||
		g.RedirectURL != "http://localhost:3000/api/v1/auth/oidc/google/callback" || g.IssuerOverride != "" {
		t.Fatalf("Google = %+v", g)
	}
}

// The redirect must be this server's callback on the public origin, and the test issuer override
// is refused in production.
func TestGoogleRedirectAndOverrideAreChecked(t *testing.T) {
	three := func(extra map[string]string) map[string]string {
		m := map[string]string{
			"ACUBE_OIDC_GOOGLE_CLIENT_ID":     "id.apps.example",
			"ACUBE_OIDC_GOOGLE_CLIENT_SECRET": "s3cret-value",
			"ACUBE_OIDC_GOOGLE_REDIRECT_URL":  "http://localhost:3000/api/v1/auth/oidc/google/callback",
		}
		for k, v := range extra {
			m[k] = v
		}
		return m
	}
	for name, over := range map[string]map[string]string{
		"another origin": three(map[string]string{"ACUBE_OIDC_GOOGLE_REDIRECT_URL": "http://evil.example/api/v1/auth/oidc/google/callback"}),
		"another path":   three(map[string]string{"ACUBE_OIDC_GOOGLE_REDIRECT_URL": "http://localhost:3000/elsewhere"}),
		"a query":        three(map[string]string{"ACUBE_OIDC_GOOGLE_REDIRECT_URL": "http://localhost:3000/api/v1/auth/oidc/google/callback?x=1"}),
		"bad override":   three(map[string]string{"ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE": "ftp://x"}),
	} {
		if _, err := Load(env(over)); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: err = %v", name, err)
		}
	}
	if _, err := Load(env(three(map[string]string{"ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE": "http://127.0.0.1:5555"}))); err != nil {
		t.Errorf("a loopback test issuer outside production: %v", err)
	}
	prod := map[string]string{
		"ACUBE_OIDC_GOOGLE_CLIENT_ID":       "id.apps.example",
		"ACUBE_OIDC_GOOGLE_CLIENT_SECRET":   "s3cret-value",
		"ACUBE_OIDC_GOOGLE_REDIRECT_URL":    "https://hrms.example/api/v1/auth/oidc/google/callback",
		"ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE": "http://127.0.0.1:5555",
	}
	_, err := Load(production(prod))
	if !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), "ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE") {
		t.Errorf("production override: %v", err)
	}
}
