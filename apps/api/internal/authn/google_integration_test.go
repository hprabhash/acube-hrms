//go:build integration

package authn

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/config"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/google"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/google/googlefake"
)

const (
	googleClient = "acube-test-client"
	googleSecret = "test-only-client-secret"
	stateCookie  = "__Host-acube_oidc_state"
	inviteCookie = "__Host-acube_invitation"
	ashaSubject  = "google-subject-asha"
)

var asha = googlefake.User{Subject: ashaSubject, Email: "asha@tenant-a.example", EmailVerified: true, HD: "tenant-a.example"}

func (e *env) startGoogle(origin string) *Google {
	t := e.t
	fake, err := googlefake.Start(googleClient, googleSecret)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(fake.Close)
	redirect := origin + config.GoogleCallbackPath
	p, err := google.New(google.Config{ClientID: googleClient, ClientSecret: googleSecret, RedirectURIs: []string{redirect},
		DiscoveryIssuer: fake.URL, HTTPClient: fake.Client()})
	if err != nil {
		t.Fatal(err)
	}
	e.google = fake
	return &Google{Provider: p, RedirectURI: redirect}
}

func newGoogleEnv(t *testing.T) *env { t.Helper(); return newEnvWith(t, origin, true) }

// link records a Google identity for a user directly, as an earlier link would have.
func (e *env) link(userID, tenantID, subject, email string) {
	e.t.Helper()
	e.exec(`INSERT INTO external_identities (tenant_id, user_id, issuer, subject, email_at_link) VALUES ($1, $2, $3, $4, $5)`,
		tenantID, userID, google.Issuer, subject, email)
}

func withCookie(name, value string) func(*http.Request) {
	return func(r *http.Request) { r.AddCookie(&http.Cookie{Name: name, Value: value}) }
}

