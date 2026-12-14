//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type gratuityReport struct {
	AsOf string
	Rule struct {
		EffectiveFrom, Source, Tag, Ceiling string
		MinYears                            int
	}
	Totals struct {
		Employees, Eligible int
		Accrued, Payable    string
	}
	Rows []struct {
		Employee                                  runPeople
		JoiningDate                               string
		ServiceYears, ServiceMonths, YearsCounted int
		Wages, Accrued, Payable                   string
	}
}

// PAY-010, IMP-103: gratuity liability on provisional defaults (BR-GRT-001 open).
func TestGratuityLiability(t *testing.T) {
	e, pay, _, fin, a, _ := runSetup(t, "480000.00")
	e.Exec(`UPDATE employees SET joining_date = '2020-06-01' WHERE id = $1`, asha)
	get := func(who apitest.Session, q string) *httptest.ResponseRecorder {
		return e.Do(http.MethodGet, "/api/v1/payroll/reports/gratuity"+q, who, nil)
	}

	g := apitest.JSON[gratuityReport](t, get(pay, "?asOf=2026-12-14"), 200)
	if g.AsOf != "2026-12-14" || g.Rule.MinYears != 5 || g.Rule.Ceiling != "2000000.00" || g.Rule.Tag != "secondary" || g.Rule.EffectiveFrom != "2025-11-21" {
		t.Fatalf("rule: %+v", g.Rule)
	}
	if len(g.Rows) != 2 || g.Rows[0].Employee.Code != "ATS-000001" {
		t.Fatalf("rows: %+v", g.Rows)
	}
	// Asha: 6 years 6 months (exactly six months does not round up); Basic ₹20,000 is her wages,
	// the excluded ₹20,000 being no more than half. 20,000 × 15 / 26 × 6 = ₹69,230.77 → ₹69,231.
	ash := g.Rows[0]
	if ash.JoiningDate != "2020-06-01" || ash.ServiceYears != 6 || ash.ServiceMonths != 6 || ash.YearsCounted != 6 ||
		ash.Wages != "20000.00" || ash.Accrued != "69231.00" || ash.Payable != "69231.00" {
		t.Fatalf("Asha: %+v", ash)
	}
	// Pavithra: 1 year 11 months counts as 2; accrued 25,000 × 15 / 26 × 2 = ₹28,846, nothing
	// payable on resignation before five years.
	pav := g.Rows[1]
	if pav.ServiceYears != 1 || pav.ServiceMonths != 11 || pav.YearsCounted != 2 || pav.Wages != "25000.00" || pav.Accrued != "28846.00" || pav.Payable != "0.00" {
		t.Fatalf("Pavithra: %+v", pav)
	}
	if g.Totals.Employees != 2 || g.Totals.Eligible != 1 || g.Totals.Accrued != "98077.00" || g.Totals.Payable != "69231.00" {
		t.Fatalf("totals: %+v", g.Totals)
	}

	// Before anyone's salary was in force, there is nobody to report.
	if early := apitest.JSON[gratuityReport](t, get(pay, "?asOf=2026-03-31"), 200); len(early.Rows) != 0 || early.Totals.Accrued != "0.00" {
		t.Fatalf("before salaries: %+v", early)
	}
	// Five years are completed on the anniversary itself, not the day before (Codex review: service
	// counted from the calendar, a month only once its day is reached).
	e.Exec(`UPDATE employees SET joining_date = '2021-12-15' WHERE id = $1`, asha)
	short := apitest.JSON[gratuityReport](t, get(pay, "?asOf=2026-12-14"), 200).Rows[0]
	if short.ServiceYears != 4 || short.ServiceMonths != 11 || short.YearsCounted != 5 || short.Payable != "0.00" || short.Accrued != "57692.00" {
		t.Fatalf("a day short of five years: %+v", short)
	}
	e.Exec(`UPDATE employees SET joining_date = '2021-12-14' WHERE id = $1`, asha)
	five := apitest.JSON[gratuityReport](t, get(pay, "?asOf=2026-12-14"), 200).Rows[0]
	if five.ServiceYears != 5 || five.ServiceMonths != 0 || five.Payable != "57692.00" {
		t.Fatalf("five years to the day: %+v", five)
	}
	// Without asOf the report is on the company's own today.
	if today := apitest.JSON[gratuityReport](t, get(pay, ""), 200); len(today.AsOf) != 10 {
		t.Fatalf("default day: %q", today.AsOf)
	}
	// Wages are salary data: run readers and employees are refused.
	apitest.Status(t, get(fin, ""), 403, "a run reader without salary access")
	apitest.Status(t, get(a, ""), 403, "an employee")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_report.gratuity_viewed'`); n != 5 {
		t.Errorf("audit: %d, want 5", n)
	}
}
