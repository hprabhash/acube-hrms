//go:build integration

package payroll_test

import (
	"net/http"
	"reflect"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const (
	ravi  = "00000000-0000-7000-8000-0000000e1a01" // still onboarding, joining 20 November
	wasim = "00000000-0000-7000-8000-0000000e1a02" // withdrawn, joining (and closed) 10 November
	jaya  = "00000000-0000-7000-8000-0000000e1a03" // joined 5 November
)

// seedJoiners writes three November joiners as history (owner connection), each with a position
// at the head office and a salary from the joining date, so that being left out is the rule and
// not a missing salary or position.
func seedJoiners(t *testing.T, e *apitest.Env, pay apitest.Session, ids map[string]string) {
	t.Helper()
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status, exit_date) VALUES
		($2, $1, 'ATS-000301', 'Ravi', 'Onboarding', '2026-11-20', 'onboarding', NULL),
		($3, $1, 'ATS-000302', 'Wasim', 'Withdrawn', '2026-11-10', 'exited', '2026-11-10'),
		($4, $1, 'ATS-000303', 'Jaya', 'Joined', '2026-11-05', 'probation', NULL)`, apitest.TenantA, ravi, wasim, jaya)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		SELECT $1, e.id, e.joining_date, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'
		  FROM employees e WHERE e.id IN ($2, $3, $4)`, apitest.TenantA, ravi, wasim, jaya)
	e.Exec(`INSERT INTO onboardings (tenant_id, employee_id, stage, personal_email, created_by, updated_by, joined_at, withdrawn_at, withdrawn_reason) VALUES
		($1, $2, 'documents', 'ravi@personal.example', $5, $5, NULL, NULL, NULL),
		($1, $3, 'withdrawn', 'wasim@personal.example', $5, $5, NULL, now(), 'Accepted another offer'),
		($1, $4, 'joined', 'jaya@personal.example', $5, $5, now(), NULL, NULL)`, apitest.TenantA, ravi, wasim, jaya, apitest.UserA1)
	for id, from := range map[string]string{ravi: "2026-11-20", wasim: "2026-11-10", jaya: "2026-11-05"} {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+id+"/salaries", pay,
			map[string]any{"effectiveFrom": from, "annualCtc": "360000.00", "structureId": ids["structure"], "reason": "Joining"}), 201, "a joiner's salary")
	}
}

// onlyJaya fails unless the codes include the joined joiner and neither of the others.
func onlyJaya(t *testing.T, what string, codes []string) {
	t.Helper()
	got := map[string]bool{}
	for _, c := range codes {
		got[c] = true
	}
	if !got["ATS-000303"] || got["ATS-000301"] || got["ATS-000302"] {
		t.Fatalf("%s: the joined joiner only, got %v", what, codes)
	}
}

// IMP-121, BR-ONB-001: the same rule in every payroll list and report that chooses people by
// their dates: the gratuity liability, the tax declarations list and report, the loss of pay in a
// run's inputs, the salary structure report, and HR's headcount and movement reports. A
// withdrawn joiner is neither a joiner nor a leaver.
func TestJoinersOutsidePayrollReports(t *testing.T) {
	e, pay, _, _, _, ids := runSetup(t, "480000.00")
	// HR's reports, read before and after the joiners arrive: only Jaya changes them.
	rep := e.User(apitest.TenantA, "rep@tenant-a.example", "Report reader")
	e.Grant(rep, "reports.view", "employees.directory.view")
	r := e.SignIn("rep@tenant-a.example")
	type movement struct{ Opening, Closing, Joiners, Leavers int }
	hr := func() (on10, on25 int, mv movement) {
		t.Helper()
		head := func(on string) int {
			return apitest.JSON[struct{ Total int }](t, e.Do(http.MethodGet, "/api/v1/reports/headcount?on="+on, r, nil), 200).Total
		}
		mv = apitest.JSON[movement](t, e.Do(http.MethodGet, "/api/v1/reports/movement?from=2026-11-01&to=2026-11-30", r, nil), 200)
		return head("2026-11-10"), head("2026-11-25"), mv
	}
	b10, b25, bmv := hr()
	seedJoiners(t, e, pay, ids)
	codesOf := func(rows []struct{ Employee runPeople }) []string {
		out := []string{}
		for _, r := range rows {
			out = append(out, r.Employee.Code)
		}
		return out
	}
	get := func(path string, who apitest.Session) []string {
		t.Helper()
		return codesOf(apitest.JSON[struct {
			Rows []struct{ Employee runPeople }
		}](t, e.Do(http.MethodGet, path, who, nil), 200).Rows)
	}

	// Gratuity: on 10 November Wasim and Jaya are on the dates; on 30 November Ravi and Jaya.
	onlyJaya(t, "gratuity on 10 November", get("/api/v1/payroll/reports/gratuity?asOf=2026-11-10", pay))
	onlyJaya(t, "gratuity on 30 November", get("/api/v1/payroll/reports/gratuity?asOf=2026-11-30", pay))
	// Salary structure today: everyone with a salary in force who has not left.
	onlyJaya(t, "salary structure", get("/api/v1/payroll/reports/salary-structure", pay))
	// Tax declarations for 2026-27: the list, and the report's count of employees.
	list := apitest.JSON[struct {
		Counts struct{ Employees int }
		Data   []struct{ Employee runPeople }
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-declarations?taxYear=2026", pay, nil), 200)
	onlyJaya(t, "tax declarations", codesOf(list.Data))
	if list.Counts.Employees != 3 { // Asha, Pavithra and Jaya
		t.Fatalf("tax declarations count %d, want 3", list.Counts.Employees)
	}
	if r := apitest.JSON[declReport](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/tax-declarations?taxYear=2026", pay, nil), 200); r.Counts.Employees != 3 {
		t.Fatalf("declarations report count %d, want 3", r.Counts.Employees)
	}
	// Loss of pay: approved unpaid leave on each joiner's dates; only Jaya's is an input.
	const lwp = "00000000-0000-7000-8000-0000000e1a10"
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ($1, $2, 'LWP', 'Leave without pay', false, NULL)`, lwp, apitest.TenantA)
	for id, day := range map[string]string{ravi: "2026-11-23", wasim: "2026-11-10", jaya: "2026-11-23"} {
		e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, end_half, days, status)
			VALUES ($1, $2, $3, $4, $4, 'full', 1, 'approved')`, apitest.TenantA, id, lwp, day)
	}
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	lop := apitest.JSON[struct {
		LossOfPay []struct{ Employee runPeople }
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+run.ID+"/inputs", pay, nil), 200).LossOfPay
	onlyJaya(t, "loss of pay", codesOf(lop))

	// Headcount on 10 November: Jaya, not Wasim (who never worked); on 25 November: Jaya, not
	// Ravi (not yet joined). In November: Jaya joined; nobody left.
	a10, a25, amv := hr()
	if a10 != b10+1 || a25 != b25+1 {
		t.Fatalf("headcount on 10 and 25 November: %d and %d, before the joiners %d and %d; want one more each", a10, a25, b10, b25)
	}
	if want := (movement{bmv.Opening, bmv.Closing + 1, bmv.Joiners + 1, bmv.Leavers}); amv != want {
		t.Fatalf("movement in November: %+v, want %+v", amv, want)
	}
}