func (e *env) get(path string, opts ...func(*http.Request)) *httptest.ResponseRecorder {
	e.t.Helper()
	r := httptest.NewRequest(http.MethodGet, path, nil)
	r.RemoteAddr = "198.51.100.7:4242"
	for _, o := range opts {
		o(r)
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	return w
}

// googleStart starts a flow and returns the Google URL and the state cookie's value.
func (e *env) googleStart(query string, opts ...func(*http.Request)) (string, string) {
	e.t.Helper()
	w := e.get("/api/v1/auth/oidc/google/authorize?"+query, opts...)
	c := cookie(w, stateCookie)
	if w.Code != http.StatusFound || c == nil || !strings.HasPrefix(w.Header().Get("Location"), e.google.URL+"/authorize?") {
		e.t.Fatalf("start: %d %s %v", w.Code, w.Header().Get("Location"), c)
	}
	if !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteLaxMode || c.Path != "/" || c.MaxAge != 600 {
		e.t.Fatalf("state cookie %+v", c)
	}
	return w.Header().Get("Location"), c.Value
}

func (e *env) callback(state, code, cookieState string, opts ...func(*http.Request)) *httptest.ResponseRecorder {
	e.t.Helper()
	q := url.Values{"state": {state}}
	if code != "" {
		q.Set("code", code)
	}
	if cookieState != "" {
		opts = append([]func(*http.Request){withCookie(stateCookie, cookieState)}, opts...)
	}
	return e.get("/api/v1/auth/oidc/google/callback?"+q.Encode(), opts...)
}

// googleSignIn runs a whole sign-in as the given Google user.
func (e *env) googleSignIn(u googlefake.User, tamper googlefake.Tamper, opts ...func(*http.Request)) *httptest.ResponseRecorder {
	e.t.Helper()
	to, st := e.googleStart("intent=sign_in", opts...)
	code, state, err := e.google.Grant(to, u, tamper)
	if err != nil {
		e.t.Fatal(err)
	}
	return e.callback(state, code, st, opts...)
}

func location(w *httptest.ResponseRecorder) string { return w.Header().Get("Location") }

// AUTH-002: a linked, verified Google identity of an active user signs in, with the same session
// cookie as a password sign-in; the success is audited; the start asked for openid and email with
// S256 PKCE, and the flow is single use.
func TestGoogleSignsInALinkedAccount(t *testing.T) {
	e := newGoogleEnv(t)
	e.link(userA1, tenantA, ashaSubject, "asha@tenant-a.example")
	to, st := e.googleStart("intent=sign_in&returnTo=/leave")
	u, _ := url.Parse(to)
	q := u.Query()
	if q.Get("scope") != "openid email" || q.Get("code_challenge_method") != "S256" || q.Get("client_id") != googleClient ||
		q.Get("redirect_uri") != origin+config.GoogleCallbackPath || q.Get("nonce") == "" || q.Get("state") != st || q.Has("hd") {
		t.Fatalf("authorization URL %s", to)
	}
	sum := sha256.Sum256([]byte(st))
	if n := e.count(`SELECT count(*) FROM oidc_sign_in_flows WHERE state_hash = $1 AND purpose = 'sign_in'
		AND expires_at BETWEEN now() + interval '9 minutes' AND now() + interval '10 minutes'`, sum[:]); n != 1 {
		t.Fatalf("%d stored flows", n)
	}
	if n := e.count(`SELECT count(*) FROM oidc_sign_in_flows WHERE position(convert_to($1, 'UTF8') IN pkce_verifier_ciphertext) > 0`, q.Get("nonce")); n != 0 {
		t.Fatal("the nonce is stored in clear")
	}
	code, state, err := e.google.Grant(to, asha, googlefake.None)
	if err != nil {
		t.Fatal(err)
	}
	w := e.callback(state, code, st)
	c := cookie(w, "__Host-acube_session")
	if w.Code != http.StatusFound || location(w) != "/leave" || c == nil || len(c.Value) != 64 {
		t.Fatalf("callback: %d %s %v", w.Code, location(w), c)
	}
	if sc := cookie(w, stateCookie); sc == nil || sc.MaxAge >= 0 {
		t.Fatalf("the state cookie is not cleared: %+v", sc)
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8')) AND user_id = $2 AND tenant_id = $3`, c.Value, userA1, tenantA); n != 1 {
		t.Fatal("no session for Asha")
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.oidc_sign_in_succeeded' AND actor_user_id = $1`, userA1); n != 1 {
		t.Fatalf("%d success audits", n)
	}
	// Replaying the callback finds no flow.
	if w := e.callback(state, code, st); w.Code != http.StatusFound || location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
		t.Fatalf("replay: %d %s", w.Code, location(w))
	}
	if strings.Contains(e.logText(), code) || strings.Contains(e.logText(), st) || strings.Contains(e.logText(), "asha@tenant-a.example") {
		t.Fatal("the log holds the code, the state or the email")
	}
}

// AUTH-003: an unknown Google identity is never provisioned and never matched by email or domain,
// even when its verified email is an existing user's.
func TestAnUnknownGoogleIdentityNeverSignsIn(t *testing.T) {
	e := newGoogleEnv(t)
	users := e.count(`SELECT count(*) FROM users`)
	links := e.count(`SELECT count(*) FROM external_identities`) // the fixtures link Bala in company B
	for _, u := range []googlefake.User{
		{Subject: "someone-new", Email: "asha@tenant-a.example", EmailVerified: true, HD: "tenant-a.example"},                 // an existing user's email
		{Subject: "someone-else", Email: "newcomer@tenant-a.example", EmailVerified: true, HD: "tenant-a.example"},            // the company's domain
		{Subject: "hosted", Email: "x@tenant-a.example", EmailVerified: true, HD: "tenant-a.example"}, // a hosted domain
	} {
		w := e.googleSignIn(u, googlefake.None)
		if w.Code != http.StatusFound || location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
			t.Fatalf("%s: %d %s", u.Subject, w.Code, location(w))
		}
	}
	if e.count(`SELECT count(*) FROM users`) != users || e.count(`SELECT count(*) FROM external_identities`) != links {
		t.Fatal("a user or a link was created")
	}
}

