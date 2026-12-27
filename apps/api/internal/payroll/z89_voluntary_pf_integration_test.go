//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-D-021 (owner decision D-78 (4)): voluntary PF. The employee asks for a percentage of basic plus DA
// once PF is deducted from their salary; one request at a time; payroll's salary managers approve or
// reject it, never their own; an approval starts with the company's month and the regular run deducts
// it; one approval a tax year; the employee is told. Fictional data.
func TestVoluntaryPF(t *testing.T) {
	e, pay, chk, fin, a, _ := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")
	type election struct {
		ID, Status     string
		Percent        int
		StartPeriod    *string
		DecisionReason *string
	}
	type mine struct {
		Percent         int
		Since           *string
		TaxYear         int
		ChangedThisYear bool
		Pending         *election
		WagesMonthly    *string
		PfMember        bool
		PfOption        string
		History         []election
	}
	type payrollRow struct {
		Employee struct{ ID, Code, Name string }
		Election election
		Current  int
	}
	ask := func(s apitest.Session, pct int) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/vpf", s, map[string]any{"percent": pct})
	}

	m := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/vpf", a, nil), 200)
	if m.Percent != 0 || m.PfMember || m.WagesMonthly == nil || m.PfOption != "none" || len(m.History) != 0 {
		t.Fatalf("before any payslip: %+v", m)
	}
	problem(t, ask(a, 10), 409, "not_pf_member")

	// November paid, with PF.
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Holder', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/compute", pay, nil), 200, "computed")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/approve", chk, nil), 200, "approved")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/disburse", pay, nil), 200, "paid")
	if m = apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/vpf", a, nil), 200); !m.PfMember {
		t.Fatalf("PF deducted: %+v", m)
	}

	problem(t, ask(a, 0), 422, "validation_failed") // already off
	req := apitest.JSON[election](t, ask(a, 10), 201)
	if req.Status != "pending" || req.Percent != 10 || req.StartPeriod != nil {
		t.Fatalf("requested: %+v", req)
	}
	problem(t, ask(a, 12), 409, "vpf_pending")
	if m = apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/vpf", a, nil), 200); m.Pending == nil || m.Pending.ID != req.ID || len(m.History) != 1 {
		t.Fatalf("pending: %+v", m)
	}

	// Payroll's own request is decided by someone else.
	own := apitest.JSON[election](t, ask(pay, 5), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/vpf/"+own.ID+"/approve", pay, nil), 403, "never one's own")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/vpf/"+own.ID+"/cancel", a, nil), 404, "someone else's")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/vpf/"+own.ID+"/cancel", pay, nil), 200, "cancelled by its owner")
	problem(t, e.Do(http.MethodPost, "/api/v1/me/vpf/"+own.ID+"/cancel", pay, nil), 409, "not_pending")

	list := apitest.JSON[list[payrollRow]](t, e.Do(http.MethodGet, "/api/v1/payroll/vpf", hr, nil), 200)
	if len(list.Data) != 1 || list.Data[0].Election.ID != req.ID || list.Data[0].Current != 0 || list.Data[0].Employee.ID != asha {
		t.Fatalf("payroll's list: %+v", list)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/vpf", a, nil), 403, "not the employee")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/vpf/"+req.ID+"/approve", fin, nil), 403, "run readers do not decide")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/vpf/"+req.ID+"/reject", hr, map[string]any{"reason": "no"}), 422, "validation_failed")

	// Approved from this month; the employee is told.
	got := apitest.JSON[payrollRow](t, e.Do(http.MethodPost, "/api/v1/payroll/vpf/"+req.ID+"/approve", hr, nil), 200)
	if got.Election.Status != "approved" || got.Election.StartPeriod == nil || got.Current != 10 {
		t.Fatalf("approved: %+v", got)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/vpf/"+req.ID+"/reject", hr, map[string]any{"reason": "Too late now"}), 409, "not_pending")
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'vpf.approved' AND recipient_user_id = (SELECT user_id FROM employees WHERE id = $1)`, asha); n != 1 {
		t.Fatalf("told once, got %d", n)
	}
	m = apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/vpf", a, nil), 200)
	if m.Percent != 10 || m.Since == nil || *m.Since != *got.Election.StartPeriod || !m.ChangedThisYear {
		t.Fatalf("in force: %+v", m)
	}
	problem(t, ask(a, 12), 409, "changed_this_year")

	// The month's run deducts 10% of the basic plus DA, after EPF; the employee share for the ECR adds it.
	dec := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": *m.Since, "payDate": *m.Since + "-28"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+dec.ID+"/compute", pay, nil), 200, "computed")
	if n := e.Count(`SELECT count(*) FROM payroll_run_lines l JOIN payroll_run_line_items i ON i.tenant_id = l.tenant_id AND i.line_id = l.id
		WHERE l.run_id = $1 AND l.employee_id = $2 AND i.code = 'VPF' AND i.amount = l.pf_voluntary AND l.pf_voluntary > 0
		  AND l.pf_voluntary = round((SELECT sum(s.monthly_amount) FROM employee_salary_lines s JOIN salary_components c ON c.id = s.component_id
		                              WHERE s.salary_id = l.salary_id AND c.wage_class = 'wages') * 0.10)`, dec.ID, asha); n != 1 {
		t.Fatalf("Asha's VPF line, got %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM payroll_run_lines WHERE run_id = $1 AND employee_id <> $2 AND pf_voluntary > 0`, dec.ID, asha); n != 0 {
		t.Fatalf("nobody else's, got %d", n)
	}
	for _, action := range []string{"vpf.requested", "vpf.approved", "vpf.cancelled"} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1 AND tenant_id = $2`, action, apitest.TenantA); n < 1 {
			t.Fatalf("%s audited, got %d", action, n)
		}
	}
}
