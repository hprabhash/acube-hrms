package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-26g (owner decision D-18 (8)): the unused part of a benefit type's yearly limit, paid with the
// tax year's last monthly run when the type says so, priced by the caller. It is taxable pay, paid
// after the wage-based deductions like the claims it stands in for, and not wages (provisional,
// IMP-283: the adviser confirms).
func TestUnusedBenefitPayoutIsTaxablePayButNotWages(t *testing.T) {
	low := func() Employee {
		e := worker()
		e.Salary = []Pay{{basic, st.Rupees(10000)}, {special, st.Rupees(10000)}}
		return e
	}
	e := low()
	e.UnusedBenefits = []UnusedBenefit{{Code: "LTA", Name: "Unused Leave travel, tax year 2026-27", Amount: st.Rupees(12000)}}
	l := compute(t, base(), e, nov)
	plain := compute(t, base(), low(), nov)
	eq(t, "item", item(l, UnusedBenefitPrefix+"LTA"), st.Rupees(12000))
	eq(t, "gross", l.Gross, plain.Gross+st.Rupees(12000))
	eq(t, "one-time pay", l.VariableEarnings, plain.VariableEarnings+st.Rupees(12000))
	eq(t, "taxable", l.Taxable, plain.Taxable+st.Rupees(12000))
	eq(t, "pf unchanged", l.PF.Employee, plain.PF.Employee)
	eq(t, "esi unchanged", l.ESIEmployee, plain.ESIEmployee)
	eq(t, "pt unchanged", l.PT, plain.PT)
	for _, i := range l.Items {
		if i.Code == UnusedBenefitPrefix+"LTA" && (i.Kind != Earning || i.ComponentID != "" || i.Name != "Unused Leave travel, tax year 2026-27") {
			t.Errorf("item: %+v", i)
		}
	}
}

func TestUnusedBenefitPayoutAboveZero(t *testing.T) {
	e := worker()
	e.UnusedBenefits = []UnusedBenefit{{Code: "LTA", Name: "x", Amount: 0}}
	if _, err := Compute(st.Defaults(), nov, base(), e); err == nil {
		t.Fatal("a zero payout was accepted")
	}
}
