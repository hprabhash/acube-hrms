package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

var (
	aug2026 = day("2026-08-01")
	sep2026 = day("2026-09-01")
	oct2026 = day("2026-10-01")
)

// basicOnly is a salary whose PF wages are its basic: no excluded pay to add back.
func basicOnly(rupees int64) Employee {
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(rupees)}}
	return e
}

// IMP-187: the monthly run of September 2026 splits the PF wages by calendar days around 17 Sep
// (S.O. 5109(E); EPFO FAQ Q7), and keeps both parts on the line; EPS and EDLI follow the split.
func TestComputeSplitsSeptember2026AroundTheNewCeiling(t *testing.T) {
	s := Settings{Basis: Calendar, PF: true, Regime: st.RegimeNew}
	l := compute(t, s, basicOnly(20000), sep2026)
	eq(t, "EPF wages", l.PF.Wages, Paise(1733333))
	eq(t, "EPS wages", l.PF.EPSWages, Paise(1733333))
	eq(t, "EDLI wages", l.PF.EDLIWages, Paise(1733333))
	eq(t, "government EPS base", l.PF.EPSGovtWages, st.Rupees(15000))
	eq(t, "employee", l.PF.Employee, st.Rupees(2080))
	eq(t, "EPS", l.PF.EPS, st.Rupees(1444))
	eq(t, "EPF item", item(l, "EPF"), st.Rupees(2080))
	eq(t, "PF wages before the ceiling", l.PFBase, st.Rupees(20000))
	if len(l.PFParts) != 2 || l.PFParts[0].Wages != st.Rupees(8000) || l.PFParts[1].Wages != Paise(933333) ||
		!l.PFParts[0].To.Equal(day("2026-09-16")) || !l.PFParts[1].From.Equal(day("2026-09-17")) {
		t.Errorf("parts %+v", l.PFParts)
	}

	l = compute(t, s, basicOnly(30000), sep2026)
	eq(t, "₹30,000: EPF wages", l.PF.Wages, Paise(1966667))
	eq(t, "₹30,000: employee", l.PF.Employee, st.Rupees(2360))

	// August is all at ₹15,000 and October all at ₹25,000, with no parts.
	l = compute(t, s, basicOnly(30000), aug2026)
	eq(t, "August: EPF wages", l.PF.Wages, st.Rupees(15000))
	if l.PFParts != nil {
		t.Errorf("August: parts %+v", l.PFParts)
	}
	l = compute(t, s, basicOnly(30000), oct2026)
	eq(t, "October: EPF wages", l.PF.Wages, st.Rupees(25000))
	eq(t, "October: EPS", l.PF.EPS, st.Rupees(2083))
	if l.PFParts != nil {
		t.Errorf("October: parts %+v", l.PFParts)
	}
}

// A second run of September 2026 charges only what one computation on all the month's wages leaves.
func TestOffCycleInASplitMonthChargesTheSplitHeadroom(t *testing.T) {
	e := bonusOnly(Pay{arrears, st.Rupees(10000)})
	e.PFWagesCharged = Paise(1733333) // the regular run on ₹20,000
	l, err := ComputeOffCycle(st.Defaults(), sep2026, base(), e, st.Rupees(300000), true)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "EPF wages: 19,666.67 less 17,333.33", l.PF.Wages, Paise(233334))
	eq(t, "employee: 2,360 less 2,080", l.PF.Employee, st.Rupees(280))
	if len(l.PFParts) != 2 || l.PFParts[0].Wages != 0 || l.PFParts[1].Wages != Paise(233334) {
		t.Errorf("parts %+v", l.PFParts)
	}
	eq(t, "PF wages before the ceiling", l.PFBase, st.Rupees(10000))
}

// G.S.R. 847(E): a member HR recorded as outside EPS whose monthly wages are at or below the new
// ceiling is flagged in the month of the rise, for HR to enrol from 17 Sep 2026; nothing is charged to
// EPS until HR records the membership.
func TestComputeFlagsEPSEnrolmentInTheMonthOfARise(t *testing.T) {
	s := Settings{Basis: Calendar, PF: true, Regime: st.RegimeNew}
	out := func(rupees int64) Employee {
		e := basicOnly(rupees)
		e.EPSNotMember = true
		return e
	}
	l := compute(t, s, out(20000), sep2026)
	if !hasFlag(l.Flags, FlagEPSEnrol) {
		t.Errorf("₹20,000 outside EPS in September 2026: flags %v", l.Flags)
	}
	eq(t, "still no EPS until HR records it", l.PF.EPS, Paise(0))
	if l = compute(t, s, out(25000), sep2026); !hasFlag(l.Flags, FlagEPSEnrol) {
		t.Errorf("₹25,000 (at the ceiling): flags %v", l.Flags)
	}
	// Above the new ceiling, a member, another month, or no PF: no flag.
	for what, c := range map[string]struct {
		s Settings
		e Employee
		p string
	}{
		"above the ceiling": {s, out(25001), "2026-09-01"},
		"a member":          {s, basicOnly(20000), "2026-09-01"},
		"October":           {s, out(20000), "2026-10-01"},
		"August":            {s, out(20000), "2026-08-01"},
		"no PF":             {Settings{Basis: Calendar, Regime: st.RegimeNew}, out(20000), "2026-09-01"},
	} {
		if l := compute(t, c.s, c.e, day(c.p)); hasFlag(l.Flags, FlagEPSEnrol) {
			t.Errorf("%s: flags %v", what, l.Flags)
		}
	}
	// The monthly wages are the full month's, before loss of pay, with excluded pay above half added back.
	e := out(20000)
	e.Salary = []Pay{{basic, st.Rupees(10000)}, {special, st.Rupees(16000)}} // wages 13,000 under the Code
	e.LOPTenths = 100
	if l := compute(t, s, e, sep2026); !hasFlag(l.Flags, FlagEPSEnrol) {
		t.Errorf("Code wages ₹13,000: flags %v", l.Flags)
	}
}
