package contract

import (
	"encoding/json"
	"io"

	"github.com/go-chi/chi/v5"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func load(t *testing.T) *Contract {
	t.Helper()
	c, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func decode(t *testing.T, c *Contract, op, body string, v any) *httpx.Problem {
	t.Helper()
	s, ok := c.Body(op)
	if !ok {
		t.Fatalf("no body schema for %s", op)
	}
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	return httpx.DecodeJSON(httptest.NewRecorder(), req, s, v)
}

func TestEveryJSONRequestBodyHasASchema(t *testing.T) {
	c := load(t)
	var doc struct {
		Paths map[string]map[string]json.RawMessage `json:"paths"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	methods := map[string]bool{"get": true, "put": true, "post": true, "delete": true, "patch": true, "head": true, "options": true, "trace": true}
	n := 0
	for _, item := range doc.Paths {
		for method, rawOp := range item {
			if !methods[method] {
				continue // path-level parameters, summary and so on
			}
			var op struct {
				OperationID string          `json:"operationId"`
				RequestBody json.RawMessage `json:"requestBody"`
			}
			if err := json.Unmarshal(rawOp, &op); err != nil {
				t.Fatal(err)
			}
			if len(op.RequestBody) == 0 {
				if _, ok := c.Body(op.OperationID); ok {
					t.Errorf("%s has no body but a schema", op.OperationID)
				}
				continue
			}
			n++
			if _, ok := c.Body(op.OperationID); !ok {
				t.Errorf("%s has a request body but no compiled schema", op.OperationID)
			}
		}
	}
	if n < 40 {
		t.Fatalf("only %d request bodies found; the contract walk is broken", n)
	}
	if _, ok := c.Body("noSuchOperation"); ok {
		t.Fatal("an unknown operation has a schema")
	}
}

type fieldErr struct {
	status                   int
	code, pointer, fieldCode string
}

func expect(t *testing.T, name string, p *httpx.Problem, want fieldErr) {
	t.Helper()
	switch {
	case want.status == 0 && p != nil:
		t.Errorf("%s: refused: %+v", name, p)
	case want.status == 0:
	case p == nil:
		t.Errorf("%s: accepted, want %d %s", name, want.status, want.code)
	case p.Status != want.status || p.Code != want.code:
		t.Errorf("%s: %d %s, want %d %s", name, p.Status, p.Code, want.status, want.code)
	case want.pointer != "" && !hasField(p, want.pointer, want.fieldCode):
		t.Errorf("%s: errors %+v lack %s %s", name, p.Errors, want.pointer, want.fieldCode)
	}
}

func hasField(p *httpx.Problem, ptr, code string) bool {
	for _, e := range p.Errors {
		if e.Pointer == ptr && e.Code == code {
			return true
		}
	}
	return false
}

// The r5 §C.2a validation-boundary table, on a real contract schema
// (TotpConfirmRequest: exactly one property, otp, a six-digit string).
func TestTheR5ValidationBoundary(t *testing.T) {
	c := load(t)
	v422 := func(ptr, code string) fieldErr { return fieldErr{422, "validation_failed", ptr, code} }
	m400 := fieldErr{400, "malformed_request", "", ""}
	for _, tc := range []struct {
		name, body string
		want       fieldErr
	}{
		{"valid", `{"otp":"123456"}`, fieldErr{}},
		{"1 invalid JSON", `{"otp":`, m400},
		{"2 array at top level", `[{"otp":"123456"}]`, v422("", "type")},
		{"2 string at top level", `"123456"`, v422("", "type")},
		{"2 number at top level", `123456`, v422("", "type")},
		{"2 boolean at top level", `true`, v422("", "type")},
		{"2 null at top level", `null`, v422("", "type")},
		{"4 missing property", `{}`, v422("/otp", "required")},
		{"5 null value", `{"otp":null}`, v422("/otp", "type")},
		{"5 number value", `{"otp":123456}`, v422("/otp", "type")},
		{"6 value breaks the pattern", `{"otp":"1234567"}`, v422("/otp", "pattern")},
		{"7 additional property", `{"otp":"123456","tenantId":"x"}`, v422("/tenantId", "unknown_property")},
		{"8 duplicate property", `{"otp":"123456","otp":"654321"}`, m400},
		{"8 duplicate with the same value", `{"otp":"123456","otp":"123456"}`, m400},
	} {
		var got struct {
			OTP string `json:"otp"`
		}
		expect(t, tc.name, decode(t, c, "confirmPlatformTotpEnrolment", tc.body, &got), tc.want)
	}
}

// Rows 9 and 10: one parse feeds both validation and the handler, and nothing
// that fails reaches the handler's value.
func TestTheHandlerGetsExactlyTheValidatedValue(t *testing.T) {
	c := load(t)
	var got struct {
		OTP string `json:"otp"`
	}
	if p := decode(t, c, "confirmPlatformTotpEnrolment", `{"otp":"123456"}`, &got); p != nil || got.OTP != "123456" {
		t.Fatalf("%+v %q", p, got.OTP)
	}
	var untouched struct {
		OTP string `json:"otp"`
	}
	decode(t, c, "confirmPlatformTotpEnrolment", `{"otp":"12","extra":1}`, &untouched)
	if untouched.OTP != "" {
		t.Fatal("a refused body reached the handler's value")
	}
}

func TestNestedObjectsAndFormats(t *testing.T) {
	c := load(t)
	ok := `{"effectiveFrom":"2026-10-01","hourlyRate":{"amount":"1800.00","currency":"INR"}}`
	var v map[string]any
	expect(t, "valid", decode(t, c, "setAssignmentRate", ok, &v), fieldErr{})
	for _, tc := range []struct {
		name, body string
		want       fieldErr
	}{
		{"nested pattern", `{"effectiveFrom":"2026-10-01","hourlyRate":{"amount":"1800.00","currency":"inr"}}`, fieldErr{422, "validation_failed", "/hourlyRate/currency", "pattern"}},
		{"nested unknown property", `{"effectiveFrom":"2026-10-01","hourlyRate":{"amount":"1","currency":"INR","fx":1}}`, fieldErr{422, "validation_failed", "/hourlyRate/fx", "unknown_property"}},
		{"nested missing", `{"effectiveFrom":"2026-10-01","hourlyRate":{"amount":"1"}}`, fieldErr{422, "validation_failed", "/hourlyRate/currency", "required"}},
		{"date format asserted", `{"effectiveFrom":"2026-13-45","hourlyRate":{"amount":"1","currency":"INR"}}`, fieldErr{422, "validation_failed", "/effectiveFrom", "format"}},
		{"nested duplicate", `{"effectiveFrom":"2026-10-01","hourlyRate":{"amount":"1","currency":"INR","currency":"USD"}}`, fieldErr{400, "malformed_request", "", ""}},
	} {
		var v map[string]any
		expect(t, tc.name, decode(t, c, "setAssignmentRate", tc.body, &v), tc.want)
	}
}

func TestFieldErrorsNeverEchoTheValue(t *testing.T) {
	c := load(t)
	var v map[string]any
	p := decode(t, c, "confirmPlatformTotpEnrolment", `{"otp":"SECRET-guess-99","SECRET-name":1}`, &v)
	if p == nil {
		t.Fatal("accepted")
	}
	js, _ := json.Marshal(p)
	if strings.Contains(string(js), "SECRET-guess-99") {
		t.Fatalf("the problem echoes a submitted value: %s", js)
	}
	for _, e := range p.Errors {
		if e.Message == "" || e.Code == "" || strings.Contains(e.Message, "SECRET") {
			t.Fatalf("field error %+v", e)
		}
	}
}

// The generated decoder binds from the validated value (oapi-codegen runtime's
// ValidatedValue), so the body is parsed once; the bytes are still replayed
// for any fallback.
func TestTheMiddlewareHandsOnTheValidatedValue(t *testing.T) {
	c := load(t)
	r := chi.NewRouter()
	var value any
	var replay []byte
	ran := false
	r.Route("/api/v1", func(r chi.Router) {
		r.With(c.BodyMiddleware).Post("/me/two-step/totp/confirm", func(w http.ResponseWriter, req *http.Request) {
			ran = true
			vb, ok := req.Body.(interface{ ValidatedValue() any })
			if !ok {
				t.Error("the body does not carry the validated value")
				return
			}
			value = vb.ValidatedValue()
			replay, _ = io.ReadAll(req.Body)
		})
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/me/two-step/totp/confirm", strings.NewReader(`{"otp":"123456"}`))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(httptest.NewRecorder(), req)
	if !ran {
		t.Fatal("the handler did not run")
	}
	if m, ok := value.(map[string]any); !ok || m["otp"] != "123456" || len(m) != 1 {
		t.Fatalf("validated value %#v", value)
	}
	if string(replay) != `{"otp":"123456"}` {
		t.Fatalf("replayed bytes %q", replay)
	}
}

// IMP-123: the idempotency middleware learns from the contract which operations take a key.
func TestIdempotentOperationsComeFromTheContract(t *testing.T) {
	c := load(t)
	// IMP-142: createMyChangeRequest is the 41st tenant create; IMP-144: createMasterValue and
	// createGrade the 42nd and 43rd; IMP-146: createShift and assignShift the 44th and 45th;
	// IMP-154: requestWorkFromHome the 46th; IMP-158: createApprovalDelegation the 47th; IMP-162:
	// createSalaryStructureFromTemplate the 48th; IMP-168: createAccessory and issueAccessory the 49th and 50th; IMP-176:
	// createPolicyDocument and publishPolicyVersion the 51st and 52nd; IMP-180: createSavedReport the 53rd;
	// IMP-182: openAppraisalCycle the 54th; IMP-185: createErasureRequest the 55th; IMP-239 (Z-12):
	// createRole the 56th. Z-22c (IMP-251): addMyFamilyMember and addEmployeeFamilyMember. Z-24
	// (IMP-257): confirmCtcReview, so a repeated confirmation replays instead of revising twice. Z-30b
	// (IMP-297): requestCompOff, a create like requestWorkFromHome (raised from 63). Z-33b (IMP-314):
	// registerAttendanceDevice, a creating POST (raised from 64). Z-35a (IMP-318): copyHolidayCalendar,
	// which creates the next year's calendar (raised from 65).
	// Z-37b (IMP-322): createLicence, a creating POST (raised from 66). Z-41c1 (IMP-341):
	// addMySkill, addMyCertification, addEmployeeSkill and addEmployeeCertification, creates like the
	// family member adds (raised from 67). Z-41d (IMP-343): addMyVisa and addEmployeeVisa (raised from 71).
	// Z-92c (IMP-378, owner decision D-43): requestLeaveEncashment, a creating POST (raised from 73).
	// HR-016 (IMP-383): addEmployeeQualification and addEmployeePreviousEmployment (raised from 74).
	// KL-116 (IMP-389): requestSecondAdmin, a creating POST (raised from 76). KL-116 part 2 (IMP-391):
	// requestCompanySuspension (raised from 77). D-61 (d): createStaffingRequest, a creating POST
	// (raised from 78). D-80 (5): createJobOpening, a creating POST (raised from 79). UX-B-013 (D-80
	// (13)): the five bulk directory actions, so a repeated selection replays instead of acting twice
	// (raised from 80). D-81 (4): issuePayrollTaxCertificate; D-78 (4): requestMyVpf; D-78 (5):
	// addExitAssetRecovery, each a creating POST (raised from 85). D-82 (UX-A-034): requestOnDuty, a
	// create like requestWorkFromHome (raised from 88).
	if len(c.idempotent) != 89 {
		t.Fatalf("%d operations declare Idempotency-Key, want 89 (requestOnDuty since D-82, issuePayrollTaxCertificate since D-81 (4), requestMyVpf and addExitAssetRecovery since D-78, the five bulk directory actions since UX-B-013, createJobOpening since D-80 (5), createStaffingRequest since D-61 (d), 77 tenant creates, requestSecondAdmin and requestCompanySuspension since KL-116, the two education adds since HR-016, requestLeaveEncashment since Z-92c, the two visa adds since Z-41d, the four skill and certification adds since Z-41c1, with createRole since IMP-239, the statutory rule version, rule confirmation and format confirmation since Z-20, the two family member adds since Z-22c, the CTC review's confirmation since Z-24, requestCompOff since Z-30b and registerAttendanceDevice since Z-33b, copyHolidayCalendar since Z-35a, createLicence since Z-37b, and createTenant)", len(c.idempotent))
	}
	r := chi.NewRouter()
	var got string
	var ok bool
	for _, p := range []string{"/api/v1/branches", "/api/v1/employees/{employeeId}/positions", "/api/v1/employees/{employeeId}"} {
		r.Post(p, func(_ http.ResponseWriter, r *http.Request) { got, ok = c.IdempotentOperation(r) })
	}
	for _, x := range []struct{ path, want string }{
		{"/api/v1/branches", "createBranch"},
		{"/api/v1/employees/0190/positions", "changeEmployeePosition"},
		{"/api/v1/employees/0190", ""},
	} {
		got, ok = "", false
		r.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, x.path, nil))
		if got != x.want || ok != (x.want != "") {
			t.Errorf("%s: got %q %v, want %q", x.path, got, ok, x.want)
		}
	}
}
