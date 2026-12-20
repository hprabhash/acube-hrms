package loanplan

import (
	"math/big"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-25d (owner decision D-17 (7); KL-105): a medical loan's perquisite is on the part insurance
// reimbursed only, while the rule exempts medical loans; it still counts towards the threshold.
func TestMedicalLoanPerquisite(t *testing.T) {
	bench := statutory.BP(1100)
	rule := statutory.LoanPerquisiteRule{Threshold: statutory.Rupees(200000), Benchmark: &bench, MedicalExempt: true}
	medical := Balance{Principal: statutory.Rupees(300000), Medical: true}
	if got := Perquisite(rule, []Balance{medical}); got != 0 {
		t.Fatalf("a medical loan: %d", got)
	}
	// ₹1,20,000 reimbursed: 11% of it for a month, ₹1,100.
	medical.Insured = statutory.Rupees(120000)
	if got := Perquisite(rule, []Balance{medical}); got != 110000 {
		t.Fatalf("the insured part: %d", got)
	}
	// Insurance above the balance: the balance.
	medical.Insured = statutory.Rupees(400000)
	if got := Perquisite(rule, []Balance{medical}); got != 275000 {
		t.Fatalf("insured above the balance: %d", got)
	}
	// The rule switched off: the whole balance.
	rule.MedicalExempt = false
	medical.Insured = 0
	if got := Perquisite(rule, []Balance{medical}); got != 275000 {
		t.Fatalf("no exemption: %d", got)
	}
	// It counts towards the threshold: a ₹1,50,000 medical loan and a ₹1,00,000 loan exceed ₹2,00,000.
	rule.MedicalExempt = true
	got := Perquisite(rule, []Balance{{Principal: statutory.Rupees(150000), Medical: true}, {Principal: statutory.Rupees(100000)}})
	if got != 91667 {
		t.Fatalf("threshold with a medical loan: %d", got)
	}
}

// A settlement values the part of the month up to the last working day, to the paisa, half up.
func TestPartOfMonth(t *testing.T) {
	if got := PartOf(275000, big.NewRat(20, 30)); got != 183333 {
		t.Fatalf("20 of 30 days: %d", got)
	}
	if got := PartOf(275000, big.NewRat(1, 1)); got != 275000 {
		t.Fatalf("a whole month: %d", got)
	}
}