// Every token defect, an unverified email, a wrong state cookie and a denial is the same generic
// redirect, and nothing signs in.
func TestGoogleRefusalsLookTheSame(t *testing.T) {
	e := newGoogleEnv(t)
	e.link(userA1, tenantA, ashaSubject, "asha@tenant-a.example")
	for name, tamper := range map[string]googlefake.Tamper{
		"wrong nonce": googlefake.WrongNonce, "wrong audience": googlefake.WrongAudience, "wrong issuer": googlefake.WrongIssuer,
		"expired": googlefake.Expired, "bad signature": googlefake.BadSignature, "alg none": googlefake.AlgNone,
		"alg HS256": googlefake.AlgHS256, "unknown key": googlefake.UnknownKey,
	} {
		w := e.googleSignIn(asha, tamper)
		if w.Code != http.StatusFound || location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
			t.Errorf("%s: %d %s", name, w.Code, location(w))
		}
	}
	unverified := asha
	unverified.EmailVerified = false
	if w := e.googleSignIn(unverified, googlefake.None); location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
		t.Errorf("unverified email: %s", location(w))
	}
	// Login CSRF: a callback without the state cookie, or with another flow's, is refused and
	// consumes nothing.
	to, st := e.googleStart("intent=sign_in")
	code, state, _ := e.google.Grant(to, asha, googlefake.None)
	_, other := e.googleStart("intent=sign_in")
	for name, c := range map[string]string{"no cookie": "", "another flow's cookie": other} {
		if w := e.callback(state, code, c); location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
			t.Errorf("%s: %s", name, location(w))
		}
	}
	if w := e.callback(state, code, st); cookie(w, "__Host-acube_session") == nil {
		t.Fatalf("the right cookie after refusals: %s", location(w))
	}
	// A denial at Google.
	to, st = e.googleStart("intent=sign_in")
	u, _ := url.Parse(to)
	w := e.get("/api/v1/auth/oidc/google/callback?state="+url.QueryEscape(u.Query().Get("state"))+"&error=access_denied", withCookie(stateCookie, st))
	if location(w) != "/sign-in?error=google" {
		t.Fatalf("denied: %s", location(w))
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.oidc_sign_in_succeeded'`); n != 1 {
		t.Fatalf("%d successes", n)
	}
}

// A returnTo that leaves the application is never followed, and a malformed one starts nothing.
func TestGoogleReturnToStaysInTheApplication(t *testing.T) {
	e := newGoogleEnv(t)
	for _, rt := range []string{"//evil.example/x", "/a\\b"} {
		w := e.get("/api/v1/auth/oidc/google/authorize?intent=sign_in&returnTo=" + url.QueryEscape(rt))
		if cookie(w, stateCookie) != nil || (w.Code == http.StatusFound && location(w) != "/sign-in?error=google") {
			t.Fatalf("%s: %d %s", rt, w.Code, location(w))
		}
	}
	// An absolute URL: refused by the contract (422) or, if it reaches the handler, the generic redirect.
	if w := e.get("/api/v1/auth/oidc/google/authorize?intent=sign_in&returnTo=" + url.QueryEscape("https://evil.example")); (w.Code != 422 && location(w) != "/sign-in?error=google") || cookie(w, stateCookie) != nil {
		t.Fatalf("absolute URL: %d", w.Code)
	}
	// The old link_account intent starts nothing: linking needs a session and re-authentication.
	if w := e.get("/api/v1/auth/oidc/google/authorize?intent=link_account"); location(w) != "/sign-in?error=google" || cookie(w, stateCookie) != nil {
		t.Fatalf("link_account: %d %s", w.Code, location(w))
	}
	if n := e.count(`SELECT count(*) FROM oidc_sign_in_flows`); n != 0 {
		t.Fatalf("%d flows started", n)
	}
}

