//go:build integration

package authn

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/ProtonMail/go-crypto/openpgp"
	"github.com/ProtonMail/go-crypto/openpgp/armor"
	"github.com/ProtonMail/go-crypto/openpgp/packet"
)

// mailerKey installs a throwaway public key, so reset requests can queue their email, and
// returns the armored private key that opens them (the demo's mailer uses it).
func (e *env) mailerKey() []byte {
	e.t.Helper()
	ent, err := openpgp.NewEntity("acube authn test", "", "", &packet.Config{Algorithm: packet.PubKeyAlgoRSA, RSABits: 2048})
	if err != nil {
		e.t.Fatal(err)
	}
	armored := func(blockType string, write func(*bytes.Buffer) error) []byte {
		var raw, out bytes.Buffer
		if err := write(&raw); err != nil {
			e.t.Fatal(err)
		}
		w, _ := armor.Encode(&out, blockType, nil)
		_, _ = w.Write(raw.Bytes())
		_ = w.Close()
		return out.Bytes()
	}
	pub := armored(openpgp.PublicKeyType, func(b *bytes.Buffer) error { return ent.Serialize(b) })
	priv := armored(openpgp.PrivateKeyType, func(b *bytes.Buffer) error { return ent.SerializePrivate(b, nil) })
	e.exec(`SELECT app.install_mailer_key('test-1', $1)`, string(pub))
	return priv
}

func (e *env) public(path string, body any, opts ...func(*http.Request)) *httptest.ResponseRecorder {
	e.t.Helper()
	b, _ := json.Marshal(body)
	r := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(b))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", origin)
	r.RemoteAddr = "198.51.100.7:4242"
	for _, o := range opts {
		o(r)
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	return w
}

// resetToken stores a live reset token for a user and returns it.
func (e *env) resetToken(userID, tenantID, tok string) string {
	e.t.Helper()
	e.exec(`INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at)
	         VALUES ($1, $2, sha256(convert_to($3, 'UTF8')), now() + interval '30 minutes')`, tenantID, userID, tok)
	return tok
}

// AUTH-009: a reset request is always 202 with the same response, whether or not an account
// matches; for a match the database issues one token, queues the email and audits.
func TestRequestPasswordReset(t *testing.T) {
	e := newEnv(t)
	e.mailerKey()
	known := e.public("/api/v1/auth/password-reset", map[string]any{"identifier": "Asha@Tenant-A.example"})
	unknown := e.public("/api/v1/auth/password-reset", map[string]any{"identifier": "nobody@nowhere.example"})
	for name, w := range map[string]*httptest.ResponseRecorder{"known": known, "unknown": unknown} {
		if w.Code != 202 || w.Body.Len() != 0 || w.Header().Get("Set-Cookie") != "" {
			t.Fatalf("%s: %d %q", name, w.Code, w.Body.String())
		}
	}
	if n := e.count(`SELECT count(*) FROM password_reset_tokens WHERE user_id = $1 AND used_at IS NULL`, userA1); n != 1 {
		t.Fatalf("%d tokens", n)
	}
	if n := e.count(`SELECT count(*) FROM app.auth_email_outbox WHERE user_id = $1 AND kind = 'password_reset'`, userA1); n != 1 {
		t.Fatalf("%d emails queued", n)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.password_reset_requested' AND entity_id = $1 AND request_id IS NOT NULL`, userA1); n != 1 {
		t.Fatalf("%d audit rows (one, written by the database only: KL-43)", n)
	}
	// KL-43 (Z-56): the API adds no audit row of its own to either request, and an unknown
	// identifier writes none.
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.password_reset_requested'`); n != 1 {
		t.Fatalf("%d reset audit rows in all, want the known account's one", n)
	}
}

// KL-56 (IMP-228): a request for an account does more database work than one for an unknown
// identifier; both answer no sooner than ResetResponseFloor after they arrive, so the time
// taken does not tell whether the account exists.
func TestPasswordResetTakesTheSameTime(t *testing.T) {
	e := newEnv(t)
	e.mailerKey()
	for _, id := range []string{"Asha@Tenant-A.example", "nobody@nowhere.example"} {
		start := time.Now()
		if w := e.public("/api/v1/auth/password-reset", map[string]any{"identifier": id}); w.Code != 202 {
			t.Fatalf("%s: %d", id, w.Code)
		}
		if took := time.Since(start); took < ResetResponseFloor {
			t.Fatalf("%s answered after %v, before the floor %v", id, took, ResetResponseFloor)
		}
	}
	if ResetResponseFloor < 200*time.Millisecond {
		t.Fatalf("the floor %v is too short to cover the database work", ResetResponseFloor)
	}
}

