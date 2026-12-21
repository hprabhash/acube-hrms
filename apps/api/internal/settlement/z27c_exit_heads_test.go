package settlement

import (
	"errors"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-27c (owner decisions D-14 and D-10; PAYROLL_STATUTORY_SOURCES section 13): the settlement's
// statutory heads, from the exit_compensation rule in force on the LWD. The fixture's code wages are
// 30,000 (fixed gross 60,000); it joined 1 Jun 2024, so 2 years 7 months at the LWD of 20 Jan 2027.
func exitRule(t *testing.T) *statutory.ExitCompensationRule {
	t.Helper()
	r, err := statutory.Defaults().ExitCompensation(day("2027-01-20"))
	if err != nil {
		t.Fatal(err)
	}
	return &r
}

func heads(t *testing.T, edit func(*Input)) (Result, error) {
	t.Helper()
	in := base()
	in.ExitRule = exitRule(t)
	edit(&in)
	return Compute(statutory.Defaults(), in, DefaultSettings())
}

func mustHeads(t *testing.T, edit func(*Input)) Result {
	t.Helper()
	r, err := heads(t, edit)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func amountOf(r Result, code string) Paise {
	if l := lineOf(r, code); l != nil {
		return l.Amount
	}
	return -1
}

// IR Code s.70(b): 15 days' average pay a year, a part above six months counting: 30,000 ÷ 26 × 15 × 3
// = 51,923; the employer's 15 days into the re-skilling fund (s.83) is a note, 17,308. Tax-free up to
// 5 lakh, so no TDS income from it.
func TestRetrenchmentCompensation(t *testing.T) {
	r := mustHeads(t, func(in *Input) { in.Type, in.Retrenchment = Termination, true })
	if got := amountOf(r, CodeRetrenchment); got != rs(51923) {
		t.Fatalf("retrenchment %s: %v", got, summary(r))
	}
	if l := lineOf(r, CodeRetrenchment); l.Kind != Earning || l.Wage || !strings.Contains(l.Basis, "s.70(b)") || !strings.Contains(l.Basis, "2y 7m") {
		t.Errorf("line %+v", l)
	}
	if l := lineOf(r, CodeReskillingFund); l == nil || l.Kind != Info || l.Amount != rs(17308) || !strings.Contains(l.Basis, "s.83") {
		t.Errorf("re-skilling fund %+v", l)
	}
	if got := TaxableIncome(r, DefaultSettings(), map[string]bool{"BASIC": true, "HRA": true, "SPECIAL": true}, 0); got != rs(38709) {
		t.Errorf("taxable %s, want the salary only", got)
	}
	// Under a year's service and under 240 days worked: none, and the note says why.
	r = mustHeads(t, func(in *Input) {
		in.Type, in.Retrenchment, in.Joined = Termination, true, day("2026-03-01")
		in.FifthYearDaysWorked = ptr(200)
	})
	if amountOf(r, CodeRetrenchment) != -1 || lineOf(r, CodeRetrenchmentNotDue) == nil {
		t.Errorf("under a year: %v", summary(r))
	}
	// 240 days worked in the twelve months is a year (s.66): 30,000 ÷ 26 × 15 × 1 = 17,308.
	r = mustHeads(t, func(in *Input) {
		in.Type, in.Retrenchment, in.Joined = Termination, true, day("2026-03-01")
		in.FifthYearDaysWorked = ptr(240)
	})
	if got := amountOf(r, CodeRetrenchment); got != rs(17308) {
		t.Errorf("240 days: %s %v", got, summary(r))
	}
	// Not a retrenchment: nothing.
	if r := mustHeads(t, func(in *Input) { in.Type = Termination }); amountOf(r, CodeRetrenchment) != -1 || lineOf(r, CodeReskillingFund) != nil {
		t.Errorf("a plain termination: %v", summary(r))
	}
}

func TestTheEntriesAreForATermination(t *testing.T) {
	for name, edit := range map[string]func(*Input){
		"retrenchment on a resignation": func(in *Input) { in.Retrenchment = true },
		"misconduct on a retirement":    func(in *Input) { in.Type, in.Misconduct = Retirement, true },
		"both":                          func(in *Input) { in.Type, in.Retrenchment, in.Misconduct = Termination, true, true },
	} {
		if _, err := heads(t, edit); !errors.Is(err, ErrInput) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

// Code on Wages ss.26, 27: code wages of 15,000 are within the 21,000 limit; the calculation base is
// 7,000, at the minimum 8.33%: 7,000 × 12 × 8.33% = 6,997 a year, for 295 of the accounting year's 365
// days to the LWD: 5,655.
func TestProportionateStatutoryBonus(t *testing.T) {
	low := func(in *Input) {
		in.Salary = []payrun.Pay{
			{Component: payrun.Component{ID: "c1", Code: "BASIC", Name: "BASIC", Kind: payrun.Earning, Class: payrun.ClassWages, Taxable: true}, Amount: rs(15000)},
			{Component: payrun.Component{ID: "c2", Code: "HRA", Name: "HRA", Kind: payrun.Earning, Class: payrun.ClassExcluded, Taxable: true}, Amount: rs(3000)},
		}
		in.PersonsEmployed = 25
	}
	r := mustHeads(t, low)
	if got := amountOf(r, CodeStatutoryBonus); got != rs(5655) {
		t.Fatalf("bonus %s: %v", got, summary(r))
	}
	if l := lineOf(r, CodeStatutoryBonus); l.Wage || !strings.Contains(l.Basis, "295 of 365 days") || !strings.Contains(l.Basis, "8.33%") {
		t.Errorf("line %+v", l)
	}
	if got := TaxableIncome(r, DefaultSettings(), map[string]bool{}, 0); got != rs(5655) {
		t.Errorf("taxable %s, want the bonus", got)
	}
	for name, edit := range map[string]func(*Input){
		"fewer than 20 persons": func(in *Input) { low(in); in.PersonsEmployed = 19 },
		"wages above the limit": func(in *Input) { in.PersonsEmployed = 25 },
		"under 30 days worked":  func(in *Input) { low(in); in.Joined = day("2027-01-01") },
		"dismissed (s.29)":      func(in *Input) { low(in); in.Type, in.Misconduct = Termination, true },
		"no rule on the LWD":    func(in *Input) { low(in); in.ExitRule = nil },
	} {
		if r := mustHeads(t, edit); amountOf(r, CodeStatutoryBonus) != -1 {
			t.Errorf("%s: %v", name, summary(r))
		}
	}
	if r := mustHeads(t, func(in *Input) { low(in); in.Type, in.Misconduct = Termination, true }); lineOf(r, CodeBonusWithheld) == nil {
		t.Errorf("the withheld bonus is not noted: %v", summary(r))
	}
}

// Telangana S&E Act s.47: 15 days' average wages a year, a half year or more counting: 60,000 earned
// over 22 days worked × 15 × 3 = 1,22,727; fixed gross ÷ 26 when the previous month is not known:
// 1,03,846. Set off against like leave encashment; not where gratuity is paid (s.47(5)).
func TestTelanganaServiceCompensation(t *testing.T) {
	ts := func(in *Input) { in.Telangana, in.PrevEarnings, in.PrevDaysWorked = true, rs(60000), 2200 }
	r := mustHeads(t, ts)
	if got := amountOf(r, CodeServiceCompensation); got != rs(122727) {
		t.Fatalf("compensation %s: %v", got, summary(r))
	}
	if l := lineOf(r, CodeServiceCompensation); l.Wage || !strings.Contains(l.Basis, "s.47") {
		t.Errorf("line %+v", l)
	}
	if got := amountOf(mustHeads(t, func(in *Input) { in.Telangana = true }), CodeServiceCompensation); got != rs(103846) {
		t.Errorf("fixed gross ÷ 26: %s", got)
	}
	// Death waives the year: joined 1 Jun 2026, 7 months: one year counted, 60,000 ÷ 22 × 15 = 40,909.
	// Death also waives gratuity's minimum service, so gratuity is paid and s.47(5) leaves it a note.
	if l := lineOf(mustHeads(t, func(in *Input) { ts(in); in.Type, in.Joined = Death, day("2026-06-01") }), CodeServiceCompensationNotDue); l == nil || l.Amount != rs(40909) {
		t.Errorf("death: %+v", l)
	}
	for name, edit := range map[string]func(*Input){
		"not in Telangana":           func(in *Input) { ts(in); in.Telangana = false },
		"under a year":               func(in *Input) { ts(in); in.Joined = day("2026-06-01") },
		"end of contract":            func(in *Input) { ts(in); in.Type = EndOfContract },
		"dismissed for misconduct":   func(in *Input) { ts(in); in.Type, in.Misconduct = Termination, true },
		"gratuity is paid (s.47(5))": func(in *Input) { ts(in); in.Joined = day("2020-01-01") },
	} {
		if r := mustHeads(t, edit); amountOf(r, CodeServiceCompensation) != -1 {
			t.Errorf("%s: %v", name, summary(r))
		}
	}
	if r := mustHeads(t, func(in *Input) { ts(in); in.Joined = day("2020-01-01") }); lineOf(r, CodeServiceCompensationNotDue) == nil {
		t.Errorf("s.47(5) is not noted: %v", summary(r))
	}
}
