package settlement

import (
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-21c: the settlement follows the leaver's PF options. Joint (para 9(4)): the final month's
// ₹19,355 Basic and ₹20,000 notice pay are EPF wages in full; EPS and EDLI stay on the ceiling.
func TestSettlementJointHigherWages(t *testing.T) {
	s := DefaultSettings()
	s.NoticeInLieuClass.Value = payrun.ClassWages
	in := base()
	in.Type = Termination
	in.Notice = Notice{Required: ptr(10), ReleasedEarly: true}
	in.Payroll.PF = true
	in.PFOption = statutory.PFOption{Higher: statutory.HigherJoint}
	in.MonthPaid = monthLine(t, in)
	r, err := Compute(statutory.Defaults(), in, s)
	if err != nil {
		t.Fatal(err)
	}
	// 39,355 in full: employee 4,723 less 2,323 paid; EPS 2,083 on 25,000 less 1,612 paid; EPF the rest.
	if r.PF.Wages != rs(20000) || r.PF.EDLIWages != rs(5645) || r.PF.Employee != rs(2400) || r.PF.EPS != rs(471) ||
		r.PF.EmployerEPF != rs(1929) {
		t.Fatalf("joint: %+v", r.PF)
	}

	// An off-cycle bonus of 30,000 charged in full earlier in the month (EDLI on 25,000): the final
	// month's 19,355 adds 12% each side, nothing more to EPS or EDLI.
	in = base()
	in.Payroll.PF = true
	in.PFOption = statutory.PFOption{Higher: statutory.HigherJoint}
	in.PFCharged = statutory.PFResult{Wages: rs(30000), EPSWages: rs(25000), EDLIWages: rs(25000), EPSGovtWages: rs(15000),
		Employee: rs(3600), EmployerEPF: rs(1517), EPS: rs(2083), EDLI: rs(125), Admin: rs(150)}
	if r, err = Compute(statutory.Defaults(), in, DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	if r.PF.Wages != rs(19355) || r.PF.EDLIWages != 0 || r.PF.EPS != 0 || r.PF.Employee != rs(2323) || r.PF.EmployerEPF != rs(2323) {
		t.Fatalf("after an off-cycle run: %+v", r.PF)
	}
}

// Z-21c: a leaver who deferred the pension contributes to EPS past 58, to 60.
func TestSettlementDeferredPension(t *testing.T) {
	in := base()
	in.Payroll.PF = true
	in.Born = ptr(day("1968-01-01")) // 59 on 1 January 2027
	in.EPSDeferred = true
	r, err := Compute(statutory.Defaults(), in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if r.PF.EPS == 0 || r.PF.EPSWages != r.PF.Wages {
		t.Fatalf("deferred: %+v", r.PF)
	}
}
