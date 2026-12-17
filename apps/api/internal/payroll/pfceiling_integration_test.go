//go:build integration

package payroll_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-187 (owner decision 2026-12-16 F4; BR-PAY-001): the EPF, EPS and EDLI wage ceiling of Rs 25,000
// from 17 Sep 2026 (S.O. 5109(E)), September 2026 split by calendar days (EPFO FAQ Q7), the government's
// EPS base kept for reconciliation and never charged, the ceiling a company setting that never reaches an
// approved month, and the eps_enrol flag. Provisional figures, no compliance claimed. Fictional data.
func TestPFWageCeilingSplitMonth(t *testing.T) {
	e, pay, chk, _, _, ids := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000919', 'Kiran', 'Rao', '2025-01-06', 'active')`, kiran, apitest.TenantA)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+kiran+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "360000.00", "structureId": ids["structure"], "reason": "Annual revision"}), 201, "Kiran's salary")
	for _, x := range []string{asha, kiran} {
		e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
			VALUES ($1, $2, 'Holder', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, x)
	}
	e.Grant(e.User(apitest.TenantA, "bank@tenant-a.example", "Bank details person"), "employees.bank.manage")
	bank := e.SignIn("bank@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+asha+"/statutory-numbers", bank,
		map[string]any{"uan": "100100100101", "esiIpNumber": nil}), 200, "Asha's UAN")
	// Kiran is recorded outside EPS (fictional reason).
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/employees/"+kiran+"/statutory-numbers", bank,
		map[string]any{"uan": "100100109193", "esiIpNumber": nil, "epsMember": false, "epsExclusion": "other"}), 200, "Kiran outside EPS")

	run := func(p, payDate string, approve bool) string {
		t.Helper()
		r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": p, "payDate": payDate}), 201)
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/compute", pay, nil), 200, p+" computed")
		if approve {
			apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/approve", chk, nil), 200, p+" approved")
		}
		return r.ID
	}
	snapshot := func(run string) string {
		t.Helper()
		var s string
		if err := e.D.Owner(t).QueryRow(context.Background(), `SELECT string_agg(concat_ws('|', employee_id, pf_wages, pf_eps_wages, pf_edli_wages, pf_employee,
			pf_employer_epf, pf_eps, pf_edli, pf_admin, pf_eps_govt_wages, pf_ceiling_parts::text, net), ';' ORDER BY employee_id)
			FROM payroll_run_lines WHERE run_id = $1`, run).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}

	// August: Rs 15,000 all month; no parts; the government base Rs 15,000.
	aug := run("2026-08", "2026-08-31", true)
	if got := pfOf(e, aug, asha, "pf_wages"); got != 1500000 {
		t.Fatalf("Asha's August PF wages %d, want Rs 15,000", got)
	}
	if got := pfOf(e, aug, asha, "pf_eps_govt_wages"); got != 1500000 {
		t.Errorf("August's government base %d, want Rs 15,000", got)
	}
	if n := e.Count(`SELECT count(*) FROM payroll_run_lines WHERE run_id = $1 AND pf_ceiling_parts IS NOT NULL`, aug); n != 0 {
		t.Errorf("August has %d split lines", n)
	}
	augBefore := snapshot(aug)

	// September: 1-16 Sep at Rs 15,000 ×16/30 (8,000.00) and 17-30 Sep at Rs 25,000 ×14/30 (11,666.67):
	// EPF, EPS and EDLI wages 19,666.67; employee 12% 2,360; EPS 8.33% 1,638 (rounded to the rupee).
	sep := run("2026-09", "2026-09-30", true)
	for col, want := range map[string]int{"pf_wages": 1966667, "pf_eps_wages": 1966667, "pf_edli_wages": 1966667, "pf_employee": 236000,
		"pf_eps": 163800, "pf_employer_epf": 72200, "pf_eps_govt_wages": 1500000} {
		if got := pfOf(e, sep, asha, col); got != want {
			t.Errorf("Asha's September %s %d, want %d", col, got, want)
		}
	}
	line := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+sep+"/lines", pay, nil), 200).Data, "ATS-000001")
	d := apitest.JSON[lineWithPF](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+sep+"/lines/"+line.ID, pay, nil), 200)
	if d.PfWages == nil || d.PfWages.Epf != "19666.67" || d.PfWages.EpsGovernment == nil || *d.PfWages.EpsGovernment != "15000.00" || len(d.PfWages.Parts) != 2 {
		t.Fatalf("September's PF wages on the line: %+v", d.PfWages)
	}
	if p := d.PfWages.Parts; p[0].From != "2026-09-01" || p[0].To != "2026-09-16" || p[0].Ceiling != "15000.00" || p[0].Wages != "8000.00" ||
		p[1].From != "2026-09-17" || p[1].To != "2026-09-30" || p[1].Ceiling != "25000.00" || p[1].Wages != "11666.67" {
		t.Errorf("September's parts: %+v", p)
	}
	// One ECR for the month, on the split wages; the government base only in the totals.
	f := apitest.JSON[statutoryFile](t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+sep+"/ecr", pay, nil), 200)
	if l := ecrLine(t, f, "100100100101"); l[3] != "19667" || l[4] != "19667" || l[5] != "19667" || l[6] != "2360" || l[7] != "1638" || l[8] != "722" {
		t.Errorf("Asha's September ECR line: %q", l)
	}
	if f.Totals["epsGovtWages"] != "15000.00" {
		t.Errorf("the ECR's government base total %q, want 15000.00 (Asha; Kiran is outside EPS)", f.Totals["epsGovtWages"])
	}
	// Kiran, outside EPS with wages at or below the new ceiling, is flagged for enrolment.
	if l := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+sep+"/lines", pay, nil), 200).Data, "ATS-000919"); !slices.Contains(l.Flags, "eps_enrol") {
		t.Errorf("Kiran's September flags %v, want eps_enrol", l.Flags)
	}

	// October: Rs 25,000 all month; no flag.
	oct := run("2026-10", "2026-10-30", true)
	if got := pfOf(e, oct, asha, "pf_wages"); got != 2500000 {
		t.Errorf("Asha's October PF wages %d, want Rs 25,000", got)
	}
	if l := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+oct+"/lines", pay, nil), 200).Data, "ATS-000919"); slices.Contains(l.Flags, "eps_enrol") {
		t.Errorf("Kiran flagged in October, a month with no rise: %v", l.Flags)
	}
	sepBefore, octBefore := snapshot(sep), snapshot(oct)

	// The setting: provisional, Rs 25,000 from 17 Sep 2026; no change may reach an approved month.
	path := "/api/v1/payroll/statutory-output-settings"
	w := e.Do(http.MethodGet, path, pay, nil)
	cur := apitest.JSON[ceilingSettings](t, w, 200)
	if cur.PfWageCeiling != "25000.00" || cur.PfWageCeilingFrom != "2026-09-17" || !cur.Provisional {
		t.Fatalf("the setting: %+v", cur)
	}
	ifMatch := w.Header().Get("ETag")
	for _, c := range []struct {
		body  map[string]any
		field string
	}{
		{map[string]any{"ecrNcpRounding": "up", "pfWageCeiling": "999.00"}, "/pfWageCeiling"},
		{map[string]any{"ecrNcpRounding": "up", "pfWageCeiling": "25000.50"}, "/pfWageCeiling"},
		{map[string]any{"ecrNcpRounding": "up", "pfWageCeilingFrom": "2025-11-20"}, "/pfWageCeilingFrom"},
		{map[string]any{"ecrNcpRounding": "up", "pfWageCeilingFrom": "2026-09-01"}, "/pfWageCeilingFrom"},
		{map[string]any{"ecrNcpRounding": "up", "pfWageCeiling": "30000.00", "pfWageCeilingFrom": "2026-10-15"}, "/pfWageCeilingFrom"},
	} {
		w := e.Do(http.MethodPut, path, pay, c.body, "If-Match", ifMatch)
		if body := apitest.Status(t, w, 422, "refused"); !strings.Contains(body, c.field) {
			t.Errorf("%v: %s", c.body, body)
		}
	}
	got := apitest.JSON[ceilingSettings](t, e.Do(http.MethodPut, path, pay,
		map[string]any{"ecrNcpRounding": "up", "pfWageCeiling": "30000.00", "pfWageCeilingFrom": "2027-04-11"}, "If-Match", ifMatch), 200)
	if got.PfWageCeiling != "30000.00" || got.PfWageCeilingFrom != "2027-04-11" {
		t.Fatalf("changed: %+v", got)
	}
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'statutory_outputs'
		AND value->>'pf_wage_ceiling' = '30000.00' AND value->>'pf_wage_ceiling_from' = '2027-04-11'`, apitest.TenantA); n != 1 {
		t.Errorf("the change is a version: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.statutory_output_settings_updated'
		AND details->>'pfWageCeiling' = '30000.00' AND details->>'pfWageCeilingFrom' = '2027-04-11'`); n != 1 {
		t.Errorf("audited: %d", n)
	}
	// Approved runs never change.
	if snapshot(aug) != augBefore || snapshot(sep) != sepBefore || snapshot(oct) != octBefore {
		t.Errorf("an approved run changed")
	}

	// April 2027, with the company's version from the 11th: 1-10 Apr at Rs 25,000 ×10/30 (8,333.33) and
	// 11-30 Apr at Rs 30,000 ×20/30 (20,000.00).
	apr := run("2027-04", "2027-04-30", false)
	if got := pfOf(e, apr, asha, "pf_wages"); got != 2833333 {
		t.Errorf("Asha's April 2027 PF wages %d, want 2833333", got)
	}
	if n := e.Count(`SELECT jsonb_array_length(pf_ceiling_parts) FROM payroll_run_lines WHERE run_id = $1 AND employee_id = $2`, apr, asha); n != 2 {
		t.Errorf("April 2027 parts: %d", n)
	}
}

type lineWithPF struct {
	PfWages *struct {
		Epf, Eps, Edli string
		EpsGovernment  *string
		Parts          []struct{ From, To, Ceiling, Wages string }
	}
}

type ceilingSettings struct {
	PfWageCeiling, PfWageCeilingFrom string
	Provisional                      bool
}
