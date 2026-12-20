package loanplan

import (
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-25c (owner decision D-17 (7); KL-105): the month's perquisite on cheap loans. The balance is the
// principal still owed at the month's start, its largest that month.
func TestOpening(t *testing.T) {
	p := Plan{Principal: 10000000, Months: 12, RateBP: 600, Instalment: 860700, Total: 10328400}
	for _, c := range []struct {
		recovered, want Paise
	}{{0, 10000000}, {860700, 9189300}, {860700 * 2, 8374547}, {860700 + 100, 9189300}, {10328400, 0}} {
		if got := Opening(p, c.recovered); got != c.want {
			t.Errorf("Opening after %d: %d, want %d", c.recovered, got, c.want)
		}
	}
}

func TestPerquisite(t *testing.T) {
	bench := statutory.BP(1100)
	rule := statutory.LoanPerquisiteRule{Threshold: statutory.Rupees(200000), Benchmark: &bench}
	loan := Balance{Principal: statutory.Rupees(300000), RateBP: 600}
	advance := Balance{Principal: statutory.Rupees(20000), RateBP: 0}
	// ₹3,00,000 at 6% against 11%: 5% a year, ₹1,250 a month; the advance, 11%: ₹183.33.
	if got := Perquisite(rule, []Balance{loan, advance}); got != 125000+18333 {
		t.Fatalf("above the threshold: %d", got)
	}
	// At most ₹2,00,000 in all: none.
	if got := Perquisite(rule, []Balance{{Principal: statutory.Rupees(180000), RateBP: 0}, {Principal: statutory.Rupees(20000), RateBP: 0}}); got != 0 {
		t.Fatalf("at the threshold: %d", got)
	}
	// Charged at or above the benchmark: none for that loan.
	if got := Perquisite(rule, []Balance{{Principal: statutory.Rupees(300000), RateBP: 1200}}); got != 0 {
		t.Fatalf("at a market rate: %d", got)
	}
	// No benchmark entered: no perquisite is valued.
	rule.Benchmark = nil
	if got := Perquisite(rule, []Balance{loan}); got != 0 {
		t.Fatalf("without a benchmark: %d", got)
	}
}
