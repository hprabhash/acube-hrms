//go:build integration

package privacy_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// IMP-185 (owner decision 2026-12-16 F7; BR-DATA-001): retention settings off by default, versioned
// and audited; HR's erasure of a former employee's personal data, approved by a second person and
// audited with counts only; the worker's retention job and storage sweeper. Fictional data only.

const (
	ashaEmployee = "00000000-0000-7000-8000-0000000000a5"
	lataEmployee = "00000000-0000-7000-8000-000000185f01"
)

type category struct {
	Key, Kind, LegalBasis, Source string
	Months                        *int
}

type settings struct {
	Categories      []category
	SafetyDelayDays int
	Source, Version string
	ObjectsWaiting  int
}

type item struct {
	Key, Action string
	Count       int
}

type request struct {
	Id, Status, Version string
	Mine                bool
	Preview             []item
	Result              *[]item
}

type requests struct {
	Data            []request
	FormerEmployees []struct{ Id, Name string }
}

type preview struct {
	Erasable bool
	Items    []item
}

func wantCode(t *testing.T, w *httptest.ResponseRecorder, status int, code, what string) {
	t.Helper()
	if s := apitest.Status(t, w, status, what); !strings.Contains(s, code) {
		t.Fatalf("%s: want %s, got %s", what, code, s)
	}
}

func count(items []item, key string) int {
	for _, i := range items {
		if i.Key == key {
			return i.Count
		}
	}
	return -1
}

func TestRetentionSettingsAreOffByDefaultVersionedAndAudited(t *testing.T) {
	e := apitest.New(t)
	adm := e.User(apitest.TenantA, "retention.admin@tenant-a.example", "Arun Admin")
	e.Grant(adm, "organization.settings.manage")
	e.Grant(e.User(apitest.TenantA, "retention.viewer@tenant-a.example", "Vani Viewer"), "organization.settings.view")
	e.User(apitest.TenantA, "retention.nobody@tenant-a.example", "Nobody N")
	a, v, n := e.SignIn("retention.admin@tenant-a.example"), e.SignIn("retention.viewer@tenant-a.example"), e.SignIn("retention.nobody@tenant-a.example")

	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/retention-settings", v, nil), 200)
	kinds := map[string]int{}
	for _, c := range s.Categories {
		kinds[c.Kind]++
		if c.Months != nil {
			t.Fatalf("%s is on by default", c.Key)
		}
		if !strings.Contains(c.LegalBasis, "to confirm") || c.Source == "" {
			t.Fatalf("%s claims more than it may: %+v", c.Key, c)
		}
	}
	if kinds["setting"] != 7 || kinds["kept"] != 5 || kinds["fixed"] != 1 || s.SafetyDelayDays != 7 || !strings.Contains(s.Source, "F7") {
		t.Fatalf("settings: %+v", s)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/retention-settings", n, nil), 403, "no settings permission")

	body := map[string]any{"attendance": nil, "leave": nil, "timesheets": 36, "helpdesk": 24, "notifications": 12, "documents": nil, "formerEmployeeDetails": nil}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/retention-settings", v, body, "If-Match", s.Version), 403, "a viewer cannot change them")
	bad := map[string]any{"attendance": 0, "leave": nil, "timesheets": nil, "helpdesk": nil, "notifications": nil, "documents": nil, "formerEmployeeDetails": nil}
	wantCode(t, e.Do(http.MethodPut, "/api/v1/retention-settings", a, bad, "If-Match", s.Version), 422, "/attendance", "zero months")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/retention-settings", a, body, "If-Match", `"1"`), 412, "stale")
	s2 := apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/retention-settings", a, body, "If-Match", s.Version), 200)
	for _, c := range s2.Categories {
		if c.Key == "timesheets" && (c.Months == nil || *c.Months != 36) {
			t.Fatalf("timesheets: %+v", c)
		}
	}
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'retention'`, apitest.TenantA); n != 2 {
		t.Fatalf("versions: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'retention.settings_updated' AND details ->> 'timesheets' = '36' AND details ->> 'attendance' = 'keep'`); n != 1 {
		t.Fatalf("audits: %d", n)
	}
	apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/retention-settings", a, body, "If-Match", s2.Version), 200)
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'retention.settings_updated'`); n != 1 {
		t.Fatalf("an unchanged save was audited: %d", n)
	}
}

// setup adds Lata, who left two months ago with contact details and a passport on record, and two HR
// people holding employees.erasure.manage for all branches.
func setup(t *testing.T) (*apitest.Env, apitest.Session, apitest.Session, string) {
	t.Helper()
	e := apitest.New(t)
	hr1 := e.User(apitest.TenantA, "erasure.one@tenant-a.example", "Hema HR")
	hr2 := e.User(apitest.TenantA, "erasure.two@tenant-a.example", "Indu HR")
	e.Grant(hr1, "employees.erasure.manage")
	e.Grant(hr2, "employees.erasure.manage")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status, exit_date,
		personal_email, mobile_phone, current_address, emergency_contact_name)
		VALUES ($2, $1, 'ATS-000185', 'Lata', 'L', 'lata@tenant-a.example', current_date - 900, 'exited', current_date - 60,
		'lata.home@example.test', '9000000185', '7 Imaginary Road', 'Mala L')`, apitest.TenantA, lataEmployee)
	one := e.SignIn("erasure.one@tenant-a.example")
	// The passport is uploaded by a documents manager; the erasure holders hold
	// employees.erasure.manage only, which does not allow uploads.
	e.Grant(e.User(apitest.TenantA, "erasure.docs@tenant-a.example", "Divya Docs"), "employees.documents.view", "employees.documents.manage")
	file := e.Upload(e.SignIn("erasure.docs@tenant-a.example"), "passport.pdf", "application/pdf", apitest.SamplePDF("Passport"))
	e.Exec(`INSERT INTO employee_documents (tenant_id, employee_id, file_id, document_type) VALUES ($1, $2, $3, 'passport')`, apitest.TenantA, lataEmployee, file)
	// Z-41d2 (IMP-344): a listed skill, which the erasure takes (profile_extras).
	e.Exec(`INSERT INTO employee_skills (tenant_id, employee_id, name, category, proficiency, created_by, updated_by)
		SELECT $1, $2, 'Go', 'languages_frameworks', 3, id, id FROM users WHERE email = 'erasure.docs@tenant-a.example'`, apitest.TenantA, lataEmployee)
	return e, one, e.SignIn("erasure.two@tenant-a.example"), file
}

