package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/contract"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/server"
)

const origin = "https://hrms.example"

type impl struct {
	Unserved
	calls   int
	gotOTP  string
	failErr error
}

func (i *impl) ConfirmTotpEnrolment(_ context.Context, req ConfirmTotpEnrolmentRequestObject) (ConfirmTotpEnrolmentResponseObject, error) {
	i.calls++
	if req.Body != nil && req.Body.Otp != nil {
		i.gotOTP = *req.Body.Otp
	}
	if i.failErr != nil {
		return nil, i.failErr
	}
	return nil, errors.New("test stop: the handler ran")
}

func (i *impl) UpdateBranch(context.Context, UpdateBranchRequestObject) (UpdateBranchResponseObject, error) {
	i.calls++
	return nil, errors.New("test stop: the handler ran")
}

func handler(t *testing.T, i *impl, logs io.Writer) http.Handler {
	t.Helper()
	c, err := contract.Load()
	if err != nil {
		t.Fatal(err)
	}
	if logs == nil {
		logs = io.Discard
	}
	log := slog.New(slog.NewJSONHandler(logs, nil))
	return server.Handler(server.Options{PublicOrigin: origin, Log: log, API: Routes(i, c, log)})
}

func call(h http.Handler, method, path, body string, hdr map[string]string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Origin", origin)
	r.Header.Set("Content-Type", "application/json")
	for k, v := range hdr {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

type problem struct {
	Status int
	Code   string
	Errors []struct{ Pointer, Code string }
}

func parse(t *testing.T, w *httptest.ResponseRecorder) problem {
	t.Helper()
	if ct := w.Header().Get("Content-Type"); ct != "application/problem+json" {
		t.Fatalf("content type %q, body %s", ct, w.Body)
	}
	var p problem
	if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestAValidBodyReachesTheHandlerExactly(t *testing.T) {
	i := &impl{}
	w := call(handler(t, i, nil), http.MethodPost, "/api/v1/me/two-step/totp/confirm", `{"otp":"123456"}`, nil)
	if i.calls != 1 || i.gotOTP != "123456" {
		t.Fatalf("calls %d otp %q", i.calls, i.gotOTP)
	}
	if p := parse(t, w); w.Code != 500 || p.Code != "internal_error" {
		t.Fatalf("a handler error must be a generic 500 problem: %d %s", w.Code, w.Body)
	}
}

func TestInvalidBodiesNeverReachTheHandler(t *testing.T) {
	for _, tc := range []struct {
		name, body, ct string
		status         int
		code, ptr      string
	}{
		{"duplicate", `{"otp":"123456","otp":"000000"}`, "", 400, "malformed_request", ""},
		{"invalid JSON", `{"otp":`, "", 400, "malformed_request", ""},
		{"unknown property", `{"otp":"123456","tenantId":"x"}`, "", 422, "validation_failed", "/tenantId"},
		{"case-variant name", `{"OTP":"123456"}`, "", 422, "validation_failed", "/OTP"},
		{"missing", `{}`, "", 422, "validation_failed", "/otp"},
		{"wrong type", `{"otp":123456}`, "", 422, "validation_failed", "/otp"},
		{"top-level array", `[]`, "", 422, "validation_failed", ""},
		{"form body", `otp=123456`, "application/x-www-form-urlencoded", 415, "unsupported_media_type", ""},
	} {
		i := &impl{}
		hdr := map[string]string{}
		if tc.ct != "" {
			hdr["Content-Type"] = tc.ct
		}
		w := call(handler(t, i, nil), http.MethodPost, "/api/v1/me/two-step/totp/confirm", tc.body, hdr)
		p := parse(t, w)
		if w.Code != tc.status || p.Code != tc.code {
			t.Errorf("%s: %d %s, want %d %s", tc.name, w.Code, p.Code, tc.status, tc.code)
		}
		if tc.ptr != "" && (len(p.Errors) == 0 || p.Errors[0].Pointer != tc.ptr) {
			t.Errorf("%s: errors %+v, want pointer %s", tc.name, p.Errors, tc.ptr)
		}
		if i.calls != 0 {
			t.Errorf("%s: the handler ran", tc.name)
		}
	}
}

func TestBadParametersAreFieldErrors(t *testing.T) {
	i := &impl{}
	w := call(handler(t, i, nil), http.MethodPatch, "/api/v1/branches/not-a-uuid", `{"city":"Chennai"}`, map[string]string{"If-Match": `"v1"`})
	p := parse(t, w)
	if w.Code != 422 || p.Code != "validation_failed" || len(p.Errors) != 1 || p.Errors[0].Pointer != "branchId" || i.calls != 0 {
		t.Fatalf("%d %s calls=%d", w.Code, w.Body, i.calls)
	}
}

func TestAMissingIfMatchIs428(t *testing.T) {
	i := &impl{}
	w := call(handler(t, i, nil), http.MethodPatch, "/api/v1/branches/00000000-0000-7000-8000-0000000000a2", `{"city":"Chennai"}`, nil)
	if p := parse(t, w); w.Code != 428 || p.Code != "if_match_required" || i.calls != 0 {
		t.Fatalf("%d %s calls=%d", w.Code, w.Body, i.calls)
	}
}

func TestUnimplementedOperationsDoNotExist(t *testing.T) {
	w := call(handler(t, &impl{}, nil), http.MethodGet, "/api/v1/branches", "", nil)
	if p := parse(t, w); w.Code != 404 || p.Code != "not_found" {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
}

func TestHandlerErrorsAreLoggedWithoutLeaking(t *testing.T) {
	var logs bytes.Buffer
	i := &impl{failErr: errors.New("pq: duplicate key value violates unique constraint users_email_key (asha@example.com)")}
	w := call(handler(t, i, &logs), http.MethodPost, "/api/v1/me/two-step/totp/confirm", `{"otp":"123456"}`, nil)
	if w.Code != 500 || strings.Contains(w.Body.String(), "users_email_key") {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if strings.Contains(logs.String(), "asha@example.com") || !strings.Contains(logs.String(), "handler_error") {
		t.Fatalf("log: %s", logs.String())
	}
}
