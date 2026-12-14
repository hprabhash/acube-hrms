package payrun

import (
	"testing"
	"time"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

func day(s string) time.Time {
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		panic(err)
	}
	return t
}

func ptr[T any](v T) *T { return &v }

var (
	basic   = Component{ID: "c-basic", Code: "BASIC", Name: "Basic", Kind: Earning, Class: ClassWages, Taxable: true}
	hra     = Component{ID: "c-hra", Code: "HRA", Name: "House rent allowance", Kind: Earning, Class: ClassExcluded, Taxable: true}
	special = Component{ID: "c-spl", Code: "SPECIAL", Name: "Special allowance", Kind: Earning, Class: ClassExcluded, Taxable: true}
	comm    = Component{ID: "c-comm", Code: "COMM", Name: "Commission", Kind: Earning, Class: ClassExcluded, Taxable: true}
	oneoff  = Component{ID: "c-ded", Code: "ONEOFF", Name: "One-time deduction", Kind: Deduction, Class: ClassNone}
)

// fifty is a ₹50,000 a month salary: basic half, HRA and special allowance a quarter each.
func fifty() []Pay {
	return []Pay{{basic, st.Rupees(25000)}, {hra, st.Rupees(12500)}, {special, st.Rupees(12500)}}
}

var nov = day("2026-11-01")

func base() Settings {
	return Settings{Basis: Calendar, PF: true, ESI: true, PTCode: "KA", Regime: st.RegimeNew}
}

func worker() Employee {
	return Employee{ID: "e1", Joined: day("2024-04-01"), Salary: fifty(), HasBank: true}
}

func compute(t *testing.T, s Settings, e Employee, period time.Time) Line {
	t.Helper()
	l, err := Compute(st.Defaults(), period, s, e)
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func eq[T comparable](t *testing.T, what string, got, want T) {
	t.Helper()
	if got != want {
		t.Errorf("%s = %v, want %v", what, got, want)
	}
}

func item(l Line, code string) Paise {
	for _, i := range l.Items {
		if i.Code == code {
			return i.Amount
		}
	}
	return -1
}

func TestFullMonth(t *testing.T) {
	l := compute(t, base(), worker(), nov)
	eq(t, "error", l.Error, "")
	eq(t, "period days", l.PeriodDays, 30)
	eq(t, "paid tenths", l.PaidTenths, int64(300))
	eq(t, "gross", l.Gross, st.Rupees(50000))
	eq(t, "basic", item(l, "BASIC"), st.Rupees(25000))
	// PF wages ₹25,000 (excluded share exactly 50%), at the ₹25,000 ceiling: 12% = ₹3,000.
	eq(t, "pf employee", l.PF.Employee, st.Rupees(3000))
	eq(t, "pf item", item(l, "EPF"), st.Rupees(3000))
	eq(t, "eps", l.PF.EPS, st.Rupees(2083))
	eq(t, "employer epf", l.PF.EmployerEPF, st.Rupees(917))
	eq(t, "esi employee (not covered above ₹21,000)", l.ESIEmployee, Paise(0))
	eq(t, "pt (KA, ₹25,000 and above)", l.PT, st.Rupees(200))
	eq(t, "tds (projected ₹2,50,000)", l.TDS, Paise(0))
	eq(t, "deductions", l.Deductions, st.Rupees(3200))
	eq(t, "net", l.Net, st.Rupees(46800))
	eq(t, "taxable", l.Taxable, st.Rupees(50000))
	if len(l.Flags) != 0 {
		t.Errorf("flags = %v, want none", l.Flags)
	}
}

func TestJoinerProrated(t *testing.T) {
	e := worker()
	e.Joined = day("2026-11-12")
	l := compute(t, base(), e, nov)
	// Employed 19 of 30 days.
	eq(t, "paid tenths", l.PaidTenths, int64(190))
	eq(t, "basic", item(l, "BASIC"), st.Rupees(15833))
	eq(t, "hra", item(l, "HRA"), st.Rupees(7917))
	eq(t, "special", item(l, "SPECIAL"), st.Rupees(7917))
	eq(t, "gross", l.Gross, st.Rupees(31667))
	// Excluded ₹15,834 is above half of ₹31,667, so ₹0.50 counts as wages: 12% of ₹15,833.50.
	eq(t, "pf employee", l.PF.Employee, st.Rupees(1900))
	eq(t, "pt", l.PT, st.Rupees(200))
	eq(t, "net", l.Net, st.Rupees(31667-1900-200))
	eq(t, "flags", flags(l), "joiner")
}

func flags(l Line) string {
	s := ""
	for i, f := range l.Flags {
		if i > 0 {
			s += ","
		}
		s += f
	}
	return s
}

func TestLossOfPayOnFixedThirty(t *testing.T) {
	s := base()
	s.Basis = Fixed30
	e := worker()
	e.LOPTenths = 20
	l := compute(t, s, e, nov)
	eq(t, "period days", l.PeriodDays, 30)
	eq(t, "paid tenths", l.PaidTenths, int64(280))
	eq(t, "lop tenths", l.LOPTenths, int64(20))
	eq(t, "basic", item(l, "BASIC"), st.Rupees(23333))
	eq(t, "hra", item(l, "HRA"), st.Rupees(11667))
	eq(t, "gross", l.Gross, st.Rupees(46667))
	eq(t, "flags", flags(l), "lop")
}

func TestFixedTwentySixInFebruary(t *testing.T) {
	s := base()
	s.Basis = Fixed26
	e := worker()
	e.LOPTenths = 5
	l := compute(t, s, e, day("2027-02-01"))
	eq(t, "period days", l.PeriodDays, 26)
	eq(t, "paid tenths", l.PaidTenths, int64(255))
	// ₹25,000 × 25.5 / 26 = ₹24,519.23.
	eq(t, "basic", item(l, "BASIC"), st.Rupees(24519))
	eq(t, "pt (KA February)", l.PT, st.Rupees(300))
}

func TestHalfDayLeaverRoundsHalfUp(t *testing.T) {
	e := worker()
	e.Exited = ptr(day("2026-11-20"))
	l := compute(t, base(), e, nov)
	eq(t, "paid tenths", l.PaidTenths, int64(200))
	eq(t, "basic", item(l, "BASIC"), st.Rupees(16667))
	eq(t, "flags", flags(l), "leaver")
}

func TestESICovered(t *testing.T) {
	s := Settings{Basis: Calendar, ESI: true, Regime: st.RegimeNew}
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(10000)}, {special, st.Rupees(10000)}}
	l := compute(t, s, e, nov)
	eq(t, "esi employee", l.ESIEmployee, st.Rupees(150))
	eq(t, "esi employer", l.ESIEmployer, st.Rupees(650))
	eq(t, "pf off", l.PF.Employee, Paise(0))
	eq(t, "pt off", l.PT, Paise(0))
	eq(t, "net", l.Net, st.Rupees(19850))
}

