package payrun

import (
	"errors"
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

var (
	bonus   = Component{ID: "c-bonus", Code: "BONUS", Name: "Diwali bonus", Kind: Earning, Class: ClassExcluded, Taxable: true}
	arrears = Component{ID: "c-arr", Code: "ARREARS", Name: "Basic arrears", Kind: Earning, Class: ClassWages, Taxable: true}
)

func annualTax(t *testing.T, gross Paise) Paise {
	t.Helper()
	r, err := st.Defaults().AnnualTax(st.TaxInput{Regime: st.RegimeNew, GrossSalary: gross, Age: 30, TaxYearStart: day("2026-04-01")})
	if err != nil {
		t.Fatal(err)
	}
	return r.Total
}

func offCycle(t *testing.T, e Employee, projection Paise) Line {
	t.Helper()
	l, err := ComputeOffCycle(st.Defaults(), nov, base(), e, projection, true)
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func bonusOnly(pays ...Pay) Employee {
	e := worker()
	e.Born = ptr(day("1996-01-01"))
	e.Salary = nil
	e.Variable = pays
	return e
}

// IMP-092: a bonus outside the monthly run. Gross is the one-time earnings, unprorated; TDS
// is the tax on the extra income at the margin of the year's projection; no ESI, PT or LWF.
func TestOffCycleBonusIsTaxedAtTheMargin(t *testing.T) {
	l := offCycle(t, bonusOnly(Pay{bonus, st.Rupees(100000)}), st.Rupees(1200000))
	eq(t, "error", l.Error, "")
	eq(t, "gross", l.Gross, st.Rupees(100000))
	eq(t, "variable earnings", l.VariableEarnings, st.Rupees(100000))
	eq(t, "monthly earnings", l.MonthlyEarnings, Paise(0))
	want := annualTax(t, st.Rupees(1300000)) - annualTax(t, st.Rupees(1200000))
	if want <= 0 {
		t.Fatalf("the fixture should owe tax at the margin: %d", want)
	}
	eq(t, "tds", l.TDS, want)
	eq(t, "projected taxable", l.ProjectedTaxable, st.Rupees(1300000))
	eq(t, "pf (bonus is not PF wages)", l.PF.Employee, Paise(0))
	eq(t, "esi", l.ESIEmployee, Paise(0))
	eq(t, "pt", l.PT, Paise(0))
	eq(t, "lwf", l.LWFEmployee, Paise(0))
	eq(t, "net", l.Net, st.Rupees(100000)-want)
	eq(t, "period days (no proration)", l.PeriodDays, 30)
	eq(t, "paid tenths", l.PaidTenths, int64(300))
}

func TestOffCycleWagesArrearsBearProvidentFund(t *testing.T) {
	l := offCycle(t, bonusOnly(Pay{arrears, st.Rupees(10000)}), st.Rupees(300000))
	pf, err := st.Defaults().PF(st.Rupees(10000), lastDay(nov))
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "pf employee", l.PF.Employee, pf.Employee)
	eq(t, "pf item", item(l, "EPF"), pf.Employee)
	eq(t, "tds below the threshold", l.TDS, Paise(0))
	eq(t, "net", l.Net, st.Rupees(10000)-pf.Employee)
}

func TestOffCycleWithoutProjectionUsesTheYearSoFar(t *testing.T) {
	e := bonusOnly(Pay{bonus, st.Rupees(100000)})
	e.YTD.Taxable = st.Rupees(1200000)
	l := offCycle(t, e, 0)
	eq(t, "tds", l.TDS, annualTax(t, st.Rupees(1300000))-annualTax(t, st.Rupees(1200000)))
}

func TestOffCycleDeductionAndProblems(t *testing.T) {
	l := offCycle(t, bonusOnly(Pay{bonus, st.Rupees(5000)}, Pay{oneoff, st.Rupees(1000)}), 0)
	eq(t, "gross", l.Gross, st.Rupees(5000))
	eq(t, "deductions", l.Deductions, st.Rupees(1000))
	eq(t, "net", l.Net, st.Rupees(4000))

	l = offCycle(t, bonusOnly(Pay{oneoff, st.Rupees(1000)}), 0)
	eq(t, "a deduction alone", l.Error, ErrNegativeNet)

	e := bonusOnly(Pay{bonus, st.Rupees(5000)})
	e.HasBank = false
	eq(t, "no bank", offCycle(t, e, 0).Error, ErrNoBank)
	e.Held = true
	l = offCycle(t, e, 0)
	eq(t, "held, no bank", l.Error, "")
	eq(t, "held flag", len(l.Flags) == 1 && l.Flags[0] == FlagHeld, true)
}

func TestOffCycleRefusesWhatItDoesNotPay(t *testing.T) {
	e := bonusOnly()
	if _, err := ComputeOffCycle(st.Defaults(), nov, base(), e, 0, true); !errors.Is(err, ErrInput) {
		t.Fatalf("nobody with no one-time pay is in an off-cycle run: %v", err)
	}
	e = bonusOnly(Pay{bonus, st.Rupees(1)})
	e.LOPTenths = 10
	if _, err := ComputeOffCycle(st.Defaults(), nov, base(), e, 0, true); !errors.Is(err, ErrInput) {
		t.Fatalf("loss of pay belongs to the monthly run: %v", err)
	}
}

// The projection an off-cycle bonus is taxed against: what approved runs paid this tax year,
// plus the regular taxable salary for each month still to be paid, this month included
// unless its monthly run is already approved.
func TestOffCycleProjection(t *testing.T) {
	e := worker() // ₹50,000 a month, all taxable
	e.YTD.Taxable = st.Rupees(350000)
	eq(t, "November not yet paid: Nov to Mar", OffCycleProjection(nov, e, false), st.Rupees(350000+5*50000))
	eq(t, "November paid: Dec to Mar", OffCycleProjection(nov, e, true), st.Rupees(350000+4*50000))
	e.Exited = ptr(day("2026-12-31"))
	eq(t, "leaving in December", OffCycleProjection(nov, e, true), st.Rupees(350000+50000))
	e.Salary = nil
	eq(t, "no salary: the year so far", OffCycleProjection(nov, e, false), st.Rupees(350000))
}
