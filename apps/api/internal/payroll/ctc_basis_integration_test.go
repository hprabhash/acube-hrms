//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-189 (owner decision 2026-12-16 item 7; BR-PAY-002; the Codex High finding on IMP-162): a CTC
// that holds the employer's costs. A structure built from the template while "employer costs in CTC"
// is on records that basis; a salary on it reserves the employer's PF, ESI where it applies and the
// gratuity provision, and its lines split the gross that is left, which the run then pays. Structures
// built before, or by hand, stay on the gross basis. Provisional statutory defaults; synthetic data.

type ctcStructure struct {
	ID, CtcBasis string
	Lines        []line
}

type ctcSplit struct {
	ID, AnnualCtc, MonthlyCtc, CtcBasis             string
	MonthlyGross, EmployerPf, EmployerEsi, Gratuity string
	Rounding                                        string
	Lines                                           []salaryLine
}

type ctcTemplate struct {
	Structure struct{ ID string }
	Breakdown *struct{ EmployerEsi, MonthlyGross, MonthlyCtc string }
}

func amountOf(t *testing.T, lines []salaryLine, code string) string {
	t.Helper()
	for _, l := range lines {
		if l.Code == code {
			return l.Monthly
		}
	}
	t.Fatalf("no %s line in %+v", code, lines)
	return ""
}

// checkSplit holds for every split: the lines add up to the gross; gross, the employer's costs and
// the rounding add up to the monthly CTC.
func checkSplit(t *testing.T, s ctcSplit) {
	t.Helper()
	var sum int64
	for _, l := range s.Lines {
		sum += paiseOf(t, l.Monthly)
	}
	if sum != paiseOf(t, s.MonthlyGross) {
		t.Fatalf("lines %d do not add up to the gross: %+v", sum, s)
	}
	if paiseOf(t, s.MonthlyGross)+paiseOf(t, s.EmployerPf)+paiseOf(t, s.EmployerEsi)+paiseOf(t, s.Gratuity)+paiseOf(t, s.Rounding) != paiseOf(t, s.MonthlyCtc) {
		t.Fatalf("gross and costs are not the CTC: %+v", s)
	}
}

