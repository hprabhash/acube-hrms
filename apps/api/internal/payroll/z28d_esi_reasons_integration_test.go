//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-28d (KL-155; PAYROLL_STATUTORY_SOURCES section 12, S): payroll chooses ESIC's reason code for a
// zero row of someone who did not leave (Asha: an ESI number, wages above the ceiling), sent with the
// export; a leaver whose termination the settlement records as a retrenchment gets code 10 (Esha).
// Fictional data.
func TestTheESIFileTakesTheReasonsForZeroDays(t *testing.T) {
	e, pay, chk, _, _, ids := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000079', 'Esha', 'Iyer', '2026-01-05', 'active')`, esiPerson, apitest.TenantA)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+esiPerson+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "216000.00", "structureId": ids["structure"], "reason": "Joining"}), 201, "Esha's salary")
	e.Grant(e.User(apitest.TenantA, "bank@tenant-a.example", "Bank details person"), "employees.bank.manage")
	bank := e.SignIn("bank@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+esiPerson+"/statutory-numbers", bank,
		map[string]any{"uan": "100100100103", "esiIpNumber": "3100000003"}), 200, "Esha's numbers")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+asha+"/statutory-numbers", bank,
		map[string]any{"uan": "100100100101", "esiIpNumber": "3100000001"}), 200, "Asha's numbers")
	for _, x := range []string{asha, esiPerson} {
		e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
			VALUES ($1, $2, 'Holder', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, x)
	}
	hr := e.User(apitest.TenantA, "z28d-hr@tenant-a.example", "Hema HR")
	exitCase := "00000000-0000-7000-8000-0000000d28d1"
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'termination', 'Position closed', '2026-09-20', '2026-10-20', 30, '2026-10-20',
		 '2026-10-20', 0, 0, false, 'confirmed', $4, $4, now(), $4)`, exitCase, apitest.TenantA, esiPerson, hr)
	e.Exec(`UPDATE employees SET status = 'on_notice', exit_date = '2026-10-20' WHERE id = $1`, esiPerson)

	approved := func(period, payDate string) string {
		t.Helper()
		r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": period, "payDate": payDate}), 201)
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/compute", pay, nil), 200, period+" computed")
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/approve", chk, nil), 200, period+" approved")
		return r.ID
	}
	approved("2026-10", "2026-10-31")
	e.Exec(`UPDATE employees SET status = 'exited' WHERE id = $1`, esiPerson)
	// Payroll records the termination as a retrenchment in the settlement (Z-27c).
	settlementRun := "00000000-0000-7000-8000-0000000d28d2"
	e.Exec(`INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label, exit_case_id) VALUES ($1, $2, '2026-10-01', '2026-10-22', 'settlement', 'Esha settlement', $3)`,
		settlementRun, apitest.TenantA, exitCase)
	e.Exec(`INSERT INTO settlements (tenant_id, run_id, exit_case_id, last_working_day, fixed_gross, gross, deductions, net, receivable, shortfall_days, shortfall_value,
		notice_pay_days, earned_leave_days, cap_base, cap, settlement_due, gratuity_due, letters_due, gratuity_review, retrenchment)
		VALUES ($1, $2, $3, '2026-10-20', 18000, 18000, 0, 18000, 0, 0, 0, 0, 0, 0, 0, '2026-10-22', '2026-11-19', '2026-10-30', false, true)`,
		apitest.TenantA, settlementRun, exitCase)
	nov := approved("2026-11", "2026-11-30")

	upload := func(body any) *statutoryFile {
		t.Helper()
		f := exportedFile(t, e, pay, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov+"/esi-upload", pay, body))
		return &f
	}
	f := upload(nil)
	if s := string(f.Content); !strings.Contains(s, "3100000003,Esha Iyer,0,0.00,10,20/10/2026\r\n") || !strings.Contains(s, "3100000001,Asha A,30,100000.00,,\r\n") {
		t.Fatalf("Esha retrenched (10), Asha blank:\n%s", s)
	}
	if len(f.Warnings) != 1 || f.Warnings[0].Code != "esi_reason_needed" || f.Warnings[0].EmployeeCode != "ATS-000001" {
		t.Fatalf("Asha needs a reason: %+v", f.Warnings)
	}
	reason := func(code, emp string) map[string]any {
		return map[string]any{"zeroDayReasons": []map[string]string{{"employeeCode": emp, "code": code}}}
	}
	f = upload(reason("11", "ATS-000001"))
	if s := string(f.Content); !strings.Contains(s, "3100000001,Asha A,30,100000.00,11,\r\n") || len(f.Warnings) != 0 {
		t.Fatalf("Asha's chosen code, no warning: %+v\n%s", f.Warnings, s)
	}
	reg := string(exportedFile(t, e, pay, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov+"/esi-register", pay, reason("11", "ATS-000001"))).Content)
	if !strings.Contains(reg, ",11,\r\n") {
		t.Fatalf("the register takes it too:\n%s", reg)
	}
	pay = e.SignIn("pay@tenant-a.example") // a fresh export allowance
	path := "/api/v1/payroll/runs/" + nov + "/esi-upload"
	apitest.Status(t, e.Do(http.MethodPost, path, pay, reason("2", "ATS-000001")), 422, "an exit's code is not chosen")
	problem(t, e.Do(http.MethodPost, path, pay, reason("1", "ATS-000079")), 422, "not_zero_row")
	problem(t, e.Do(http.MethodPost, path, pay, reason("1", "ATS-000077")), 422, "not_zero_row")
	problem(t, e.Do(http.MethodPost, path, pay, map[string]any{"zeroDayReasons": []map[string]string{
		{"employeeCode": "ATS-000001", "code": "1"}, {"employeeCode": "ATS-000001", "code": "11"}}}), 422, "duplicate")
}
