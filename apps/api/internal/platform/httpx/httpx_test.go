package httpx

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
)

var ulidRE = regexp.MustCompile(`^[0-9A-HJKMNP-TV-Z]{26}$`)

func serve(h http.Handler, req *http.Request) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func decodeProblem(t *testing.T, rec *httptest.ResponseRecorder) Problem {
	t.Helper()
	if ct := rec.Header().Get("Content-Type"); ct != "application/problem+json" {
		t.Fatalf("Content-Type %q, want application/problem+json", ct)
	}
	var p Problem
	if err := json.Unmarshal(rec.Body.Bytes(), &p); err != nil {
		t.Fatalf("body is not a problem: %v (%s)", err, rec.Body)
	}
	return p
}

func TestRequestIDIsGeneratedAndClientValuesAreIgnored(t *testing.T) {
	var seen string
	h := RequestID(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { seen = RequestIDFrom(r.Context()) }))
	req := httptest.NewRequest(http.MethodGet, "/api/v1/x", nil)
	req.Header.Set("X-Request-Id", "client-chosen\r\nInjected: 1")
	rec := serve(h, req)
	got := rec.Header().Get("X-Request-Id")
	if !ulidRE.MatchString(got) || got != seen {
		t.Fatalf("X-Request-Id %q, context %q: want the same generated ULID", got, seen)
	}
	if again := serve(h, httptest.NewRequest(http.MethodGet, "/", nil)).Header().Get("X-Request-Id"); again == got {
		t.Fatal("two requests share a request ID")
	}
}

func TestWriteProblemFollowsTheContract(t *testing.T) {
	h := RequestID(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		WriteProblem(w, r, Validation(FieldError{Pointer: "/joiningDate", Code: "required", Message: "Joining date is required."}))
	}))
	rec := serve(h, httptest.NewRequest(http.MethodPost, "/api/v1/employees?x=1", nil))
	p := decodeProblem(t, rec)
	if rec.Code != 422 || p.Status != 422 || p.Code != "validation_failed" || p.Type != "/problems/validation-failed" {
		t.Fatalf("problem %+v (HTTP %d)", p, rec.Code)
	}
	if p.RequestID != rec.Header().Get("X-Request-Id") || p.RequestID == "" {
		t.Fatalf("requestId %q, header %q", p.RequestID, rec.Header().Get("X-Request-Id"))
	}
	if p.Instance != "/api/v1/employees" {
		t.Fatalf("instance %q: the path without the query", p.Instance)
	}
	if len(p.Errors) != 1 || p.Errors[0].Pointer != "/joiningDate" {
		t.Fatalf("errors %+v", p.Errors)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("problem responses must not be cached")
	}
}

func TestEveryNamedProblemHasAContractShape(t *testing.T) {
	codeRE := regexp.MustCompile(`^[a-z][a-z0-9_]*$`)
	for _, p := range []Problem{
		MalformedRequest(), Unauthenticated(), InvalidCredentials(), Forbidden(), NotFound(),
		Conflict("duplicate_code", "That code is already used"), StaleVersion(), IfMatchRequired(),
		Validation(), Internal(),
	} {
		if p.Status < 400 || p.Status > 599 || !codeRE.MatchString(p.Code) || p.Title == "" ||
			p.Type != "/problems/"+strings.ReplaceAll(p.Code, "_", "-") {
			t.Errorf("malformed problem %+v", p)
		}
	}
	if NotFound().Detail != "" || Forbidden().Detail != "" || Unauthenticated().Detail != "" {
		t.Error("401, 403 and 404 must not explain themselves (existence is never disclosed)")
	}
}

