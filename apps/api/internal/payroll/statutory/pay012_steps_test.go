package statutory

import "testing"

// PAY-012 (IMP-385): the tax statement shows each step, so the result tells what came off: the
// standard deduction and professional tax from salary, the HRA exemption, the capped home-loan
// interest and the Chapter VI-A deductions after their caps. They add up to the taxable income, and
// the totals are what they were before.
func TestTheStepsAddUpToTheTaxableIncome(t *testing.T) {
	r := Defaults()
	year := day("2026-04-01")
	in := TaxInput{Regime: RegimeOld, GrossSalary: Rupees(1800000), OtherIncome: Rupees(20000), ProfessionalTax: Rupees(2500), Age: 35, TaxYearStart: year,
		Deductions: Deductions{Section80C: Rupees(200000), HomeLoanInterest: Rupees(350000), HRAExempt: Rupees(120000), Section80E: Rupees(30000), Section80G: Rupees(10000)}}
	res, err := r.AnnualTax(in)
	if err != nil {
		t.Fatal(err)
	}
	rule, _ := pick(r.TaxRules, year)
	if res.StandardDeduction != rule.Old.StandardDeduction || res.ProfessionalTax != Rupees(2500) {
		t.Fatalf("from salary: %v and %v", res.StandardDeduction, res.ProfessionalTax)
	}
	if res.HRAExempt != Rupees(120000) || res.HomeLoanInterest != rule.CapHomeLoan || res.ChapterVIA != rule.Cap80C+Rupees(30000)+Rupees(10000) {
		t.Fatalf("deductions: hra %v, loan %v (cap %v), VI-A %v", res.HRAExempt, res.HomeLoanInterest, rule.CapHomeLoan, res.ChapterVIA)
	}
	if got := in.GrossSalary + in.OtherIncome - res.StandardDeduction - res.ProfessionalTax - res.HRAExempt - res.HomeLoanInterest - res.ChapterVIA; got != res.Taxable {
		t.Fatalf("the steps give %v, taxable %v", got, res.Taxable)
	}
	// The new regime: the standard deduction only.
	in.Regime = RegimeNew
	n, err := r.AnnualTax(in)
	if err != nil {
		t.Fatal(err)
	}
	if n.ProfessionalTax != 0 || n.HRAExempt != 0 || n.HomeLoanInterest != 0 || n.ChapterVIA != 0 || n.Taxable != in.GrossSalary+in.OtherIncome-rule.New.StandardDeduction {
		t.Fatalf("new regime: %+v", n)
	}
	// A salary below the standard deduction uses only what there is.
	small, err := r.AnnualTax(TaxInput{Regime: RegimeNew, GrossSalary: Rupees(30000), Age: 35, TaxYearStart: year})
	if err != nil {
		t.Fatal(err)
	}
	if small.StandardDeduction != Rupees(30000) || small.Taxable != 0 {
		t.Fatalf("small salary: %+v", small)
	}
}
