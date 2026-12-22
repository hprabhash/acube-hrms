//go:build integration

package attendance_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type overtimePay struct {
	Employee       struct{ ID string }
	Minutes        int
	Eligible       bool
	PayableMinutes int
	Approval       *struct {
		Minutes    int
		ApprovedBy string
	}
}

// Z-32g2 (owner decision D-22b (5)): overtime is paid only for employees HR marks eligible, with
// their written consent on or before the start, and only as their direct manager approves the
// month's overtime, at most what was counted in the weeks they were eligible on the Monday. The
// approval can change or be withdrawn until the month's payroll is approved. Nobody marks or
// approves themselves. Synthetic data only.
func TestOvertimeEligibilityAndApproval(t *testing.T) {
	e, hv, m, a := setup(t)
	e.Exec(`UPDATE branches SET state = NULL, default_shift_id = (SELECT id FROM shifts WHERE tenant_id = $1 AND name = 'General') WHERE id = $2`, apitest.TenantA, headOffice)
	hr := e.User(apitest.TenantA, "hr2@tenant-a.example", "HR manager")
	e.Grant(hr, "attendance.manage", "attendance.view")
	h := e.SignIn("hr2@tenant-a.example")
	// 2 Nov week: 180 counted; 9 Nov week: 30 counted.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-02 03:30Z'), ($1, $2, 'out', '2026-11-02 13:30Z'),
		($1, $2, 'in', '2026-11-03 03:30Z'), ($1, $2, 'out', '2026-11-03 12:30Z'),
		($1, $2, 'in', '2026-11-09 03:30Z'), ($1, $2, 'out', '2026-11-09 11:50Z')`, apitest.TenantA, asha)
	team := func() overtimePay {
		t.Helper()
		l := apitest.JSON[struct{ Data []overtimePay }](t, e.Do(http.MethodGet, "/api/v1/attendance/team/overtime?month=2026-11", m, nil), 200)
		if len(l.Data) != 1 || l.Data[0].Employee.ID != asha {
			t.Fatalf("the manager's team: %+v", l.Data)
		}
		return l.Data[0]
	}
	if r := team(); r.Minutes != 210 || r.Eligible || r.PayableMinutes != 0 || r.Approval != nil {
		t.Fatalf("counted, not eligible: %+v", r)
	}
	approve := func(s apitest.Session, n int) *httptest.ResponseRecorder {
		return e.Do(http.MethodPut, "/api/v1/attendance/team/overtime/"+asha+"?month=2026-11", s, map[string]any{"minutes": n})
	}
	problem(t, approve(m, 60), 409, "not_eligible")

	// HR marks Asha eligible from Wednesday 4 November: only the 9 November week is payable.
	path := "/api/v1/employees/" + asha + "/overtime-eligibility"
	problem(t, e.Do(http.MethodPost, path, h, map[string]any{"action": "mark", "date": "2026-11-04"}), 422, "required")
	problem(t, e.Do(http.MethodPost, path, h, map[string]any{"action": "mark", "date": "2026-11-04", "consentOn": "2026-11-05"}), 422, "after_start")
	apitest.Status(t, e.Do(http.MethodPost, path, hv, map[string]any{"action": "mark", "date": "2026-11-04", "consentOn": "2026-11-01"}), 403, "attendance.view cannot mark")
	apitest.Status(t, e.Do(http.MethodPost, path, h, map[string]any{"action": "mark", "date": "2026-11-04", "consentOn": "2026-11-01"}), 200, "marked")
	problem(t, e.Do(http.MethodPost, path, h, map[string]any{"action": "mark", "date": "2026-11-05", "consentOn": "2026-11-01"}), 409, "already_eligible")
	if el := apitest.JSON[struct {
		InForce bool
		History []struct{ EligibleFrom, ConsentOn string }
	}](t, e.Do(http.MethodGet, path, hv, nil), 200); !el.InForce || len(el.History) != 1 || el.History[0].ConsentOn != "2026-11-01" {
		t.Fatalf("eligibility: %+v", el)
	}
	if r := team(); !r.Eligible || r.PayableMinutes != 30 {
		t.Fatalf("payable from the week starting while eligible: %+v", r)
	}
	problem(t, approve(m, 60), 422, "over_payable")
	apitest.Status(t, approve(a, 30), 403, "nobody approves their own")
	apitest.Status(t, approve(h, 30), 404, "HR is not the manager")
	if r := apitest.JSON[overtimePay](t, approve(m, 30), 200); r.Approval == nil || r.Approval.Minutes != 30 || r.Approval.ApprovedBy != "Manager Person" {
		t.Fatalf("approved: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance.overtime_approved' AND details->>'minutes' = '30'`); n != 1 {
		t.Fatalf("audited: %d", n)
	}
	// HR sees the approval in the report.
	l := apitest.JSON[struct{ Data []overtimePay }](t, e.Do(http.MethodGet, "/api/v1/attendance/overtime?month=2026-11", hv, nil), 200)
	if len(l.Data) != 1 || l.Data[0].Approval == nil || l.Data[0].PayableMinutes != 30 {
		t.Fatalf("HR report: %+v", l.Data)
	}
	// Withdrawn, then approved again.
	if r := apitest.JSON[overtimePay](t, approve(m, 0), 200); r.Approval != nil {
		t.Fatalf("withdrawn: %+v", r)
	}
	apitest.Status(t, approve(m, 30), 200, "approved again")

	// HR ends it when consent is withdrawn; the past weeks stay payable.
	problem(t, e.Do(http.MethodPost, path, h, map[string]any{"action": "end", "date": "2026-11-20"}), 422, "required")
	apitest.Status(t, e.Do(http.MethodPost, path, h, map[string]any{"action": "end", "date": "2026-11-20", "reason": "Consent withdrawn"}), 200, "ended")
	problem(t, e.Do(http.MethodPost, path, h, map[string]any{"action": "end", "date": "2026-11-21", "reason": "Again"}), 409, "not_eligible")
	if r := team(); r.PayableMinutes != 30 {
		t.Fatalf("past weeks stay payable: %+v", r)
	}

	// November's payroll is approved: the approval is final.
	e.Exec(`INSERT INTO payroll_runs (tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by)
		VALUES ($1, '2026-11-01', '2026-11-30', 'approved', now(), (SELECT id FROM users WHERE tenant_id = $1 ORDER BY id LIMIT 1), now(),
		(SELECT id FROM users WHERE tenant_id = $1 ORDER BY id OFFSET 1 LIMIT 1))`, apitest.TenantA)
	problem(t, approve(m, 0), 409, "period_closed")

	// HR never marks themselves.
	hrEmp := "00000000-0000-7000-8000-000000000e02"
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date) VALUES ($1, $2, $3, 'ATS-000091', 'HR', 'Manager', '2026-01-01')`, hrEmp, apitest.TenantA, hr)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES ($1, $2, '2026-01-01', $3, $4, $5)`, apitest.TenantA, hrEmp, headOffice, department, designation)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+hrEmp+"/overtime-eligibility", h, map[string]any{"action": "mark", "date": "2026-12-01", "consentOn": "2026-12-01"}), 403, "not oneself")
}
