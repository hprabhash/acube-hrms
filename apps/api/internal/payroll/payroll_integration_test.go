//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const asha = "00000000-0000-7000-8000-0000000000a5"

func problem(t *testing.T, w *httptest.ResponseRecorder, want int, code string) {
	t.Helper()
	if body := apitest.Status(t, w, want, code); !strings.Contains(body, `"`+code+`"`) {
		t.Fatalf("want problem %s: %s", code, body)
	}
}

type settings struct {
	PayDay           int
	PayableDaysBasis string
	PfEnabled        bool
	PtCode           *string
	UpdatedAt        *string
}
type component struct{ ID, Code, Name, Kind, WageClass string }
type line struct {
	ComponentID, Code, Calc string
	Value                   *string
}
type structure struct {
	ID, Name string
	Active   bool
	Lines    []line
}
type salaryLine struct{ Code, Monthly string }
type salary struct {
	ID, EffectiveFrom, AnnualCtc, MonthlyCtc, Reason string
	Structure                                        struct{ ID, Name string }
	Lines                                            []salaryLine
}
type list[T any] struct{ Data []T }

// setup: payroll keeps settings and salaries; HR records salaries; finance reads them; others
// see nothing. Asha is an employee with no payroll codes.
func setup(t *testing.T) (e *apitest.Env, pay, hr, fin, other, a apitest.Session) {
	e = apitest.New(t)
	e.Grant(e.User(apitest.TenantA, "pay@tenant-a.example", "Payroll person"), "payroll.settings.manage", "payroll.salary.manage")
	e.Grant(e.User(apitest.TenantA, "hr@tenant-a.example", "HR person"), "payroll.salary.manage")
	e.Grant(e.User(apitest.TenantA, "fin@tenant-a.example", "Finance person"), "payroll.salary.view")
	e.User(apitest.TenantA, "other@tenant-a.example", "Other person")
	return e, e.SignIn("pay@tenant-a.example"), e.SignIn("hr@tenant-a.example"), e.SignIn("fin@tenant-a.example"),
		e.SignIn("other@tenant-a.example"), e.SignIn("Asha@tenant-a.example")
}

func components(t *testing.T, e *apitest.Env, pay apitest.Session) map[string]string {
	t.Helper()
	ids := map[string]string{}
	for _, c := range []map[string]any{
		{"code": "BASIC", "name": "Basic", "kind": "earning", "wageClass": "wages", "taxable": true},
		{"code": "HRA", "name": "House rent allowance", "kind": "earning", "wageClass": "excluded", "taxable": true},
		{"code": "SPECIAL", "name": "Special allowance", "kind": "earning", "wageClass": "excluded", "taxable": true},
		{"code": "LOAN_EMI", "name": "Loan instalment", "kind": "deduction", "wageClass": "none", "taxable": false},
	} {
		x := apitest.JSON[component](t, e.Do(http.MethodPost, "/api/v1/payroll/components", pay, c), 201)
		ids[x.Code] = x.ID
	}
	return ids
}

func standard(ids map[string]string) map[string]any {
	return map[string]any{"name": "Standard", "description": nil, "active": true, "lines": []map[string]any{
		{"componentId": ids["BASIC"], "calc": "percent_ctc", "value": "40.00"},
		{"componentId": ids["HRA"], "calc": "percent_basic", "value": "50.00"},
		{"componentId": ids["SPECIAL"], "calc": "balance", "value": nil},
	}}
}

