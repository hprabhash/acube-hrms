// Package session handles the session cookies, the Origin check and the CSRF
// token (ADR-007; docs/api/AUTHENTICATION.md §1; SECURITY_CONTROLS §13).
//
// The CSRF token is HMAC-SHA256 under a dedicated key over the SHA-256 of the
// session token. It is per session, changes whenever the session rotates, can be
// checked before any database work, and reveals nothing about the session token.
package session

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"net/http"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// Zone is a cookie's security zone. A zone reads only its own cookie, so a
// platform session is never valid on tenant routes and the reverse.
type Zone int

const (
	Tenant Zone = iota
	Platform
	TwoStep
	// TrustedDevice marks a browser trusted to skip two-step ("trust this browser").
	TrustedDevice
	// OIDCState holds a Google sign-in's state between the start and the callback (login-CSRF
	// defence, IMP-148).
	OIDCState
	// Invitation holds the sealed invitation token after inspection, for a Google acceptance
	// (IMP-148, KL-67).
	Invitation
)

// Cookie names: the __Host- prefix makes browsers require Secure, Path=/ and no Domain.
func (z Zone) cookie() string {
	switch z {
	case Tenant:
		return "__Host-acube_session"
	case Platform:
		return "__Host-acube_platform_session"
	case TwoStep:
		return "__Host-acube_two_step"
	case TrustedDevice:
		return "__Host-acube_trusted_device"
	case OIDCState:
		return "__Host-acube_oidc_state"
	case Invitation:
		return "__Host-acube_invitation"
	}
	panic("session: unknown zone")
}

// Set writes a zone's cookie. maxAge 0 makes a browser-session cookie; a
// positive maxAge (seconds) is for "keep me signed in" and trusted browsers.
func Set(w http.ResponseWriter, z Zone, token string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: z.cookie(), Value: token, Path: "/", MaxAge: maxAge,
		Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode,
	})
}

// Clear expires a zone's cookie.
func Clear(w http.ResponseWriter, z Zone) {
	http.SetCookie(w, &http.Cookie{
		Name: z.cookie(), Value: "", Path: "/", MaxAge: -1,
		Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode,
	})
}

// Token returns the zone's cookie value, or "".
// Present reports whether the request carries the zone's cookie at all, even an empty one.
func Present(r *http.Request, z Zone) bool {
	_, err := r.Cookie(z.cookie())
	return err == nil
}

func Token(r *http.Request, z Zone) string {
	c, err := r.Cookie(z.cookie())
	if err != nil {
		return ""
	}
	return c.Value
}

// CSRFToken is the CSRF token for a session token.
func CSRFToken(key []byte, sessionToken string) string {
	sum := sha256.Sum256([]byte(sessionToken))
	m := hmac.New(sha256.New, key)
	m.Write([]byte("acube-csrf-v1\x00"))
	m.Write(sum[:])
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func unsafe(method string) bool {
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodOptions, http.MethodTrace:
		return false
	}
	return true
}

// RequireOrigin refuses every unsafe request whose single Origin header is not
// exactly the public origin. A missing Origin is refused: browsers send it on
// every unsafe request, and server-side callers must set it.
func RequireOrigin(publicOrigin string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if unsafe(r.Method) {
				if o := r.Header.Values("Origin"); len(o) != 1 || o[0] != publicOrigin {
					httpx.WriteProblem(w, r, httpx.Forbidden())
					return
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

// ValidCSRF reports whether r carries exactly one X-CSRF-Token header equal to the token
// derived from sessionToken.
func ValidCSRF(key []byte, r *http.Request, sessionToken string) bool {
	got := r.Header.Values("X-CSRF-Token")
	return len(got) == 1 && hmac.Equal([]byte(got[0]), []byte(CSRFToken(key, sessionToken)))
}

// RequireCSRF refuses an unsafe request without the session's X-CSRF-Token.
// Without the zone's cookie the caller is not signed in, so it answers 401.
func RequireCSRF(key []byte, z Zone) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if unsafe(r.Method) {
				tok := Token(r, z)
				if tok == "" {
					httpx.WriteProblem(w, r, httpx.Unauthenticated())
					return
				}
				if !ValidCSRF(key, r, tok) {
					httpx.WriteProblem(w, r, httpx.Forbidden())
					return
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}
