//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// PAY-003 and PAY-004 (Z-24; owner decision D-16b, 2026-12-20; KL-143, KL-140): a CTC that holds the
// employer's costs stays fixed when a statutory ceiling or rate changes. Payroll is shown every
// affected salary with its gross and take-home before and after, and revises the ones it confirms
// in one step from the change date; nothing changes without that confirmation, and a person left
// out keeps their gross. The ESI ceiling for a person with a disability (₹25,000) is used when the
// CTC reserves the employer's ESI. Provisional statutory defaults (D-10); synthetic data.

type ctcReviewRow struct {
	Employee                                     struct{ ID, EmployeeCode, DisplayName string }
	SalaryId, AnnualCtc, EffectiveFrom           string
	CurrentGross, NewGross                       string
	CurrentTakeHome, NewTakeHome, CtcIfUnchanged string
	Own                                          bool
}

type ctcReview struct {
	EffectiveFrom string
	Data          []ctcReviewRow
}

func reviewRow(rows []ctcReviewRow, code string) *ctcReviewRow {
	for i := range rows {
		if rows[i].Employee.EmployeeCode == code {
			return &rows[i]
		}
	}
	return nil
}

func TestCTCSalaryUsesTheDisabilityESICeiling(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "1200000.00")
	tpl := apitest.JSON[ctcTemplate](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures/from-template", pay,
		map[string]any{"name": "CTC template"}), 201)
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES ($1, $2, 'ATS-000088', 'Leela', 'Menon', '2025-01-06', 'active')`,
		leela, apitest.TenantA)
	e.Exec(`INSERT INTO employee_pt_exemptions (tenant_id, employee_id, class) VALUES ($1, $2, 'disability')`, apitest.TenantA, leela)

	// ₹2,88,000 a year: about ₹22,000 gross, over the ₹21,000 ceiling but within ₹25,000.
	body := map[string]any{"effectiveFrom": "2026-09-17", "annualCtc": "288000.00", "structureId": tpl.Structure.ID, "reason": "Moved to the CTC template"}
	sa := apitest.JSON[ctcSplit](t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", pay, body), 201)
	sl := apitest.JSON[ctcSplit](t, e.Do(http.MethodPost, "/api/v1/employees/"+leela+"/salaries", pay, body), 201)
	checkSplit(t, sa)
	checkSplit(t, sl)
	if sa.EmployerEsi != "0.00" || paiseOf(t, sa.MonthlyGross) <= 2100000 {
		t.Fatalf("Asha is over the ESI ceiling: %+v", sa)
	}
	if paiseOf(t, sl.EmployerEsi) <= 0 || paiseOf(t, sl.MonthlyGross) > 2500000 || paiseOf(t, sl.MonthlyGross) >= paiseOf(t, sa.MonthlyGross) {
		t.Fatalf("Leela, with a disability, is covered to ₹25,000, so her CTC reserves the employer's ESI: %+v", sl)
	}
}

func TestCTCReviewAfterAStatutoryChange(t *testing.T) {
	e, pay, _, fin, _, ids := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")
	tpl := apitest.JSON[ctcTemplate](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures/from-template", pay,
		map[string]any{"name": "CTC template"}), 201)
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES ($1, $2, 'ATS-000088', 'Leela', 'Menon', '2025-01-06', 'active')`,
		leela, apitest.TenantA)
	// From August 2026 (PF wage ceiling ₹15,000): gross ₹47,068 on ₹6,00,000. Asha and Leela on the
	// CTC template; the payroll person too (recorded by HR); the standard structure is gross-based.
	record := func(who string, by apitest.Session) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+who+"/salaries", by,
			map[string]any{"effectiveFrom": "2026-08-01", "annualCtc": "600000.00", "structureId": tpl.Structure.ID, "reason": "Moved to the CTC template"}), 201, "salary")
	}
	record(asha, pay)
	record(leela, pay)
	record(payEmployee, hr)

	// No change within August: the same rules.
	if r := apitest.JSON[ctcReview](t, e.Do(http.MethodGet, "/api/v1/payroll/ctc-review?effectiveFrom=2026-08-15", pay, nil), 200); len(r.Data) != 0 {
		t.Fatalf("nothing changes within August: %+v", r)
	}
	// From 17 September 2026 the PF wage ceiling is ₹25,000 (00090): the employer's PF rises and the
	// gross falls.
	r := apitest.JSON[ctcReview](t, e.Do(http.MethodGet, "/api/v1/payroll/ctc-review?effectiveFrom=2026-09-17", pay, nil), 200)
	if r.EffectiveFrom != "2026-09-17" || len(r.Data) != 3 {
		t.Fatalf("the CTC salaries: %+v", r)
	}
	a := reviewRow(r.Data, "ATS-000001")
	if a == nil || a.AnnualCtc != "600000.00" || a.EffectiveFrom != "2026-08-01" || a.CurrentGross != "47068.00" || a.NewGross != "46124.00" || a.Own {
		t.Fatalf("Asha: %+v", a)
	}
	// Take-home is the gross less the employee's PF and ESI by the new rules, before professional tax
	// and income tax; a person left out keeps the gross, and the CTC rises to cover the costs.
	if paiseOf(t, a.NewTakeHome) >= paiseOf(t, a.CurrentTakeHome) || paiseOf(t, a.CurrentTakeHome) >= paiseOf(t, a.CurrentGross) ||
		paiseOf(t, a.CtcIfUnchanged) <= paiseOf(t, a.AnnualCtc) {
		t.Fatalf("Asha's take-home and CTC: %+v", a)
	}
	if p := reviewRow(r.Data, "ATS-000077"); p == nil || !p.Own {
		t.Fatalf("the payroll person's own salary is shown as theirs: %+v", r.Data)
	}

	// Refusals: no one confirmed; someone not on the list; one's own salary; no permission.
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/ctc-review", pay,
		map[string]any{"effectiveFrom": "2026-09-17", "reason": "PF wage ceiling raised", "employees": []string{}}), 422, "validation_failed")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/ctc-review", pay,
		map[string]any{"effectiveFrom": "2026-09-17", "reason": "PF wage ceiling raised", "employees": []string{asha, ids["structure"]}}), 409, "review_changed")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/ctc-review", pay,
		map[string]any{"effectiveFrom": "2026-09-17", "reason": "PF wage ceiling raised", "employees": []string{payEmployee}}), 403, "not one's own")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/ctc-review?effectiveFrom=2026-09-17", fin, nil), 403, "salary managers only")
	if n := e.Count(`SELECT count(*) FROM employee_salaries WHERE effective_from = '2026-09-17'`); n != 0 {
		t.Fatalf("nothing changes without the confirmation: %d", n)
	}

	// Payroll confirms Asha; Leela is left out and keeps her gross.
	done := apitest.JSON[struct{ Revised int }](t, e.Do(http.MethodPost, "/api/v1/payroll/ctc-review", pay,
		map[string]any{"effectiveFrom": "2026-09-17", "reason": "PF wage ceiling raised", "employees": []string{asha}}), 201)
	if done.Revised != 1 {
		t.Fatalf("revised: %+v", done)
	}
	if n := e.Count(`SELECT count(*) FROM employee_salaries WHERE employee_id = $1 AND effective_from = '2026-09-17' AND annual_ctc = 600000
		AND monthly_gross = 46124 AND reason = 'PF wage ceiling raised'`, asha); n != 1 {
		t.Fatalf("Asha's revision")
	}
	if n := e.Count(`SELECT count(*) FROM employee_salaries WHERE employee_id = $1`, leela); n != 1 {
		t.Fatalf("Leela keeps her gross")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee_salary.ctc_revised' AND entity_id = $1`, asha); n != 1 {
		t.Fatalf("the revision is audited")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee_salary.ctc_review_viewed'`); n < 2 {
		t.Fatalf("the review is audited: %d", n)
	}
	after := apitest.JSON[ctcReview](t, e.Do(http.MethodGet, "/api/v1/payroll/ctc-review?effectiveFrom=2026-09-17", pay, nil), 200)
	if len(after.Data) != 2 || reviewRow(after.Data, "ATS-000001") != nil || reviewRow(after.Data, "ATS-000088") == nil {
		t.Fatalf("after: %+v", after.Data)
	}
}