// Without the operator's Google client the server offers no Google and starts nothing; the
// methods endpoint says so.
func TestGoogleOffWithoutConfiguration(t *testing.T) {
	e := newEnv(t)
	w := e.get("/api/v1/auth/sign-in-methods")
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"google":false}` {
		t.Fatalf("methods: %d %s", w.Code, w.Body.String())
	}
	w = e.get("/api/v1/auth/oidc/google/authorize?intent=sign_in")
	if w.Code != http.StatusFound || location(w) != "/sign-in?error=google" || cookie(w, stateCookie) != nil {
		t.Fatalf("start: %d %s", w.Code, location(w))
	}
	g := newGoogleEnv(t)
	if w := g.get("/api/v1/auth/sign-in-methods"); strings.TrimSpace(w.Body.String()) != `{"google":true}` {
		t.Fatalf("configured methods: %s", w.Body.String())
	}
}

// A disabled user, a suspended company and a company that turned Google off cannot sign in with
// Google; a refusal of a known account is audited without the email.
func TestGoogleRespectsTheAccountAndTheCompany(t *testing.T) {
	e := newGoogleEnv(t)
	e.link(userA1, tenantA, ashaSubject, "asha@tenant-a.example")
	e.exec(`UPDATE organization_settings SET google_sign_in_allowed = false WHERE tenant_id = $1`, tenantA)
	if w := e.googleSignIn(asha, googlefake.None); location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
		t.Fatalf("switch off: %s", location(w))
	}
	e.exec(`UPDATE organization_settings SET google_sign_in_allowed = true WHERE tenant_id = $1`, tenantA)
	e.exec(`UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = $1`, userA1)
	if w := e.googleSignIn(asha, googlefake.None); location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
		t.Fatalf("disabled: %s", location(w))
	}
	e.exec(`UPDATE users SET status = 'active', disabled_at = NULL WHERE id = $1`, userA1)
	e.exec(`UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = $1`, tenantA)
	if w := e.googleSignIn(asha, googlefake.None); location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
		t.Fatalf("suspended: %s", location(w))
	}
	if strings.Contains(e.logText(), "asha@tenant-a.example") {
		t.Fatal("the log holds the email")
	}
}

// Tenant isolation: Bala's link signs Bala into company B only.
func TestGoogleSignInStaysInTheLinkedCompany(t *testing.T) {
	e := newGoogleEnv(t)
	// The fixtures link Bala as google-subject-b.
	w := e.googleSignIn(googlefake.User{Subject: "google-subject-b", Email: "bala@tenant-b.example", EmailVerified: true, HD: "tenant-b.example"}, googlefake.None)
	c := cookie(w, "__Host-acube_session")
	if c == nil {
		t.Fatalf("no session: %s", location(w))
	}
	if n := e.count(`SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8')) AND tenant_id = $2 AND user_id = $3`, c.Value, tenantB, userB1); n != 1 {
		t.Fatal("the session is not company B's")
	}
}

// An enrolled user still completes two-step after Google, as after a password.
func TestGoogleSignInKeepsTwoStep(t *testing.T) {
	e := newGoogleEnv(t)
	e.link(userA1, tenantA, ashaSubject, "asha@tenant-a.example")
	secret := e.enrol(userA1, tenantA)
	w := e.googleSignIn(asha, googlefake.None)
	ch := cookie(w, "__Host-acube_two_step")
	if location(w) != "/sign-in?step=two-step" || ch == nil || cookie(w, "__Host-acube_session") != nil {
		t.Fatalf("callback: %s %v", location(w), ch)
	}
	w = e.twoStep(ch.Value, map[string]any{"method": "totp", "otp": now6(secret)})
	if w.Code != 200 || cookie(w, "__Host-acube_session") == nil {
		t.Fatalf("two-step: %d %s", w.Code, w.Body.String())
	}
}

