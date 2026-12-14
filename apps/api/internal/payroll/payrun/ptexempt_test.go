package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-099: a monthly run exempts from professional tax a person the state's law exempts: by age
// on the last day of the month (Maharashtra and Karnataka, 65) or by the class recorded.
func TestProfessionalTaxExemptions(t *testing.T) {
	mh := base()
	mh.PTCode = "MH"
	pt := func(s Settings, born string, class st.PTClass) st.Paise {
		e := worker()
		e.Salary = []Pay{{basic, st.Rupees(40000)}}
		e.Born = ptr(day(born))
		e.PTClass = class
		return compute(t, s, e, nov).PT
	}
	eq(t, "Maharashtra, 65 on 30 November", pt(mh, "1961-11-30", ""), 0)
	eq(t, "Maharashtra, 65 on 1 December", pt(mh, "1961-12-01", ""), st.Rupees(200))
	eq(t, "Maharashtra, a disability", pt(mh, "1990-01-01", st.PTDisability), 0)
	eq(t, "Karnataka, 65", pt(base(), "1961-11-01", ""), 0)
	eq(t, "Karnataka, a guardian (not exempt there)", pt(base(), "1990-01-01", st.PTDisabilityGuardian), st.Rupees(200))
}
