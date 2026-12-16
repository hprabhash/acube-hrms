package settlement

import (
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

func lineOf(r Result, code string) *Line {
	for i := range r.Lines {
		if r.Lines[i].Code == code {
			return &r.Lines[i]
		}
	}
	return nil
}

// IMP-154 (owner decision 2026-12-16, F2): earned leave is encashed at the higher of fixed gross
// ÷ 26 and the previous month's daily average earnings; the setting switches back to gross ÷ 26.
func TestEncashmentRateHigherOfBoth(t *testing.T) {
	rules := statutory.Defaults()
	s := DefaultSettings()
	if s.EncashmentRate.Value != EncashHigherOfBoth || !strings.Contains(s.EncashmentRate.Source, "F2") {
		t.Fatalf("default rate: %+v", s.EncashmentRate)
	}
	in := base() // fixed gross 60,000; 10 days of earned leave: 23,077 at gross ÷ 26
	r, err := Compute(rules, in, s)
	if err != nil {
		t.Fatal(err)
	}
	if l := lineOf(r, CodeLeaveEncashment); l == nil || l.Amount != rs(23077) {
		t.Fatalf("without the previous month, gross ÷ 26: %+v", l)
	}
	// 66,000 earned over 22 days worked: 3,000 a day, higher than 2,307.69.
	in.PrevEarnings, in.PrevDaysWorked = rs(66000), 2200
	if r, err = Compute(rules, in, s); err != nil {
		t.Fatal(err)
	}
	l := lineOf(r, CodeLeaveEncashment)
	if l == nil || l.Amount != rs(30000) || !strings.Contains(l.Basis, "Previous month's earnings") {
		t.Fatalf("the daily average when higher: %+v", l)
	}
	// Lower than gross ÷ 26: gross ÷ 26 stays.
	in.PrevEarnings = rs(40000)
	if r, err = Compute(rules, in, s); err != nil {
		t.Fatal(err)
	}
	if l := lineOf(r, CodeLeaveEncashment); l == nil || l.Amount != rs(23077) {
		t.Fatalf("gross ÷ 26 when higher: %+v", l)
	}
	// The setting changed to gross ÷ 26 only: the average is ignored.
	in.PrevEarnings = rs(66000)
	s.EncashmentRate.Value = EncashGross26
	if r, err = Compute(rules, in, s); err != nil {
		t.Fatal(err)
	}
	if l := lineOf(r, CodeLeaveEncashment); l == nil || l.Amount != rs(23077) {
		t.Fatalf("gross ÷ 26 only: %+v", l)
	}
	s.EncashmentRate.Value = "nonsense"
	if _, err := Compute(rules, in, s); err == nil {
		t.Fatal("an unknown rate is refused")
	}
}

// IMP-154 (F2; Karnataka S&CE s.15(5)): sick leave due is paid to someone discharged while on
// sick leave, at the encashment rate, and taxed as pay.
func TestSickLeavePaidOnDischarge(t *testing.T) {
	rules := statutory.Defaults()
	in := base()
	in.Type = Termination
	in.SickLeave = 500
	r, err := Compute(rules, in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	l := lineOf(r, CodeSickLeavePay)
	if l == nil || l.Amount != rs(11538) || !strings.Contains(l.Basis, "s.15(5)") {
		t.Fatalf("sick leave due: %+v", l)
	}
	if got := TaxableIncome(Result{Lines: []Line{*l}}, DefaultSettings(), nil, 0); got != rs(11538) {
		t.Fatalf("taxed as pay: %s", got)
	}
	in.SickLeave = 0
	if r, err = Compute(rules, in, DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	if lineOf(r, CodeSickLeavePay) != nil {
		t.Fatal("no sick leave due, no line")
	}
}
