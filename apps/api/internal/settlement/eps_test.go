package settlement

import (
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-193 (L2): the settlement's final month follows the leaver's EPS membership and the age limit
// (IMP-191, E1). The fixture's final month: Basic 19,355 of 30,000 (20 of 31 days); PF 12% is 2,323.
func TestSettlementOutsideEPS(t *testing.T) {
	in := base()
	in.Payroll.PF = true
	in.EPSNotMember = true
	r, err := Compute(statutory.Defaults(), in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if r.PF.Wages != rs(19355) || r.PF.EPSWages != 0 || r.PF.EPS != 0 || r.PF.EDLIWages != rs(19355) ||
		r.PF.Employee != rs(2323) || r.PF.EmployerEPF != rs(2323) {
		t.Fatalf("outside EPS, the employer's whole 12%% to EPF: %+v", r.PF)
	}
}

func TestSettlementEPSAgeLimit(t *testing.T) {
	in := base()
	in.Payroll.PF = true
	in.Born = ptr(day("1968-01-01")) // 59 on 1 January 2027, the final month's first day
	r, err := Compute(statutory.Defaults(), in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if r.PF.EPS != 0 || r.PF.EPSWages != 0 || r.PF.EmployerEPF != rs(2323) {
		t.Fatalf("past the age limit: %+v", r.PF)
	}
	in.Payroll.EPSAgeLimit = 60
	if r, err = Compute(statutory.Defaults(), in, DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	if r.PF.EPS == 0 || r.PF.EPSWages != r.PF.Wages || r.PF.EmployerEPF+r.PF.EPS != rs(2323) {
		t.Fatalf("a limit of 60: %+v", r.PF)
	}
}

// When the monthly run paid the month while the leaver was outside EPS and they are in it now, the EPS
// wages left over are never above the PF wages left over (the min clamp after less()); nor the EDLI wages.
func TestSettlementMonthPaidClampsEPSAndEDLIWages(t *testing.T) {
	s := DefaultSettings()
	s.NoticeInLieuClass.Value = payrun.ClassWages
	in := base()
	in.Type = Termination
	in.Notice = Notice{Required: ptr(10), ReleasedEarly: true}
	in.Payroll.PF = true
	mp := monthLine(t, in)
	if mp.PF.Wages != rs(19355) {
		t.Fatalf("the month's line: %+v", mp.PF)
	}
	// Paid outside EPS: no EPS wages or EPS on the line, the whole share to EPF.
	mp.PF.EmployerEPF += mp.PF.EPS
	mp.PF.EPS, mp.PF.EPSWages = 0, 0
	in.MonthPaid = mp
	r, err := Compute(statutory.Defaults(), in, s)
	if err != nil {
		t.Fatal(err)
	}
	// Basic 19,355 + notice pay 20,000 as wages: 39,355, capped at 25,000; 19,355 paid: 5,645 left.
	if r.PF.Wages != rs(5645) || r.PF.EPSWages != rs(5645) || r.PF.EDLIWages != rs(5645) {
		t.Fatalf("clamped: %+v", r.PF)
	}
}