func TestAnErasureNeedsASecondPersonAndKeepsStatutoryRecords(t *testing.T) {
	e, one, two, file := setup(t)
	p := apitest.JSON[preview](t, e.Do(http.MethodGet, "/api/v1/hr/erasure/employees/"+lataEmployee+"/preview", one, nil), 200)
	if !p.Erasable || count(p.Items, "contact_details") != 4 || count(p.Items, "personal_documents") != 1 || count(p.Items, "payroll") != 0 ||
		count(p.Items, "profile_extras") != 1 || count(p.Items, "family") != 0 {
		t.Fatalf("preview: %+v", p)
	}
	if q := apitest.JSON[preview](t, e.Do(http.MethodGet, "/api/v1/hr/erasure/employees/"+ashaEmployee+"/preview", one, nil), 200); q.Erasable {
		t.Fatal("Asha is still employed")
	}

	reason := "Asked by the former employee in writing."
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests", one, map[string]any{"employeeId": lataEmployee, "reason": "Asked"}), 422, "/reason", "a short reason")
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests", one, map[string]any{"employeeId": ashaEmployee, "reason": reason}), 422, "not_exited", "an employee in post")
	r := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests", one, map[string]any{"employeeId": lataEmployee, "reason": reason}), 201)
	if r.Status != "pending" || !r.Mine {
		t.Fatalf("request: %+v", r)
	}
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests", two, map[string]any{"employeeId": lataEmployee, "reason": reason}), 409, "duplicate", "one pending request")

	approve := "/api/v1/hr/erasure-requests/" + r.Id + "/approve"
	apitest.Status(t, e.Do(http.MethodPost, approve, one, map[string]any{"confirm": true}, "If-Match", r.Version), 403, "the asker approves")
	wantCode(t, e.Do(http.MethodPost, approve, two, map[string]any{"confirm": false}, "If-Match", r.Version), 422, "/confirm", "no confirmation")
	apitest.Status(t, e.Do(http.MethodPost, approve, two, map[string]any{"confirm": true}, "If-Match", `"9"`), 412, "stale")
	if n := e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND personal_email IS NOT NULL`, lataEmployee); n != 1 {
		t.Fatal("erased before approval")
	}
	done := apitest.JSON[request](t, e.Do(http.MethodPost, approve, two, map[string]any{"confirm": true, "note": "Checked with payroll."}, "If-Match", r.Version), 200)
	if done.Status != "approved" || done.Result == nil || count(*done.Result, "personal_documents") != 1 || count(*done.Result, "contact_details") != 4 ||
		count(*done.Result, "profile_extras") != 1 {
		t.Fatalf("approved: %+v", done)
	}
	if n := e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND first_name = 'Lata' AND personal_email IS NULL AND mobile_phone IS NULL AND current_address IS NULL`, lataEmployee); n != 1 {
		t.Fatal("contact details not cleared, or identity lost")
	}
	if n := e.Count(`SELECT count(*) FROM employee_documents WHERE employee_id = $1`, lataEmployee); n != 0 {
		t.Fatalf("documents left: %d", n)
	}
	wantCode(t, e.Do(http.MethodPost, approve, two, map[string]any{"confirm": true}, "If-Match", done.Version), 409, "not_pending", "approved twice")
	for _, a := range []string{"employee.erasure_requested", "employee.erasure_approved", "employee.personal_data_erased"} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, a); n != 1 {
			t.Fatalf("%s audited %d times", a, n)
		}
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE details::text ~* '(lata\.home|imaginary|9000000185|mala|in writing)'`); n != 0 {
		t.Fatal("an audit entry holds an erased value or the reason")
	}
	if hits := e.LogsMention("lata.home@example.test", "9000000185", "Imaginary"); len(hits) > 0 {
		t.Fatalf("logged: %v", hits)
	}

	// The worker removes the passport's stored object.
	key, err := storage.FileKey(apitest.TenantA, "employee_document", file)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.Store.Head(t.Context(), key); err != nil {
		t.Fatalf("the object should still be stored: %v", err)
	}
	removed, failed, err := jobs.SweepObjects(t.Context(), e.D.Pool(t, testdb.Worker), e.Store, 100)
	if err != nil || removed != 1 || failed != 0 {
		t.Fatalf("sweep: %d %d %v", removed, failed, err)
	}
	if _, err := e.Store.Head(t.Context(), key); !errors.Is(err, storage.ErrNotFound) {
		t.Fatalf("the object is still stored: %v", err)
	}
	if n := e.Count(`SELECT count(*) FROM file_object_purges`); n != 0 {
		t.Fatalf("queue rows left: %d", n)
	}
}

func TestRejectionAndCancellationEraseNothing(t *testing.T) {
	e, one, two, _ := setup(t)
	reason := "Asked by the former employee in writing."
	r := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests", one, map[string]any{"employeeId": lataEmployee, "reason": reason}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests/"+r.Id+"/cancel", two, nil, "If-Match", r.Version), 403, "only the asker cancels")
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests/"+r.Id+"/reject", two, map[string]any{"note": "x"}, "If-Match", r.Version), 422, "/note", "a short note")
	x := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests/"+r.Id+"/reject", two, map[string]any{"note": "Payroll queries are open."}, "If-Match", r.Version), 200)
	if x.Status != "rejected" || x.Result != nil {
		t.Fatalf("rejected: %+v", x)
	}
	r2 := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests", one, map[string]any{"employeeId": lataEmployee, "reason": reason}), 201)
	if c := apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests/"+r2.Id+"/cancel", one, nil, "If-Match", r2.Version), 200); c.Status != "cancelled" {
		t.Fatalf("cancelled: %+v", c)
	}
	if n := e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND personal_email IS NOT NULL`, lataEmployee); n != 1 {
		t.Fatal("something was erased")
	}
	l := apitest.JSON[requests](t, e.Do(http.MethodGet, "/api/v1/hr/erasure-requests", two, nil), 200)
	if len(l.Data) != 2 || len(l.FormerEmployees) != 1 || l.FormerEmployees[0].Name != "Lata L" {
		t.Fatalf("list: %+v", l)
	}
}

