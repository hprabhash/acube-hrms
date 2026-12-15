package settlement

import (
	"reflect"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-125, the double-payment rule: when an approved monthly run already paid the final month
// (it prorates a person on notice to their exit date), the settlement pays only what that run did
// not: each salary and statutory item less what the monthly line paid under the same code, never
// below zero. Arrears are not netted here (the arrears engine tracks what each run paid).

// monthLine is what the monthly run paid the fixture for January, computed by the same engine.
func monthLine(t *testing.T, in Input) *payrun.Line {
	t.Helper()
	lwd := in.LWD
	l, err := payrun.Compute(statutory.Defaults(), time.Date(lwd.Year(), lwd.Month(), 1, 0, 0, 0, 0, time.UTC), in.Payroll,
		payrun.Employee{ID: "m", Joined: in.Joined, Exited: &lwd, Salary: in.Salary, HasBank: true})
	if err != nil {
		t.Fatal(err)
	}
	return &l
}

func TestFinalMonthPaidByTheMonthlyRun(t *testing.T) {
	rules := statutory.Defaults()

	// The monthly run paid January's 38,709: the settlement pays no salary again, only the leave
	// encashment, and shows what the monthly run paid.
	in := base()
	in.MonthPaid = monthLine(t, in)
	r, err := Compute(rules, in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if got, want := summary(r), []string{"LEAVE_ENCASHMENT=23077.00", "FINAL_MONTH_PAID=38709.00"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("lines %v, want %v", got, want)
	}
	if r.Gross != rs(23077) || r.Net != rs(23077) || r.PaidTenths != 0 || r.CapBase != 0 {
		t.Fatalf("gross %s net %s paid tenths %d cap base %s", r.Gross, r.Net, r.PaidTenths, r.CapBase)
	}

	// With PF on, the monthly line's PF is not deducted twice; the engine's figures are netted too.
	in = base()
	in.Payroll.PF = true
	in.MonthPaid = monthLine(t, in)
	r, err = Compute(rules, in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if got, want := summary(r), []string{"LEAVE_ENCASHMENT=23077.00", "FINAL_MONTH_PAID=38709.00"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("PF: lines %v, want %v", got, want)
	}
	if r.PF != (statutory.PFResult{}) {
		t.Fatalf("PF netted to zero, got %+v", r.PF)
	}

	// Not paid by a monthly run: the settlement pays the month and reports the engine's figures.
	in = base()
	in.Payroll.PF = true
	r, err = Compute(rules, in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if r.PaidTenths != 200 || r.PeriodDays != 31 || r.PF.Employee <= 0 || r.PF.Employee != monthLine(t, in).PF.Employee {
		t.Fatalf("engine figures: paid tenths %d of %d, PF %+v", r.PaidTenths, r.PeriodDays, r.PF)
	}

	// Notice pay in lieu on an employer-initiated exit is still paid when the month was paid.
	in = base()
	in.Type = Termination
	in.Notice = Notice{Required: ptr(10), ReleasedEarly: true}
	in.MonthPaid = monthLine(t, in)
	r, err = Compute(rules, in, DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if got, want := summary(r), []string{"NOTICE_PAY=20000.00", "LEAVE_ENCASHMENT=23077.00", "FINAL_MONTH_PAID=38709.00"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("notice pay: lines %v, want %v", got, want)
	}
}

// The taxable income of a settlement for TDS (IMP-092 method): salary by each component's
// taxable flag, arrears and notice pay in full, leave encashment and gratuity above their
// exemption settings, and the claims the caller says are taxed.
func TestTaxableIncome(t *testing.T) {
	s := DefaultSettings()
	if s.TaxExemptLeaveEncashment.Value != rs(2500000) || s.TaxExemptGratuity.Value != rs(2000000) || s.EarnedLeaveCode.Value != "EL" {
		t.Fatalf("defaults: %+v %+v %+v", s.TaxExemptLeaveEncashment, s.TaxExemptGratuity, s.EarnedLeaveCode)
	}
	r := Result{Lines: []Line{
		{Code: "BASIC", Kind: Earning, Amount: rs(19355)},
		{Code: "CONVEYANCE", Kind: Earning, Amount: rs(1000)},
		{Code: CodeArrears, Kind: Earning, Amount: rs(500)},
		{Code: CodeNoticePay, Kind: Earning, Amount: rs(20000)},
		{Code: CodeLeaveEncashment, Kind: Earning, Amount: rs(2600000)},
		{Code: CodeGratuity, Kind: Earning, Amount: rs(2050000)},
		{Code: CodeClaims, Kind: Earning, Amount: rs(3000)},
		{Code: "EPF", Kind: Deduction, Amount: rs(1800)},
		{Code: CodeNoticeShortfall, Kind: Info, Amount: rs(9999)},
	}}
	taxable := map[string]bool{"BASIC": true, "CONVEYANCE": false}
	// 19,355 + 500 + 20,000 + (26,00,000 − 25,00,000) + (20,50,000 − 20,00,000) + 1,200 claims taxed.
	if got, want := TaxableIncome(r, s, taxable, rs(1200)), rs(19355+500+20000+100000+50000+1200); got != want {
		t.Fatalf("taxable %s, want %s", got, want)
	}
	if got := TaxableIncome(Result{Lines: []Line{{Code: CodeLeaveEncashment, Kind: Earning, Amount: rs(100)}}}, s, nil, 0); got != 0 {
		t.Fatalf("leave encashment within the exemption is not taxed: %s", got)
	}
}