// IMP-121, BR-ONB-001 (provisional payroll rule): an employee is paid only once HR has confirmed
// their joining. A joiner still onboarding and a joiner whose onboarding was withdrawn (closed as
// exited on the joining date, never having worked) are in no run and do not make a run stale; a
// joiner HR marked joined is paid like anyone else. Confirming a joiner later does make the run
// stale, so payroll computes again.
func TestJoinersArePaidOnceJoined(t *testing.T) {
	e, pay, _, _, _, ids := runSetup(t, "480000.00")
	seedJoiners(t, e, pay, ids)

	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
	lines := apitest.JSON[struct{ Data []runLine }](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data
	codes := map[string]bool{}
	for _, l := range lines {
		codes[l.Employee.Code] = true
	}
	if !codes["ATS-000303"] || codes["ATS-000301"] || codes["ATS-000302"] || len(lines) != 3 {
		t.Fatalf("the joined joiner is paid, the others are not: %+v", codes)
	}
	if d := apitest.JSON[runDetail](t, e.Do(http.MethodGet, base, pay, nil), 200); len(d.InputsChanged) != 0 || d.Totals.Employees != 3 {
		t.Fatalf("after computing: %+v", d)
	}
	// Changes to a joiner not yet joined, or withdrawn, are not this run's inputs.
	e.Exec(`UPDATE employees SET birth_date = '1999-05-05' WHERE id IN ($1, $2)`, ravi, wasim)
	if d := apitest.JSON[runDetail](t, e.Do(http.MethodGet, base, pay, nil), 200); len(d.InputsChanged) != 0 {
		t.Fatalf("a joiner outside the run changed it: %v", d.InputsChanged)
	}
	// Payroll's people list follows the same rule.
	people := apitest.JSON[struct{ Data []struct{ Code string } }](t, e.Do(http.MethodGet, "/api/v1/payroll/employees", pay, nil), 200).Data
	listed := map[string]bool{}
	for _, p := range people {
		listed[p.Code] = true
	}
	if !listed["ATS-000303"] || listed["ATS-000301"] || listed["ATS-000302"] {
		t.Fatalf("payroll's people: %+v", listed)
	}
	// HR confirms Ravi's joining: now he is November's, and the run must be computed again.
	e.Exec(`UPDATE onboardings SET stage = 'joined', joined_at = now() WHERE employee_id = $1`, ravi)
	if e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND status = 'probation'`, ravi) != 1 {
		t.Fatal("joining sets the status")
	}
	// His record and his salary become the run's inputs.
	if d := apitest.JSON[runDetail](t, e.Do(http.MethodGet, base, pay, nil), 200); !reflect.DeepEqual(d.InputsChanged, []string{"people", "salaries"}) {
		t.Fatalf("a confirmed joiner changes the run's people and salaries: %v", d.InputsChanged)
	}
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute again")
	if n := len(apitest.JSON[struct{ Data []runLine }](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data); n != 4 {
		t.Fatalf("Ravi is paid once joined: %d lines", n)
	}
}