func TestTDSProjectedOverTheYear(t *testing.T) {
	s := Settings{Basis: Calendar, Regime: st.RegimeNew}
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(100000)}, {special, st.Rupees(100000)}}
	e.YTD = YTD{Taxable: st.Rupees(1400000), TDS: st.Rupees(170000)}
	l := compute(t, s, e, nov)
	// Projected ₹24,00,000 less ₹75,000 standard deduction: slab tax ₹2,81,250 plus 4% cess =
	// ₹2,92,500; ₹1,22,500 still due over the five months to March.
	eq(t, "tds", l.TDS, st.Rupees(24500))
	eq(t, "tax year projection", l.ProjectedTaxable, st.Rupees(2400000))
}

func TestOldRegimeUsesSeniorSlabs(t *testing.T) {
	s := Settings{Basis: Calendar, Regime: st.RegimeOld}
	e := worker()
	e.Born = ptr(day("1965-06-01")) // 61 at the end of the tax year
	e.Salary = []Pay{{basic, st.Rupees(60000)}}
	e.YTD = YTD{Taxable: st.Rupees(420000)}
	l := compute(t, s, e, nov)
	// ₹7,20,000 less ₹50,000 = ₹6,70,000. Senior slabs: 5% of ₹2,00,000 + 20% of ₹1,70,000 =
	// ₹44,000; cess ₹1,760; ₹45,760 over five months = ₹9,152.
	eq(t, "tds", l.TDS, st.Rupees(9152))
}

func TestLeaverProjectsNoFutureMonths(t *testing.T) {
	s := Settings{Basis: Calendar, Regime: st.RegimeNew}
	e := worker()
	e.Exited = ptr(day("2026-11-30"))
	e.Salary = []Pay{{basic, st.Rupees(200000)}}
	e.YTD = YTD{Taxable: st.Rupees(1400000), TDS: st.Rupees(100000)}
	l := compute(t, s, e, nov)
	eq(t, "projection", l.ProjectedTaxable, st.Rupees(1600000))
	// ₹15,25,000 taxable: 20,000 + 40,000 + 15% of 3,25,000 = 1,08,750; cess 4,350 = 1,13,100.
	eq(t, "tds (all the rest now)", l.TDS, st.Rupees(13100))
}

func TestVariablePay(t *testing.T) {
	e := worker()
	e.Variable = []Pay{{comm, st.Rupees(5000)}, {oneoff, st.Rupees(1000)}}
	l := compute(t, base(), e, nov)
	eq(t, "commission", item(l, "COMM"), st.Rupees(5000))
	eq(t, "one-off", item(l, "ONEOFF"), st.Rupees(1000))
	eq(t, "gross", l.Gross, st.Rupees(55000))
	eq(t, "taxable", l.Taxable, st.Rupees(55000))
	eq(t, "deductions", l.Deductions, st.Rupees(3000+200+1000))
	eq(t, "net", l.Net, st.Rupees(55000-4200))
}

