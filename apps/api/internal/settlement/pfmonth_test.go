package settlement

import (
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-193 (M1): the ceiling is per member per wage month. The final month's approved off-cycle runs
// already charged PF (Input.PFCharged): the settlement charges only what one computation on all the
// month's PF wages would, less what they and any monthly run charged. The fixture's final month: Basic
// 19,355 of 30,000 (20 of 31 days).
func TestSettlementPFAfterAnOffCycle(t *testing.T) {
	rules := statutory.Defaults()
	on := day("2027-01-31")
	pf := func(prior, wages Paise) statutory.PFResult {
		t.Helper()
		r, err := rules.PFAfter(prior, wages, on, true)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	epf := func(r Result) *Line {
		for i := range r.Lines {
			if r.Lines[i].Code == "EPF" {
				return &r.Lines[i]
			}
		}
		return nil
	}

	// An off-cycle run charged ₹25,000 already: no PF, no EPF line.
	in := base()
	in.Payroll.PF = true
	in.PFCharged = pf(0, rs(25000))
	r, err := Compute(rules, in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if r.PF != (statutory.PFResult{}) || epf(r) != nil {
		t.Fatalf("at the ceiling already: %+v, lines %+v", r.PF, r.Lines)
	}

	// ₹10,000 charged: PF on 25,000 less 10,000 of the month's 19,355.
	in.PFCharged = pf(0, rs(10000))
	if r, err = Compute(rules, in, DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	if r.PF.Wages != rs(15000) || r.PF.Employee != rs(1800) || r.PF.EPS != rs(2083-833) || r.PF.EPSWages != rs(15000) || r.PF.EDLIWages != rs(15000) {
		t.Fatalf("the headroom: %+v", r.PF)
	}
	if l := epf(r); l == nil || l.Amount != rs(1800) {
		t.Fatalf("the EPF line: %+v", r.Lines)
	}

	// The monthly run paid the month (19,355), then an off-cycle run charged the 5,645 left: nothing more,
	// not even a rupee of rounding.
	in = base()
	in.Payroll.PF = true
	in.MonthPaid = monthLine(t, in)
	in.PFCharged = pf(in.MonthPaid.PF.Wages, rs(10000))
	if in.PFCharged.Wages != rs(5645) {
		t.Fatalf("the off-cycle run's headroom: %+v", in.PFCharged)
	}
	if r, err = Compute(rules, in, DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	if r.PF != (statutory.PFResult{}) || epf(r) != nil {
		t.Fatalf("the month and the off-cycle run charged it all: %+v", r.PF)
	}
}

// IMP-193: when the EPS membership changed within the month, the employer's share over the month's runs
// is still 12% of the month's PF wages: EPS and EPF are netted as one total, EPS first.
func TestSettlementEmployerShareAfterAMembershipChange(t *testing.T) {
	rules := statutory.Defaults()

	// An off-cycle run charged ₹10,000 while the leaver was in EPS (EPS 833, EPF 367); they are outside
	// it now. The month: 12% of 25,000 = 3,000; 1,200 charged; 1,800 left, all to EPF.
	in := base()
	in.Payroll.PF = true
	in.EPSNotMember = true
	charged, err := rules.PFAfter(0, rs(10000), day("2027-01-31"), true)
	if err != nil {
		t.Fatal(err)
	}
	in.PFCharged = charged
	r, err := Compute(rules, in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if r.PF.EPS != 0 || r.PF.EmployerEPF != rs(1800) {
		t.Fatalf("outside EPS now: EPS %s, employer EPF %s, want 0 and 1800", r.PF.EPS, r.PF.EmployerEPF)
	}

	// The monthly run paid 19,355 outside EPS (employer EPF 2,323); the leaver is in EPS now and notice pay
	// in lieu adds wages: 25,000 in all, 12% is 3,000, so 677 is left for the employer, EPS first.
	s := DefaultSettings()
	s.NoticeInLieuClass.Value = payrun.ClassWages
	in = base()
	in.Type = Termination
	in.Notice = Notice{Required: ptr(10), ReleasedEarly: true}
	in.Payroll.PF = true
	mp := monthLine(t, in)
	mp.PF.EmployerEPF += mp.PF.EPS
	mp.PF.EPS, mp.PF.EPSWages = 0, 0
	in.MonthPaid = mp
	if r, err = Compute(rules, in, s); err != nil {
		t.Fatal(err)
	}
	if r.PF.EPS+r.PF.EmployerEPF != rs(677) || r.PF.EPS != rs(677) {
		t.Fatalf("in EPS now: EPS %s, employer EPF %s, want 677 in all, EPS first", r.PF.EPS, r.PF.EmployerEPF)
	}
}
