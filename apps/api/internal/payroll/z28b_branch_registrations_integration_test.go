//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-28b (owner decision D-28 (4)): a branch's own PT registration is on its employees' payslips and
// on its PT register; the company's on everyone else's; a payslip keeps the registration its run's
// approval recorded. Asha works at branch HQ (a2) from January; the payroll person has no position.
// Fictional data.
func TestBranchRegistrationsOnPayslipsAndThePTRegister(t *testing.T) {
	e, pay, chk, _, a, _ := runSetup(t, "1200000.00")
	const hq, otherTenant = "00000000-0000-7000-8000-0000000000a2", "00000000-0000-7000-8000-0000000000b2"
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2026-01-05', $3, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, asha, hq)
	e.Exec(`UPDATE organization_legal_details SET pt_registration = 'PTEC/CO/000001',
		branch_registrations = jsonb_build_object($2::text, jsonb_build_object('pt_registration', 'PTEC/HQ/000002', 'lwf_registration', NULL, 'shops_act_registration', NULL))
		WHERE tenant_id = $1`, apitest.TenantA, hq)

	r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + r.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "computed")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approved")
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "paid")
	// A later change is not on the issued payslip.
	e.Exec(`UPDATE organization_legal_details SET branch_registrations = '{}' WHERE tenant_id = $1`, apitest.TenantA)

	var slip slipIssuer
	for _, s := range apitest.JSON[list[payslip]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", a, nil), 200).Data {
		if s.Period == "2026-11" {
			slip = apitest.JSON[slipIssuer](t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+s.LineID, a, nil), 200)
		}
	}
	if slip.Issuer.PtRegistration == nil || *slip.Issuer.PtRegistration != "PTEC/HQ/000002" {
		t.Fatalf("Asha's payslip has her branch's PT registration: %v", show(slip.Issuer.PtRegistration))
	}

	export := func(q string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, base+"/pt-register"+q, pay, nil)
	}
	all := exportedFile(t, e, pay, export(""))
	if c := string(all.Content); !strings.Contains(c, "PTEC/CO/000001") || !strings.Contains(c, "ATS-000077") {
		t.Fatalf("the company's register: %s", c)
	}
	branch := exportedFile(t, e, pay, export("?branchId="+hq))
	if c := string(branch.Content); !strings.Contains(c, "PTEC/HQ/000002") || strings.Contains(c, "ATS-000077") || !strings.Contains(c, "ATS-000001") || !strings.Contains(branch.FileName, "PT_register_HQ_") {
		t.Fatalf("the branch's register (%s): %s", branch.FileName, c)
	}
	problem(t, export("?branchId="+otherTenant), 422, "unknown_branch")
}

func show(p *string) string {
	if p == nil {
		return "<nil>"
	}
	return *p
}