func TestRecoverAnswersAGeneric500AndLogsNoSecret(t *testing.T) {
	var logs bytes.Buffer
	log := slog.New(slog.NewJSONHandler(&logs, nil))
	h := RequestID(Recover(log)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic(errors.New("pq: duplicate key value violates unique constraint \"users_email_key\" DETAIL: Key (email)=(asha@tenant-a.example)"))
	})))
	rec := serve(h, httptest.NewRequest(http.MethodGet, "/api/v1/x", nil))
	p := decodeProblem(t, rec)
	if rec.Code != 500 || p.Code != "internal_error" || p.Detail != "" {
		t.Fatalf("problem %+v (HTTP %d)", p, rec.Code)
	}
	if strings.Contains(rec.Body.String(), "users_email_key") || strings.Contains(rec.Body.String(), "asha@") {
		t.Fatalf("the response leaks internals: %s", rec.Body)
	}
	if !strings.Contains(logs.String(), p.RequestID) || !strings.Contains(logs.String(), "panic") {
		t.Fatalf("the panic is not logged with its request ID: %s", logs.String())
	}
	// The panic value can carry SQL text or personal data: it never reaches the log.
	if strings.Contains(logs.String(), "users_email_key") || strings.Contains(logs.String(), "asha@") {
		t.Fatalf("the log contains the panic value: %s", logs.String())
	}
	if !strings.Contains(logs.String(), "*errors.errorString") || !strings.Contains(logs.String(), "httpx") {
		t.Fatalf("the log lacks the panic type or the stack: %s", logs.String())
	}
}

func TestRecoverDoesNotSwallowAbortHandler(t *testing.T) {
	h := Recover(slog.New(slog.NewTextHandler(io.Discard, nil)))(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { panic(http.ErrAbortHandler) }))
	defer func() {
		if recover() != http.ErrAbortHandler {
			t.Fatal("http.ErrAbortHandler must propagate so the server aborts the response")
		}
	}()
	serve(h, httptest.NewRequest(http.MethodGet, "/", nil))
}

func TestHSTSIsSentOnlyWhenConfigured(t *testing.T) {
	h := func(o HeaderOptions) *httptest.ResponseRecorder {
		return serve(APIHeaders(o)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })), httptest.NewRequest(http.MethodGet, "/api/v1/x", nil))
	}
	if got := h(HeaderOptions{HSTSMaxAge: 31536000}).Header().Get("Strict-Transport-Security"); got != "max-age=31536000; includeSubDomains" {
		t.Fatalf("HSTS %q", got)
	}
	if got := h(HeaderOptions{}).Header().Get("Strict-Transport-Security"); got != "" {
		t.Fatalf("HSTS without a configured max-age: %q", got)
	}
}

func TestAPIHeaders(t *testing.T) {
	rec := serve(APIHeaders(HeaderOptions{})(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })), httptest.NewRequest(http.MethodGet, "/api/v1/x", nil))
	want := map[string]string{
		"Permissions-Policy":           "camera=(), microphone=(), geolocation=(), payment=()",
		"Cache-Control":                "no-store",
		"X-Content-Type-Options":       "nosniff",
		"Referrer-Policy":              "strict-origin-when-cross-origin",
		"Cross-Origin-Opener-Policy":   "same-origin",
		"Cross-Origin-Resource-Policy": "same-origin",
		"Content-Security-Policy":      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
	}
	for k, v := range want {
		if got := rec.Header().Get(k); got != v {
			t.Errorf("%s = %q, want %q", k, got, v)
		}
	}
	for _, k := range []string{"Access-Control-Allow-Origin", "Access-Control-Allow-Credentials"} {
		if rec.Header().Get(k) != "" {
			t.Errorf("%s set: the API sends no CORS headers", k)
		}
	}
}

func TestAccessLogRecordsTheRequestButNeverItsSecrets(t *testing.T) {
	var logs bytes.Buffer
	log := slog.New(slog.NewJSONHandler(&logs, nil))
	h := RequestID(AccessLog(log)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(201) })))
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/invitations/accept?token=secret-in-query", strings.NewReader(`{"password":"hunter2"}`))
	req.Header.Set("Cookie", "__Host-acube_session="+strings.Repeat("a", 64))
	req.Header.Set("Authorization", "Bearer secret-bearer")
	req.Header.Set("X-CSRF-Token", "secret-csrf")
	serve(h, req)
	out := logs.String()
	for _, secret := range []string{"secret-in-query", "hunter2", strings.Repeat("a", 64), "secret-bearer", "secret-csrf"} {
		if strings.Contains(out, secret) {
			t.Fatalf("the access log contains %q: %s", secret, out)
		}
	}
	for _, want := range []string{`"status":201`, `"method":"POST"`, `"path":"/api/v1/auth/invitations/accept"`, `"request_id":"`} {
		if !strings.Contains(out, want) {
			t.Fatalf("the access log lacks %s: %s", want, out)
		}
	}
}

