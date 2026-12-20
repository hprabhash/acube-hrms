package payrun

import (
	"errors"
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-23b (KL-101 part; owner decision D-16 (1)): unpaid leave approved, or cancelled, after a month's
// run is approved is charged, or refunded, in a later run as its own payslip line. Each earlier month
// is priced from the salary parts it was paid from, by the days each part charged then and the
// days on its dates now, less what later runs have already adjusted for it.

func adjusted(t *testing.T, months ...LeaveMonth) []LeaveAdjustment {
	t.Helper()
	a, err := LeaveAdjustments(months)
	if err != nil {
		t.Fatal(err)
	}
	return a
}

// value is what tenths of a 31-day month's salary come to, component by component.
func value(salary []Pay, tenths int64, total int64) (amount, wages, excluded Paise) {
	for _, p := range salary {
		a := prorate(p.Amount, tenths, total)
		amount += a
		switch p.Class {
		case ClassWages:
			wages += a
		case ClassExcluded:
			excluded += a
		}
	}
	return amount, wages, excluded
}

func TestLeaveAdjustmentsPriceEachMonthByItsParts(t *testing.T) {
	whole := LeavePart{Salary: fifty(), From: oct, To: day("2026-10-31")}

	// A day of unpaid leave approved on 15 October after October was paid: charged.
	got := adjusted(t, LeaveMonth{Period: oct, PeriodDays: 31, Parts: []LeavePart{whole}, Now: []DatedLOP{{day("2026-10-15"), 10}}})
	amount, wages, excluded := value(fifty(), 10, 310)
	if len(got) != 1 {
		t.Fatalf("one month: %+v", got)
	}
	eq(t, "charged", got[0].Amount, -amount)
	eq(t, "taxable", got[0].Taxable, -amount)
	eq(t, "PF wages", got[0].Wages, -wages)
	eq(t, "excluded", got[0].Excluded, -excluded)
	eq(t, "tenths", got[0].Tenths, int64(10))
	eq(t, "month", got[0].Period, oct)

	// The same day charged then and cancelled since: refunded.
	charged := whole
	charged.Charged = 10
	got = adjusted(t, LeaveMonth{Period: oct, PeriodDays: 31, Parts: []LeavePart{charged}})
	eq(t, "refunded", got[0].Amount, amount)
	eq(t, "tenths refunded", got[0].Tenths, int64(-10))

	// Already adjusted by a later run: nothing left.
	got = adjusted(t, LeaveMonth{Period: oct, PeriodDays: 31, Parts: []LeavePart{whole}, Now: []DatedLOP{{day("2026-10-15"), 10}},
		Prior: LeaveAdjustment{Amount: -amount, Taxable: -amount, Wages: -wages, Excluded: -excluded}})
	eq(t, "nothing left", len(got), 0)

	// Unchanged: nothing.
	eq(t, "unchanged", len(adjusted(t, LeaveMonth{Period: oct, PeriodDays: 31, Parts: []LeavePart{charged}, Now: []DatedLOP{{day("2026-10-15"), 10}}})), 0)

	// A revision on 16 October: a half day in the first part at its salary, a day in the second at its.
	first := LeavePart{Salary: thirty(), From: oct, To: day("2026-10-15")}
	second := LeavePart{Salary: fifty(), From: day("2026-10-16"), To: day("2026-10-31")}
	got = adjusted(t, LeaveMonth{Period: oct, PeriodDays: 31, Parts: []LeavePart{first, second},
		Now: []DatedLOP{{day("2026-10-10"), 5}, {day("2026-10-20"), 10}}})
	a1, _, _ := value(thirty(), 5, 310)
	a2, _, _ := value(fifty(), 10, 310)
	eq(t, "each part at its salary", got[0].Amount, -(a1 + a2))
	// Conveyance is not taxable: the taxable part leaves it out.
	conv := prorate(st.Rupees(1600), 5, 310)
	eq(t, "taxable without conveyance", got[0].Taxable, -(a1 + a2 - conv))
}

func TestLeaveAdjustmentsRefuseBadInput(t *testing.T) {
	whole := LeavePart{Salary: fifty(), From: oct, To: day("2026-10-31")}
	for what, m := range map[string]LeaveMonth{
		"leave outside the month": {Period: oct, PeriodDays: 31, Parts: []LeavePart{whole}, Now: []DatedLOP{{day("2026-11-02"), 10}}},
		"no parts":                {Period: oct, PeriodDays: 31, Now: []DatedLOP{{day("2026-10-15"), 10}}},
		"a part outside":          {Period: oct, PeriodDays: 31, Parts: []LeavePart{{Salary: fifty(), From: oct, To: day("2026-11-03")}}},
		"charged above its days":  {Period: oct, PeriodDays: 31, Parts: []LeavePart{{Salary: fifty(), From: oct, To: day("2026-10-02"), Charged: 30}}},
	} {
		if _, err := LeaveAdjustments([]LeaveMonth{m}); !errors.Is(err, ErrInput) {
			t.Errorf("%s: %v", what, err)
		}
	}
}

func TestComputePaysTheLeaveAdjustmentAsItsOwnLine(t *testing.T) {
	s := Settings{Basis: Calendar, PF: true, Regime: st.RegimeNew}
	amount, wages, excluded := value(fifty(), 10, 310)
	plain := compute(t, s, worker(), nov)

	// A refund: an earning of its own, in gross, taxable and PF wages as its components were.
	e := worker()
	e.LeaveAdjust = []LeaveAdjustment{{Period: oct, Tenths: -10, Amount: amount, Taxable: amount, Wages: wages, Excluded: excluded}}
	l := compute(t, s, e, nov)
	eq(t, "refund line", item(l, LeaveAdjustCode), amount)
	eq(t, "gross", l.Gross, plain.Gross+amount)
	eq(t, "the line keeps it", l.LeaveAdjustment, amount)
	eq(t, "named for the month", itemName(l, LeaveAdjustCode), "Unpaid leave refunded for Oct 2026")

	// A charge: a negative earning, so gross, PF wages and tax all fall as they would have in October.
	e.LeaveAdjust = []LeaveAdjustment{{Period: oct, Tenths: 10, Amount: -amount, Taxable: -amount, Wages: -wages, Excluded: -excluded}}
	l = compute(t, s, e, nov)
	eq(t, "charge line", item(l, LeaveAdjustCode), -amount)
	eq(t, "gross falls", l.Gross, plain.Gross-amount)
	eq(t, "charged for the month", itemName(l, LeaveAdjustCode), "Unpaid leave charged for Oct 2026")
	if l.PFBase >= plain.PFBase {
		t.Errorf("PF wages fall: %v, before %v", l.PFBase, plain.PFBase)
	}
	eq(t, "applied in full", len(l.LeaveAdjust), 1)
	eq(t, "applied amount", l.LeaveAdjust[0].Amount, -amount)

	// A charge above half the net without it: half the net is charged, proportionally; the rest is
	// left for a later run (DEFAULT, D-10: D-16 (3)'s cap).
	big := st.Rupees(40000)
	e.LeaveAdjust = []LeaveAdjustment{{Period: oct, Tenths: 250, Amount: -big, Taxable: -big, Wages: -big / 2, Excluded: -big / 2}}
	l = compute(t, s, e, nov)
	half := plain.Net / 2
	eq(t, "capped at half the net", l.LeaveAdjust[0].Amount, -half)
	eq(t, "the taxable part in proportion", l.LeaveAdjust[0].Taxable, -half)
	eq(t, "the wages in proportion", l.LeaveAdjust[0].Wages, -half/2)
	eq(t, "gross", l.Gross, plain.Gross-half)
	if l.Net < plain.Net/2 {
		t.Errorf("net %v below half of %v", l.Net, plain.Net)
	}

	// Signs that disagree, or parts above the amount, are refused.
	for what, a := range map[string]LeaveAdjustment{
		"zero":            {Period: oct, Amount: 0},
		"taxable sign":    {Period: oct, Amount: -amount, Taxable: amount},
		"wages above":     {Period: oct, Amount: amount, Wages: amount + 1},
		"not before":      {Period: nov, Amount: amount},
		"parts above sum": {Period: oct, Amount: amount, Wages: amount, Excluded: 1},
	} {
		e.LeaveAdjust = []LeaveAdjustment{a}
		if _, err := Compute(st.Defaults(), nov, s, e); !errors.Is(err, ErrInput) {
			t.Errorf("%s: %v", what, err)
		}
	}
}

func itemName(l Line, code string) string {
	for _, i := range l.Items {
		if i.Code == code {
			return i.Name
		}
	}
	return ""
}