func TestSalaryWithEmployerCostsInCTC(t *testing.T) {
	e, pay, _, fin, a, ids := runSetup(t, "1200000.00")
	preview := func(body map[string]any) ctcSplit {
		t.Helper()
		s := apitest.JSON[ctcSplit](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-preview", pay, body), 200)
		checkSplit(t, s)
		return s
	}

	// The settings: ESI in CTC on by default; kept when a body leaves it out.
	s := apitest.JSON[map[string]any](t, e.Do(http.MethodGet, "/api/v1/payroll/settings", pay, nil), 200)
	if s["ctcIncludesEmployerEsi"] != true || s["ctcIncludesEmployerCosts"] != true {
		t.Fatalf("defaults: %+v", s)
	}

	// A structure from the template takes the with-costs basis; one built by hand stays gross.
	tpl := apitest.JSON[ctcTemplate](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures/from-template", pay,
		map[string]any{"name": "CTC template", "monthlyGross": "20000.00"}), 201)
	st := apitest.JSON[ctcStructure](t, e.Do(http.MethodGet, "/api/v1/payroll/salary-structures/"+tpl.Structure.ID, pay, nil), 200)
	if st.CtcBasis != "with_employer_costs" {
		t.Fatalf("template basis: %+v", st)
	}
	std := apitest.JSON[ctcStructure](t, e.Do(http.MethodGet, "/api/v1/payroll/salary-structures/"+ids["structure"], pay, nil), 200)
	if std.CtcBasis != "gross" {
		t.Fatalf("a structure built by hand: %+v", std)
	}
	// The template's breakdown at a gross of Rs 20,000 counts the employer's ESI (3.25%).
	if b := tpl.Breakdown; b == nil || b.EmployerEsi != "650.00" {
		t.Fatalf("breakdown ESI: %+v", tpl.Breakdown)
	}

	// Rs 6,00,000 from November 2026 (PF ceiling Rs 25,000, provisional): PF 2,767, gratuity 1,109,
	// no ESI (gross over Rs 21,000): gross 46,124; Basic 50% of it.
	p := preview(map[string]any{"annualCtc": "600000.00", "structureId": st.ID, "effectiveFrom": "2026-11-01"})
	if p.CtcBasis != "with_employer_costs" || p.MonthlyCtc != "50000.00" || p.MonthlyGross != "46124.00" || p.EmployerPf != "2767.00" ||
		p.EmployerEsi != "0.00" || p.Gratuity != "1109.00" || p.Rounding != "0.00" ||
		amountOf(t, p.Lines, "BASIC") != "23062.00" || amountOf(t, p.Lines, "HRA") != "11531.00" || amountOf(t, p.Lines, "SPECIAL") != "11531.00" {
		t.Fatalf("November: %+v", p)
	}
	// From August 2026 the ceiling is Rs 15,000: PF 1,800; gross 47,068.
	if p := preview(map[string]any{"annualCtc": "600000.00", "structureId": st.ID, "effectiveFrom": "2026-08-01"}); p.MonthlyGross != "47068.00" || p.EmployerPf != "1800.00" || p.Gratuity != "1132.00" {
		t.Fatalf("August: %+v", p)
	}
	// Rs 2,40,000: ESI-covered: PF 1,075, ESI 583, gratuity 431: gross 17,911.
	if p := preview(map[string]any{"annualCtc": "240000.00", "structureId": st.ID, "effectiveFrom": "2026-11-01"}); p.MonthlyGross != "17911.00" || p.EmployerPf != "1075.00" ||
		p.EmployerEsi != "583.00" || p.Gratuity != "431.00" {
		t.Fatalf("ESI-covered: %+v", p)
	}
	// ESI not counted in CTC: none reserved, so more gross.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"ptCode": "KA", "ctcIncludesEmployerEsi": false})), 200, "ESI out of CTC")
	if p := preview(map[string]any{"annualCtc": "240000.00", "structureId": st.ID, "effectiveFrom": "2026-11-01"}); p.EmployerEsi != "0.00" || paiseOf(t, p.MonthlyGross) <= paiseOf(t, "17911.00") {
		t.Fatalf("ESI out of CTC: %+v", p)
	}
	if s := apitest.JSON[map[string]any](t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"ptCode": "KA"})), 200); s["ctcIncludesEmployerEsi"] != false {
		t.Fatalf("kept when left out: %+v", s)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"ptCode": "KA", "ctcIncludesEmployerEsi": true})), 200, "ESI back in CTC")
	// The gross basis splits the CTC whole, as before.
	if p := preview(map[string]any{"annualCtc": "600000.00", "structureId": std.ID}); p.CtcBasis != "gross" || p.MonthlyGross != "50000.00" || p.EmployerPf != "0.00" || p.Gratuity != "0.00" {
		t.Fatalf("gross basis: %+v", p)
	}

	// Recorded: the same split, stored; the run pays the derived gross and the employer's PF it reserved.
	rec := apitest.JSON[ctcSplit](t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-11-01", "annualCtc": "600000.00", "structureId": st.ID, "reason": "Moved to the CTC template"}), 201)
	checkSplit(t, rec)
	if rec.CtcBasis != "with_employer_costs" || rec.MonthlyGross != "46124.00" || rec.EmployerPf != "2767.00" || rec.Gratuity != "1109.00" || amountOf(t, rec.Lines, "BASIC") != "23062.00" {
		t.Fatalf("recorded: %+v", rec)
	}
	if n := e.Count(`SELECT count(*) FROM employee_salaries WHERE id = $1 AND ctc_basis = 'with_employer_costs' AND monthly_gross = 46124 AND employer_pf = 2767 AND gratuity_provision = 1109`, rec.ID); n != 1 {
		t.Fatalf("stored: %d", n)
	}
	mine := apitest.JSON[list[ctcSplit]](t, e.Do(http.MethodGet, "/api/v1/me/salary", a, nil), 200).Data
	if len(mine) != 2 || mine[0].MonthlyGross != "46124.00" || mine[1].CtcBasis != "gross" || mine[1].MonthlyGross != "100000.00" || mine[1].EmployerPf != "0.00" {
		t.Fatalf("Asha's own salaries: %+v", mine)
	}

	// The Codex review of IMP-189 (Medium): the structure's rules may change afterwards (Basic 40%),
	// but a recorded salary keeps the split it was recorded with; only new salaries take the change.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/salary-structures/"+st.ID, pay, map[string]any{"name": "CTC template", "description": nil, "active": true,
		"lines": []map[string]any{
			{"componentId": ids["BASIC"], "calc": "percent_ctc", "value": "40.00"},
			{"componentId": ids["HRA"], "calc": "percent_basic", "value": "50.00"},
			{"componentId": ids["SPECIAL"], "calc": "balance", "value": nil}}}), 200, "the structure's Basic changes to 40%")
	if n := e.Count(`SELECT count(*) FROM employee_salary_lines l JOIN salary_components c ON c.id = l.component_id
		WHERE l.salary_id = $1 AND c.code = 'BASIC' AND l.monthly_amount = 23062`, rec.ID); n != 1 {
		t.Fatalf("a recorded salary keeps its lines when the structure changes")
	}

	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/compute", pay, nil), 200, "computed")
	lines := apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+run.ID+"/lines", fin, nil), 200).Data
	if l := findLine(t, lines, "ATS-000001"); l.Gross != "46124.00" {
		t.Fatalf("Asha's run gross: %+v", l)
	}
	if l := findLine(t, lines, "ATS-000077"); l.Gross != "50000.00" {
		t.Fatalf("a gross-basis salary is paid as before: %+v", l)
	}
	if n := e.Count(`SELECT count(*) FROM payroll_run_lines WHERE run_id = $1 AND employee_id = $2 AND pf_employer_epf + pf_eps = 2767 AND esi_employer = 0`, run.ID, asha); n != 1 {
		t.Fatalf("the run's employer PF is the PF the CTC reserved")
	}

	// Refusals.
	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/salary-structures/"+st.ID, pay, map[string]any{"name": "CTC template", "description": nil, "active": true,
		"ctcBasis": "gross", "lines": []map[string]any{
			{"componentId": ids["BASIC"], "calc": "percent_ctc", "value": "50.00"},
			{"componentId": ids["HRA"], "calc": "percent_basic", "value": "50.00"},
			{"componentId": ids["SPECIAL"], "calc": "balance", "value": nil}}}), 422, "fixed")
	manual := func(name string, lines []map[string]any) map[string]any {
		return map[string]any{"name": name, "description": nil, "active": true, "ctcBasis": "with_employer_costs", "lines": lines}
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, manual("No balance", []map[string]any{
		{"componentId": ids["BASIC"], "calc": "percent_ctc", "value": "60.00"},
		{"componentId": ids["SPECIAL"], "calc": "percent_ctc", "value": "40.00"}})), 422, "needs_balance")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, manual("No Basic", []map[string]any{
		{"componentId": ids["HRA"], "calc": "percent_ctc", "value": "40.00"},
		{"componentId": ids["SPECIAL"], "calc": "balance", "value": nil}})), 422, "no_basic")
	fixed := apitest.JSON[ctcStructure](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, manual("Fixed Basic", []map[string]any{
		{"componentId": ids["BASIC"], "calc": "fixed", "value": "30000.00"},
		{"componentId": ids["SPECIAL"], "calc": "balance", "value": nil}})), 201)
	if fixed.CtcBasis != "with_employer_costs" {
		t.Fatalf("a structure built by hand on the new basis: %+v", fixed)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-preview", pay, map[string]any{"annualCtc": "120000.00", "structureId": fixed.ID}), 422, "under_costs")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, map[string]any{"name": "Odd basis", "description": nil, "active": true,
		"ctcBasis": "net", "lines": []map[string]any{{"componentId": ids["SPECIAL"], "calc": "balance", "value": nil}}}), 422, "no other basis")

	// Employer costs out of CTC: the template builds a gross-basis structure.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, withCycle(map[string]any{"ptCode": "KA", "ctcIncludesEmployerCosts": false})), 200, "costs out of CTC")
	g := apitest.JSON[ctcTemplate](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures/from-template", pay, map[string]any{"name": "Gross template"}), 201)
	if gs := apitest.JSON[ctcStructure](t, e.Do(http.MethodGet, "/api/v1/payroll/salary-structures/"+g.Structure.ID, pay, nil), 200); gs.CtcBasis != "gross" {
		t.Fatalf("costs out of CTC: %+v", gs)
	}
	// The structure built while they were in keeps its basis.
	if again := apitest.JSON[ctcStructure](t, e.Do(http.MethodGet, "/api/v1/payroll/salary-structures/"+st.ID, pay, nil), 200); again.CtcBasis != "with_employer_costs" {
		t.Fatalf("kept: %+v", again)
	}
}
