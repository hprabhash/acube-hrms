package statutory

import (
	"testing"
	"time"
)

func day(s string) time.Time {
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		panic(err)
	}
	return t
}

func eq(t *testing.T, what string, got, want Paise) {
	t.Helper()
	if got != want {
		t.Errorf("%s = %s, want %s", what, got, want)
	}
}

func TestPaiseString(t *testing.T) {
	if s := Rupees(1234).String(); s != "1234.00" {
		t.Fatalf("got %s", s)
	}
	if s := Paise(5).String(); s != "0.05" {
		t.Fatalf("got %s", s)
	}
	if s := Paise(-150).String(); s != "-1.50" {
		t.Fatalf("got %s", s)
	}
}

func TestCodeWagesAddsBackExclusionsAboveHalf(t *testing.T) {
	// Basic 20,000, allowances 30,000: allowances exceed half of 50,000 by 5,000.
	eq(t, "wages", CodeWages(Rupees(20000), Rupees(30000), 5000), Rupees(25000))
	// Allowances within half: wages are basic only.
	eq(t, "wages", CodeWages(Rupees(30000), Rupees(20000), 5000), Rupees(30000))
}

func TestPFUsesTheCeilingInForceOnTheWageDate(t *testing.T) {
	d := Defaults()
	// Before 17 Sep 2026 the ceiling is 15,000.
	pf, err := d.PF(Rupees(40000), day("2026-08-31"))
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "employee", pf.Employee, Rupees(1800))
	eq(t, "EPS", pf.EPS, Rupees(1250))
	eq(t, "employer EPF", pf.EmployerEPF, Rupees(550))
	eq(t, "EDLI", pf.EDLI, Rupees(75))
	eq(t, "wages used", pf.Wages, Rupees(15000))
	if pf.Version.Source.Tag == "" {
		t.Error("the version carries no source")
	}
	// From 17 Sep 2026 the ceiling is 25,000 (S.O. 5109(E)).
	pf, _ = d.PF(Rupees(40000), day("2026-09-17"))
	eq(t, "employee", pf.Employee, Rupees(3000))
	eq(t, "EPS", pf.EPS, Rupees(2083))
	eq(t, "employer EPF", pf.EmployerEPF, Rupees(917))
	eq(t, "EDLI", pf.EDLI, Rupees(125))
	// Below the ceiling, the actual wages; each part rounded to the rupee.
	pf, _ = d.PF(Paise(1812345), day("2026-12-01"))
	eq(t, "employee", pf.Employee, Rupees(2175))
	eq(t, "EPS", pf.EPS, Rupees(1510))
	eq(t, "employer EPF", pf.EmployerEPF, Rupees(665))
}

func TestPFRefusesDatesBeforeAnyVersion(t *testing.T) {
	if _, err := Defaults().PF(Rupees(10000), day("2020-01-01")); err == nil {
		t.Fatal("expected no rule version before the Labour Codes")
	}
}

func TestESIRoundsUpAndAppliesOnlyWhenCovered(t *testing.T) {
	d := Defaults()
	esi, err := d.ESI(Paise(1850050), true, day("2026-12-01"))
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "employee", esi.Employee, Rupees(139)) // 138.75 rounded up
	eq(t, "employer", esi.Employer, Rupees(602)) // 601.27 rounded up
	esi, _ = d.ESI(Rupees(30000), false, day("2026-12-01"))
	eq(t, "not covered", esi.Employee+esi.Employer, 0)
}

func TestESICoverageAtThePeriodStart(t *testing.T) {
	d := Defaults()
	cases := []struct {
		gross    Paise
		disabled bool
		want     bool
	}{
		{Rupees(21000), false, true},
		{Rupees(21001), false, false},
		{Rupees(25000), true, true},
		{Rupees(25001), true, false},
	}
	for _, c := range cases {
		got, err := d.ESICovered(c.gross, c.disabled, day("2026-10-01"))
		if err != nil || got != c.want {
			t.Errorf("ESICovered(%s, %v) = %v, %v; want %v", c.gross, c.disabled, got, err, c.want)
		}
	}
	from, to := ESIPeriod(day("2026-12-15"))
	if !from.Equal(day("2026-10-01")) || !to.Equal(day("2027-03-31")) {
		t.Errorf("period %v – %v", from, to)
	}
	from, to = ESIPeriod(day("2026-04-01"))
	if !from.Equal(day("2026-04-01")) || !to.Equal(day("2026-09-30")) {
		t.Errorf("period %v – %v", from, to)
	}
}

