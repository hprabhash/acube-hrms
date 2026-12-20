//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// HR-011 and PAY-005 (Z-23f; owner decisions D-16 (1), (3)): a leaver's unpaid leave approved after
// October was paid, and a revision recorded since that lowers October's pay, are settled in the full
// and final settlement as lines of their own, below zero, within half the final month's net pay.
func TestSettlementSettlesLateLeaveAndADecrease(t *testing.T) {
	e, pay, chk, fin, _, _ := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")
	hrUser := e.User(apitest.TenantA, "z23f-hr@tenant-a.example", "Hema HR")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES ($1, $2, 'ATS-000088', 'Leela', 'Menon', '2025-01-06', 'active')`,
		leela, apitest.TenantA)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Leela Menon', '\x00', '9876', 'HDFC0001234', true), ($1, $3, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, leela, asha)
	structure := runStructure(t, e, pay)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+leela+"/salaries", hr,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "600000.00", "structureId": structure, "reason": "Annual revision"}), 201, "Leela's salary")

	oct := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-10", "payDate": "2026-10-30"}), 201)
	base := "/api/v1/payroll/runs/" + oct.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute October")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approve October")
	lines := apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", fin, nil), 200).Data
	octLine := apitest.JSON[runLine](t, e.Do(http.MethodGet, base+"/lines/"+findLine(t, lines, "ATS-000088").ID, fin, nil), 200)
	octItems := salaryItems(t, octLine)

	// After October was paid: two days of unpaid leave in October, and a revision from 1 October
	// that lowers Leela's pay.
	const lwp = "00000000-0000-7000-8000-00000000c2f1"
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ($1, $2, 'LWP', 'Leave without pay', false, NULL)`, lwp, apitest.TenantA)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, end_half, days, status)
		VALUES ($1, $2, $3, '2026-10-15', '2026-10-16', 'full', 2, 'approved')`, apitest.TenantA, leela, lwp)
	cut := apitest.JSON[salary](t, e.Do(http.MethodPost, "/api/v1/employees/"+leela+"/salaries", hr,
		map[string]any{"effectiveFrom": "2026-10-01", "annualCtc": "540000.00", "structureId": structure, "reason": "Correction"}), 201)
	var due int64
	for _, l := range cut.Lines {
		due += money(t, l.Monthly)
	}
	excess := total(octItems) - due

	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Relocation', '2026-09-21', '2026-11-20', 60, '2026-11-20', '2026-11-20', 0, 0, false, 'confirmed', $4, $4, now(), $4)`,
		leelaExit, apitest.TenantA, leela, hrUser)
	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": leelaExit, "payDate": "2026-12-16", "earnedLeaveDays": "1"}), 201)

	leave, rec := lineOf(st.Lines, "LOP_ADJ"), lineOf(st.Lines, "SAL_REC")
	if leave == nil || rec == nil {
		t.Fatalf("settlement lines %+v, want the late leave and the recovery", st.Lines)
	}
	if signedMoney(t, leave.Value) != -days(octItems, 2) || leave.Kind != "earning" || !leave.Wage {
		t.Errorf("late leave %+v, want -%d, a wage earning", leave, days(octItems, 2))
	}
	if signedMoney(t, rec.Value) != -excess || rec.Kind != "earning" {
		t.Errorf("recovery %+v, want -%d", rec, excess)
	}
	if lineOf(st.Lines, "RECEIVABLE_ADJUST") != nil {
		t.Errorf("nothing is left to receive: %+v", st.Lines)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/approve", chk, nil), 200, "approve the settlement")
}
