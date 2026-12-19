//go:build integration

package authn

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/google/googlefake"
)

// D-36b (owner, 2026-12-20): a linked identity signs in only while its email is at one of the
// company's own domains and Google's hosted-domain claim names it. A consumer account linked
// earlier, a Workspace account at another domain and any account while the list is empty all get
// the one generic message that sends the person to their password.
func TestGoogleSignInNeedsACompanyDomain(t *testing.T) {
	e := newGoogleEnv(t)
	e.link(userA1, tenantA, ashaSubject, "asha@tenant-a.example")
	if w := e.googleSignIn(asha, googlefake.None); cookie(w, "__Host-acube_session") == nil {
		t.Fatalf("a Workspace account at the company's domain: %s", location(w))
	}
	for name, u := range map[string]googlefake.User{
		"consumer account":      {Subject: ashaSubject, Email: "asha.personal@gmail.com", EmailVerified: true},
		"no hosted domain":      {Subject: ashaSubject, Email: "asha@tenant-a.example", EmailVerified: true},
		"other hosted domain":   {Subject: ashaSubject, Email: "asha@tenant-a.example", EmailVerified: true, HD: "elsewhere.example"},
		"another company's one": {Subject: ashaSubject, Email: "asha@tenant-b.example", EmailVerified: true, HD: "tenant-b.example"},
	} {
		w := e.googleSignIn(u, googlefake.None)
		if location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
			t.Errorf("%s: %d %s", name, w.Code, location(w))
		}
	}
	e.exec(`UPDATE organization_settings SET google_sign_in_domains = '{}' WHERE tenant_id = $1`, tenantA)
	if w := e.googleSignIn(asha, googlefake.None); location(w) != "/sign-in?error=google" {
		t.Fatalf("an empty list: %s", location(w))
	}
}

// D-36b: with no domain listed Google is not offered on My profile; linking a Google account
// outside the list is refused and nothing is linked.
func TestLinkingGoogleNeedsACompanyDomain(t *testing.T) {
	e := newGoogleEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	start := func() (string, string) {
		w := e.write(http.MethodPost, "/api/v1/me/google-identity/link", tok, map[string]any{"method": "password", "currentPassword": goodPass})
		var s struct {
			RedirectURL string `json:"redirectUrl"`
		}
		_ = json.Unmarshal(w.Body.Bytes(), &s)
		sc := cookie(w, stateCookie)
		if w.Code != 200 || sc == nil {
			t.Fatalf("start link: %d %s", w.Code, w.Body.String())
		}
		return s.RedirectURL, sc.Value
	}
	to, st := start()
	code, state, _ := e.google.Grant(to, googlefake.User{Subject: "asha-gmail", Email: "asha.personal@gmail.com", EmailVerified: true}, googlefake.None)
	if w := e.callback(state, code, st, withCookie("__Host-acube_session", tok)); location(w) != "/me/profile/security?google=error" {
		t.Fatalf("a consumer account: %s", location(w))
	}
	if n := e.count(`SELECT count(*) FROM external_identities WHERE user_id = $1`, userA1); n != 0 {
		t.Fatal("a consumer account was linked")
	}
	e.exec(`UPDATE organization_settings SET google_sign_in_domains = '{}' WHERE tenant_id = $1`, tenantA)
	if m := e.myGoogle(tok); m["available"] != false {
		t.Fatalf("an empty list still offers Google: %v", m)
	}
}