func TestProfessionalTax(t *testing.T) {
	d := Defaults()
	cases := []struct {
		state  string
		gross  Paise
		month  time.Month
		female bool
		want   Paise
	}{
		{"MH", Rupees(7500), time.March, false, 0},
		{"MH", Rupees(9000), time.March, false, Rupees(175)},
		{"MH", Rupees(30000), time.March, false, Rupees(200)},
		{"MH", Rupees(30000), time.February, false, Rupees(300)},
		{"MH", Rupees(20000), time.March, true, 0},
		{"MH", Rupees(26000), time.February, true, Rupees(300)},
		{"KA", Rupees(24999), time.March, false, 0},
		{"KA", Rupees(25000), time.March, false, Rupees(200)},
		{"KA", Rupees(40000), time.February, false, Rupees(300)},
		{"TS", Rupees(15000), time.March, false, 0},
		{"TS", Rupees(18000), time.March, false, Rupees(150)},
		{"TS", Rupees(20001), time.February, false, Rupees(200)},
	}
	for _, c := range cases {
		got, err := d.PTMonthly(c.state, c.gross, c.month, PTPerson{Female: c.female}, day("2026-12-01"))
		if err != nil {
			t.Errorf("%s %s: %v", c.state, c.gross, err)
			continue
		}
		eq(t, c.state+" "+c.gross.String()+" "+c.month.String(), got, c.want)
	}
	if _, err := d.PTMonthly("TN", Rupees(30000), time.March, PTPerson{}, day("2026-12-01")); err == nil {
		t.Error("Tamil Nadu is half-yearly; a monthly amount must be refused")
	}
	if _, err := d.PTMonthly("XX", Rupees(30000), time.March, PTPerson{}, day("2026-12-01")); err == nil {
		t.Error("an unconfigured state must be refused, not taxed at zero")
	}
}

func TestChennaiHalfYearlyProfessionalTax(t *testing.T) {
	d := Defaults()
	cases := map[Paise]Paise{
		Rupees(21000):  0,
		Rupees(21001):  Rupees(180),
		Rupees(45000):  Rupees(425),
		Rupees(60000):  Rupees(930),
		Rupees(75000):  Rupees(1025),
		Rupees(75001):  Rupees(1250),
		Rupees(900000): Rupees(1250),
	}
	for income, want := range cases {
		got, err := d.PTHalfYearly("TN-CHENNAI", income, PTPerson{}, day("2026-12-01"))
		if err != nil {
			t.Fatal(err)
		}
		eq(t, "half-yearly "+income.String(), got, want)
	}
}

func TestLabourWelfareFund(t *testing.T) {
	d := Defaults()
	lwf, err := d.LWF("MH", time.June, day("2026-06-30"))
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "MH June employee", lwf.Employee, Rupees(25))
	eq(t, "MH June employer", lwf.Employer, Rupees(75))
	lwf, _ = d.LWF("MH", time.July, day("2026-07-31"))
	eq(t, "MH July", lwf.Employee+lwf.Employer, 0)
	lwf, _ = d.LWF("KA", time.December, day("2026-12-31"))
	eq(t, "KA December", lwf.Employee, Rupees(50))
	eq(t, "KA December employer", lwf.Employer, Rupees(100))
	lwf, _ = d.LWF("TN", time.December, day("2026-12-31"))
	eq(t, "TN December", lwf.Employee, Rupees(20))
	if lwf.Version.Source.Tag != TagConflict || lwf.Version.Source.Alternative == "" {
		t.Error("Tamil Nadu's conflicting sources must be carried with the value")
	}
}