// The Google endpoints count against the per-address limit (30 per 15 minutes).
func TestGoogleIsRateLimited(t *testing.T) {
	e := newGoogleEnv(t)
	addr := from("203.0.113.9")
	for i := 0; i < 30; i++ {
		if w := e.get("/api/v1/auth/oidc/google/authorize?intent=sign_in", addr); w.Code != http.StatusFound {
			t.Fatalf("request %d: %d", i+1, w.Code)
		}
	}
	if w := e.get("/api/v1/auth/oidc/google/authorize?intent=sign_in", addr); w.Code != 429 {
		t.Fatalf("31st: %d", w.Code)
	}
	if w := e.callback("x", "y", "x", addr); w.Code != 429 {
		t.Fatalf("callback after the limit: %d", w.Code)
	}
}

// A flow past its 10 minutes is refused, and is gone afterwards (Codex IMP-148, Low).
func TestAnExpiredGoogleFlowIsRefused(t *testing.T) {
	e := newGoogleEnv(t)
	e.link(userA1, tenantA, ashaSubject, "asha@tenant-a.example")
	to, st := e.googleStart("intent=sign_in")
	code, state, _ := e.google.Grant(to, asha, googlefake.None)
	sum := sha256.Sum256([]byte(st))
	e.exec(`UPDATE oidc_sign_in_flows SET created_at = now() - interval '11 minutes', expires_at = now() - interval '1 second' WHERE state_hash = $1`, sum[:])
	if w := e.callback(state, code, st); location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
		t.Fatalf("expired flow: %d %s", w.Code, location(w))
	}
	if n := e.count(`SELECT count(*) FROM oidc_sign_in_flows WHERE state_hash = $1`, sum[:]); n != 0 {
		t.Fatalf("the expired flow is kept: %d", n)
	}
}

// Concurrent callbacks with one flow: exactly one signs in.
func TestAGoogleFlowIsUsedOnce(t *testing.T) {
	e := newGoogleEnv(t)
	e.link(userA1, tenantA, ashaSubject, "asha@tenant-a.example")
	to, st := e.googleStart("intent=sign_in")
	code, state, _ := e.google.Grant(to, asha, googlefake.None)
	var wg sync.WaitGroup
	var mu sync.Mutex
	won := 0
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if w := e.callback(state, code, st); cookie(w, "__Host-acube_session") != nil {
				mu.Lock()
				won++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if won != 1 {
		t.Fatalf("%d sign-ins from one flow", won)
	}
}

// ---- Accepting an invitation with Google ----

// HR-005, AUTH-002: inspecting an invitation offers Google and sets the sealed invitation cookie;
// Google with the invitation's email (any case) activates the account, links the identity and
// signs in; the next Google sign-in works.
func TestAcceptAnInvitationWithGoogle(t *testing.T) {
	e := newGoogleEnv(t)
	tok := e.invite(invitee, "invitee@tenant-a.example", strings.Repeat("a1", 32))
	w := e.public("/api/v1/auth/invitations/inspect", map[string]any{"token": tok})
	var got map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &got)
	if m, _ := json.Marshal(got["methods"]); string(m) != `["password","google"]` {
		t.Fatalf("methods: %s", m)
	}
	ic := cookie(w, inviteCookie)
	if ic == nil || !ic.HttpOnly || !ic.Secure || ic.MaxAge <= 0 || ic.MaxAge > 1800 || strings.Contains(ic.Value, tok) {
		t.Fatalf("invitation cookie %+v", ic)
	}
	to, st := e.googleStart("intent=accept_invitation", withCookie(inviteCookie, ic.Value))
	u := googlefake.User{Subject: "google-subject-invitee", Email: "INVITEE@tenant-a.example", EmailVerified: true, HD: "tenant-a.example"}
	code, state, _ := e.google.Grant(to, u, googlefake.None)
	w = e.callback(state, code, st)
	if location(w) != "/" || cookie(w, "__Host-acube_session") == nil {
		t.Fatalf("accept: %s", location(w))
	}
	if c := cookie(w, inviteCookie); c == nil || c.MaxAge >= 0 {
		t.Fatal("the invitation cookie is not cleared")
	}
	if n := e.count(`SELECT count(*) FROM users WHERE id = $1 AND status = 'active'`, invitee); n != 1 {
		t.Fatal("not active")
	}
	if n := e.count(`SELECT count(*) FROM external_identities WHERE user_id = $1 AND subject = 'google-subject-invitee' AND email_at_link = 'INVITEE@tenant-a.example'`, invitee); n != 1 {
		t.Fatal("not linked")
	}
	if w := e.googleSignIn(u, googlefake.None); cookie(w, "__Host-acube_session") == nil {
		t.Fatalf("later sign-in: %s", location(w))
	}
}

