package httpx

import (
	"fmt"
	"log/slog"
	"net/http"
	"runtime/debug"
	"strconv"
	"time"
)

// Recover turns a panic into a generic 500 problem and logs it with the request
// ID. The panic value goes only to the log, never to the response.
// http.ErrAbortHandler propagates, as net/http expects.
func Recover(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				v := recover()
				if v == nil {
					return
				}
				if v == http.ErrAbortHandler {
					panic(v)
				}
				// The panic value can hold SQL text or personal data, so only its
				// type and the stack (code locations) are logged.
				log.ErrorContext(r.Context(), "panic", "request_id", RequestIDFrom(r.Context()),
					"panic_type", fmt.Sprintf("%T", v), "stack", string(debug.Stack()))
				WriteProblem(w, r, Internal())
			}()
			next.ServeHTTP(w, r)
		})
	}
}

// HeaderOptions holds the deployment-dependent header values.
type HeaderOptions struct {
	// HSTSMaxAge in seconds; 0 sends no Strict-Transport-Security. The value is a
	// deployment decision (SECURITY_CONTROLS §13); production requires one.
	HSTSMaxAge int
}

// APIHeaders sets the headers every API response carries (SECURITY_CONTROLS §13).
// API responses are JSON, so their CSP forbids everything; the web app's page
// CSP is set by Next.js (Prompt 08). No CORS header is ever sent.
func APIHeaders(o HeaderOptions) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			h := w.Header()
			h.Set("Cache-Control", "no-store")
			h.Set("X-Content-Type-Options", "nosniff")
			h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
			h.Set("Cross-Origin-Opener-Policy", "same-origin")
			h.Set("Cross-Origin-Resource-Policy", "same-origin")
			h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
			h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
			if o.HSTSMaxAge > 0 {
				h.Set("Strict-Transport-Security", "max-age="+strconv.Itoa(o.HSTSMaxAge)+"; includeSubDomains")
			}
			next.ServeHTTP(w, r)
		})
	}
}

type statusWriter struct {
	http.ResponseWriter
	status int
	bytes  int
}

func (s *statusWriter) WriteHeader(code int) {
	if s.status == 0 {
		s.status = code
	}
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusWriter) Write(b []byte) (int, error) {
	if s.status == 0 {
		s.status = http.StatusOK
	}
	n, err := s.ResponseWriter.Write(b)
	s.bytes += n
	return n, err
}

func (s *statusWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

// AccessLog writes one structured line per request: method, path without the
// query, status, size, duration and request ID. Query strings, headers, cookies
// and bodies are never logged: they can carry tokens and personal data.
func AccessLog(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			sw := &statusWriter{ResponseWriter: w}
			next.ServeHTTP(sw, r)
			if sw.status == 0 {
				sw.status = http.StatusOK
			}
			log.InfoContext(r.Context(), "request",
				"request_id", RequestIDFrom(r.Context()),
				"method", r.Method,
				"path", r.URL.Path,
				"status", sw.status,
				"bytes", sw.bytes,
				"duration_ms", time.Since(start).Milliseconds())
		})
	}
}
