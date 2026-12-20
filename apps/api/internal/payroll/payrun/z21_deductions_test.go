package payrun

import (
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-21 (KL-104): an old-regime declaration's s.126 (80D), s.127 (80DD), s.128 (80DDB), s.129 (80E),
// s.133 (80G), s.124(3) (NPS) and s.153 (savings interest) amounts lower the year's tax; the employee's
// own s.126 limit follows their age.
func TestDeclaredDeductionsLowerTheYearsTax(t *testing.T) {
	rules := statutory.Defaults()
	period := time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC)
	born := time.Date(1990, 1, 1, 0, 0, 0, 0, time.UTC)
	e := Employee{Born: &born, Declaration: &Declaration{Regime: statutory.RegimeOld}}
	gross := statutory.Rupees(1500000)
	before, err := yearTax(rules, Settings{}, e, period, gross, 0, 5, 0, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	e.Declaration = &Declaration{Regime: statutory.RegimeOld, OtherIncome: statutory.Rupees(12000), SavingsInterest: statutory.Rupees(12000),
		Section80DSelf: statutory.Rupees(30000), Section80DParents: statutory.Rupees(60000), ParentsSenior: true,
		Section80DD: statutory.Rupees(75000), Section80DDB: statutory.Rupees(30000), Section80E: statutory.Rupees(40000),
		Section80G: statutory.Rupees(5000), NPS: statutory.Rupees(50000)}
	after, err := yearTax(rules, Settings{}, e, period, gross, 0, 5, 0, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	// Deducted: 80D self 25,000 (under 60) + parents 50,000 (senior) + 80DD 75,000 + 80DDB 30,000 + 80E 40,000
	// + 80G 5,000 + NPS 50,000 + savings interest 10,000 = 2,85,000, against 12,000 of interest added:
	// 2,73,000 less income at the 30% slab, plus 4% cess.
	want := before - statutory.Rupees(273000)*30/100*104/100
	if after != want {
		t.Fatalf("the year's tax %v, want %v (before %v)", after, want, before)
	}
}

// KL-104: the HRA exemption uses the HRA and Basic actually paid: earlier months as paid (a month
// with loss of pay paid less), this month as computed, and the salary only for months to come.
func TestHRAExemptionFollowsWhatWasPaid(t *testing.T) {
	rules := statutory.Defaults()
	period := time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC)
	e := Employee{
		Salary: []Pay{
			{Component: Component{Code: HRACode, Kind: Earning, Class: ClassExcluded, Taxable: true}, Amount: statutory.Rupees(20000)},
			{Component: Component{Code: "BASIC", Kind: Earning, Class: ClassWages, Taxable: true}, Amount: statutory.Rupees(40000)},
		},
		// April to September, one month with half its days unpaid.
		YTD:         YTD{Months: 6, HRA: statutory.Rupees(110000), Basic: statutory.Rupees(220000)},
		Declaration: &Declaration{Regime: statutory.RegimeOld, RentMonthly: statutory.Rupees(50000), Metro: true},
	}
	gross := statutory.Rupees(1500000)
	got, err := yearTax(rules, Settings{}, e, period, gross, 0, 5, 0, statutory.Rupees(10000), statutory.Rupees(20000))
	if err != nil {
		t.Fatal(err)
	}
	// HRA received 1,10,000 + 10,000 (October, half paid) + 5 × 20,000 = 2,20,000: the least of the three.
	want, err := rules.AnnualTax(statutory.TaxInput{Regime: statutory.RegimeOld, GrossSalary: gross, TaxYearStart: time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC),
		Deductions: statutory.Deductions{HRAExempt: statutory.Rupees(220000)}})
	if err != nil {
		t.Fatal(err)
	}
	if got != want.Total {
		t.Fatalf("tax %v, want %v", got, want.Total)
	}
}