// A Google account with another email, an unverified email, no invitation cookie or a tampered one
// never accepts the invitation.
func TestGoogleAcceptanceRefusals(t *testing.T) {
	e := newGoogleEnv(t)
	tok := e.invite(invitee, "invitee@tenant-a.example", strings.Repeat("a1", 32))
	ic := cookie(e.public("/api/v1/auth/invitations/inspect", map[string]any{"token": tok}), inviteCookie)
	to, st := e.googleStart("intent=accept_invitation", withCookie(inviteCookie, ic.Value))
	code, state, _ := e.google.Grant(to, googlefake.User{Subject: "s-other", Email: "someone@tenant-a.example", EmailVerified: true, HD: "tenant-a.example"}, googlefake.None)
	if w := e.callback(state, code, st); location(w) != "/sign-in?error=google" || cookie(w, "__Host-acube_session") != nil {
		t.Fatalf("another email: %s", location(w))
	}
	to, st = e.googleStart("intent=accept_invitation", withCookie(inviteCookie, ic.Value))
	code, state, _ = e.google.Grant(to, googlefake.User{Subject: "s-unv", Email: "invitee@tenant-a.example", EmailVerified: false, HD: "tenant-a.example"}, googlefake.None)
	if w := e.callback(state, code, st); location(w) != "/sign-in?error=google" {
		t.Fatalf("unverified: %s", location(w))
	}
	for name, c := range map[string]string{"no cookie": "", "tampered": ic.Value[:len(ic.Value)-2] + "AA"} {
		var opts []func(*http.Request)
		if c != "" {
			opts = append(opts, withCookie(inviteCookie, c))
		}
		w := e.get("/api/v1/auth/oidc/google/authorize?intent=accept_invitation", opts...)
		if location(w) != "/sign-in?error=google" || cookie(w, stateCookie) != nil {
			t.Fatalf("%s: %s", name, location(w))
		}
	}
	if n := e.count(`SELECT count(*) FROM users WHERE id = $1 AND status = 'invited'`, invitee); n != 1 {
		t.Fatal("the invitation was used")
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.oidc_sign_in_failed' AND tenant_id = $1`, tenantA); n != 1 {
		t.Fatalf("%d failure audits for the wrong email", n)
	}
}

// ---- Linking from Profile › Security ----

func (e *env) myGoogle(tok string) map[string]any {
	e.t.Helper()
	w := e.call(http.MethodGet, "/api/v1/me/google-identity", tok)
	if w.Code != 200 {
		e.t.Fatalf("getMyGoogleIdentity: %d %s", w.Code, w.Body.String())
	}
	var m map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &m)
	return m
}

