//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// PAY-005, IMP-099: a monthly run in Maharashtra charges no professional tax to a person of 65 or
// over on the last day of the month, or to one with an exemption class the state lists; and a
// company may choose Gujarat or West Bengal.
func TestProfessionalTaxExemptions(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "480000.00")
	settings := func(code string) map[string]any {
		return map[string]any{"payDay": 30, "payableDaysBasis": "calendar", "pfEnabled": true, "esiEnabled": true,
			"ptCode": code, "lwfState": nil, "defaultRegime": "new"}
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, settings("MH")), 200, "Maharashtra")
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	pt := func(what string) string {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, what)
		return findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data, "ATS-000001").Pt
	}
	// ₹4,80,000 a year: ₹40,000 a month.
	e.Exec(`UPDATE employees SET birth_date = '1990-01-01' WHERE id = $1`, asha)
	if got := pt("no exemption"); got != "200.00" {
		t.Fatalf("no exemption: PT %s", got)
	}
	e.Exec(`UPDATE employees SET birth_date = '1961-11-30' WHERE id = $1`, asha)
	if got := pt("65 on 30 November"); got != "0.00" {
		t.Fatalf("65 on the last day of the month: PT %s", got)
	}
	e.Exec(`UPDATE employees SET birth_date = '1961-12-01' WHERE id = $1`, asha)
	if got := pt("65 on 1 December"); got != "200.00" {
		t.Fatalf("still 64 on 30 November: PT %s", got)
	}
	e.Exec(`INSERT INTO employee_pt_exemptions (tenant_id, employee_id, class) VALUES ($1, $2, 'armed_forces')`, apitest.TenantA, asha)
	if got := pt("armed forces"); got != "0.00" {
		t.Fatalf("armed forces: PT %s", got)
	}

	// West Bengal has rules from October 2026 only; November is within them.
	for code, want := range map[string]string{"GJ": "200.00", "WB": "140.00"} {
		apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, settings(code)), 200, code)
		e.Exec(`DELETE FROM employee_pt_exemptions WHERE employee_id = $1`, asha)
		if got := pt(code); got != want {
			t.Fatalf("%s at ₹40,000: PT %s, want %s", code, got, want)
		}
	}
}
