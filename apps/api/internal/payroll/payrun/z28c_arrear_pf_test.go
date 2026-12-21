package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-28c2 (KL-154, KL-162; EPFO arrear ECR, STATUTORY_RESEARCH_2026-12-21_ECR.md section 1): the PF a
// line charges on arrears is kept apart, as the difference from the same month without them, so an
// arrear return can carry it and the month's return the rest; nothing is recomputed.
func TestThePFOnArrearsIsKeptApart(t *testing.T) {
	e := Employee{ID: "e1", Joined: day("2024-04-01"), HasBank: true,
		Salary:  []Pay{{basic, st.Rupees(20000)}, {hra, st.Rupees(10000)}},
		Arrears: []Arrear{{Period: oct, Amount: st.Rupees(4400), Taxable: st.Rupees(4000), Wages: st.Rupees(3000), Excluded: st.Rupees(1400)}}}
	l := compute(t, Settings{Basis: Calendar, PF: true, Regime: st.RegimeNew}, e, nov)
	without := e
	without.Arrears = nil
	b := compute(t, Settings{Basis: Calendar, PF: true, Regime: st.RegimeNew}, without, nov)
	a := l.PFArrears
	eq(t, "arrear PF wages", a.Wages, st.Rupees(3000))
	eq(t, "arrear EPS wages", a.EPSWages, l.PF.EPSWages-b.PF.EPSWages)
	eq(t, "arrear EDLI wages", a.EDLIWages, l.PF.EDLIWages-b.PF.EDLIWages)
	eq(t, "arrear employee share", a.Employee, st.Rupees(360))
	eq(t, "arrear EPS", a.EPS, l.PF.EPS-b.PF.EPS)
	eq(t, "arrear employer EPF", a.EmployerEPF, l.PF.EmployerEPF-b.PF.EmployerEPF)
	eq(t, "the shares add up", a.EPS+a.EmployerEPF, a.Employee)
	eq(t, "no arrears, nothing apart", b.PFArrears.Employee, Paise(0))

	// Already at the ceiling: the arrears add no PF, so nothing is apart.
	e.Salary = []Pay{{basic, st.Rupees(40000)}}
	l = compute(t, Settings{Basis: Calendar, PF: true, Regime: st.RegimeNew}, e, nov)
	eq(t, "at the ceiling", l.PFArrears.Wages, Paise(0))
	eq(t, "at the ceiling, no share", l.PFArrears.Employee, Paise(0))
}