// AUTH-002: a signed-in user re-authenticates, goes to Google and comes back linked; the link is
// audited and the person told. The answer never shows the subject.
func TestLinkGoogleFromProfile(t *testing.T) {
	e := newGoogleEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	if m := e.myGoogle(tok); m["linked"] != false || m["available"] != true || m["hasPassword"] != true {
		t.Fatalf("before: %v", m)
	}
	w := e.write(http.MethodPost, "/api/v1/me/google-identity/link", tok, map[string]any{"method": "password", "currentPassword": goodPass})
	var start struct {
		RedirectURL string `json:"redirectUrl"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &start)
	sc := cookie(w, stateCookie)
	if w.Code != 200 || sc == nil || !strings.HasPrefix(start.RedirectURL, e.google.URL+"/authorize?") {
		t.Fatalf("start link: %d %s", w.Code, w.Body.String())
	}
	code, state, _ := e.google.Grant(start.RedirectURL, asha, googlefake.None)
	w = e.callback(state, code, sc.Value, withCookie("__Host-acube_session", tok))
	if location(w) != "/me/profile/security?google=linked" {
		t.Fatalf("callback: %s", location(w))
	}
	m := e.myGoogle(tok)
	if m["linked"] != true || m["emailAtLink"] != "asha@tenant-a.example" || m["linkedAt"] == nil || strings.Contains(w.Body.String(), ashaSubject) {
		t.Fatalf("after: %v", m)
	}
	if b, _ := json.Marshal(m); bytes.Contains(b, []byte(ashaSubject)) {
		t.Fatal("the subject is shown")
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.identity_linked' AND actor_user_id = $1`, userA1); n != 1 {
		t.Fatalf("%d link audits", n)
	}
	if n := e.count(`SELECT count(*) FROM notifications WHERE notification_type = 'security.google_linked' AND recipient_user_id = $1`, userA1); n != 1 {
		t.Fatalf("%d link notices", n)
	}
	// A second link is refused.
	if w := e.write(http.MethodPost, "/api/v1/me/google-identity/link", tok, map[string]any{"method": "password", "currentPassword": goodPass}); w.Code != 409 || !strings.Contains(w.Body.String(), "already_linked") {
		t.Fatalf("second link: %d %s", w.Code, w.Body.String())
	}
}

