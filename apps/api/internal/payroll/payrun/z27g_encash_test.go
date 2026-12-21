package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-27g (KL-122; owner decision 2026-12-16, F2): leave days a closed year encashed under the OSH
// Code are paid as one-time pay, priced by the caller. Leave encashment is not wages for PF or ESI
// (EXIT_SETTLEMENT_RESEARCH_2026-12-15 section 3), is paid after the wage-based deductions like
// claims (professional tax on the salary alone), and is fully taxable during service.
func TestYearEndLeaveEncashmentIsTaxablePayButNotWages(t *testing.T) {
	low := func() Employee {
		e := worker()
		e.Salary = []Pay{{basic, st.Rupees(10000)}, {special, st.Rupees(10000)}}
		return e
	}
	e := low()
	e.LeaveEncash = []LeaveEncash{{Ref: "cl1", Days: "6.5", Name: "Leave encashed at the 2025 year end: Earned leave, 6.5 days", Amount: st.Rupees(5000)}}
	l := compute(t, base(), e, nov)
	plain := compute(t, base(), low(), nov)
	eq(t, "item", item(l, LeaveEncashCode), st.Rupees(5000))
	eq(t, "gross", l.Gross, plain.Gross+st.Rupees(5000))
	eq(t, "one-time pay", l.VariableEarnings, plain.VariableEarnings+st.Rupees(5000))
	eq(t, "taxable", l.Taxable, plain.Taxable+st.Rupees(5000))
	eq(t, "net", l.Net, plain.Net+st.Rupees(5000)-(l.TDS-plain.TDS))
	eq(t, "pf unchanged", l.PF.Employee, plain.PF.Employee)
	eq(t, "esi unchanged", l.ESIEmployee, plain.ESIEmployee)
	eq(t, "esi employer unchanged", l.ESIEmployer, plain.ESIEmployer)
	eq(t, "pt unchanged", l.PT, plain.PT)
	if plain.ESIEmployee == 0 {
		t.Fatal("the fixture should be covered by ESI")
	}
	if len(l.LeaveEncash) != 1 || l.LeaveEncash[0].Ref != "cl1" || l.LeaveEncash[0].Days != "6.5" {
		t.Fatalf("paid: %+v", l.LeaveEncash)
	}
	for _, i := range l.Items {
		if i.Code == LeaveEncashCode && (i.Kind != Earning || i.ComponentID != "" || i.Name != "Leave encashed at the 2025 year end: Earned leave, 6.5 days") {
			t.Errorf("item: %+v", i)
		}
	}
}

// An amount of zero or less is a caller's error.
func TestYearEndLeaveEncashmentAboveZero(t *testing.T) {
	e := worker()
	e.LeaveEncash = []LeaveEncash{{Ref: "cl1", Days: "1", Name: "x", Amount: 0}}
	if _, err := Compute(st.Defaults(), nov, base(), e); err == nil {
		t.Fatal("a zero encashment was accepted")
	}
}