// PAY-007: settings are the provisional defaults until saved; only payroll settings holders.
func TestSettings(t *testing.T) {
	e, pay, hr, fin, _, a := setup(t)
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/payroll/settings", pay, nil), 200)
	if s.PayDay != 1 || s.PayableDaysBasis != "calendar" || s.PfEnabled || s.UpdatedAt != nil {
		t.Fatalf("defaults: %+v", s)
	}
	body := map[string]any{"payDay": 7, "payableDaysBasis": "fixed_26", "pfEnabled": true, "esiEnabled": true, "ptCode": "KA", "lwfState": "KA", "defaultRegime": "new"}
	s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, body), 200)
	if s.PayDay != 7 || s.PayableDaysBasis != "fixed_26" || !s.PfEnabled || s.PtCode == nil || *s.PtCode != "KA" || s.UpdatedAt == nil {
		t.Fatalf("saved: %+v", s)
	}
	body["payDay"] = 9
	s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, body), 200)
	if s.PayDay != 9 {
		t.Fatalf("saved again: %+v", s)
	}
	for _, who := range []apitest.Session{hr, fin, a} {
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/settings", who, nil), 403, "settings are payroll's")
		apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", who, body), 403, "settings are payroll's")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_settings.updated'`); n != 2 {
		t.Fatalf("audit events: %d", n)
	}
}

// PAY-003: components and structures; finance reads; the CTC split adds up.
func TestComponentsStructuresAndPreview(t *testing.T) {
	e, pay, hr, fin, other, a := setup(t)
	ids := components(t, e, pay)
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/components", pay, map[string]any{"code": "BASIC", "name": "Again", "kind": "earning", "wageClass": "wages", "taxable": true}), 409, "code_taken")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/components", pay, map[string]any{"code": "PT", "name": "PT", "kind": "deduction", "wageClass": "wages", "taxable": false}), 422, "kind")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/components", hr, map[string]any{"code": "BONUS", "name": "Bonus", "kind": "earning", "wageClass": "excluded", "taxable": true}), 403, "HR does not define components")
	got := apitest.JSON[list[component]](t, e.Do(http.MethodGet, "/api/v1/payroll/components", fin, nil), 200)
	if len(got.Data) != 4 {
		t.Fatalf("finance reads components: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/components", other, nil), 403, "others read none")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/components", a, nil), 403, "nor does an employee")

	st := apitest.JSON[structure](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", hr, standard(ids)), 201)
	if st.Name != "Standard" || len(st.Lines) != 3 || st.Lines[0].Code != "BASIC" || st.Lines[2].Value != nil {
		t.Fatalf("structure: %+v", st)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", hr, standard(ids)), 409, "name_taken")
	bad := standard(ids)
	bad["name"] = "No basic"
	bad["lines"] = []map[string]any{{"componentId": ids["HRA"], "calc": "percent_basic", "value": "50.00"}, {"componentId": ids["SPECIAL"], "calc": "balance", "value": nil}}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", hr, bad), 422, "no_basic")
	bad["lines"] = []map[string]any{{"componentId": ids["LOAN_EMI"], "calc": "fixed", "value": "100.00"}}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", hr, bad), 422, "not_earning")
	bad["lines"] = []map[string]any{{"componentId": ids["BASIC"], "calc": "percent_ctc", "value": "140.00"}}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", hr, bad), 422, "range")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", fin, standard(ids)), 403, "finance does not build structures")

	p := apitest.JSON[struct {
		MonthlyCtc string
		Lines      []salaryLine
	}](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-preview", hr, map[string]any{"annualCtc": "1200000.00", "structureId": st.ID}), 200)
	if p.MonthlyCtc != "100000.00" || len(p.Lines) != 3 || p.Lines[0].Monthly != "40000.00" || p.Lines[1].Monthly != "20000.00" || p.Lines[2].Monthly != "40000.00" {
		t.Fatalf("preview: %+v", p)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-preview", fin, map[string]any{"annualCtc": "1200000.00", "structureId": st.ID}), 403, "a preview is for those who record salaries")

	upd := standard(ids)
	upd["name"] = "Standard 2027"
	upd["active"] = false
	got2 := apitest.JSON[structure](t, e.Do(http.MethodPut, "/api/v1/payroll/salary-structures/"+st.ID, pay, upd), 200)
	if got2.Name != "Standard 2027" || got2.Active {
		t.Fatalf("replaced: %+v", got2)
	}
	all := apitest.JSON[list[structure]](t, e.Do(http.MethodGet, "/api/v1/payroll/salary-structures", fin, nil), 200)
	if len(all.Data) != 1 {
		t.Fatalf("finance reads structures: %+v", all)
	}
}

// PAY-004: salary revisions; nobody records their own; an employee reads only theirs;
// reading another person's salary is audited; no amount is logged.
func TestSalaryRevisions(t *testing.T) {
	e, pay, hr, fin, other, a := setup(t)
	ids := components(t, e, pay)
	st := apitest.JSON[structure](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, standard(ids)), 201)
	rev := map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "1200000.00", "structureId": st.ID, "reason": "Annual revision"}
	s := apitest.JSON[salary](t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", hr, rev), 201)
	if s.AnnualCtc != "1200000.00" || s.MonthlyCtc != "100000.00" || len(s.Lines) != 3 || s.Lines[2].Monthly != "40000.00" || s.Structure.Name != "Standard" {
		t.Fatalf("recorded: %+v", s)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", hr, rev), 409, "revision_exists")
	early := map[string]any{"effectiveFrom": "1990-01-01", "annualCtc": "1200000.00", "structureId": st.ID, "reason": "Too early"}
	problem(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", hr, early), 422, "before_joining")
	short := map[string]any{"effectiveFrom": "2026-10-01", "annualCtc": "1000.00", "structureId": st.ID, "reason": "Tiny"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", hr, short), 201, "a small CTC still splits")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", fin, rev), 403, "finance records nothing")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/00000000-0000-7000-8000-00000000ffff/salaries", fin, nil), 404, "an unknown employee")

	// Asha reads her own, newest first, and records nothing.
	mine := apitest.JSON[list[salary]](t, e.Do(http.MethodGet, "/api/v1/me/salary", a, nil), 200)
	if len(mine.Data) != 2 || mine.Data[0].EffectiveFrom != "2026-10-01" || mine.Data[1].AnnualCtc != "1200000.00" {
		t.Fatalf("mine: %+v", mine)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/salaries", a, nil), 403, "not through the payroll path")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/salaries", other, nil), 403, "others read none")

	// Finance reads; each read is audited.
	theirs := apitest.JSON[list[salary]](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/salaries", fin, nil), 200)
	if len(theirs.Data) != 2 {
		t.Fatalf("finance reads: %+v", theirs)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee_salary.viewed'`); n != 1 {
		t.Fatalf("viewed audit events: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee_salary.created'`); n != 2 {
		t.Fatalf("created audit events: %d", n)
	}
	if logs := e.Logs(); strings.Contains(logs, "1200000") || strings.Contains(logs, "40000.00") {
		t.Fatal("a salary amount reached the logs (SEC-005)")
	}
}

