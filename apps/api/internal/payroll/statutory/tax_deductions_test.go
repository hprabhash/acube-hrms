package statutory

import (
	"encoding/json"
	"testing"
	"time"
)

// Z-21 (KL-104; research .project/research/Z21_STATUTORY_RESEARCH_2026-12-20.md, section A): the
// old-regime deductions of the Income-tax Act 2025 that were 80DD, 80DDB, 80E, 80G, 80TTA/TTB and
// 80CCD(1B), each within the tax rule's limit. Owner-approved, awaiting the payroll adviser (D-10).
func TestOldRegimeDeductionsOfThe2025Act(t *testing.T) {
	r := Defaults()
	start := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	rule, err := r.TaxRuleOn(start)
	if err != nil {
		t.Fatal(err)
	}
	for name, got := range map[string]Paise{
		"80DD": rule.Cap80DD, "80DD severe": rule.Cap80DDSevere, "80DDB": rule.Cap80DDB, "80DDB senior": rule.Cap80DDBSenior,
		"80CCD(1B)": rule.CapNPS, "80TTA": rule.CapSavingsInterest, "80TTB": rule.CapSeniorInterest,
	} {
		want := map[string]Paise{"80DD": Rupees(75000), "80DD severe": Rupees(125000), "80DDB": Rupees(40000), "80DDB senior": Rupees(100000),
			"80CCD(1B)": Rupees(50000), "80TTA": Rupees(10000), "80TTB": Rupees(50000)}[name]
		if got != want {
			t.Errorf("%s limit %v, want %v", name, got, want)
		}
	}
	if rule.Cap80GPercent != 1000 {
		t.Errorf("80G cap %v, want 10%%", rule.Cap80GPercent)
	}

	taxable := func(in TaxInput) Paise {
		t.Helper()
		in.TaxYearStart = start
		res, err := r.AnnualTax(in)
		if err != nil {
			t.Fatal(err)
		}
		return res.Taxable
	}
	// Rs 15 lakh salary less the Rs 50,000 standard deduction: Rs 14.5 lakh before deductions.
	base := TaxInput{Regime: RegimeOld, GrossSalary: Rupees(1500000), Age: 40}
	if got := taxable(base); got != Rupees(1450000) {
		t.Fatalf("before deductions %v", got)
	}
	cases := []struct {
		name string
		d    Deductions
		age  int
		inc  Paise
		want Paise // deducted
	}{
		{"80DD within its limit", Deductions{Section80DD: Rupees(60000)}, 40, 0, Rupees(60000)},
		{"80DD above its limit", Deductions{Section80DD: Rupees(90000)}, 40, 0, Rupees(75000)},
		{"80DD severe", Deductions{Section80DD: Rupees(200000), Severe80DD: true}, 40, 0, Rupees(125000)},
		{"80DDB", Deductions{Section80DDB: Rupees(55000)}, 40, 0, Rupees(40000)},
		{"80DDB for a senior", Deductions{Section80DDB: Rupees(55000), Senior80DDB: true}, 40, 0, Rupees(55000)},
		{"80E in full", Deductions{Section80E: Rupees(230000)}, 40, 0, Rupees(230000)},
		{"80CCD(1B)", Deductions{NPS: Rupees(80000)}, 40, 0, Rupees(50000)},
		{"80TTA on savings interest", Deductions{SavingsInterest: Rupees(14000), DepositInterest: Rupees(30000)}, 40, Rupees(44000), Rupees(10000)},
		{"80TTB for a senior on all deposits", Deductions{SavingsInterest: Rupees(14000), DepositInterest: Rupees(30000)}, 62, Rupees(44000), Rupees(44000)},
		// 80G: at most 10% of the income after the other deductions (Rs 14.5 lakh less Rs 1.5 lakh 80C).
		{"80G within 10%", Deductions{Section80C: Rupees(150000), Section80G: Rupees(100000)}, 40, 0, Rupees(250000)},
		{"80G above 10%", Deductions{Section80C: Rupees(150000), Section80G: Rupees(200000)}, 40, 0, Rupees(150000 + 130000)},
	}
	for _, c := range cases {
		in := base
		in.Deductions, in.Age, in.OtherIncome = c.d, c.age, c.inc
		before := in
		before.Deductions = Deductions{}
		if got := taxable(before) - taxable(in); got != c.want {
			t.Errorf("%s: deducted %v, want %v", c.name, got, c.want)
		}
	}
	// None of them under the new regime.
	in := base
	in.Regime, in.Deductions = RegimeNew, Deductions{Section80DD: Rupees(75000), Section80E: Rupees(100000), NPS: Rupees(50000), Section80G: Rupees(10000)}
	before := in
	before.Deductions = Deductions{}
	if got := taxable(before) - taxable(in); got != 0 {
		t.Errorf("the new regime deducted %v", got)
	}
}

// The limits survive the stored form (D-10: they are configurable on Payroll › Settings › Statutory
// rules), and a company version stored before Z-21 without them reads as nil limits.
func TestDeductionLimitsInTheStoredForm(t *testing.T) {
	list, err := Defaults().Versions()
	if err != nil {
		t.Fatal(err)
	}
	back, err := FromVersions(list)
	if err != nil {
		t.Fatal(err)
	}
	rule, err := back.TaxRuleOn(time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	if rule.Cap80DD != Rupees(75000) || rule.Cap80DDSevere != Rupees(125000) || rule.Cap80DDB != Rupees(40000) ||
		rule.Cap80DDBSenior != Rupees(100000) || rule.Cap80GPercent != 1000 || rule.CapNPS != Rupees(50000) ||
		rule.CapSavingsInterest != Rupees(10000) || rule.CapSeniorInterest != Rupees(50000) {
		t.Fatalf("the limits read back: %+v", rule)
	}
	for _, fv := range list {
		if fv.Family != "tax" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal(fv.Rule, &m); err != nil {
			t.Fatal(err)
		}
		for _, k := range []string{"cap80dd", "cap80ddSevere", "cap80ddb", "cap80ddbSenior", "cap80gPercent", "capNps", "capSavingsInterest", "capSeniorInterest"} {
			delete(m, k)
		}
		old, _ := json.Marshal(m)
		fv.Rule = old
		if _, err := CheckVersion(fv); err != nil {
			t.Fatalf("a tax version without the Z-21 limits is refused: %v", err)
		}
	}
}
