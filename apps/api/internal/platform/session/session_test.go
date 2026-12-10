package session

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

var (
	key    = []byte(strings.Repeat("k", 32))
	tokenA = strings.Repeat("a", 64)
	tokenB = strings.Repeat("b", 64)
)

const origin = "https://hrms.example"

func ok() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
}

func do(h http.Handler, method string, set func(*http.Request)) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, "https://hrms.example/api/v1/x", nil)
	if set != nil {
		set(req)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestSetCookieHasTheRequiredAttributes(t *testing.T) {
	rec := httptest.NewRecorder()
	Set(rec, Tenant, tokenA, 0)
	c := rec.Result().Cookies()
	if len(c) != 1 {
		t.Fatalf("cookies %v", c)
	}
	got := c[0]
	if got.Name != "__Host-acube_session" || got.Value != tokenA || !got.Secure || !got.HttpOnly ||
		got.SameSite != http.SameSiteLaxMode || got.Path != "/" || got.Domain != "" {
		t.Fatalf("cookie %+v", got)
	}
	if got.MaxAge != 0 || !got.Expires.IsZero() {
		t.Fatal("a session without keep-signed-in must be a browser-session cookie")
	}
	rec = httptest.NewRecorder()
	Set(rec, Tenant, tokenA, 3600)
	if c := rec.Result().Cookies()[0]; c.MaxAge != 3600 {
		t.Fatalf("keep-signed-in cookie MaxAge %d, want 3600", c.MaxAge)
	}
}

func TestClearExpiresTheCookie(t *testing.T) {
	rec := httptest.NewRecorder()
	Clear(rec, Platform)
	c := rec.Result().Cookies()[0]
	if c.Name != "__Host-acube_platform_session" || c.MaxAge >= 0 || c.Value != "" || !c.Secure || c.Path != "/" {
		t.Fatalf("cleared cookie %+v", c)
	}
}

func TestEachZoneReadsOnlyItsOwnCookie(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.AddCookie(&http.Cookie{Name: "__Host-acube_platform_session", Value: tokenB})
	if got := Token(req, Tenant); got != "" {
		t.Fatalf("the tenant zone read the platform cookie: %q", got)
	}
	if got := Token(req, Platform); got != tokenB {
		t.Fatalf("the platform zone read %q", got)
	}
	req = httptest.NewRequest(http.MethodGet, "/", nil)
	req.AddCookie(&http.Cookie{Name: "acube_session", Value: tokenA}) // without the __Host- prefix
	if got := Token(req, Tenant); got != "" {
		t.Fatalf("an unprefixed cookie was accepted: %q", got)
	}
}

func TestCSRFTokenIsBoundToTheSession(t *testing.T) {
	a, b := CSRFToken(key, tokenA), CSRFToken(key, tokenB)
	if a == "" || a == b || a == CSRFToken([]byte(strings.Repeat("j", 32)), tokenA) {
		t.Fatal("tokens must differ by session and by key")
	}
	if a != CSRFToken(key, tokenA) {
		t.Fatal("the token must be stable for one session")
	}
	if strings.Contains(a, tokenA) || strings.Contains(a, tokenA[:16]) {
		t.Fatal("the CSRF token reveals the session token")
	}
}

func TestOriginCheckGuardsEveryUnsafeMethod(t *testing.T) {
	h := RequireOrigin(origin)(ok())
	for _, m := range []string{http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete} {
		if rec := do(h, m, func(r *http.Request) { r.Header.Set("Origin", origin) }); rec.Code != 204 {
			t.Errorf("%s from the public origin: %d", m, rec.Code)
		}
		for name, set := range map[string]func(*http.Request){
			"no Origin":          nil,
			"other site":         func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") },
			"null origin":        func(r *http.Request) { r.Header.Set("Origin", "null") },
			"scheme downgrade":   func(r *http.Request) { r.Header.Set("Origin", "http://hrms.example") },
			"suffix trick":       func(r *http.Request) { r.Header.Set("Origin", "https://hrms.example.evil.example") },
			"port":               func(r *http.Request) { r.Header.Set("Origin", "https://hrms.example:8443") },
			"two Origin headers": func(r *http.Request) { r.Header.Add("Origin", origin); r.Header.Add("Origin", "https://evil.example") },
		} {
			rec := do(h, m, set)
			if rec.Code != 403 || !strings.Contains(rec.Body.String(), `"code":"forbidden"`) {
				t.Errorf("%s with %s: %d %s, want 403 forbidden", m, name, rec.Code, rec.Body)
			}
		}
	}
	for _, m := range []string{http.MethodGet, http.MethodHead, http.MethodOptions} {
		if rec := do(h, m, nil); rec.Code != 204 {
			t.Errorf("safe %s without Origin: %d", m, rec.Code)
		}
	}
}

func TestCSRFCheckNeedsTheSessionsToken(t *testing.T) {
	h := RequireCSRF(key, Tenant)(ok())
	withSession := func(tok string, csrf ...string) func(*http.Request) {
		return func(r *http.Request) {
			r.AddCookie(&http.Cookie{Name: "__Host-acube_session", Value: tok})
			for _, c := range csrf {
				r.Header.Add("X-CSRF-Token", c)
			}
		}
	}
	if rec := do(h, http.MethodPost, withSession(tokenA, CSRFToken(key, tokenA))); rec.Code != 204 {
		t.Fatalf("a correct token was refused: %d", rec.Code)
	}
	for name, set := range map[string]func(*http.Request){
		"no header":               withSession(tokenA),
		"another session's token": withSession(tokenA, CSRFToken(key, tokenB)),
		"empty header":            withSession(tokenA, ""),
		"truncated":               withSession(tokenA, CSRFToken(key, tokenA)[:10]),
		"two headers":             withSession(tokenA, CSRFToken(key, tokenA), "x"),
	} {
		if rec := do(h, http.MethodPost, set); rec.Code != 403 {
			t.Errorf("%s: %d, want 403", name, rec.Code)
		}
	}
	// Without any session cookie the caller is not signed in: 401, not a CSRF 403.
	if rec := do(h, http.MethodPost, func(r *http.Request) { r.Header.Set("X-CSRF-Token", CSRFToken(key, tokenA)) }); rec.Code != 401 ||
		!strings.Contains(rec.Body.String(), `"code":"unauthenticated"`) {
		t.Errorf("no session cookie: %d %s, want 401 unauthenticated", rec.Code, rec.Body)
	}
	if rec := do(h, http.MethodGet, withSession(tokenA)); rec.Code != 204 {
		t.Fatalf("a safe method needs no CSRF token: %d", rec.Code)
	}
}
