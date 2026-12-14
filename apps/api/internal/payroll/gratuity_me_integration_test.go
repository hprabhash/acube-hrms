//go:build integration

package payroll_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-110: the employee's own gratuity, from the engine of payroll's liability report, and an
// estimate for an exit date (BR-GRT-001 open; a provisional default, not a payout statement).
func TestMyGratuity(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	a := e.SignIn("asha@tenant-a.example")
	type point struct {
		Years   int
		Payable string
	}
	type mine struct {
		AsOf, JoiningDate, EligibleFrom string
		Rule                            struct {
			MinYears, FixedTermMinYears int
			Ceiling                     string
		}
		ServiceYears, ServiceMonths int
		YearsCounted                int
		Wages                       *string
		Accrued, Payable, PerYear   string
		Eligible                    bool
		Projection                  []point
	}
	m := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/gratuity", a, nil), 200)

	// The same figures as payroll's liability report on the same day.
	report := apitest.JSON[struct {
		Rows []struct {
			Employee                   struct{ Code string }
			Wages, Accrued, Payable    string
			ServiceYears, YearsCounted int
		}
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/gratuity?asOf="+m.AsOf, k.pay, nil), 200)
	var found bool
	for _, r := range report.Rows {
		if r.Employee.Code != "ATS-000001" {
			continue
		}
		found = true
		if m.Wages == nil || *m.Wages != r.Wages || m.Accrued != r.Accrued || m.Payable != r.Payable || m.YearsCounted != r.YearsCounted || m.ServiceYears != r.ServiceYears {
			t.Fatalf("mine %+v, report %+v", m, r)
		}
	}
	if !found {
		t.Fatal("Asha is not in the report")
	}
	// Asha joined on 5 Jan 2026: not yet eligible, payable from 5 Jan 2031.
	if m.Eligible || m.Payable != "0.00" || m.JoiningDate != "2026-01-05" || m.EligibleFrom != "2031-01-05" || m.Rule.MinYears != 5 || m.Rule.FixedTermMinYears != 1 {
		t.Fatalf("not yet eligible: %+v", m)
	}
	wages := statutory.Paise(money(t, *m.Wages))
	rules := statutory.Defaults()
	on, _ := time.Parse(time.DateOnly, m.AsOf)
	one, _ := rules.Gratuity(wages, 1, 0, false, on)
	if m.PerYear != one.Formula.String() || len(m.Projection) != 3 {
		t.Fatalf("per year %s, want %s; projection %+v", m.PerYear, one.Formula, m.Projection)
	}
	// Asha's projection is 2, 4 and 6 counted years: nothing is payable before five (Codex IMP-110).
	for i, years := range []int{m.YearsCounted + 1, m.YearsCounted + 3, m.YearsCounted + 5} {
		g, _ := rules.Gratuity(wages, years, 0, false, on)
		if m.Projection[i].Years != years || m.Projection[i].Payable != g.Amount.String() {
			t.Fatalf("projection %d: %+v, want %d years %s", i, m.Projection[i], years, g.Amount)
		}
	}
	if m.Projection[0].Payable != "0.00" || m.Projection[2].Payable == "0.00" {
		t.Fatalf("projection before and after five years: %+v", m.Projection)
	}

	type estimate struct {
		ServiceYears, ServiceMonths, YearsCounted, NeedYears int
		Eligible, Capped, FixedTerm                          bool
		Wages, Formula, Payable                              string
	}
	est := func(q string, want int) estimate {
		t.Helper()
		var out estimate
		r := e.Do(http.MethodGet, "/api/v1/me/gratuity/estimate?"+q, a, nil)
		if want != 200 {
			apitest.Status(t, r, want, q)
			return out
		}
		return apitest.JSON[estimate](t, r, 200)
	}
	// Five years to the day after joining less four days: 5 years 0 months, eligible.
	x := est("exitDate=2031-02-01", 200)
	g5, _ := rules.Gratuity(wages, 5, 0, false, on)
	if !x.Eligible || x.ServiceYears != 5 || x.ServiceMonths != 0 || x.YearsCounted != 5 || x.NeedYears != 5 || x.Payable != g5.Amount.String() || x.Wages != *m.Wages {
		t.Fatalf("five years: %+v, want %s", x, g5.Amount)
	}
	// Fixed-term staff qualify after one year; permanent staff do not.
	if x = est("exitDate=2027-03-01", 200); x.Eligible || x.Payable != "0.00" || x.ServiceYears != 1 || x.ServiceMonths != 1 {
		t.Fatalf("permanent, a year: %+v", x)
	}
	if x = est("exitDate=2027-03-01&fixedTerm=true", 200); !x.Eligible || x.NeedYears != 1 || !x.FixedTerm || x.Payable == "0.00" {
		t.Fatalf("fixed-term, a year: %+v", x)
	}
	// Other wages, and the ceiling.
	if x = est("exitDate=2056-01-05&wages=900000.00", 200); !x.Capped || x.Payable != "2000000.00" || x.Formula == "2000000.00" {
		t.Fatalf("capped: %+v", x)
	}
	est("exitDate=2025-12-31", 422)
	est("exitDate=2031-02-01&wages=0.00", 422)
	est("exitDate=soon", 422) // the API answers a malformed query value as a field error
}
