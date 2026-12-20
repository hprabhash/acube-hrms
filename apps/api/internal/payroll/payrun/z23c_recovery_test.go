package payrun

import (
	"errors"
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-23c (KL-101 part; owner decision D-16 (3)): a back-dated decrease is recovered from later runs,
// at most 50% of net pay in any month, with the rest carried forward, shown on the payslip. The
// month's arrear is negative; what is recovered is a negative earning of its own for the month, so
// gross, PF wages and taxable income fall as they would have; late unpaid leave charges share the
// same half of the net.

func TestArrearsOfADecreaseAreNegativeWithPartsOfTheirSign(t *testing.T) {
	a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(thirtyFive(), 310), Due: rev(thirty())})
	eq(t, "amount", a[0].Amount, -st.Rupees(4400))
	eq(t, "taxable", a[0].Taxable, -st.Rupees(4000))
	eq(t, "wages", a[0].Wages, -st.Rupees(3000))
	eq(t, "excluded", a[0].Excluded, -st.Rupees(1400))

	// Part recovered by an earlier run: the rest, knowing what was recovered.
	prior := Arrear{Amount: -st.Rupees(1000), Taxable: -st.Rupees(1000), Wages: -st.Rupees(1000)}
	a = owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(thirtyFive(), 310), Due: rev(thirty()), Prior: prior})
	eq(t, "the rest", a[0].Amount, -st.Rupees(3400))
	eq(t, "the taxable rest", a[0].Taxable, -st.Rupees(3000))
	eq(t, "the wages rest", a[0].Wages, -st.Rupees(2000))
	eq(t, "prior", a[0].Prior, -st.Rupees(1000))

	// Recovered in full: nothing left.
	all := Arrear{Amount: -st.Rupees(4400)}
	if a := owed(t, ArrearMonth{Period: oct, PeriodDays: 31, PaidTenths: 310, Paid: was(thirtyFive(), 310), Due: rev(thirty()), Prior: all}); len(a) != 0 {
		t.Errorf("a decrease recovered in full is not recovered again; got %v", a)
	}
}

func TestComputeRecoversADecreaseWithinHalfTheNet(t *testing.T) {
	s := Settings{Basis: Calendar, PF: true, Regime: st.RegimeNew}
	plain := compute(t, s, worker(), nov)

	// Within the room: recovered in full, its own line for the month.
	e := worker()
	small := Arrear{Period: oct, Amount: -st.Rupees(4400), Taxable: -st.Rupees(4000), Wages: -st.Rupees(3000), Excluded: -st.Rupees(1400)}
	e.Arrears = []Arrear{small}
	l := compute(t, s, e, nov)
	eq(t, "recovery line", item(l, RecoveryCode), -st.Rupees(4400))
	eq(t, "named for the month", itemName(l, RecoveryCode), "Excess salary recovered for Oct 2026")
	eq(t, "gross", l.Gross, plain.Gross-st.Rupees(4400))
	eq(t, "the line keeps it", l.Recovered, -st.Rupees(4400))
	eq(t, "no arrears paid", l.ArrearsEarnings, Paise(0))
	eq(t, "applied", len(l.Recoveries), 1)
	eq(t, "applied in full", l.Recoveries[0].Amount, -st.Rupees(4400))
	if l.PFBase >= plain.PFBase {
		t.Errorf("PF wages fall: %v, before %v", l.PFBase, plain.PFBase)
	}

	// Above half the net: half is recovered, the parts in proportion, and the payslip says what is
	// left to recover (carried forward: the next run works it out again, less what was recovered).
	big := Arrear{Period: oct, Amount: -st.Rupees(40000), Taxable: -st.Rupees(40000), Wages: -st.Rupees(20000), Excluded: -st.Rupees(20000)}
	e.Arrears = []Arrear{big}
	l = compute(t, s, e, nov)
	half := plain.Net / 2
	eq(t, "capped", l.Recoveries[0].Amount, -half)
	eq(t, "taxable in proportion", l.Recoveries[0].Taxable, -half)
	eq(t, "wages in proportion", l.Recoveries[0].Wages, -half/2)
	left := st.Rupees(40000) - half
	eq(t, "the rest named", itemName(l, RecoveryCode), "Excess salary recovered for Oct 2026 ("+indian(left)+" left)")
	if l.Net < plain.Net-half {
		t.Errorf("net %v below half of %v", l.Net, plain.Net)
	}

	// Arrears owed for one month and a decrease for another: the arrears are paid, and the room is
	// half the net without the recovery.
	owedSep := Arrear{Period: day("2026-09-01"), Amount: st.Rupees(1000), Taxable: st.Rupees(1000)}
	e.Arrears = []Arrear{owedSep, small}
	l = compute(t, s, e, nov)
	eq(t, "arrears paid", item(l, ArrearsCode), st.Rupees(1000))
	eq(t, "recovered too", item(l, RecoveryCode), -st.Rupees(4400))
	eq(t, "arrears earnings", l.ArrearsEarnings, st.Rupees(1000))

	// Late unpaid leave charges and recoveries share the room, oldest month first.
	sep := day("2026-09-01")
	e.Arrears = []Arrear{{Period: oct, Amount: -st.Rupees(40000), Taxable: -st.Rupees(40000)}}
	e.LeaveAdjust = []LeaveAdjustment{{Period: sep, Tenths: 10, Amount: -st.Rupees(1000), Taxable: -st.Rupees(1000)}}
	l = compute(t, s, e, nov)
	eq(t, "the older charge first, in full", l.LeaveAdjust[0].Amount, -st.Rupees(1000))
	eq(t, "the recovery takes the rest of the half", l.Recoveries[0].Amount, -(half - st.Rupees(1000)))

	// Parts of the wrong sign, or above the amount, are refused.
	e.LeaveAdjust = nil
	for what, a := range map[string]Arrear{
		"taxable sign": {Period: oct, Amount: -st.Rupees(100), Taxable: st.Rupees(100)},
		"wages above":  {Period: oct, Amount: -st.Rupees(100), Wages: -st.Rupees(101)},
		"parts above":  {Period: oct, Amount: -st.Rupees(100), Wages: -st.Rupees(60), Excluded: -st.Rupees(41)},
	} {
		e.Arrears = []Arrear{a}
		if _, err := Compute(st.Defaults(), nov, s, e); !errors.Is(err, ErrInput) {
			t.Errorf("%s: %v", what, err)
		}
	}
}

func TestIndianRupees(t *testing.T) {
	for v, want := range map[Paise]string{
		st.Rupees(12345):      "₹12,345",
		st.Rupees(1234567):    "₹12,34,567",
		Paise(1234550):        "₹12,345.50",
		st.Rupees(999):        "₹999",
		Paise(5):              "₹0.05",
		st.Rupees(100000) + 1: "₹1,00,000.01",
	} {
		eq(t, "rupees", indian(v), want)
	}
}
