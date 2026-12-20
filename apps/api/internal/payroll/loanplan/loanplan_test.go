package loanplan

import (
	"errors"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

var on = time.Date(2026, 12, 15, 0, 0, 0, 0, time.UTC)

func rule(t *testing.T) Rule {
	t.Helper()
	r, err := RuleOn(on)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

// The design's worked examples (Loans.dc.html, DESIGN_SPEC_LOANS.md "Plan a loan").
func TestPlanDesignExamples(t *testing.T) {
	r := rule(t)
	adv, err := r.Plan(Advance, statutory.Rupees(30000), 3)
	if err != nil {
		t.Fatal(err)
	}
	if adv.Instalment != statutory.Rupees(10000) || adv.Interest != 0 || adv.Total != statutory.Rupees(30000) || adv.RateBP != 0 {
		t.Fatalf("advance: %+v", adv)
	}
	loan, err := r.Plan(Loan, statutory.Rupees(100000), 12)
	if err != nil {
		t.Fatal(err)
	}
	if loan.Instalment != statutory.Rupees(8607) || loan.Interest != statutory.Rupees(3280) || loan.Total != statutory.Rupees(103280) || loan.RateBP != 600 {
		t.Fatalf("loan: %+v", loan)
	}
	// Interest-free up to ₹20,000.
	small, _ := r.Plan(Loan, statutory.Rupees(20000), 6)
	if small.Interest != 0 || small.Instalment != statutory.Rupees(3334) || small.Total != statutory.Rupees(20000) {
		t.Fatalf("small loan: %+v", small)
	}
}

func TestPlanRefusesOutsideTheRule(t *testing.T) {
	r := rule(t)
	for _, c := range []struct {
		kind   Kind
		amount statutory.Paise
		months int
		want   error
	}{
		{Advance, statutory.Rupees(10000), 1, ErrTenure},
		{Advance, statutory.Rupees(10000), 7, ErrTenure},
		{Loan, statutory.Rupees(10000), 25, ErrTenure},
		{Loan, statutory.Rupees(300001), 12, ErrLimit},
		{Loan, 0, 12, ErrAmount},
		{Advance, -100, 3, ErrAmount},
		{Kind("car"), statutory.Rupees(1000), 3, ErrKind},
	} {
		if _, err := r.Plan(c.kind, c.amount, c.months); !errors.Is(err, c.want) {
			t.Errorf("%s %v over %d: %v, want %v", c.kind, c.amount, c.months, err, c.want)
		}
	}
}

// Each month recovers the instalment, the last one what is left.
func TestDue(t *testing.T) {
	r := rule(t)
	p, _ := r.Plan(Loan, statutory.Rupees(100000), 12)
	if got := Due(p, statutory.Rupees(8607)*10, false); got != statutory.Rupees(8607) {
		t.Fatalf("11th: %v", got)
	}
	if got := Due(p, statutory.Rupees(8607)*11, false); got != statutory.Rupees(8603) {
		t.Fatalf("last: %v", got)
	}
	if got := Due(p, p.Total, false); got != 0 {
		t.Fatalf("closed: %v", got)
	}
}

// Settling early: the principal still owed; interest not yet due is waived, and each recovery
// counts towards principal and interest in proportion.
func TestDueWhenSettling(t *testing.T) {
	r := rule(t)
	p, _ := r.Plan(Loan, statutory.Rupees(100000), 12)
	// Owner decision D-17 (4), 2026-12-20, replaced the proportional basis (principal share of
	// 51,642 × 1,00,000 ÷ 1,03,280 owed 49,998.06): the reducing balance after six instalments,
	// 50,745.92, and the month's interest, 253.73 (Z-25a; see z25a_schedule_test.go).
	if got := Due(p, statutory.Rupees(8607)*6, true); got != statutory.Paise(5099965) {
		t.Fatalf("settle: %v", got)
	}
	adv, _ := r.Plan(Advance, statutory.Rupees(30000), 3)
	if got := Due(adv, statutory.Rupees(10000), true); got != statutory.Rupees(20000) {
		t.Fatalf("settle advance: %v", got)
	}
}

func TestRuleCarriesItsSource(t *testing.T) {
	r := rule(t)
	if r.Source.Ref == "" || r.EffectiveFrom.IsZero() || r.LoanLimit != statutory.Rupees(300000) || r.ShareGuidelinePct != 40 {
		t.Fatalf("rule: %+v", r)
	}
	if _, err := RuleOn(time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)); !errors.Is(err, statutory.ErrNoRule) {
		t.Fatalf("before any rule: %v", err)
	}
}
