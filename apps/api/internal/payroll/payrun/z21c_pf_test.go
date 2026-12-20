package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-21c: a member's PF options in the run. Joint (para 9(4)): EPF on the full ₹40,000, EPS and EDLI on
// the ceiling. A second run of the month charges only what the full wages add. Deferred pension: EPS to 60.
func TestPFOptionsInTheRun(t *testing.T) {
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(40000)}}
	e.PFOption = st.PFOption{Higher: st.HigherJoint}
	l := compute(t, base(), e, day("2026-12-01"))
	eq(t, "epf wages", l.PF.Wages, st.Rupees(40000))
	eq(t, "employee", l.PF.Employee, st.Rupees(4800))
	eq(t, "eps", l.PF.EPS, st.Rupees(2083))
	eq(t, "employer epf", l.PF.EmployerEPF, st.Rupees(2717))
	eq(t, "edli wages", l.PF.EDLIWages, st.Rupees(25000))
	eq(t, "admin", l.PF.Admin, st.Rupees(200))
	var epf Paise
	for _, it := range l.Items {
		if it.Code == "EPF" {
			epf = it.Amount
		}
	}
	eq(t, "the deduction", epf, st.Rupees(4800))

	// An off-cycle bonus of ₹10,000 after the month's ₹40,000 was charged in full.
	b := bonusOnly(Pay{arrears, st.Rupees(10000)})
	b.PFOption = st.PFOption{Higher: st.HigherJoint}
	b.PFWagesCharged, b.PFFullCharged = st.Rupees(25000), st.Rupees(40000)
	o, err := ComputeOffCycle(st.Defaults(), day("2026-12-01"), base(), b, 0, true)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "off-cycle employee", o.PF.Employee, st.Rupees(1200))
	eq(t, "off-cycle eps", o.PF.EPS, Paise(0))
	eq(t, "off-cycle employer epf", o.PF.EmployerEPF, st.Rupees(1200))

	// Deferred pension: 58 on 1 Dec 2026, EPS still charged.
	d := worker()
	d.Born = ptr(day("1968-12-01"))
	d.EPSDeferred = true
	l = compute(t, base(), d, day("2026-12-01"))
	eq(t, "deferred: eps", l.PF.EPS, st.Rupees(2083))
	d.Born = ptr(day("1966-12-01")) // 60
	l = compute(t, base(), d, day("2026-12-01"))
	eq(t, "deferred, at 60: eps", l.PF.EPS, Paise(0))
}

// Z-21c (KL-163): a person joining in the month whose monthly PF wages are above the ceiling on the
// joining day is flagged for payroll to check EPS membership (a new EPF member above the ceiling is not in
// EPS: EPS 2026 para 7(1)(i)); the run still charges EPS until the membership is recorded.
func TestComputeFlagsAJoinerAboveTheCeiling(t *testing.T) {
	e := worker()
	e.Joined = day("2026-12-10")
	e.Salary = []Pay{{basic, st.Rupees(40000)}}
	if l := compute(t, base(), e, day("2026-12-01")); !hasFlag(l.Flags, FlagEPSCheck) || l.PF.EPS == 0 {
		t.Fatalf("a joiner above the ceiling: %v, EPS %v", l.Flags, l.PF.EPS)
	}
	e.Salary = []Pay{{basic, st.Rupees(25000)}}
	if l := compute(t, base(), e, day("2026-12-01")); hasFlag(l.Flags, FlagEPSCheck) {
		t.Fatalf("at the ceiling: %v", l.Flags)
	}
	e.Salary = []Pay{{basic, st.Rupees(40000)}}
	e.EPSNotMember = true
	if l := compute(t, base(), e, day("2026-12-01")); hasFlag(l.Flags, FlagEPSCheck) {
		t.Fatalf("recorded outside EPS: %v", l.Flags)
	}
	e.EPSNotMember, e.Joined = false, day("2024-04-01")
	if l := compute(t, base(), e, day("2026-12-01")); hasFlag(l.Flags, FlagEPSCheck) {
		t.Fatalf("not a joiner: %v", l.Flags)
	}
}
