package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-29a (KL-141; owner decision 2026-12-16 F3; Code on Social Security 2020 s.64): the maternity medical
// bonus, paid once a birth in the run of the month the leave starts, priced by the caller (the leave
// policy's amount). It is taxable one-time pay and not wages, like the unused benefit (provisional,
// IMP-293: the adviser confirms).
func TestMaternityMedicalBonusIsTaxablePayButNotWages(t *testing.T) {
	e := worker()
	e.MedicalBonuses = []MedicalBonus{{Code: MedicalBonusPrefix + "20270115", Name: "Maternity medical bonus (expected delivery 15 Jan 2027)", Amount: st.Rupees(3500)}}
	l := compute(t, base(), e, nov)
	plain := compute(t, base(), worker(), nov)
	eq(t, "item", item(l, "MMB_20270115"), st.Rupees(3500))
	eq(t, "gross", l.Gross, plain.Gross+st.Rupees(3500))
	eq(t, "one-time pay", l.VariableEarnings, plain.VariableEarnings+st.Rupees(3500))
	eq(t, "taxable", l.Taxable, plain.Taxable+st.Rupees(3500))
	eq(t, "pf unchanged", l.PF.Employee, plain.PF.Employee)
	eq(t, "esi unchanged", l.ESIEmployee, plain.ESIEmployee)
	for _, i := range l.Items {
		if i.Code == "MMB_20270115" && (i.Kind != Earning || i.ComponentID != "") {
			t.Errorf("item: %+v", i)
		}
	}
	e.MedicalBonuses[0].Amount = 0
	if _, err := Compute(st.Defaults(), nov, base(), e); err == nil {
		t.Fatal("a zero bonus was accepted")
	}
}
