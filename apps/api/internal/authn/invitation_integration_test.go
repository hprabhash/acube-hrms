//go:build integration

package authn

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

const invitee = "00000000-0000-7000-8000-0000000009a1"

// invite creates an invited user in Tenant A with an open invitation and returns its token.
func (e *env) invite(userID, email, tok string) string {
	e.t.Helper()
	e.exec(`INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ($1, $2, $3, 'Invitee A', 'invited')`, userID, tenantA, email)
	e.exec(`INSERT INTO invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
	         VALUES ($1, $2, app.token_hash($3), $4, now() + interval '2 days')`, tenantA, userID, tok, userA1)
	return tok
}

// HR-005: inspecting a live invitation shows who it is for and how it can be accepted. Google
// is not offered until Google sign-in exists (IMP-058); no cookie is set (KL-67).
func TestInspectInvitation(t *testing.T) {
	e := newEnv(t)
	tok := e.invite(invitee, "invitee@tenant-a.example", strings.Repeat("a1", 32))
	w := e.public("/api/v1/auth/invitations/inspect", map[string]any{"token": tok})
	if w.Code != 200 {
		t.Fatalf("inspect: %d %s", w.Code, w.Body.String())
	}
	var got map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &got)
	if got["organizationName"] != "Tenant A Pvt Ltd" || got["email"] != "invitee@tenant-a.example" || got["displayName"] != "Invitee A" || got["expiresAt"] == nil {
		t.Fatalf("summary: %v", got)
	}
	if m, _ := json.Marshal(got["methods"]); string(m) != `["password"]` {
		t.Fatalf("methods: %s", m)
	}
	if w.Header().Get("Set-Cookie") != "" {
		t.Fatalf("a cookie was set: %s", w.Header().Get("Set-Cookie"))
	}
	// Reading it consumes nothing.
	if w := e.public("/api/v1/auth/invitations/inspect", map[string]any{"token": tok}); w.Code != 200 {
		t.Fatalf("second inspect: %d", w.Code)
	}
}

// An unknown, expired, revoked or accepted invitation is one 404, with the same body.
func TestInspectRefusalsLookTheSame(t *testing.T) {
	e := newEnv(t)
	expired := e.invite("00000000-0000-7000-8000-0000000009a2", "expired@tenant-a.example", strings.Repeat("b2", 32))
	e.exec(`UPDATE invitations SET created_at = now() - interval '3 days', expires_at = now() - interval '1 second' WHERE token_hash = app.token_hash($1)`, expired)
	revoked := e.invite("00000000-0000-7000-8000-0000000009a3", "revoked@tenant-a.example", strings.Repeat("c3", 32))
	e.exec(`UPDATE invitations SET revoked_at = now() WHERE token_hash = app.token_hash($1)`, revoked)
	want := ""
	for name, tok := range map[string]any{"unknown": strings.Repeat("ee", 32), "expired": expired, "revoked": revoked} {
		got := problem(t, e.public("/api/v1/auth/invitations/inspect", map[string]any{"token": tok}))
		if want == "" {
			want = got
			if !strings.HasPrefix(got, "404 ") {
				t.Fatalf("%s: %s", name, got)
			}
		}
		if got != want {
			t.Errorf("%s: %s, want %s", name, got, want)
		}
	}
}

// D7 P3: invitation failures share the credential-recovery failure limit per address.
func TestInvitationFailuresAreLimited(t *testing.T) {
	e := newEnv(t)
	tok := e.invite(invitee, "invitee@tenant-a.example", strings.Repeat("a1", 32))
	for i := range 10 {
		if w := e.public("/api/v1/auth/invitations/inspect", map[string]any{"token": strings.Repeat("0", 64-i) + strings.Repeat("f", i)}); w.Code != 404 {
			t.Fatalf("failure %d: %d", i+1, w.Code)
		}
	}
	for path, body := range map[string]map[string]any{
		"/api/v1/auth/invitations/inspect": {"token": tok},
		"/api/v1/auth/invitations/accept":  {"token": tok, "newPassword": "A-Brand-New-Password-7"},
	} {
		w := e.public(path, body)
		if w.Code != 429 || w.Header().Get("Retry-After") == "" {
			t.Fatalf("%s after 10 failures: %d", path, w.Code)
		}
	}
	if w := e.public("/api/v1/auth/invitations/inspect", map[string]any{"token": tok}, from("203.0.113.9")); w.Code != 200 {
		t.Fatalf("another address was limited: %d", w.Code)
	}
}