// Completed service counts a month only once its day of the month is reached, as AgeOn does
// for years (IMP-103 Codex review: month ends and leap days).
func TestCompletedService(t *testing.T) {
	for _, c := range []struct {
		from, to      string
		years, months int
	}{
		{"2020-06-01", "2026-12-14", 6, 6},
		{"2020-06-01", "2025-05-31", 4, 11},
		{"2020-06-01", "2025-06-01", 5, 0},
		{"2026-01-31", "2026-02-28", 0, 0},
		{"2026-01-31", "2026-03-01", 0, 1},
		{"2026-01-31", "2026-03-31", 0, 2},
		{"2020-02-29", "2025-02-28", 4, 11},
		{"2020-02-29", "2025-03-01", 5, 0},
		{"2020-02-29", "2024-02-29", 4, 0},
		{"2026-12-14", "2026-12-14", 0, 0},
		{"2026-12-15", "2026-12-14", 0, 0},
	} {
		y, m := CompletedService(day(c.from), day(c.to))
		if y != c.years || m != c.months {
			t.Errorf("%s to %s: %d y %d m, want %d y %d m", c.from, c.to, y, m, c.years, c.months)
		}
	}
}

func TestGratuity(t *testing.T) {
	d := Defaults()
	// 6 years 7 months: the part above six months counts as a year.
	g, err := d.Gratuity(Rupees(52000), 6, 7, false, day("2026-12-01"))
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "amount", g.Amount, Rupees(210000)) // 52,000 × 15 / 26 × 7
	if !g.Eligible {
		t.Error("eligible after five years")
	}
	g, _ = d.Gratuity(Rupees(52000), 4, 11, false, day("2026-12-01"))
	if g.Eligible || g.Amount != 0 {
		t.Error("not eligible before five years")
	}
	g, _ = d.Gratuity(Rupees(52000), 1, 2, true, day("2026-12-01"))
	if !g.Eligible {
		t.Error("fixed-term employees are eligible after one year")
	}
	eq(t, "fixed term", g.Amount, Rupees(30000))
	g, _ = d.Gratuity(Rupees(900000), 30, 0, false, day("2026-12-01"))
	eq(t, "tax-free part", g.TaxFree, Rupees(2000000))
	// s.53(3): the amount itself stops at the notified ceiling (₹20 lakh, provisional; IMP-103).
	eq(t, "capped at the ceiling", g.Amount, Rupees(2000000))
	eq(t, "uncapped formula", g.Formula, Rupees(15576923)) // 9,00,000 × 15 / 26 × 30
	// Below five years nothing is payable on resignation, but the accrued pro-rata figure is.
	g, _ = d.Gratuity(Rupees(52000), 4, 11, false, day("2026-12-01"))
	eq(t, "accrued below five years", g.Accrued, Rupees(150000)) // 52,000 × 15 / 26 × 5
	eq(t, "payable below five years", g.Amount, 0)
}

func TestBonus(t *testing.T) {
	d := Defaults()
	b, err := d.Bonus(Rupees(18000), 0, 833, 12, day("2026-12-01"))
	if err != nil {
		t.Fatal(err)
	}
	if !b.Eligible {
		t.Fatal("eligible at or below 21,000")
	}
	eq(t, "bonus", b.Amount, Rupees(6997)) // 7,000 × 12 × 8.33%
	b, _ = d.Bonus(Rupees(18000), Rupees(12000), 2000, 12, day("2026-12-01"))
	eq(t, "on the minimum wage", b.Amount, Rupees(28800))
	b, _ = d.Bonus(Rupees(21001), 0, 833, 12, day("2026-12-01"))
	if b.Eligible || b.Amount != 0 {
		t.Error("not eligible above 21,000")
	}
	if _, err := d.Bonus(Rupees(18000), 0, 2100, 12, day("2026-12-01")); err == nil {
		t.Error("a rate above 20% must be refused")
	}
	if _, err := d.Bonus(Rupees(18000), 0, 800, 12, day("2026-12-01")); err == nil {
		t.Error("a rate below 8.33% must be refused")
	}
}
