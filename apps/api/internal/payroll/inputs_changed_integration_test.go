//go:build integration

package payroll_test

import (
	"net/http"
	"reflect"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// PAY-005, IMP-101: a computed run says which inputs changed since it was computed, approval is
// refused until it is computed again, and a run computed before fingerprints were kept says
// nothing.
func TestInputsChangedSinceCompute(t *testing.T) {
	e, pay, chk, fin, _, ids := runSetup(t, "480000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '9876', 'HDFC0001234', true)`, apitest.TenantA, asha)
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	changed := func(who apitest.Session, want ...string) {
		t.Helper()
		d := apitest.JSON[runDetail](t, e.Do(http.MethodGet, base, who, nil), 200)
		if want == nil {
			want = []string{}
		}
		if !reflect.DeepEqual(d.InputsChanged, want) {
			t.Fatalf("inputs changed: %v, want %v (status %s)", d.InputsChanged, want, d.Status)
		}
	}

	d := apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200)
	if d.Status != "computed" || len(d.InputsChanged) != 0 || len(d.Problems) != 0 {
		t.Fatalf("computed: %+v", d)
	}
	changed(fin) // a viewer reads it too

	// The settings and a bank account change after computing.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, map[string]any{"payDay": 30, "payableDaysBasis": "calendar",
		"pfEnabled": true, "esiEnabled": true, "ptCode": "MH", "lwfState": nil, "defaultRegime": "new"}), 200, "settings")
	changed(fin, "settings")
	e.Exec(`DELETE FROM employee_bank_accounts WHERE employee_id = $1`, payEmployee)
	changed(pay, "bank", "settings")
	problem(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 409, "inputs_changed")

	// Undoing a change undoes its warning; computing again clears the rest.
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Pavithra Payroll', '\x00', '4321', 'HDFC0001234', true)`, apitest.TenantA, payEmployee)
	changed(pay, "settings")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-11-16", "annualCtc": "540000.00", "structureId": ids["structure"], "reason": "Promotion"}), 201, "a mid-month revision")
	changed(chk, "salaries", "settings") // an approver, who cannot read salaries, is told too
	d = apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200)
	if len(d.InputsChanged) != 0 {
		t.Fatalf("computed again: %v", d.InputsChanged)
	}
	if e.Count(`SELECT count(*) FROM payroll_runs WHERE id = $1 AND input_marks ? 'settings' AND input_marks ? 'earlier_pay'`, run.ID) != 1 {
		t.Fatal("fingerprints not kept")
	}
	// A component no one's salary uses is not an input of this run.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/components", pay,
		map[string]any{"code": "SHIFT", "name": "Shift allowance", "kind": "earning", "wageClass": "excluded", "taxable": true}), 201, "unused component")
	changed(pay)
	d = apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200)
	if d.Status != "approved" {
		t.Fatalf("approved: %+v", d)
	}

	// Once approved, nothing is compared: the month is locked.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, map[string]any{"payDay": 30, "payableDaysBasis": "calendar",
		"pfEnabled": true, "esiEnabled": true, "ptCode": "KA", "lwfState": nil, "defaultRegime": "new"}), 200, "settings again")
	changed(fin)

	// A run computed before fingerprints were kept has none to compare.
	dec := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-12", "payDate": "2026-12-31"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+dec.ID+"/compute", pay, nil), 200, "December")
	e.Exec(`UPDATE payroll_runs SET input_marks = NULL WHERE id = $1`, dec.ID)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, map[string]any{"payDay": 30, "payableDaysBasis": "calendar",
		"pfEnabled": true, "esiEnabled": true, "ptCode": "MH", "lwfState": nil, "defaultRegime": "new"}), 200, "settings for December")
	if got := apitest.JSON[runDetail](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+dec.ID, pay, nil), 200); len(got.InputsChanged) != 0 {
		t.Fatalf("legacy run: %v", got.InputsChanged)
	}
}
