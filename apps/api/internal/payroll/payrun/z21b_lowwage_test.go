package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-21b: at ₹176 a day or less the employee pays no ESI; the employer's 3¼% is charged.
func TestESILowDailyWageInTheRun(t *testing.T) {
	s := Settings{Basis: Calendar, ESI: true, Regime: st.RegimeNew}
	e := worker()
	e.Salary = []Pay{{basic, st.Rupees(5000)}} // ₹166.67 a day in November
	l := compute(t, s, e, nov)
	eq(t, "no employee share", l.ESIEmployee, Paise(0))
	eq(t, "employer share, 3¼% of ₹5,000 rounded up", l.ESIEmployer, st.Rupees(163))
}