// D-39 (owner, 2026-12-20; KL-55): reset requests count per identifier AND client address, 3 an
// hour, so someone else asking for a victim's resets uses up only their own allowance (case and
// spacing do not make a new identifier). A limited request still answers 202 but does nothing.
func TestPasswordResetRequestsAreLimitedPerIdentifierAndAddress(t *testing.T) {
	e := newEnv(t)
	e.mailerKey()
	for i, id := range []string{"asha@tenant-a.example", " ASHA@tenant-a.example", "asha@TENANT-A.example ", "Asha@tenant-a.example"} {
		if w := e.public("/api/v1/auth/password-reset", map[string]any{"identifier": id}, from("203.0.113.9")); w.Code != 202 || w.Body.Len() != 0 {
			t.Fatalf("request %d: %d %s", i+1, w.Code, w.Body.String())
		}
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.password_reset_requested' AND entity_id = $1`, userA1); n != 3 {
		t.Fatalf("%d requests from one address reached the database, want 3", n)
	}
	// The real person, elsewhere, can still ask.
	if w := e.public("/api/v1/auth/password-reset", map[string]any{"identifier": "asha@tenant-a.example"}, from("192.0.2.44")); w.Code != 202 {
		t.Fatalf("victim: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.password_reset_requested' AND entity_id = $1`, userA1); n != 4 {
		t.Fatalf("the victim's request from another address was blocked (%d requests)", n)
	}
}

// D-39: whatever the addresses, at most 10 requests an hour per identifier reach an account.
func TestPasswordResetRequestsAreCappedPerIdentifier(t *testing.T) {
	e := newEnv(t)
	e.mailerKey()
	for i := range 12 {
		if w := e.public("/api/v1/auth/password-reset", map[string]any{"identifier": "asha@tenant-a.example"}, from("203.0.113."+strconv.Itoa(10+i))); w.Code != 202 {
			t.Fatalf("request %d: %d", i+1, w.Code)
		}
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.password_reset_requested' AND entity_id = $1`, userA1); n != 10 {
		t.Fatalf("%d requests reached the database, want the cap of 10", n)
	}
}

// D7 P3 (owner): 10 requests per client address per hour, whatever the identifier.
func TestPasswordResetRequestsAreLimitedPerAddress(t *testing.T) {
	e := newEnv(t)
	e.mailerKey()
	for i := range 10 {
		e.public("/api/v1/auth/password-reset", map[string]any{"identifier": "nobody" + string(rune('a'+i)) + "@nowhere.example"})
	}
	if w := e.public("/api/v1/auth/password-reset", map[string]any{"identifier": "asha@tenant-a.example"}); w.Code != 202 {
		t.Fatalf("limited: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.password_reset_requested'`); n != 0 {
		t.Fatalf("the 11th request reached the database")
	}
}

// A reset token sets the password once, revokes every session and trusted browser (D10), and is
// audited; an unknown, used or expired token is one 422.
func TestConfirmPasswordReset(t *testing.T) {
	e := newEnv(t)
	old := e.signedIn("asha@tenant-a.example")
	tok := e.resetToken(userA1, tenantA, strings.Repeat("ab", 32))
	const newPass = "A-Brand-New-Password-7"
	w := e.public("/api/v1/auth/password-reset/confirm", map[string]any{"token": tok, "newPassword": newPass})
	if w.Code != 204 {
		t.Fatalf("confirm: %d %s", w.Code, w.Body.String())
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", old); w.Code != 401 {
		t.Fatalf("an old session survived the reset: %d", w.Code)
	}
	if w := e.signIn("asha@tenant-a.example", goodPass); w.Code != 401 {
		t.Fatalf("the old password still works: %d", w.Code)
	}
	if w := e.signIn("asha@tenant-a.example", newPass); w.Code != 200 {
		t.Fatalf("the new password does not work: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.password_reset_completed' AND entity_id = $1`, userA1); n != 1 {
		t.Fatalf("%d audit rows", n)
	}
	expired := strings.Repeat("cd", 32)
	// BR-SEC-001 on reset: the company minimum, 3 of 4 character classes, not the email. A refused
	// password does not use up the token and does not count against the address.
	e.exec(`UPDATE organization_settings SET password_min_length = 16 WHERE tenant_id = $1`, tenantB)
	strong := e.resetToken(userB1, tenantB, strings.Repeat("9a", 32))
	for name, tc := range map[string]struct{ pw, code string }{
		"below the company minimum": {"Fifteen-chars-1", "too_short"},
		"too few classes":           {"aaaaaaaaaaaaaaaaaaaa", "invalid"},
		"the email":                 {"BALA@tenant-b.example", "not_allowed"},
	} {
		w := e.public("/api/v1/auth/password-reset/confirm", map[string]any{"token": strong, "newPassword": tc.pw})
		if w.Code != 422 || !strings.Contains(w.Body.String(), `"pointer":"/newPassword"`) || !strings.Contains(w.Body.String(), `"code":"`+tc.code+`"`) {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
		}
	}
	if w := e.public("/api/v1/auth/password-reset/confirm", map[string]any{"token": strong, "newPassword": "Sixteen-chars-ok-1"}); w.Code != 204 {
		t.Fatalf("a valid password after refusals: %d %s", w.Code, w.Body.String())
	}
	e.resetToken(userB1, tenantB, expired)
	e.exec(`UPDATE password_reset_tokens SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 second' WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, expired)
	want := ""
	for name, token := range map[string]string{"used": tok, "unknown": strings.Repeat("ef", 32), "expired": expired} {
		got := problem(t, e.public("/api/v1/auth/password-reset/confirm", map[string]any{"token": token, "newPassword": newPass}))
		if want == "" {
			want = got
			if !strings.HasPrefix(got, "422 ") || !strings.Contains(got, `"pointer":"/token"`) {
				t.Fatalf("%s: %s", name, got)
			}
		}
		if got != want {
			t.Errorf("%s: %s, want %s", name, got, want)
		}
	}
}

// D7 P3 (owner): 10 failed confirmations per address per 15 minutes; then even a valid token
// is refused with 429 until the window passes.
func TestPasswordResetConfirmFailuresAreLimited(t *testing.T) {
	e := newEnv(t)
	for i := range 10 {
		if w := e.public("/api/v1/auth/password-reset/confirm", map[string]any{"token": strings.Repeat("0", 40+i), "newPassword": "A-Brand-New-Password-7"}); w.Code != 422 {
			t.Fatalf("failure %d: %d", i+1, w.Code)
		}
	}
	tok := e.resetToken(userA1, tenantA, strings.Repeat("ab", 32))
	w := e.public("/api/v1/auth/password-reset/confirm", map[string]any{"token": tok, "newPassword": "A-Brand-New-Password-7"})
	if w.Code != 429 || w.Header().Get("Retry-After") == "" {
		t.Fatalf("after 10 failures: %d", w.Code)
	}
	if w := e.public("/api/v1/auth/password-reset/confirm", map[string]any{"token": tok, "newPassword": "A-Brand-New-Password-7"}, from("203.0.113.9")); w.Code != 204 {
		t.Fatalf("another address was limited: %d", w.Code)
	}
}

// changeMyPassword checks the current password, sets the new one, revokes every other session
// and trusted browser (D10), and gives the caller a fresh session cookie; audited by the
// database.
func TestChangeMyPassword(t *testing.T) {
	e := newEnv(t)
	keepBody, _ := json.Marshal(map[string]any{"identifier": "asha@tenant-a.example", "password": goodPass, "keepSignedIn": true})
	kr := httptest.NewRequest(http.MethodPost, "/api/v1/auth/sign-in", bytes.NewReader(keepBody))
	kr.Header.Set("Content-Type", "application/json")
	kr.Header.Set("Origin", origin)
	kr.RemoteAddr = "198.51.100.7:4242"
	kw := httptest.NewRecorder()
	e.h.ServeHTTP(kw, kr)
	tok := cookie(kw, "__Host-acube_session").Value
	other := e.signedIn("asha@tenant-a.example")
	e.exec(`INSERT INTO trusted_devices (tenant_id, user_id, token_hash, expires_at) VALUES ($1, $2, sha256(convert_to('dev', 'UTF8')), now() + interval '1 day')`, tenantA, userA1)
	const newPass = "A-Brand-New-Password-7"
	noCSRF := func(r *http.Request) { r.Header.Del("X-CSRF-Token") }
	if w := e.write(http.MethodPut, "/api/v1/me/password", tok, map[string]any{"currentPassword": goodPass, "newPassword": newPass}, noCSRF); w.Code != 403 {
		t.Fatalf("no CSRF token: %d", w.Code)
	}
	w := e.write(http.MethodPut, "/api/v1/me/password", tok, map[string]any{"currentPassword": goodPass, "newPassword": newPass})
	sc := cookie(w, "__Host-acube_session")
	// A keep-signed-in session keeps its absolute expiry, so the new cookie persists (D6).
	if w.Code != 204 || sc == nil || sc.Value == tok || len(sc.Value) != 64 || !sc.Secure || !sc.HttpOnly || sc.MaxAge <= 3600 {
		t.Fatalf("change: %d %+v %s", w.Code, sc, w.Body.String())
	}
	for name, old := range map[string]string{"the calling session's old token": tok, "another session": other} {
		if w := e.call(http.MethodGet, "/api/v1/auth/session", old); w.Code != 401 {
			t.Errorf("%s still works: %d", name, w.Code)
		}
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", sc.Value); w.Code != 200 {
		t.Fatalf("the new session does not work: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM trusted_devices WHERE user_id = $1 AND revoked_at IS NULL`, userA1); n != 0 {
		t.Fatalf("%d trusted browsers survived the change (D10)", n)
	}
	if w := e.signIn("asha@tenant-a.example", newPass); w.Code != 200 {
		t.Fatalf("the new password does not work: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.password_changed' AND actor_user_id = $1`, userA1); n != 1 {
		t.Fatalf("%d audit rows", n)
	}
}

// A wrong current password is 422 on /currentPassword and changes nothing; 5 failures per
// session per 15 minutes (owner rule), then 429. A new password shorter than the company's
// minimum is 422 on /newPassword.
func TestChangeMyPasswordRefusals(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("bala@tenant-b.example")
	e.exec(`UPDATE organization_settings SET password_min_length = 16 WHERE tenant_id = $1`, tenantB)
	w := e.write(http.MethodPut, "/api/v1/me/password", tok, map[string]any{"currentPassword": goodPass, "newPassword": "Fifteen-chars-1"})
	if w.Code != 422 || !strings.Contains(w.Body.String(), `"pointer":"/newPassword"`) || !strings.Contains(w.Body.String(), `"code":"too_short"`) {
		t.Fatalf("short password: %d %s", w.Code, w.Body.String())
	}
	for name, tc := range map[string]struct{ pw, code string }{
		"too few classes": {"aaaaaaaaaaaaaaaaaaaa", "invalid"},
		"the email":       {"Bala@Tenant-B.example", "not_allowed"},
	} {
		w := e.write(http.MethodPut, "/api/v1/me/password", tok, map[string]any{"currentPassword": goodPass, "newPassword": tc.pw})
		if w.Code != 422 || !strings.Contains(w.Body.String(), `"pointer":"/newPassword"`) || !strings.Contains(w.Body.String(), `"code":"`+tc.code+`"`) {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
		}
	}
	// D-04 (owner, 2026-12-20): the fifth wrong current password reaches the sign-in lockout and
	// signs the person out (TestReauthPasswordFailuresReachTheSignInLockout), so the per-session
	// limit of 5 failures is never reached through this path any more.
	for i := range 4 {
		w := e.write(http.MethodPut, "/api/v1/me/password", tok, map[string]any{"currentPassword": "wrong-password", "newPassword": "A-Brand-New-Password-7"})
		if w.Code != 422 || !strings.Contains(w.Body.String(), `"pointer":"/currentPassword"`) {
			t.Fatalf("failure %d: %d %s", i+1, w.Code, w.Body.String())
		}
	}
	e.exec(`UPDATE password_credentials SET failed_attempts = 0, first_failed_at = NULL WHERE user_id = $1`, userB1)
	if w := e.signIn("bala@tenant-b.example", goodPass); w.Code != 200 {
		t.Fatalf("a refused change altered the password: %d", w.Code)
	}
}

// AUTH-014: listMySessions shows the caller's live sessions only, marking the current one;
// never revoked or expired sessions, and never another user's.
func TestListMySessions(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("asha@tenant-a.example", func(r *http.Request) { r.Header.Set("User-Agent", "Browser One") })
	other := e.signedIn("asha@tenant-a.example")
	revoked := e.signedIn("asha@tenant-a.example")
	expired := e.signedIn("asha@tenant-a.example")
	e.signedIn("bala@tenant-b.example")
	base := e.count(`SELECT count(*) FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND idle_expires_at > now()`, userA1) - 2
	e.exec(`UPDATE sessions SET revoked_at = now() WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, revoked)
	e.exec(`UPDATE sessions SET idle_expires_at = now() - interval '1 second' WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, expired)
	w := e.call(http.MethodGet, "/api/v1/me/sessions", tok)
	var res struct {
		Data []struct {
			ID        string  `json:"id"`
			Current   bool    `json:"current"`
			UserAgent *string `json:"userAgent"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil || w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	ids := map[string]bool{}
	current := 0
	for _, s := range res.Data {
		ids[s.ID] = true
		if s.Current {
			current++
			if s.ID != sessionID(e, tok) || s.UserAgent == nil || *s.UserAgent != "Browser One" {
				t.Fatalf("current session %+v", s)
			}
		}
	}
	if current != 1 || !ids[sessionID(e, other)] || ids[sessionID(e, revoked)] || ids[sessionID(e, expired)] || len(res.Data) != base {
		t.Fatalf("sessions (want %d): %s", base, w.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE id = ANY($1::uuid[]) AND user_id <> $2`, keys(ids), userA1); n != 0 {
		t.Fatal("another user's session listed")
	}
}

func keys(m map[string]bool) []string {
	out := []string{}
	for k := range m {
		out = append(out, k)
	}
	return out
}

func sessionID(e *env, tok string) string {
	e.t.Helper()
	var id string
	if err := e.d.Owner(e.t).QueryRow(e.t.Context(), `SELECT id::text FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, tok).Scan(&id); err != nil {
		e.t.Fatal(err)
	}
	return id
}

// revokeMySession signs out one of the caller's own sessions, audited; another user's, an
// unknown and an already revoked session are one 404. Revoking the current session clears
// its cookie.
func TestRevokeMySession(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	other := e.signedIn("asha@tenant-a.example")
	theirs := e.signedIn("bala@tenant-b.example")
	path := "/api/v1/me/sessions/" + sessionID(e, other)
	if w := e.call(http.MethodDelete, path, tok); w.Code != 403 {
		t.Fatalf("no CSRF token: %d", w.Code)
	}
	if w := e.write(http.MethodDelete, path, tok, nil); w.Code != 204 || cleared(w) {
		t.Fatalf("revoke: %d cleared %v", w.Code, cleared(w))
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", other); w.Code != 401 {
		t.Fatalf("the revoked session still works: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.session_revoked' AND entity_type = 'session' AND entity_id = $1::uuid AND actor_user_id = $2`, sessionID(e, other), userA1); n != 1 {
		t.Fatalf("%d audit rows", n)
	}
	want := ""
	for name, p := range map[string]string{
		"another user's":  "/api/v1/me/sessions/" + sessionID(e, theirs),
		"unknown":         "/api/v1/me/sessions/00000000-0000-7000-8000-00000000dead",
		"already revoked": path,
	} {
		got := strings.Replace(problem(t, e.write(http.MethodDelete, p, tok, nil)), p, "{id}", 1)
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
	if w := e.call(http.MethodGet, "/api/v1/auth/session", theirs); w.Code != 200 {
		t.Fatalf("another user's session was revoked: %d", w.Code)
	}
	w := e.write(http.MethodDelete, "/api/v1/me/sessions/"+sessionID(e, tok), tok, nil)
	if w.Code != 204 || !cleared(w) {
		t.Fatalf("revoke current: %d cleared %v", w.Code, cleared(w))
	}
}

// KL-65: sign out all my other sessions; the calling one and other people's stay signed in.
func TestRevokeMyOtherSessions(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	o1 := e.signedIn("asha@tenant-a.example")
	o2 := e.signedIn("asha@tenant-a.example")
	theirs := e.signedIn("bala@tenant-b.example")
	if w := e.call(http.MethodDelete, "/api/v1/me/sessions", tok); w.Code != 403 {
		t.Fatalf("no CSRF token: %d", w.Code)
	}
	w := e.write(http.MethodDelete, "/api/v1/me/sessions", tok, nil)
	if w.Code != 200 || cleared(w) || !strings.Contains(w.Body.String(), `"revoked":2`) {
		t.Fatalf("revoke others: %d %s cleared %v", w.Code, w.Body.String(), cleared(w))
	}
	for name, s := range map[string]string{"first other": o1, "second other": o2} {
		if w := e.call(http.MethodGet, "/api/v1/auth/session", s); w.Code != 401 {
			t.Fatalf("%s still works: %d", name, w.Code)
		}
	}
	for name, s := range map[string]string{"the calling session": tok, "another user's": theirs} {
		if w := e.call(http.MethodGet, "/api/v1/auth/session", s); w.Code != 200 {
			t.Fatalf("%s was signed out: %d", name, w.Code)
		}
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.session_revoked' AND entity_type = 'session' AND actor_user_id = $1`, userA1); n != 2 {
		t.Fatalf("%d audit rows", n)
	}
	// Nothing left to sign out.
	if w := e.write(http.MethodDelete, "/api/v1/me/sessions", tok, nil); w.Code != 200 || !strings.Contains(w.Body.String(), `"revoked":0`) {
		t.Fatalf("again: %d %s", w.Code, w.Body.String())
	}
}
