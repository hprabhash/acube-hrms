//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// PAY-005, IMP-097: a monthly run in a state with a women's professional-tax table
// (Maharashtra: nil up to ₹25,000 a month) charges a woman by it; with no gender recorded, the
// general table applies.
func TestProfessionalTaxForWomen(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "240000.00")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, map[string]any{"payDay": 30, "payableDaysBasis": "calendar",
		"pfEnabled": true, "esiEnabled": true, "ptCode": "MH", "lwfState": nil, "defaultRegime": "new"}), 200, "Maharashtra")
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	pt := func(what string) string {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, what)
		return findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data, "ATS-000001").Pt
	}
	// ₹2,40,000 a year: ₹20,000 a month.
	if got := pt("no gender recorded"); got != "200.00" {
		t.Fatalf("no gender recorded: PT %s", got)
	}
	e.Exec(`UPDATE employees SET gender = 'female' WHERE id = $1`, asha)
	if got := pt("a woman"); got != "0.00" {
		t.Fatalf("a woman at ₹20,000: PT %s", got)
	}
	e.Exec(`UPDATE employees SET gender = 'other' WHERE id = $1`, asha)
	if got := pt("other"); got != "200.00" {
		t.Fatalf("other: PT %s", got)
	}
}
