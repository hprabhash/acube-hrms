package statutory

import "testing"

// IMP-191 (F1): under the old regime the year's professional tax is deducted from salary income
// with the standard deduction; under the new regime it is not.
func TestProfessionalTaxDeductedUnderTheOldRegimeOnly(t *testing.T) {
	in := func(r Regime) TaxInput {
		return TaxInput{Regime: r, GrossSalary: Rupees(1050000), ProfessionalTax: Rupees(2500), Age: 35, TaxYearStart: day("2026-04-01")}
	}
	old, err := Defaults().AnnualTax(in(RegimeOld))
	if err != nil {
		t.Fatal(err)
	}
	// ₹10,50,000 − ₹50,000 − ₹2,500 = ₹9,97,500: ₹12,500 + 20% of ₹4,97,500 = ₹1,12,000, cess ₹4,480.
	eq(t, "old: taxable", old.Taxable, Rupees(997500))
	eq(t, "old: total", old.Total, Rupees(116480))

	nw, err := Defaults().AnnualTax(in(RegimeNew))
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "new: taxable ignores professional tax", nw.Taxable, Rupees(975000))

	// Never below nil salary income: other income still counts in full.
	small := TaxInput{Regime: RegimeOld, GrossSalary: Rupees(51000), ProfessionalTax: Rupees(2500), OtherIncome: Rupees(1000),
		Age: 35, TaxYearStart: day("2026-04-01")}
	r, err := Defaults().AnnualTax(small)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "salary income floored at nil", r.Taxable, Rupees(1000))
}
