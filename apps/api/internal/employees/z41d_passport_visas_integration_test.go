//go:build integration

package employees_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

type travelView struct {
	EmployeeID string `json:"employeeId"`
	Passport   *struct {
		NumberMasked, NameOnPassport, PlaceOfIssue, ExpiresOn, Status string
		EcrStatus                                                     *string
		VerifiedBy                                                    *string
		Version                                                       int
	}
	Visas []struct {
		ID, Country, VisaType, ValidUntil, Entries, Status string
		Version                                            int
	}
	CanEdit, CanVerify, CanReveal bool
	ReminderDays                  int
}

func passportBody(number any, expires string) map[string]any {
	return map[string]any{"number": number, "nameOnPassport": "Asha A", "placeOfIssue": "Chennai", "issuedOn": "2019-06-18",
		"expiresOn": expires, "ecrStatus": "ecnr", "documentId": nil}
}

// Z-41d (IMP-343; KL-117): passport and visas. The person and HR keep them; records viewers read
// them; the manager never does. The number is sealed and answered masked; HR reveals it for a
// reason and verifies the passport, never their own; a change clears the verification. Reminders
// come the travel reminder days before an expiry. Fictional people and numbers.
func TestPassportAndVisas(t *testing.T) {
	e := apitest.New(t)
	h := hr(e)
	a := e.SignIn("asha@tenant-a.example")
	mgr := e.User(apitest.TenantA, "pv-mohan@tenant-a.example", "Mohan M")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
		('00000000-0000-7000-8000-0000000413f1', $1, $2, 'ATS-000413', 'Mohan', 'M', '2024-01-08', 'active')`, apitest.TenantA, mgr)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		SELECT $1, $2, '2026-01-05', (SELECT id FROM branches WHERE tenant_id = $1 LIMIT 1), (SELECT id FROM departments WHERE tenant_id = $1 LIMIT 1),
		       (SELECT id FROM designations WHERE tenant_id = $1 LIMIT 1), '00000000-0000-7000-8000-0000000413f1'`, apitest.TenantA, asha)
	m := e.SignIn("pv-mohan@tenant-a.example")
	defer func() {
		if t.Failed() {
			t.Log(e.Logs())
		}
	}()
	mine := "/api/v1/me/travel-documents"
	hers := "/api/v1/employees/" + asha

	v := apitest.JSON[travelView](t, e.Do(http.MethodGet, mine, a, nil), 200)
	if v.Passport != nil || len(v.Visas) != 0 || !v.CanEdit || v.CanVerify || v.CanReveal || v.ReminderDays != 60 {
		t.Fatalf("empty: %+v", v)
	}
	// The passport: a number for a new one, letters and digits only.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/passport", a, passportBody(nil, "2029-06-17"), "If-Match", `"0"`), 422, "a number for a new passport")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/passport", a, passportBody("T48-29173", "2029-06-17"), "If-Match", `"0"`), 422, "letters and digits")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/passport", a, passportBody("T4829173", "2019-01-01"), "If-Match", `"0"`), 422, "valid until after the issue date")
	v = apitest.JSON[travelView](t, e.Do(http.MethodPut, "/api/v1/me/passport", a, passportBody("t4829173", "2029-06-17"), "If-Match", `"0"`), 200)
	if v.Passport == nil || v.Passport.NumberMasked != "••••9173" || v.Passport.Version != 1 || v.Passport.VerifiedBy != nil {
		t.Fatalf("saved: %+v", v.Passport)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/passport", a, passportBody("T4829173", "2029-06-17"), "If-Match", `"0"`), 412, "one on file now")
	if n := e.Count(`SELECT count(*) FROM employee_passports WHERE number_ciphertext::text LIKE '%4829173%' OR number_last4 <> '9173'`); n != 0 {
		t.Fatalf("the number is not sealed: %d", n)
	}
	// A visa.
	visa := map[string]any{"country": "United States", "visaType": "B1/B2 business", "validFrom": "2025-08-14", "validUntil": "2035-08-13", "entries": "multiple", "documentId": nil}
	bad := map[string]any{"country": "Germany", "visaType": "Type C", "validFrom": "2024-09-01", "validUntil": "2024-08-30", "entries": "single", "documentId": nil}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/visas", a, bad), 422, "ends on or after it starts")
	v = apitest.JSON[travelView](t, e.Do(http.MethodPost, "/api/v1/me/visas", a, visa), 201)
	if len(v.Visas) != 1 || v.Visas[0].Country != "United States" || v.Visas[0].Entries != "multiple" {
		t.Fatalf("visa: %+v", v.Visas)
	}

	// Who reads: HR and viewers; never the manager.
	apitest.Status(t, e.Do(http.MethodGet, hers+"/travel-documents", m, nil), 404, "not the manager")
	viewer := e.User(apitest.TenantA, "pv-view@tenant-a.example", "Viewer")
	e.Grant(viewer, "employees.records.view")
	vw := e.SignIn("pv-view@tenant-a.example")
	got := apitest.JSON[travelView](t, e.Do(http.MethodGet, hers+"/travel-documents", vw, nil), 200)
	if got.Passport == nil || got.CanEdit || got.CanVerify || got.CanReveal {
		t.Fatalf("a viewer reads, nothing more: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, hers+"/visas", vw, visa), 403, "a viewer adds nothing")

	// HR verifies and reveals; the person does neither.
	got = apitest.JSON[travelView](t, e.Do(http.MethodGet, hers+"/travel-documents", h, nil), 200)
	if !got.CanEdit || !got.CanVerify || !got.CanReveal {
		t.Fatalf("HR: %+v", got)
	}
	got = apitest.JSON[travelView](t, e.Do(http.MethodPost, hers+"/passport/verify", h, nil), 200)
	if got.Passport.VerifiedBy == nil || *got.Passport.VerifiedBy != "HR A" {
		t.Fatalf("verified: %+v", got.Passport)
	}
	apitest.Status(t, e.Do(http.MethodPost, hers+"/passport/verify", h, nil), 409, "once")
	apitest.Status(t, e.Do(http.MethodPost, hers+"/passport/reveal", h, map[string]any{"reason": "x"}), 422, "a reason")
	type revealed struct{ Number string }
	if r := apitest.JSON[revealed](t, e.Do(http.MethodPost, hers+"/passport/reveal", h, map[string]any{"reason": "Visa application for a client visit"}), 200); r.Number != "T4829173" {
		t.Fatalf("revealed %q", r.Number)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.passport_revealed' AND details->>'reason' = 'Visa application for a client visit'`); n != 1 {
		t.Fatalf("%d reveal events", n)
	}

	// The person changes it, keeping the number: the verification clears.
	v = apitest.JSON[travelView](t, e.Do(http.MethodPut, "/api/v1/me/passport", a, passportBody(nil, "2029-06-18"), "If-Match", `"1"`), 200)
	if v.Passport.VerifiedBy != nil || v.Passport.Version != 2 || v.Passport.NumberMasked != "••••9173" {
		t.Fatalf("changed: %+v", v.Passport)
	}

	// The reminders: 60 days before by default, by the worker.
	worker := e.D.Pool(t, testdb.Worker)
	run := func(day string) int {
		t.Helper()
		d, _ := time.Parse(time.DateOnly, day)
		n, err := jobs.TravelDocumentsExpiring(t.Context(), worker, d.Add(6*time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	if x, y, z := run("2029-04-18"), run("2029-04-19"), run("2029-04-20"); x != 0 || y != 1 || z != 0 {
		t.Fatalf("passport reminders: %d %d %d", x, y, z)
	}
	e.WantNotified("passport.expiring", "asha@tenant-a.example")

	// Removing, with the version read.
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/visas/"+v.Visas[0].ID, a, nil, "If-Match", `"9"`), 412, "stale")
	v = apitest.JSON[travelView](t, e.Do(http.MethodDelete, "/api/v1/me/visas/"+v.Visas[0].ID, a, nil, "If-Match", `"1"`), 200)
	if len(v.Visas) != 0 {
		t.Fatalf("removed: %+v", v.Visas)
	}
	v = apitest.JSON[travelView](t, e.Do(http.MethodDelete, hers+"/passport", h, nil, "If-Match", `"2"`), 200)
	if v.Passport != nil {
		t.Fatalf("passport removed: %+v", v.Passport)
	}
	for _, action := range []string{"employee.passport_set", "employee.passport_verified", "employee.passport_removed", "employee.visa_added", "employee.visa_removed"} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n == 0 {
			t.Fatalf("%s not audited", action)
		}
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action LIKE 'employee.passport%' AND details::text LIKE '%4829173%'`); n != 0 {
		t.Fatal("a passport number reached the audit log")
	}
	if strings.Contains(e.Logs(), "4829173") {
		t.Fatal("a passport number reached the logs")
	}
	// SEC-005: no passport number reaches the API's logs.
	if strings.Contains(e.Logs(), "T4829173") || strings.Contains(e.Logs(), "T48-29173") {
		t.Fatal("the logs carry a passport number")
	}
}
