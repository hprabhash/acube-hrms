package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-21b (KL-101 part; S.O. 2351(E) of 8 May 2026 under the Code's s.2(26)): an employee whose wages
// rise above the ceiling after a contribution period begins stays covered, with contributions on the
// actual wages, to the period's end (30 September or 31 March); coverage is decided afresh at the next
// period's start. Each share is rounded up to the rupee (rule 19(1)).
func TestESICoverageLastsToThePeriodsEnd(t *testing.T) {
	s := Settings{Basis: Calendar, ESI: true, Regime: st.RegimeNew}
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(11000)}, {special, st.Rupees(11001)}} // ₹22,001 from November
	eq(t, "above the ceiling, not covered at the period's start either", compute(t, s, e, nov).ESIEmployee, Paise(0))

	e.ESIStartWages = ptr(st.Rupees(20000)) // the wages in force on 1 October
	l := compute(t, s, e, nov)
	// ¾% of ₹22,001 is ₹165.0075, rounded up to ₹166; 3¼% is ₹715.0325, rounded up to ₹716.
	eq(t, "employee share, covered to 31 March", l.ESIEmployee, st.Rupees(166))
	eq(t, "employer share", l.ESIEmployer, st.Rupees(716))

	e.ESIStartWages = nil
	e.ESICoveredEarlier = true // a run earlier in the period covered them
	eq(t, "covered earlier in the period", compute(t, s, e, nov).ESIEmployee, st.Rupees(166))

	// A person with a disability: the ₹25,000 ceiling.
	e.ESICoveredEarlier = false
	e.PTClass = st.PTDisability
	eq(t, "disability ceiling", compute(t, s, e, nov).ESIEmployee, st.Rupees(166))
}