// Linking needs the right password, CSRF, the same session at the callback, and an identity no one
// else holds; a company that turned Google off offers nothing.
func TestLinkGoogleRefusals(t *testing.T) {
	e := newGoogleEnv(t)
	tok := e.signedIn("asha@tenant-a.example")
	if w := e.write(http.MethodPost, "/api/v1/me/google-identity/link", tok, map[string]any{"method": "password", "currentPassword": "wrong-password-1"}); w.Code != 422 || cookie(w, stateCookie) != nil {
		t.Fatalf("wrong password: %d", w.Code)
	}
	if w := e.write(http.MethodPost, "/api/v1/me/google-identity/link", tok, map[string]any{"method": "password", "currentPassword": goodPass}, csrf("bad")); w.Code != 403 {
		t.Fatalf("bad CSRF: %d", w.Code)
	}
	// Another session at the callback.
	w := e.write(http.MethodPost, "/api/v1/me/google-identity/link", tok, map[string]any{"method": "password", "currentPassword": goodPass})
	var start struct {
		RedirectURL string `json:"redirectUrl"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &start)
	sc := cookie(w, stateCookie)
	other := e.signedIn("asha@tenant-a.example")
	code, state, _ := e.google.Grant(start.RedirectURL, asha, googlefake.None)
	if w := e.callback(state, code, sc.Value, withCookie("__Host-acube_session", other)); location(w) != "/me/profile/security?google=error" {
		t.Fatalf("another session: %s", location(w))
	}
	// Bala in company B already holds the identity (the fixtures' google-subject-b).
	w = e.write(http.MethodPost, "/api/v1/me/google-identity/link", tok, map[string]any{"method": "password", "currentPassword": goodPass})
	_ = json.Unmarshal(w.Body.Bytes(), &start)
	sc = cookie(w, stateCookie)
	code, state, _ = e.google.Grant(start.RedirectURL, googlefake.User{Subject: "google-subject-b", Email: "bala@tenant-b.example", EmailVerified: true, HD: "tenant-b.example"}, googlefake.None)
	if w := e.callback(state, code, sc.Value, withCookie("__Host-acube_session", tok)); location(w) != "/me/profile/security?google=error" {
		t.Fatalf("another company's identity: %s", location(w))
	}
	if n := e.count(`SELECT count(*) FROM external_identities WHERE user_id = $1`, userA1); n != 0 {
		t.Fatal("Asha was linked")
	}
	e.exec(`UPDATE organization_settings SET google_sign_in_allowed = false WHERE tenant_id = $1`, tenantA)
	if m := e.myGoogle(tok); m["available"] != false {
		t.Fatalf("available with the switch off: %v", m)
	}
	if w := e.write(http.MethodPost, "/api/v1/me/google-identity/link", tok, map[string]any{"method": "password", "currentPassword": goodPass}); w.Code != 409 || !strings.Contains(w.Body.String(), "google_unavailable") {
		t.Fatalf("switch off: %d %s", w.Code, w.Body.String())
	}
	n := newEnv(t)
	ntok := n.signedIn("asha@tenant-a.example")
	if w := n.call(http.MethodGet, "/api/v1/me/google-identity", ntok); !strings.Contains(w.Body.String(), `"available":false`) {
		t.Fatalf("not configured: %s", w.Body.String())
	}
}

// Unlinking needs re-authentication, ends the person's other sessions, is audited and told;
// Google is never the last way to sign in.
func TestUnlinkGoogle(t *testing.T) {
	e := newGoogleEnv(t)
	e.link(userA1, tenantA, ashaSubject, "asha@tenant-a.example")
	tok := e.signedIn("asha@tenant-a.example")
	other := e.signedIn("asha@tenant-a.example")
	if w := e.write(http.MethodDelete, "/api/v1/me/google-identity", tok, map[string]any{"method": "password", "currentPassword": "wrong-password-1"}); w.Code != 422 {
		t.Fatalf("wrong password: %d %s", w.Code, w.Body.String())
	}
	if w := e.write(http.MethodDelete, "/api/v1/me/google-identity", tok, map[string]any{"method": "password", "currentPassword": goodPass}); w.Code != 204 {
		t.Fatalf("unlink: %d %s", w.Code, w.Body.String())
	}
	if e.count(`SELECT count(*) FROM external_identities WHERE user_id = $1`, userA1) != 0 {
		t.Fatal("still linked")
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", other); w.Code != 401 {
		t.Fatalf("the other session lives: %d", w.Code)
	}
	if w := e.call(http.MethodGet, "/api/v1/auth/session", tok); w.Code != 200 {
		t.Fatalf("this session ended: %d", w.Code)
	}
	if n := e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.identity_unlinked' AND actor_user_id = $1`, userA1); n != 1 {
		t.Fatalf("%d unlink audits", n)
	}
	if w := e.write(http.MethodDelete, "/api/v1/me/google-identity", tok, map[string]any{"method": "password", "currentPassword": goodPass}); w.Code != 409 || !strings.Contains(w.Body.String(), "not_linked") {
		t.Fatalf("again: %d %s", w.Code, w.Body.String())
	}
	if w := e.googleSignIn(asha, googlefake.None); cookie(w, "__Host-acube_session") != nil {
		t.Fatal("an unlinked identity signs in")
	}
	// Without a password, Google is the last method and stays.
	e.link(userA1, tenantA, ashaSubject, "asha@tenant-a.example")
	e.exec(`DELETE FROM password_credentials WHERE user_id = $1`, userA1)
	if w := e.write(http.MethodDelete, "/api/v1/me/google-identity", tok, map[string]any{"method": "password", "currentPassword": goodPass}); w.Code != 409 || !strings.Contains(w.Body.String(), "last_sign_in_method") {
		t.Fatalf("last method: %d %s", w.Code, w.Body.String())
	}
}