func TestVariableIsNotProrated(t *testing.T) {
	e := worker()
	e.Joined = day("2026-11-16")
	e.Variable = []Pay{{comm, st.Rupees(3000)}}
	l := compute(t, base(), e, nov)
	eq(t, "commission", item(l, "COMM"), st.Rupees(3000))
}

func TestNoSalary(t *testing.T) {
	e := worker()
	e.Salary = nil
	l := compute(t, base(), e, nov)
	eq(t, "error", l.Error, ErrNoSalary)
	eq(t, "gross", l.Gross, Paise(0))
	eq(t, "net", l.Net, Paise(0))
	if len(l.Items) != 0 {
		t.Errorf("items = %v, want none", l.Items)
	}
}

func TestNoBankUnlessHeld(t *testing.T) {
	e := worker()
	e.HasBank = false
	l := compute(t, base(), e, nov)
	eq(t, "error", l.Error, ErrNoBank)
	eq(t, "still computed", l.Net, st.Rupees(46800))
	e.Held = true
	l = compute(t, base(), e, nov)
	eq(t, "held: no error", l.Error, "")
	eq(t, "held flag", flags(l), "held")
	eq(t, "held is computed and taxed", l.Net, st.Rupees(46800))
}

func TestNegativeNet(t *testing.T) {
	e := worker()
	e.Variable = []Pay{{oneoff, st.Rupees(60000)}}
	l := compute(t, base(), e, nov)
	eq(t, "error", l.Error, ErrNegativeNet)
}

func TestFullLossOfPay(t *testing.T) {
	e := worker()
	e.LOPTenths = 300
	l := compute(t, base(), e, nov)
	eq(t, "paid", l.PaidTenths, int64(0))
	eq(t, "gross", l.Gross, Paise(0))
	eq(t, "pt nothing on nothing", l.PT, Paise(0))
	eq(t, "net", l.Net, Paise(0))
	eq(t, "error", l.Error, "")
}

func TestLOPBeyondDaysEmployedIsRefused(t *testing.T) {
	e := worker()
	e.Joined = day("2026-11-21") // 10 days employed
	e.LOPTenths = 105
	if _, err := Compute(st.Defaults(), nov, base(), e); err == nil {
		t.Fatal("LOP above the days employed was accepted")
	}
}

func TestNotEmployedInPeriod(t *testing.T) {
	e := worker()
	e.Joined = day("2026-12-02")
	if _, err := Compute(st.Defaults(), nov, base(), e); err == nil {
		t.Fatal("an employee who joined after the period was computed")
	}
}

func TestHalfYearlyPT(t *testing.T) {
	s := base()
	s.PTCode = "TN-CHENNAI"
	e := worker()
	l := compute(t, s, e, nov)
	eq(t, "november: not due", l.PT, Paise(0))
	e.YTD = YTD{HalfGross: st.Rupees(250000)}
	l = compute(t, s, e, day("2026-09-01"))
	want, err := st.Defaults().PTHalfYearly("TN-CHENNAI", st.Rupees(300000), st.PTPerson{}, day("2026-09-01"))
	if err != nil {
		t.Fatal(err)
	}
	if want == 0 {
		t.Fatal("the fixture should owe half-yearly tax")
	}
	eq(t, "september: on the half-year's income", l.PT, want)
}

func TestLWFInItsMonth(t *testing.T) {
	s := base()
	s.LWFState = "KA"
	l := compute(t, s, worker(), day("2026-12-01"))
	eq(t, "lwf employee", l.LWFEmployee, st.Rupees(50))
	eq(t, "lwf employer", l.LWFEmployer, st.Rupees(100))
	l = compute(t, s, worker(), nov)
	eq(t, "lwf not due", l.LWFEmployee, Paise(0))
}

func TestPeriodMustBeFirstOfMonth(t *testing.T) {
	if _, err := Compute(st.Defaults(), day("2026-11-02"), base(), worker()); err == nil {
		t.Fatal("a period not on the first was accepted")
	}
}

// The line keeps the full-month salary and the one-time earnings, so a comparison between
// months can split the change in gross exactly (IMP-091).
func TestLineKeepsMonthlySalaryAndVariableEarnings(t *testing.T) {
	e := worker()
	e.LOPTenths = 30 // three days
	e.Variable = []Pay{{comm, st.Rupees(4000)}, {oneoff, st.Rupees(500)}}
	l := compute(t, base(), e, nov)
	eq(t, "monthly earnings", l.MonthlyEarnings, st.Rupees(50000))
	eq(t, "variable earnings (the deduction is not an earning)", l.VariableEarnings, st.Rupees(4000))
	// gross = prorated salary + one-time earnings; ₹50,000 × 27/30 = ₹45,000.
	eq(t, "gross", l.Gross, st.Rupees(49000))

	none := worker()
	none.Salary = nil
	l = compute(t, base(), none, nov)
	eq(t, "no salary: monthly", l.MonthlyEarnings, Paise(0))
	eq(t, "no salary: variable", l.VariableEarnings, Paise(0))
}
