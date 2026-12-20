package settlement

import (
	"reflect"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-23f (KL-101 part; owner decisions D-16 (1) and (3)): a leaver's late unpaid leave and back-dated
// decrease are settled in the full and final settlement as in a monthly run: refunds paid, charges and
// recoveries as negative earnings of the final month within half its net pay. No run follows a
// settlement, so what is left is receivable (DEFAULT, D-10, as the notice shortfall).
func TestSettlementAdjustsLateLeaveAndRecoversADecrease(t *testing.T) {
	// The fixture's final month: 20 of 31 days, 38,709 and nothing deducted.
	compute := func(edit func(*Input)) Result {
		t.Helper()
		in, s := base(), DefaultSettings()
		in.EarnedLeave = 0
		edit(&in)
		r, err := Compute(statutory.Defaults(), in, s)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	nov, dec := day("2026-11-01"), day("2026-12-01")

	// Within half the net: both taken in full, oldest month first, as earnings below zero.
	r := compute(func(in *Input) {
		in.LeaveAdjust = []payrun.LeaveAdjustment{{Period: dec, Tenths: 10, Amount: -rs(3000), Taxable: -rs(3000), Wages: -rs(3000)}}
		in.Arrears = []payrun.Arrear{{Period: nov, Amount: -rs(2000), Taxable: -rs(2000), Wages: -rs(1000), Excluded: -rs(1000)}}
	})
	if got := summary(r); !reflect.DeepEqual(got, with("SAL_REC=-2000.00", "LOP_ADJ=-3000.00")) {
		t.Fatalf("lines %v", got)
	}
	if r.Gross != rs(33709) || r.Net != rs(33709) || r.Receivable != 0 {
		t.Errorf("gross/net/receivable %s/%s/%s, want 33709/33709/0", r.Gross, r.Net, r.Receivable)
	}
	if len(r.LeaveAdjust) != 1 || r.LeaveAdjust[0].Amount != -rs(3000) || len(r.Recoveries) != 1 || r.Recoveries[0].Amount != -rs(2000) {
		t.Errorf("applied %+v %+v", r.LeaveAdjust, r.Recoveries)
	}
	for _, l := range r.Lines {
		if l.Code == payrun.RecoveryCode && l.Label != "Excess salary recovered for Nov 2026" {
			t.Errorf("recovery label %q", l.Label)
		}
	}
	// Taxable income falls by the charges' taxable parts, as in a monthly run.
	taxable := map[string]bool{}
	for _, p := range salary() {
		taxable[p.Code] = p.Taxable
	}
	plain := compute(func(*Input) {})
	if got, was := TaxableIncome(r, DefaultSettings(), taxable, 0), TaxableIncome(plain, DefaultSettings(), taxable, 0); got != was-rs(5000) {
		t.Errorf("taxable income %s, want %s less 5,000", got, was)
	}

	// Above half the net: half recovered, the rest receivable.
	r = compute(func(in *Input) {
		in.Arrears = []payrun.Arrear{{Period: nov, Amount: -rs(30000), Taxable: -rs(30000)}}
	})
	half := rs(38709) / 2
	var rec, receivable Paise
	for _, l := range r.Lines {
		switch l.Code {
		case payrun.RecoveryCode:
			rec = l.Amount
		case CodeReceivableAdjust:
			receivable = l.Amount
			if l.Kind != Info {
				t.Errorf("the receivable is %s, want info", l.Kind)
			}
		}
	}
	if rec != -half || receivable != rs(30000)-half || r.Receivable != rs(30000)-half {
		t.Errorf("recovered %s, receivable line %s, receivable %s; want %s and %s", rec, receivable, r.Receivable, -half, rs(30000)-half)
	}

	// A refund is paid; arrears owed are still paid.
	r = compute(func(in *Input) {
		in.LeaveAdjust = []payrun.LeaveAdjustment{{Period: dec, Tenths: -10, Amount: rs(1000), Taxable: rs(1000)}}
		in.Arrears = []payrun.Arrear{{Period: nov, Amount: rs(500), Taxable: rs(500)}}
	})
	if got := summary(r); !reflect.DeepEqual(got, with("LOP_ADJ=1000.00", "ARREARS=500.00")) {
		t.Fatalf("refund lines %v", got)
	}
	if r.Gross != rs(40209) {
		t.Errorf("gross %s, want 40209", r.Gross)
	}
}