// acceptAll is a stub schema; contract-driven validation is tested in internal/contract.
var acceptAll = SchemaFunc(func(any) []FieldError { return nil })

func TestDecodeJSON(t *testing.T) {
	for _, tc := range []struct {
		name, ct, in string
		code         string
	}{
		{"valid", "application/json", `{"name":"x"}`, ""},
		{"charset", "application/json; charset=utf-8", `{"name":"x"}`, ""},
		{"not json", "application/json", `{"name":`, "malformed_request"},
		{"trailing data", "application/json", `{"name":"x"} {"name":"y"}`, "malformed_request"},
		{"trailing garbage", "application/json", `{"name":"x"}]`, "malformed_request"},
		{"empty", "application/json", ``, "malformed_request"},
		{"byte order mark", "application/json", "\ufeff{\"name\":\"x\"}", "malformed_request"},
		{"duplicate name", "application/json", `{"name":"x","name":"y"}`, "malformed_request"},
		{"duplicate after unescaping", "application/json", `{"name":"x","\u006eame":"y"}`, "malformed_request"},
		{"duplicate nested name", "application/json", `{"a":{"b":1,"b":2}}`, "malformed_request"},
		{"duplicate in array object", "application/json", `{"a":[{"b":1},{"c":1,"c":2}]}`, "malformed_request"},
		{"same name in sibling objects is fine", "application/json", `{"a":{"b":1},"c":{"b":1}}`, ""},
		{"too deep", "application/json", strings.Repeat(`{"a":`, 65) + `1` + strings.Repeat(`}`, 65), "malformed_request"},
		{"deep but allowed", "application/json", strings.Repeat(`{"a":`, 63) + `1` + strings.Repeat(`}`, 63), ""},
		{"form", "application/x-www-form-urlencoded", `name=x`, "unsupported_media_type"},
		{"no content type", "", `{"name":"x"}`, "unsupported_media_type"},
		{"too large", "application/json", `{"name":"` + strings.Repeat("x", MaxBodyBytes) + `"}`, "payload_too_large"},
	} {
		req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(tc.in))
		if tc.ct != "" {
			req.Header.Set("Content-Type", tc.ct)
		}
		var b map[string]any // any shape: the stub schema accepts everything
		p := DecodeJSON(httptest.NewRecorder(), req, acceptAll, &b)
		switch {
		case tc.code == "" && p != nil:
			t.Errorf("%s: DecodeJSON = %+v, want success", tc.name, p)
		case tc.code != "" && (p == nil || p.Code != tc.code):
			t.Errorf("%s: DecodeJSON = %+v, want %s", tc.name, p, tc.code)
		}
	}
}

func TestDecodeJSONValidatesBeforeDecoding(t *testing.T) {
	var seen any
	refuse := SchemaFunc(func(v any) []FieldError {
		seen = v
		return []FieldError{{Pointer: "/name", Code: "type", Message: "Must be a string"}}
	})
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"name":12345678901234567890123}`))
	req.Header.Set("Content-Type", "application/json")
	var b struct{ Name any }
	p := DecodeJSON(httptest.NewRecorder(), req, refuse, &b)
	if p == nil || p.Status != 422 || p.Code != "validation_failed" || len(p.Errors) != 1 || p.Errors[0].Pointer != "/name" {
		t.Fatalf("DecodeJSON = %+v", p)
	}
	if b.Name != nil {
		t.Fatal("a body that failed validation reached the handler's value")
	}
	// Numbers reach the validator exactly, never rounded through float64.
	if m, ok := seen.(map[string]any); !ok || fmt.Sprint(m["name"]) != "12345678901234567890123" {
		t.Fatalf("validator saw %#v", seen)
	}
}

func TestATypeMismatchWithTheContractIsAServerError(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"name":"x","extra":1}`))
	req.Header.Set("Content-Type", "application/json")
	var b struct {
		Name string `json:"name"`
	}
	if p := DecodeJSON(httptest.NewRecorder(), req, acceptAll, &b); p == nil || p.Status != 500 {
		t.Fatalf("a contract/type mismatch must not pass silently: %+v", p)
	}
}

func TestDecodeJSONNeedsASchema(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("DecodeJSON without a schema must panic: every body is validated (r5 §C.2a)")
		}
	}()
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	DecodeJSON(httptest.NewRecorder(), req, nil, &struct{}{})
}