// AUTH-010: accepting sets the first password (BR-SEC-001 with the company minimum), activates
// the account, signs in and is audited once by the database. A refused password leaves the
// invitation usable; a used invitation is the same 404 as an unknown one.
func TestAcceptInvitation(t *testing.T) {
	e := newEnv(t)
	e.exec(`UPDATE organization_settings SET password_min_length = 14 WHERE tenant_id = $1`, tenantA)
	tok := e.invite(invitee, "invitee@tenant-a.example", strings.Repeat("a1", 32))
	for name, tc := range map[string]struct{ pw, code string }{
		"below the company minimum": {"Thirteen-ch-1", "too_short"},
		"too few classes":           {"aaaaaaaaaaaaaaaaaaaa", "invalid"},
		"the email":                 {"INVITEE@tenant-a.example", "not_allowed"},
	} {
		w := e.public("/api/v1/auth/invitations/accept", map[string]any{"token": tok, "newPassword": tc.pw})
		if w.Code != 422 || !strings.Contains(w.Body.String(), `"pointer":"/newPassword"`) || !strings.Contains(w.Body.String(), `"code":"`+tc.code+`"`) {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
		}
	}
	const pw = "Fourteen-chars-1"
	w := e.public("/api/v1/auth/invitations/accept", map[string]any{"token": tok, "newPassword": pw})
	if w.Code != 200 {
		t.Fatalf("accept: %d %s", w.Code, w.Body.String())
	}
	var body struct {
		Outcome string
		Session struct {
			User      struct{ Email string }
			CsrfToken string
		}
	}
	_ = json.Unmarshal(w.Body.Bytes(), &body)
	if body.Outcome != "signed_in" || body.Session.User.Email != "invitee@tenant-a.example" || body.Session.CsrfToken == "" {
		t.Fatalf("body: %s", w.Body.String())
	}
	c := cookie(w, "__Host-acube_session")
	if c == nil {
		t.Fatalf("no session cookie")
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", c.Value); w.Code != 200 {
		t.Fatalf("the new session does not work: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM users WHERE id = $1 AND status = 'active'`, invitee); n != 1 {
		t.Fatalf("the account is not active")
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.invitation_accepted' AND entity_id = $1`, invitee); n != 1 {
		t.Fatalf("%d audit rows, want 1 (written by the database)", n)
	}
	if w := e.signIn("invitee@tenant-a.example", pw); w.Code != 200 {
		t.Fatalf("sign-in with the first password: %d", w.Code)
	}
	unknown := problem(t, e.public("/api/v1/auth/invitations/accept", map[string]any{"token": strings.Repeat("ee", 32), "newPassword": pw}))
	used := problem(t, e.public("/api/v1/auth/invitations/accept", map[string]any{"token": tok, "newPassword": pw}))
	if !strings.HasPrefix(used, "404 ") || used != unknown {
		t.Fatalf("used %s, unknown %s", used, unknown)
	}
}

// Two acceptances of one invitation at once: exactly one signs in.
func TestConcurrentAcceptance(t *testing.T) {
	e := newEnv(t)
	tok := e.invite(invitee, "invitee@tenant-a.example", strings.Repeat("a1", 32))
	codes := make(chan int, 4)
	for range 4 {
		go func() {
			codes <- e.public("/api/v1/auth/invitations/accept", map[string]any{"token": tok, "newPassword": "A-Brand-New-Password-7"}).Code
		}()
	}
	ok := 0
	for range 4 {
		if <-codes == 200 {
			ok++
		}
	}
	if ok != 1 {
		t.Fatalf("%d acceptances succeeded", ok)
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE user_id = $1`, invitee); n != 1 {
		t.Fatalf("%d sessions", n)
	}
}
