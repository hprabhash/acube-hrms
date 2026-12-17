package settlement

import (
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-187: a settlement whose final month is September 2026 splits its PF wages by calendar days around
// 17 Sep (S.O. 5109(E); EPFO FAQ Q7), as the monthly run does, and keeps the parts for its run line. The
// fixture's PF wages are Basic ₹30,000 (excluded pay is exactly half): ₹8,000 + ₹11,666.67.
func TestSettlementSplitsTheMonthOfACeilingChange(t *testing.T) {
	rules := statutory.Defaults()
	in := base()
	in.LWD = day("2026-09-30")
	in.Payroll.PF = true
	r, err := Compute(rules, in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if r.PF.Wages != Paise(1966667) || r.PF.EPSWages != Paise(1966667) || r.PF.EDLIWages != Paise(1966667) || r.PF.Employee != rs(2360) ||
		r.PF.EPSGovtWages != rs(15000) {
		t.Fatalf("the split month: %+v", r.PF)
	}
	if len(r.PFParts) != 2 || r.PFParts[0].Wages != rs(8000) || r.PFParts[1].Wages != Paise(1166667) {
		t.Fatalf("parts %+v", r.PFParts)
	}

	// An off-cycle run of September charged PF on ₹10,000 (₹5,333.33 and ₹4,666.67 by the parts): the
	// settlement charges the rest of the month's ₹19,666.67, part by part.
	charged, err := rules.PFAfter(0, rs(10000), day("2026-09-30"), true)
	if err != nil {
		t.Fatal(err)
	}
	in.PFCharged = charged
	if r, err = Compute(rules, in, DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	if r.PF.Wages != Paise(966667) || r.PF.Employee != rs(2360-1200) || r.PF.EPSGovtWages != rs(5000) {
		t.Fatalf("after the off-cycle run: %+v", r.PF)
	}
	if len(r.PFParts) != 2 || r.PFParts[0].Wages != Paise(266667) || r.PFParts[1].Wages != rs(7000) {
		t.Fatalf("parts after the off-cycle run %+v", r.PFParts)
	}

	// The monthly run paid September: nothing more, and no parts.
	in = base()
	in.LWD = day("2026-09-30")
	in.Payroll.PF = true
	in.MonthPaid = monthLine(t, in)
	if in.MonthPaid.PF.Wages != Paise(1966667) {
		t.Fatalf("the monthly run's line: %+v", in.MonthPaid.PF)
	}
	if r, err = Compute(rules, in, DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	if r.PF != (statutory.PFResult{}) || r.PFParts != nil {
		t.Fatalf("the month paid: %+v, parts %+v", r.PF, r.PFParts)
	}
}

// The review of IMP-187 (Medium): the monthly run charged September on ₹15,000 of wages, then an off-cycle
// run on ₹4,000 more charged its headroom, ₹1,866.67 (f(19,000) - f(15,000) at 14/30 above ₹15,000). The
// settlement, leaving on 20 Sep with ₹20,000 of the month's wages, charges the month on ₹24,000: ₹8,000 +
// ₹11,200 = ₹19,200, less the ₹16,866.67 charged, ₹2,333.33. Inverting the off-cycle headroom from nothing
// would read it as ₹1,866.67 of wages and charge ₹1,337.78 only.
func TestSettlementNetsOffCycleHeadroomAfterTheMonthlyRun(t *testing.T) {
	rules := statutory.Defaults()
	end := day("2026-09-30")
	in := base()
	in.LWD = day("2026-09-20")
	in.Payroll.PF = true
	r, err := Compute(rules, in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if r.PF.Wages != Paise(1733333) {
		t.Fatalf("the month's ₹20,000 alone: %+v", r.PF)
	}
	monthly, _, err := rules.PFMonth(rs(15000), end, true)
	if err != nil {
		t.Fatal(err)
	}
	offCycle, err := rules.PFAfter(monthly.Wages, rs(4000), end, true)
	if err != nil {
		t.Fatal(err)
	}
	if offCycle.Wages != Paise(186667) {
		t.Fatalf("the off-cycle headroom %s", offCycle.Wages)
	}
	in.MonthPaid = monthLine(t, in)
	in.MonthPaid.PF = monthly
	in.PFCharged = offCycle
	if r, err = Compute(rules, in, DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	if r.PF.Wages != Paise(233333) {
		t.Fatalf("the settlement's PF wages %s, want 2333.33: %+v", r.PF.Wages, r.PF)
	}
	if len(r.PFParts) != 2 || r.PFParts[0].Wages+r.PFParts[1].Wages != r.PF.Wages {
		t.Errorf("parts %+v", r.PFParts)
	}
}
