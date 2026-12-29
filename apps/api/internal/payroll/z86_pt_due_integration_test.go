//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-D-038 (owner decision D-80 (10)): professional tax due dates are set per PT state in filing_due's
// ptDays and start empty. A company whose PT state has none (Maharashtra here) gets no PT statement in
// the tracker, and the list names the state; once payroll sets the state's days in a new version of
// filing_due, the months under it carry the statement with that due date. Fictional data; the days are
// an example, not a statutory claim.
func TestPTDueDaysInTheTracker(t *testing.T) {
	e, pay, chk, _, _, _ := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	e.Exec(`UPDATE payroll_settings SET pt_code = 'MH' WHERE tenant_id = $1`, apitest.TenantA)
	e.Exec(`INSERT INTO statutory_output_settings (tenant_id, pt_statement_frequency) VALUES ($1, 'monthly')
		ON CONFLICT (tenant_id) DO UPDATE SET pt_statement_frequency = 'monthly'`, apitest.TenantA)
	approveMonth := func(period, payDate string) {
		t.Helper()
		r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": period, "payDate": payDate}), 201)
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/compute", pay, nil), 200, period+" computed")
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/approve", chk, nil), 200, period+" approved")
	}
	type list struct {
		PtDueUnset *string
		Filings    []trackedFiling
	}
	read := func() (map[string]trackedFiling, *string) {
		t.Helper()
		l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/payroll/filings?taxYear=2026", pay, nil), 200)
		out := map[string]trackedFiling{}
		for _, f := range l.Filings {
			out[f.Kind+"/"+f.Period] = f
		}
		return out, l.PtDueUnset
	}

	approveMonth("2026-10", "2026-10-31")
	got, unset := read()
	if unset == nil || *unset != "Maharashtra" {
		t.Fatalf("the list names the state without a PT due date: %v", unset)
	}
	if _, ok := got["pt/2026-10"]; ok {
		t.Errorf("no PT statement without a due date: %+v", got["pt/2026-10"])
	}
	if _, ok := got["pf/2026-10"]; !ok {
		t.Errorf("the other filings stay: %v", got)
	}

	apitest.Status(t, e.Do(http.MethodPost, versionPath("filing_due", "versions"), pay, map[string]any{"effectiveFrom": "2026-11-01", "reason": "Example",
		"rule": map[string]any{"pfDays": 15, "esiDays": 15, "tdsDepositDay": 7, "tdsMarchDepositDay": 30,
			"statementDue": []string{"07-31", "10-31", "01-31", "05-31"}, "lwfDays": map[string]int{}, "ptDays": map[string]int{"MH": 30}},
		"source": map[string]any{"ref": "Example (test)", "tag": "S", "alternative": nil}}), 201, "Maharashtra's PT days")
	approveMonth("2026-11", "2026-11-30")
	got, unset = read()
	if f, ok := got["pt/2026-11"]; !ok || f.DueDate != "2026-12-30" || f.Authority != "Maharashtra" {
		t.Errorf("November's statement 30 days after the month: %+v", f)
	}
	if unset == nil || *unset != "Maharashtra" {
		t.Errorf("October, under the old version, still has none: %v", unset)
	}
	if _, ok := got["pt/2026-10"]; ok {
		t.Error("October's statement stays out")
	}
}
