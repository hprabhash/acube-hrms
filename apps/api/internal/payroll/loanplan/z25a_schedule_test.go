package loanplan

// LOAN-003 (Z-25a; owner decision D-17 (4), 2026-12-20; KL-105): a personal loan's interest is on the
// reducing balance, with a fixed monthly instalment and a schedule the employee can see; early
// repayment charges interest only up to the repayment date. The schedule's instalments add up to the
// plan's total, the last one taking what is left, so loans already stored keep their totals.

import (
	"math/big"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

func TestScheduleOnTheReducingBalance(t *testing.T) {
	r := rule(t)
	p, _ := r.Plan(Loan, statutory.Rupees(100000), 12)
	rows := Schedule(p)
	if len(rows) != 12 {
		t.Fatalf("rows: %d", len(rows))
	}
	// i = 6% ÷ 12 = 0.5% a month, on the balance, to the paisa (half up).
	want := []struct{ opening, interest, principal, closing statutory.Paise }{
		{10000000, 50000, 810700, 9189300},
		{9189300, 45947, 814753, 8374547},
		{8374547, 41873, 818827, 7555720},
	}
	for i, w := range want {
		g := rows[i]
		if g.Month != i+1 || g.Opening != w.opening || g.Interest != w.interest || g.Principal != w.principal || g.Closing != w.closing || g.Instalment != statutory.Rupees(8607) {
			t.Fatalf("row %d: %+v, want %+v", i+1, g, w)
		}
	}
	var total, principal, interest statutory.Paise
	for i, g := range rows {
		total += g.Instalment
		principal += g.Principal
		interest += g.Interest
		if g.Instalment != g.Interest+g.Principal || g.Closing != g.Opening-g.Principal {
			t.Fatalf("row %d does not add up: %+v", i+1, g)
		}
		if i > 0 && g.Opening != rows[i-1].Closing {
			t.Fatalf("row %d opens on another balance: %+v", i+1, g)
		}
	}
	last := rows[11]
	if total != p.Total || principal != p.Principal || interest != p.Interest || last.Closing != 0 || last.Instalment != statutory.Rupees(8603) {
		t.Fatalf("the schedule adds up to the plan: total %v principal %v interest %v last %+v", total, principal, interest, last)
	}
}

func TestScheduleInterestFree(t *testing.T) {
	r := rule(t)
	adv, _ := r.Plan(Advance, statutory.Rupees(20000), 6)
	rows := Schedule(adv)
	var total statutory.Paise
	for _, g := range rows {
		if g.Interest != 0 {
			t.Fatalf("an advance is interest-free: %+v", g)
		}
		total += g.Instalment
	}
	if len(rows) != 6 || rows[0].Instalment != statutory.Rupees(3334) || rows[5].Instalment != statutory.Rupees(3330) || total != adv.Total || rows[5].Closing != 0 {
		t.Fatalf("advance schedule: %+v", rows)
	}
}

// Settling early owes the balance after the instalments recovered and the interest of the month up to
// the repayment date, never more than the plan has left to recover.
func TestSettlingChargesInterestToTheRepaymentDate(t *testing.T) {
	r := rule(t)
	p, _ := r.Plan(Loan, statutory.Rupees(100000), 12)
	rows := Schedule(p)
	six := statutory.Rupees(8607) * 6
	opening := rows[6].Opening
	if opening != 5074592 {
		t.Fatalf("balance after six instalments: %v", opening)
	}
	// In a monthly run the month's interest is charged in full (to the month's end).
	if got := Due(p, six, true); got != opening+25373 {
		t.Fatalf("settle in a run: %v, want %v", got, opening+25373)
	}
	// At an exit on the 15th of a 30-day month: half the month's interest.
	if got := DueBy(p, six, big.NewRat(15, 30)); got != opening+12686 {
		t.Fatalf("settle at the 15th: %v, want %v", got, opening+12686)
	}
	// Part of an instalment recovered pays the month's interest first.
	if got := Due(p, six+statutory.Rupees(1000), true); got != opening+25373-statutory.Rupees(1000) {
		t.Fatalf("settle after a part instalment: %v", got)
	}
	// Nothing left, nothing due.
	if got := Due(p, p.Total, true); got != 0 {
		t.Fatalf("settled: %v", got)
	}
	// An advance owes what is left.
	adv, _ := r.Plan(Advance, statutory.Rupees(30000), 3)
	if got := DueBy(adv, statutory.Rupees(10000), big.NewRat(1, 2)); got != statutory.Rupees(20000) {
		t.Fatalf("settle an advance: %v", got)
	}
}
