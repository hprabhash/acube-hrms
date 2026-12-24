//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type declReport struct {
	TaxYear int
	Cap80C  string
	Counts  struct{ Employees, Submitted, OldRegime, NewRegime, Proofs, ProofsVerified int }
	Totals  struct{ Declared, Average80C string }
	Rows    []struct {
		Employee                                                            runPeople
		SubmittedAt                                                         string
		Section80C, RentYearly, D80dd, D80ddb, D80e, D80g, HomeLoanInterest string
		Declared                                                            string
	}
}

// TAX-001, PAY-010, IMP-107: the report reads each employee's latest submission of the tax year,
// as payroll runs do (never a later unsubmitted edit); rows are the old-regime ones.
func TestTaxDeclarationsReport(t *testing.T) {
	e, pay, chk, fin, a, _ := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")
	const report = "/api/v1/payroll/reports/tax-declarations?taxYear=2026"

	// Nothing submitted yet.
	r := apitest.JSON[declReport](t, e.Do(http.MethodGet, report, pay, nil), 200)
	if r.TaxYear != 2026 || r.Cap80C != "150000.00" || r.Counts.Submitted != 0 || len(r.Rows) != 0 || r.Totals.Declared != "0.00" || r.Totals.Average80C != "0.00" || r.Counts.Employees == 0 {
		t.Fatalf("empty report: %+v", r)
	}

	// Asha: old regime, PPF ₹1,00,000 and LIC ₹20,000, rent ₹25,000 a month, 80E ₹30,000, home loan ₹50,000.
	v := ashaOld()
	v["section80C"].(map[string]any)["lifeInsurance"] = "20000.00"
	v["otherDeductions"].(map[string]any)["d80e"] = "30000.00"
	v["homeLoan"] = map[string]any{"interest": "50000.00", "lender": "Fictional Bank"}
	const mine = "/api/v1/me/tax-declaration?taxYear=2026"
	apitest.Status(t, e.Do(http.MethodPut, mine, a, v), 200, "Asha saves")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "Asha submits")
	// A later edit she does not submit is not what payroll uses.
	v["section80C"].(map[string]any)["ppf"] = "150000.00"
	apitest.Status(t, e.Do(http.MethodPut, mine, a, v), 200, "Asha edits again")
	// Pavithra (the payroll person's own record): the new regime.
	apitest.Status(t, e.Do(http.MethodPut, mine, pay, zeroValues()), 200, "Pavithra saves")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", pay, nil), 200, "Pavithra submits")

	r = apitest.JSON[declReport](t, e.Do(http.MethodGet, report, hr, nil), 200)
	if r.Counts.Submitted != 2 || r.Counts.OldRegime != 1 || r.Counts.NewRegime != 1 {
		t.Fatalf("counts: %+v", r.Counts)
	}
	if len(r.Rows) != 1 {
		t.Fatalf("only old-regime rows: %+v", r.Rows)
	}
	w := r.Rows[0]
	if w.Employee.Code != "ATS-000001" || w.Section80C != "120000.00" || w.RentYearly != "300000.00" || w.D80e != "30000.00" || w.D80dd != "0.00" ||
		w.HomeLoanInterest != "50000.00" || w.Declared != "200000.00" || w.SubmittedAt == "" {
		t.Fatalf("Asha's row is her submission: %+v", w)
	}
	if r.Totals.Declared != "200000.00" || r.Totals.Average80C != "120000.00" {
		t.Fatalf("totals: %+v", r.Totals)
	}
	// PAY-010 (the design's "Proofs verified"): the year's proofs, and how many payroll verified.
	if r.Counts.Proofs != 0 || r.Counts.ProofsVerified != 0 {
		t.Fatalf("no proofs yet: %+v", r.Counts)
	}
	reviewer := `(SELECT id FROM users WHERE lower(email) = 'hr@tenant-a.example')`
	e.Exec(`INSERT INTO tax_proofs (tenant_id, employee_id, tax_year, section, item, claimed_amount, status, verified_amount, reviewed_by, reviewed_at)
		SELECT tenant_id, id, 2026, s, i, 20000, st, CASE st WHEN 'verified' THEN 20000 END,
		       CASE st WHEN 'verified' THEN `+reviewer+` END, CASE st WHEN 'verified' THEN now() END
		  FROM employees, (VALUES ('c80', 'life_insurance', 'verified'), ('d80e', '', 'submitted'), ('c80', 'ppf', 'submitted')) v (s, i, st)
		 WHERE employee_code = 'ATS-000001' AND tenant_id = $1`, apitest.TenantA)
	e.Exec(`INSERT INTO tax_proofs (tenant_id, employee_id, tax_year, section, item, claimed_amount, status, verified_amount, reviewed_by, reviewed_at)
		SELECT tenant_id, id, 2025, 'd80e', '', 1000, 'verified', 1000, `+reviewer+`, now() FROM employees WHERE employee_code = 'ATS-000001' AND tenant_id = $1`, apitest.TenantA)
	r = apitest.JSON[declReport](t, e.Do(http.MethodGet, report, hr, nil), 200)
	if r.Counts.Proofs != 3 || r.Counts.ProofsVerified != 1 {
		t.Fatalf("this year's proofs: %+v", r.Counts)
	}
	l := apitest.JSON[declList](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-declarations?taxYear=2026", pay, nil), 200)
	if r.Counts.Employees != l.Counts.Employees {
		t.Fatalf("employees %d, the list has %d", r.Counts.Employees, l.Counts.Employees)
	}

	// Salary readers only; another company sees none of it.
	apitest.Status(t, e.Do(http.MethodGet, report, fin, nil), 403, "a viewer of runs")
	apitest.Status(t, e.Do(http.MethodGet, report, chk, nil), 403, "an approver")
	apitest.Status(t, e.Do(http.MethodGet, report, a, nil), 403, "an employee")
	e.Grant(e.User(apitest.TenantB, "payroll@tenant-b.example", "Payroll B"), "payroll.salary.view")
	other := apitest.JSON[declReport](t, e.Do(http.MethodGet, report, e.SignIn("payroll@tenant-b.example"), nil), 200)
	if len(other.Rows) != 0 || other.Counts.Submitted != 0 {
		t.Fatalf("another company: %+v", other)
	}
	// 4 since PAY-010's proof counts added a read after the proofs (was 3).
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_report.tax_declarations_viewed'`); n != 4 {
		t.Fatalf("audited reads: %d, want 4", n)
	}
}