func TestErasureIsAllBranchHROfTheSameCompanyOnly(t *testing.T) {
	e, one, _, _ := setup(t)
	b := e.User(apitest.TenantB, "erasure.b@tenant-b.example", "Bala HR")
	e.Grant(b, "employees.erasure.manage")
	other := e.SignIn("erasure.b@tenant-b.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/erasure/employees/"+lataEmployee+"/preview", other, nil), 404, "another company's former employee")
	wantCode(t, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests", other, map[string]any{"employeeId": lataEmployee, "reason": "Across the companies, fictional."}), 404, "", "asking across companies")
	if l := apitest.JSON[requests](t, e.Do(http.MethodGet, "/api/v1/hr/erasure-requests", other, nil), 200); len(l.FormerEmployees) != 0 || len(l.Data) != 0 {
		t.Fatalf("company B sees: %+v", l)
	}
	branch := e.User(apitest.TenantA, "erasure.branch@tenant-a.example", "Bindu Branch")
	e.GrantIn(branch, []string{"00000000-0000-7000-8000-0000000000a2"}, "employees.erasure.manage")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/erasure-requests", e.SignIn("erasure.branch@tenant-a.example"), nil), 403, "one branch")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/erasure-requests", e.SignIn("asha@tenant-a.example"), nil), 403, "an employee")
	_ = one
}

// The retention job deletes nothing while every category is off; it records the run and the fixed
// Aadhaar rule only.
func TestTheRetentionJobDeletesNothingWhileAllIsOff(t *testing.T) {
	e, _, _, _ := setup(t)
	before := e.Count(`SELECT (SELECT count(*) FROM employee_documents) + (SELECT count(*) FROM notifications) + (SELECT count(*) FROM attendance_punches)`)
	r, err := jobs.Retention(t.Context(), e.D.Pool(t, testdb.Worker), time.Now())
	if err != nil || r.Companies < 1 || r.Rows != 0 || r.Failed != 0 {
		t.Fatalf("retention: %+v %v", r, err)
	}
	if after := e.Count(`SELECT (SELECT count(*) FROM employee_documents) + (SELECT count(*) FROM notifications) + (SELECT count(*) FROM attendance_punches)`); after != before {
		t.Fatalf("rows went: %d -> %d", before, after)
	}
	if n := e.Count(`SELECT count(*) FROM retention_runs WHERE tenant_id = $1 AND complete`, apitest.TenantA); n != 1 {
		t.Fatalf("runs: %d", n)
	}
	if r, err := jobs.Retention(t.Context(), e.D.Pool(t, testdb.Worker), time.Now()); err != nil || r.Companies != 0 {
		t.Fatalf("a second pass the same day ran: %+v %v", r, err)
	}
}
