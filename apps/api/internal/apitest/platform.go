//go:build integration

package apitest

import (
	"bytes"
	"context"
	"encoding/base32"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
)

// Platform cookie names: the zones never share one (ADR-008, X-14).
const (
	PlatformCookie = "__Host-acube_platform_session"
	TenantCookie   = "__Host-acube_session"
)

// PlatformAdmin is a platform admin made by the operator function app.create_platform_admin,
// with the fixture password; Enrol is the one-time enrolment code it returned.
type PlatformAdmin struct{ ID, Email, Enrol string }

// NewPlatformAdmin creates a platform admin (synthetic: platform.example).
func (e *Env) NewPlatformAdmin(email, name string) PlatformAdmin {
	e.T.Helper()
	hash, err := FastParams.Hash(Password)
	if err != nil {
		e.T.Fatal(err)
	}
	a := PlatformAdmin{Email: email}
	ctx := context.Background()
	if err := e.D.Owner(e.T).QueryRow(ctx, `SELECT app.create_platform_admin($1, $2, $3)`, email, name, hash).Scan(&a.Enrol); err != nil {
		e.T.Fatal(err)
	}
	if err := e.D.Owner(e.T).QueryRow(ctx, `SELECT id::text FROM platform_users WHERE lower(email) = lower($1)`, email).Scan(&a.ID); err != nil {
		e.T.Fatal(err)
	}
	return a
}

// PlatformDo sends a request with the cookies given (name, value) and the CSRF token on unsafe
// methods; body is JSON unless nil; headers are name, value pairs.
func (e *Env) PlatformDo(method, path string, cookies map[string]string, csrf string, body any, headers ...string) *httptest.ResponseRecorder {
	e.T.Helper()
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			e.T.Fatal(err)
		}
		rd = bytes.NewReader(b)
	}
	r := httptest.NewRequest(method, path, rd)
	if body != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	r.Header.Set("Origin", e.origin)
	r.RemoteAddr = "198.51.100.9:4242"
	for name, v := range cookies {
		r.AddCookie(&http.Cookie{Name: name, Value: v})
	}
	if csrf != "" && method != http.MethodGet && method != http.MethodHead {
		r.Header.Set("X-CSRF-Token", csrf)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		r.Header.Set(headers[i], headers[i+1])
	}
	w := httptest.NewRecorder()
	e.H.ServeHTTP(w, r)
	return w
}

// PlatformSession is a platform browser: its cookie and CSRF token.
type PlatformSession struct{ Token, CSRF string }

// Cookies is the session as a cookie map.
func (s PlatformSession) Cookies() map[string]string {
	return map[string]string{PlatformCookie: s.Token}
}

// P sends a request as the platform session.
func (e *Env) P(method, path string, s PlatformSession, body any, headers ...string) *httptest.ResponseRecorder {
	e.T.Helper()
	return e.PlatformDo(method, path, s.Cookies(), s.CSRF, body, headers...)
}

// PlatformSessionFrom reads the session a platform response set (its cookie and CSRF token); the
// zero session when none was set.
func PlatformSessionFrom(w *httptest.ResponseRecorder, prev PlatformSession) PlatformSession {
	var body struct{ CsrfToken string }
	_ = json.Unmarshal(w.Body.Bytes(), &body)
	for _, c := range w.Result().Cookies() {
		if c.Name == PlatformCookie && c.Value != "" {
			s := PlatformSession{Token: c.Value, CSRF: body.CsrfToken}
			if s.CSRF == "" {
				s.CSRF = prev.CSRF
			}
			return s
		}
	}
	return PlatformSession{}
}

// PlatformSignIn signs a platform admin in with the fixture password: an unverified session.
func (e *Env) PlatformSignIn(email string) PlatformSession {
	e.T.Helper()
	w := e.PlatformDo(http.MethodPost, "/api/v1/platform/auth/sign-in", nil, "", map[string]any{"email": email, "password": Password})
	if w.Code != http.StatusOK {
		e.T.Fatalf("platform sign-in for %s: %d %s", email, w.Code, w.Body.String())
	}
	return PlatformSessionFrom(w, PlatformSession{})
}

// PlatformCSRF reads the session's CSRF token (getPlatformSession).
func (e *Env) PlatformCSRF(s PlatformSession) string {
	e.T.Helper()
	w := e.P(http.MethodGet, "/api/v1/platform/auth/session", s, nil)
	var b struct{ CsrfToken string }
	if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &b) != nil {
		e.T.Fatalf("platform session: %d %s", w.Code, w.Body.String())
	}
	return b.CsrfToken
}

// TOTPSecret decodes an authenticator secret as the contract returns it (base32, no padding).
func TOTPSecret(b32 string) []byte {
	raw, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(strings.ToUpper(b32))
	if err != nil {
		panic(err)
	}
	return raw
}

// TOTPNow is the secret's code for the current step.
func TOTPNow(secret []byte) string { return totp.Code(secret, time.Now().Unix()/totp.Period) }

// PlatformEnrolled signs a new platform admin in and enrols its authenticator with its enrolment
// code: a verified session, the raw secret and the recovery codes.
func (e *Env) PlatformEnrolled(a PlatformAdmin) (PlatformSession, []byte, []string) {
	e.T.Helper()
	s := e.PlatformSignIn(a.Email)
	w := e.P(http.MethodPost, "/api/v1/platform/auth/two-step/totp", s, map[string]any{"enrolmentCode": a.Enrol})
	if w.Code != http.StatusOK {
		e.T.Fatalf("platform enrolment start: %d %s", w.Code, w.Body.String())
	}
	var st struct{ Secret string }
	_ = json.Unmarshal(w.Body.Bytes(), &st)
	secret := TOTPSecret(st.Secret)
	w = e.P(http.MethodPost, "/api/v1/platform/auth/two-step/totp/confirm", s, map[string]any{"otp": TOTPNow(secret)})
	if w.Code != http.StatusOK {
		e.T.Fatalf("platform enrolment confirm: %d %s", w.Code, w.Body.String())
	}
	var rc struct{ Codes []string }
	_ = json.Unmarshal(w.Body.Bytes(), &rc)
	v := PlatformSessionFrom(w, PlatformSession{})
	v.CSRF = e.PlatformCSRF(v)
	return v, secret, rc.Codes
}
