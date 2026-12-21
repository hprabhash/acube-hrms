//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-26f (owner decision D-18 (4)): a leaver's claims waiting for a decision are counted on the
// settlement, and its approval waits until payroll decides them; verified claims are paid in it.
func TestASettlementWaitsForTheLeaversOpenClaims(t *testing.T) {
	e, pay, chk, _, _, _ := runSetup(t, "1200000.00")
	hrUser := e.User(apitest.TenantA, "oc-hr@tenant-a.example", "Hema HR")
	e.Grant(hrUser, "exits.manage")
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Higher studies', '2026-10-01', '2026-11-20', 60, '2026-11-30', '2026-11-20', 10, 0, true, 'clearing', $4, $4, now(), $4)`,
		ashaExit, apitest.TenantA, asha, hrUser)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO claim_types (id, tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment)
		VALUES ('00000000-0000-7000-8000-0000000026c0', $1, 'TRAVEL', 'Travel', 'business', NULL, 'none', false, false, 'exempt')`, apitest.TenantA)
	e.Exec(`INSERT INTO reimbursement_claims (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, status, submitted_by)
		VALUES ('00000000-0000-7000-8000-0000000026c1', $1, $2, '00000000-0000-7000-8000-0000000026c0', '2026-11-10', 400, 'Client visit', true, 'approved', $3)`,
		apitest.TenantA, asha, ashaUserID)

	st := apitest.JSON[struct {
		RunId      string
		OpenClaims *int
	}](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": ashaExit, "payDate": "2026-12-16", "earnedLeaveDays": "10"}), 201)
	if st.OpenClaims == nil || *st.OpenClaims != 1 {
		t.Fatalf("one claim waits for payroll: %+v", st)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/approve", chk, nil), 409, "claims_open")

	// Payroll verifies it; computed again, the settlement pays it and is approved.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/00000000-0000-7000-8000-0000000026c1/verify", pay, nil), 200, "payroll verifies the claim")
	again := apitest.JSON[struct {
		OpenClaims *int
		Lines      []struct{ Code, Value string }
	}](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/compute", pay, map[string]any{}), 200)
	paid := false
	for _, l := range again.Lines {
		paid = paid || (l.Code == "CLAIMS" && l.Value == "400.00")
	}
	if again.OpenClaims == nil || *again.OpenClaims != 0 || !paid {
		t.Fatalf("decided and paid: %+v", again)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/approve", chk, nil), 200, "then it is approved")
}
