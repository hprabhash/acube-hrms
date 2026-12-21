//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-27d (owner decision D-14 (5); ESIC's monthly contribution template, PAYROLL_STATUTORY_SOURCES
// section 12): Esha retires on 20 October and is paid for it, so October's ESI file has her ordinary
// row, without the date, and November's file her exit row: no days, no wages, code 3 (retired) and
// her last working day. Fictional data.
func TestTheESIFileReportsAnExitInTheNextMonth(t *testing.T) {
	e, pay, chk, _, _, ids := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000079', 'Esha', 'Iyer', '2026-01-05', 'active')`, esiPerson, apitest.TenantA)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+esiPerson+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "216000.00", "structureId": ids["structure"], "reason": "Joining"}), 201, "Esha's salary")
	e.Grant(e.User(apitest.TenantA, "bank@tenant-a.example", "Bank details person"), "employees.bank.manage")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+esiPerson+"/statutory-numbers", e.SignIn("bank@tenant-a.example"),
		map[string]any{"uan": "100100100103", "esiIpNumber": "3100000003"}), 200, "Esha's numbers")
	for _, x := range []string{asha, esiPerson} {
		e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
			VALUES ($1, $2, 'Holder', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, x)
	}
	hr := e.User(apitest.TenantA, "z27d-hr@tenant-a.example", "Hema HR")
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		('00000000-0000-7000-8000-0000000d27d1', $1, $2, 'retirement', 'Retired', '2026-09-20', '2026-10-20', 30, '2026-10-20',
		 '2026-10-20', 0, 0, false, 'confirmed', $3, $3, now(), $3)`, apitest.TenantA, esiPerson, hr)
	e.Exec(`UPDATE employees SET status = 'on_notice', exit_date = '2026-10-20' WHERE id = $1`, esiPerson)

	approved := func(period, payDate string) string {
		t.Helper()
		r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": period, "payDate": payDate}), 201)
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/compute", pay, nil), 200, period+" computed")
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/approve", chk, nil), 200, period+" approved")
		return r.ID
	}
	oct := approved("2026-10", "2026-10-31")
	upload := func(run string) string {
		t.Helper()
		return string(exportedFile(t, e, pay, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run+"/esi-upload", pay, nil)).Content)
	}
	if s := upload(oct); !strings.Contains(s, "3100000003,Esha Iyer,20,") || !strings.Contains(s, ",0,\r\n") || strings.Contains(s, "20/10/2026") {
		t.Fatalf("October: Esha's ordinary row, without the date:\n%s", s)
	}
	e.Exec(`UPDATE employees SET status = 'exited' WHERE id = $1`, esiPerson)
	nov := approved("2026-11", "2026-11-30")
	if s := upload(nov); !strings.Contains(s, "3100000003,Esha Iyer,0,0.00,3,20/10/2026\r\n") {
		t.Fatalf("November: Esha's exit row:\n%s", s)
	}
	reg := string(exportedFile(t, e, pay, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov+"/esi-register", pay, nil)).Content)
	if !strings.Contains(reg, "3100000003,Esha Iyer,ATS-000079,0,0.00,0.00,0.00,3,20/10/2026\r\n") {
		t.Fatalf("November's register: Esha's exit row:\n%s", reg)
	}
	// Not in the PF return: the ECR has no exit column (ECR 2.0); her UAN is not in November's.
	if ecr := apitest.JSON[statutoryFile](t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov+"/ecr", pay, nil), 200); ecr.Rows != 0 {
		t.Fatalf("November's ECR has rows (only Esha has a UAN, and she left in October): %+v", ecr)
	}
}