// Nobody records their own salary, even with the right to record salaries.
func TestNoSelfSalary(t *testing.T) {
	e, pay, _, _, _, _ := setup(t)
	ids := components(t, e, pay)
	st := apitest.JSON[structure](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, standard(ids)), 201)
	const ashaUser = "00000000-0000-7000-8000-0000000000a1"
	e.Grant(ashaUser, "payroll.salary.manage")
	a := e.SignIn("Asha@tenant-a.example")
	rev := map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "9900000.00", "structureId": st.ID, "reason": "My own raise"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", a, rev), 403, "nobody records their own salary")
	if n := e.Count(`SELECT count(*) FROM employee_salaries`); n != 0 {
		t.Fatalf("a salary was recorded: %d", n)
	}
}

// IMP-082 (matrix "Employee records V b (payroll fields)"): payroll reads every employee of
// its own company with the salary in force, and nothing more; others read none; the read is
// audited; no amount is logged.
func TestPayrollEmployees(t *testing.T) {
	e, pay, hr, fin, other, a := setup(t)
	ids := components(t, e, pay)
	st := apitest.JSON[structure](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, standard(ids)), 201)
	old := map[string]any{"effectiveFrom": "2026-01-05", "annualCtc": "960000.00", "structureId": st.ID, "reason": "Joining"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", hr, old), 201, "an old revision")
	now := map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "1200000.00", "structureId": st.ID, "reason": "Annual revision"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", hr, now), 201, "the revision in force")
	// Two more people with no salary, one exited, named to sort before and after Asha.
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status, exit_date) VALUES
		('00000000-0000-7000-8000-0000000e0e01', $1, 'ATS-000201', 'Aaron', 'Zachariah', '2025-01-06', 'exited', '2026-06-30'),
		('00000000-0000-7000-8000-0000000e0e02', $1, 'ATS-000202', 'Zara', 'Bhatt', '2025-01-06', 'active', NULL)`, apitest.TenantA)
	later := map[string]any{"effectiveFrom": "2099-04-01", "annualCtc": "9900000.00", "structureId": st.ID, "reason": "Far future"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", hr, later), 201, "a future revision")

	type person struct {
		ID, Code, Name, Status, JoiningDate string
		Branch, ExitDate                    *string
		Salary                              *struct {
			EffectiveFrom, AnnualCtc, MonthlyCtc string
			Structure                            struct{ Name string }
		}
	}
	for _, who := range []apitest.Session{pay, hr, fin} {
		got := apitest.JSON[list[person]](t, e.Do(http.MethodGet, "/api/v1/payroll/employees", who, nil), 200)
		want := e.Count(`SELECT count(*) FROM employees WHERE tenant_id = $1`, apitest.TenantA)
		if len(got.Data) != want || want < 2 {
			t.Fatalf("employees: got %d, tenant A has %d", len(got.Data), want)
		}
		var found bool
		for i, p := range got.Data {
			if i > 0 && strings.ToLower(got.Data[i-1].Name) > strings.ToLower(p.Name) {
				t.Fatalf("not by name: %q before %q", got.Data[i-1].Name, p.Name)
			}
			if p.ID != asha {
				if p.Salary != nil {
					t.Fatalf("%s has a salary nobody recorded: %+v", p.Code, p.Salary)
				}
				continue
			}
			found = true
			if p.Salary == nil || p.Salary.EffectiveFrom != "2026-04-01" || p.Salary.AnnualCtc != "1200000.00" ||
				p.Salary.MonthlyCtc != "100000.00" || p.Salary.Structure.Name != "Standard" || p.JoiningDate == "" || p.Status == "" {
				t.Fatalf("Asha: %+v %+v", p, p.Salary)
			}
		}
		if !found {
			t.Fatal("Asha is missing")
		}
	}
	if n := e.Count(`SELECT count(*) FROM employees WHERE tenant_id = $1`, apitest.TenantB); n == 0 {
		t.Fatal("tenant B has no employees, so isolation is untested")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/employees", other, nil), 403, "others read none")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/employees", a, nil), 403, "nor does an employee")
	// Settings alone do not show salaries (the employee_salaries policy admits salary and run
	// codes only), so the list refuses rather than showing everyone without a salary.
	e.Grant(e.User(apitest.TenantA, "set@tenant-a.example", "Settings only"), "payroll.settings.manage")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/employees", e.SignIn("set@tenant-a.example"), nil), 403, "settings alone read no salaries")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee_salary.viewed' AND entity_type = 'payroll_employees'`); n != 3 {
		t.Fatalf("list reads audited: %d", n)
	}
	if logs := e.Logs(); strings.Contains(logs, "1200000") || strings.Contains(logs, "9900000") {
		t.Fatal("a salary amount reached the logs (SEC-005)")
	}
}
