//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-21b (KL-101 part; S.O. 2351(E) of 8 May 2026): Asha earns ₹20,000 on 1 October, the start of the
// October–March contribution period, and ₹22,000 from November. She stays covered to 31 March, with
// contributions on her actual wages; the payroll person, above the ceiling since April, is not covered.
func TestESICoverageLastsToTheContributionPeriodsEnd(t *testing.T) {
	e, pay, _, _, _, ids := runSetup(t, "240000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-11-01", "annualCtc": "264000.00", "structureId": ids["structure"], "reason": "Increment"}), 201, "increment")
	nov := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/compute", pay, nil), 200, "November")
	lines := apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+nov.ID+"/lines", pay, nil), 200).Data
	// ¾% of ₹22,000 is ₹165.
	if l := findLine(t, lines, "ATS-000001"); l.Gross != "22000.00" || l.Esi != "165.00" {
		t.Fatalf("Asha, covered to 31 March: %+v", l)
	}
	if l := findLine(t, lines, "ATS-000077"); l.Esi != "0.00" {
		t.Fatalf("the payroll person, above the ceiling from the period's start: %+v", l)
	}
}
