//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-28c1 (KL-154): one ECR for a wage month across its approved runs, one line per member; a run not
// approved is named and left out; a month with none approved is refused. Fictional data.
func TestOneECRForAWageMonthAcrossItsRuns(t *testing.T) {
	e, pay, chk, _, _, ids := runSetup(t, "1200000.00")
	e.Exec(`UPDATE organization_legal_details SET epf_establishment_code = 'KNBNG0012345000' WHERE tenant_id = $1`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	e.Grant(e.User(apitest.TenantA, "uan@tenant-a.example", "Numbers person"), "employees.bank.manage")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+asha+"/statutory-numbers", e.SignIn("uan@tenant-a.example"),
		map[string]any{"uan": "100100100101", "esiIpNumber": nil}), 200, "Asha's UAN")
	month := func() *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/payroll/ecr-months/2026-11", pay, nil)
	}
	problem(t, month(), 409, "not_approved")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/ecr-months/2026-13", pay, nil), 422, "format")

	run := func(body map[string]any, variable bool) string {
		t.Helper()
		r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, body), 201)
		base := "/api/v1/payroll/runs/" + r.ID
		if variable {
			apitest.Status(t, e.Do(http.MethodPost, base+"/variable", pay, map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "50000.00", "note": "Bonus"}), 201, "bonus")
		}
		apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "computed")
		return r.ID
	}
	nov := run(map[string]any{"period": "2026-11", "payDate": "2026-11-30"}, false)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov+"/approve", chk, nil), 200, "November approved")
	bonus := run(map[string]any{"period": "2026-11", "payDate": "2026-11-28", "kind": "off_cycle", "label": "Bonus"}, true)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+bonus+"/approve", chk, nil), 200, "bonus approved")
	run(map[string]any{"period": "2026-11", "payDate": "2026-11-29", "kind": "off_cycle", "label": "Correction"}, true) // computed, not approved

	single := exportedFile(t, e, pay, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov+"/ecr", pay, nil))
	all := exportedFile(t, e, pay, month())
	line := func(f statutoryFile) []string {
		for _, l := range strings.Split(string(f.Content), "\n") {
			if strings.HasPrefix(l, "100100100101#~#") {
				return strings.Split(l, "#~#")
			}
		}
		t.Fatalf("no line for Asha in %q", f.Content)
		return nil
	}
	one, both := line(single), line(all)
	if strings.Count(string(all.Content), "100100100101#~#") != 1 {
		t.Fatalf("Asha once: %q", all.Content)
	}
	if one[2] == both[2] || both[3] != one[3] || both[9] != one[9] {
		t.Fatalf("gross summed with the bonus; PF wages and NCP days as the month's: one %q, both %q", one, both)
	}
	if !strings.Contains(all.FileName, "2026-11") || !strings.Contains(all.FileName, "ALL-RUNS") {
		t.Fatalf("the file name: %s", all.FileName)
	}
	named := false
	for _, w := range all.Warnings {
		named = named || (w.Code == "run_not_approved" && strings.Contains(w.Message, "off-cycle (Correction)"))
	}
	if !named {
		t.Fatalf("the unapproved run is named: %+v", all.Warnings)
	}
}
