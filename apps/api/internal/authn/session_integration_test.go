//go:build integration

package authn

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// signedIn signs a user in and returns the session token.
func (e *env) signedIn(identifier string, opts ...func(*http.Request)) string {
	e.t.Helper()
	w := e.signIn(identifier, goodPass, opts...)
	c := cookie(w, "__Host-acube_session")
	if w.Code != 200 || c == nil {
		e.t.Fatalf("sign-in for the test failed: %d %s", w.Code, w.Body.String())
	}
	return c.Value
}

func (e *env) call(method, path, token string, opts ...func(*http.Request)) *httptest.ResponseRecorder {
	e.t.Helper()
	r := httptest.NewRequest(method, path, nil)
	r.Header.Set("Origin", origin)
	r.RemoteAddr = "198.51.100.7:4242"
	if token != "" {
		r.AddCookie(&http.Cookie{Name: "__Host-acube_session", Value: token})
	}
	for _, o := range opts {
		o(r)
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	return w
}

func csrf(v string) func(*http.Request) {
	return func(r *http.Request) { r.Header.Set("X-CSRF-Token", v) }
}

func cleared(w *httptest.ResponseRecorder) bool {
	c := cookie(w, "__Host-acube_session")
	return c != nil && c.MaxAge < 0
}

// getSession returns the calling session only, with a CSRF token for that session, and
// counts as activity (the idle timeout moves on).
func TestGetSessionReturnsTheCallersSession(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	e.exec(`UPDATE sessions SET last_seen_at = now() - interval '10 minutes', idle_expires_at = now() + interval '1 minute'
	         WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, tok)
	w := e.call(http.MethodGet, "/api/v1/auth/session", tok)
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	var s struct {
		User         struct{ ID string } `json:"user"`
		Organization struct{ Name string }
		CsrfToken    string `json:"csrfToken"`
		Permissions  []any  `json:"permissions"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &s); err != nil {
		t.Fatal(err)
	}
	if s.User.ID != userA1 || s.CsrfToken != session.CSRFToken(e.csrfKey, tok) || s.Permissions == nil {
		t.Fatalf("session %+v", s)
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8'))
	                  AND last_seen_at > now() - interval '1 minute' AND idle_expires_at > now() + interval '1 hour'`, tok); n != 1 {
		t.Fatal("the request did not count as activity")
	}
	if w.Header().Get("Cache-Control") == "" || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
		t.Fatalf("a personal response may be cached: %q", w.Header().Get("Cache-Control"))
	}
}

// No session, a malformed, revoked, expired or other-zone token, a disabled user and a
// suspended company are all the same 401 unauthenticated, and the stale cookie is cleared.
func TestNoValidSessionIsUnauthenticated(t *testing.T) {
	e := newEnv(t)
	revoked := e.signedIn("asha@tenant-a.example")
	e.exec(`UPDATE sessions SET revoked_at = now() WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, revoked)
	expired := e.signedIn("asha@tenant-a.example")
	e.exec(`UPDATE sessions SET idle_expires_at = now() - interval '1 second' WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, expired)
	disabledTok := e.signedIn("bala@tenant-b.example")
	e.exec(`UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = $1`, userB1)
	want := ""
	for name, tok := range map[string]string{
		"no cookie": "", "malformed": "not-a-token", "unknown": strings.Repeat("c", 64),
		"revoked": revoked, "expired": expired, "disabled user": disabledTok,
	} {
		w := e.call(http.MethodGet, "/api/v1/auth/session", tok)
		got := problem(t, w)
		if want == "" {
			want = got
			if !strings.HasPrefix(want, "401 ") || !strings.Contains(want, `"code":"unauthenticated"`) {
				t.Fatalf("%s: %s", name, want)
			}
		}
		if got != want {
			t.Errorf("%s: %s, want %s", name, got, want)
		}
		if tok != "" && !cleared(w) {
			t.Errorf("%s: the stale cookie was not cleared", name)
		}
	}
	e.exec(`UPDATE users SET status = 'active', disabled_at = NULL WHERE id = $1`, userB1)
	suspended := e.signedIn("asha@tenant-a.example")
	e.exec(`UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = $1`, tenantA)
	if w := e.call(http.MethodGet, "/api/v1/auth/session", suspended); problem(t, w) != want {
		t.Errorf("suspended company: %s", problem(t, w))
	}
	// A two-step challenge token is never a session.
	r := httptest.NewRequest(http.MethodGet, "/api/v1/auth/session", nil)
	r.AddCookie(&http.Cookie{Name: "__Host-acube_two_step", Value: strings.Repeat("d", 64)})
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	if w.Code != 401 {
		t.Errorf("a challenge cookie was accepted as a session: %d", w.Code)
	}
}

// signOut needs the session's own CSRF token; it revokes that session only, clears the cookie,
// is audited, and the token is dead afterwards (ADR-007).
func TestSignOut(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	other := e.signedIn("asha@tenant-a.example")
	for name, opt := range map[string]func(*http.Request){
		"no CSRF token":           func(*http.Request) {},
		"wrong CSRF token":        csrf("forged"),
		"another session's token": csrf(session.CSRFToken(e.csrfKey, other)),
		"two CSRF headers": func(r *http.Request) {
			r.Header.Add("X-CSRF-Token", session.CSRFToken(e.csrfKey, tok))
			r.Header.Add("X-CSRF-Token", session.CSRFToken(e.csrfKey, tok))
		},
	} {
		if w := e.call(http.MethodPost, "/api/v1/auth/sign-out", tok, opt); w.Code != 403 {
			t.Errorf("%s: %d", name, w.Code)
		}
	}
	if w := e.call(http.MethodPost, "/api/v1/auth/sign-out", "", csrf("x")); w.Code != 401 {
		t.Errorf("no session: %d", w.Code)
	}
	w := e.call(http.MethodPost, "/api/v1/auth/sign-out", tok, csrf(session.CSRFToken(e.csrfKey, tok)))
	if w.Code != 204 || !cleared(w) {
		t.Fatalf("sign-out: %d, cookie cleared %v, %s", w.Code, cleared(w), w.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8')) AND revoked_at IS NOT NULL`, tok); n != 1 {
		t.Fatal("the session was not revoked")
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8')) AND revoked_at IS NULL`, other); n != 1 {
		t.Fatal("sign-out revoked another session")
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.signed_out' AND actor_user_id = $1 AND tenant_id = $2`, userA1, tenantA); n != 1 {
		t.Fatalf("%d sign-out audit rows", n)
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", tok); w.Code != 401 {
		t.Fatalf("a signed-out token still works: %d", w.Code)
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", other); w.Code != 200 {
		t.Fatalf("the other session stopped working: %d", w.Code)
	}
}

// D7 P4 (owner): standard-read is 300 per minute per session. One session's limit does not
// touch another's.
func TestSessionReadsAreRateLimitedPerSession(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	other := e.signedIn("bala@tenant-b.example")
	for i := 0; i < 300; i++ {
		if w := e.call(http.MethodGet, "/api/v1/auth/session", tok); w.Code != 200 {
			t.Fatalf("request %d: %d", i+1, w.Code)
		}
	}
	w := e.call(http.MethodGet, "/api/v1/auth/session", tok)
	if w.Code != 429 || w.Header().Get("Retry-After") == "" {
		t.Fatalf("request 301: %d", w.Code)
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", other); w.Code != 200 {
		t.Fatalf("another session was limited: %d", w.Code)
	}
}

// Concurrency: requests racing a sign-out either complete on the live session or are refused;
// none succeeds after the sign-out commits.
func TestSignOutRacesReads(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	var wg sync.WaitGroup
	codes := make([]int, 10)
	for i := range codes {
		wg.Add(1)
		go func() { defer wg.Done(); codes[i] = e.call(http.MethodGet, "/api/v1/auth/session", tok).Code }()
	}
	if w := e.call(http.MethodPost, "/api/v1/auth/sign-out", tok, csrf(session.CSRFToken(e.csrfKey, tok))); w.Code != 204 {
		t.Fatalf("sign-out: %d", w.Code)
	}
	wg.Wait()
	for i, c := range codes { // each racing read is the live session or a clean refusal
		if c != 200 && c != 401 {
			t.Errorf("racing read %d: %d", i+1, c)
		}
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", tok); w.Code != 401 {
		t.Fatalf("after sign-out: %d", w.Code)
	}
}

// Failure path: an outage of the application pool is a generic 500.
func TestSessionOutage(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	e.d.Pool(t, testdb.App).Close()
	if w := e.call(http.MethodGet, "/api/v1/auth/session", tok); w.Code != 500 || strings.Contains(w.Body.String(), "pool") {
		t.Fatalf("outage: %d %s", w.Code, w.Body.String())
	}
}

// A session well inside its idle window is not written on every read (design Â§8).
func TestAFreshSessionIsNotTouchedOnEveryRead(t *testing.T) {
	e := newEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	e.exec(`UPDATE sessions SET last_seen_at = now() - interval '10 minutes', idle_expires_at = now() + interval '470 minutes'
	         WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, tok)
	if w := e.call(http.MethodGet, "/api/v1/auth/session", tok); w.Code != 200 {
		t.Fatalf("status %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8'))
	                  AND last_seen_at < now() - interval '9 minutes'`, tok); n != 1 {
		t.Fatal("a fresh session was written on a read")
	}
}

// CX-S2W3-1: a dead session is the one 401 on sign-out too, whatever its CSRF header, and its
// cookie is cleared. CX-S2W3-2: an empty session cookie is cleared.
func TestSignOutWithADeadSessionIsUnauthenticated(t *testing.T) {
	e := newEnv(t)
	revoked := e.signedIn("asha@tenant-a.example")
	e.exec(`UPDATE sessions SET revoked_at = now() WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, revoked)
	expired := e.signedIn("asha@tenant-a.example")
	e.exec(`UPDATE sessions SET idle_expires_at = now() - interval '1 second' WHERE token_hash = sha256(convert_to($1, 'UTF8'))`, expired)
	want := strings.Replace(problem(t, e.call(http.MethodGet, "/api/v1/auth/session", revoked)), "/api/v1/auth/session", "/api/v1/auth/sign-out", 1)
	for name, tc := range map[string]struct {
		tok string
		opt func(*http.Request)
	}{
		"revoked, no CSRF":    {revoked, func(*http.Request) {}},
		"revoked, wrong CSRF": {revoked, csrf("forged")},
		"revoked, right CSRF": {revoked, csrf(session.CSRFToken(e.csrfKey, revoked))},
		"expired, wrong CSRF": {expired, csrf("forged")},
		"malformed, no CSRF":  {"not-a-token", func(*http.Request) {}},
	} {
		w := e.call(http.MethodPost, "/api/v1/auth/sign-out", tc.tok, tc.opt)
		if got := problem(t, w); got != want || !cleared(w) {
			t.Errorf("%s: %s, cookie cleared %v; want %s", name, got, cleared(w), want)
		}
	}
	r := httptest.NewRequest(http.MethodGet, "/api/v1/auth/session", nil)
	r.Header.Set("Cookie", "__Host-acube_session=")
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	if w.Code != 401 || !cleared(w) {
		t.Errorf("empty cookie: %d, cleared %v", w.Code, cleared(w))
	}
}
