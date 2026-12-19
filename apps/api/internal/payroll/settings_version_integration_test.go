//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// KL-121 (IMP-226): an off-cycle run in a closed payroll month computes with the payroll
// settings in force when that month closed (recorded on its approved monthly run), not with a
// change saved afterwards. The company's default tax regime decides the TDS on a bonus for
// someone without a declaration, so a regime change after the close must not change it.
func TestClosedMonthUsesItsSettings(t *testing.T) {
	e, pay, chk, fin, _, ids := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	post := func(path string, body map[string]any, code int, what string) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, path, pay, body), code, what)
	}

	// November closes under the new regime (runSetup's settings).
	nov := apitest.JSON[offCycleRun](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	post("/api/v1/payroll/runs/"+nov.ID+"/compute", nil, 200, "compute November")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/approve", chk, nil), 200, "approve November")
	if e.Count(`SELECT count(*) FROM payroll_runs r WHERE r.id = $1
	      AND r.payroll_settings_version = (SELECT max(v.version) FROM policy_setting_versions v WHERE v.tenant_id = r.tenant_id AND v.area = 'payroll')`, nov.ID) != 1 {
		t.Fatal("the approved run did not record the payroll settings version in force")
	}

	bonusRun := func(label string) string {
		t.Helper()
		r := apitest.JSON[offCycleRun](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay,
			map[string]any{"period": "2026-11", "payDate": "2026-11-20", "kind": "off_cycle", "label": label}), 201)
		post("/api/v1/payroll/runs/"+r.ID+"/variable", map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "1000000.00", "note": label}, 201, "bonus")
		return r.ID
	}
	tds := func(run string) string {
		t.Helper()
		post("/api/v1/payroll/runs/"+run+"/compute", nil, 200, "compute the bonus")
		lines := apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+run+"/lines", fin, nil), 200).Data
		return apitest.JSON[runLine](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+run+"/lines/"+findLine(t, lines, "ATS-000001").ID, fin, nil), 200).Tds
	}
	first := bonusRun("Diwali bonus")
	before := tds(first)

	// The default regime changes after November closed.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, map[string]any{"payDay": 30, "payableDaysBasis": "calendar",
		"pfEnabled": true, "esiEnabled": true, "ptCode": "KA", "lwfState": nil, "defaultRegime": "old"}), 200, "change the default regime")

	if got := tds(first); got != before {
		t.Fatalf("recomputing November's bonus after the change: TDS %s, was %s under November's settings", got, before)
	}
	if got := tds(bonusRun("Correction")); got != before {
		t.Fatalf("a new November bonus after the change: TDS %s, want %s under November's settings", got, before)
	}
}
