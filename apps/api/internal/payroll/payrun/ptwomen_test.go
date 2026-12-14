package payrun

import (
	"testing"
	"time"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-097: where a state's professional tax has a women's table (Maharashtra, from 1 April
// 2023: nil up to 25,000 a month), a woman's PT follows it; everyone else, gender not recorded
// included, follows the general table.
func TestProfessionalTaxUsesTheWomensTable(t *testing.T) {
	mh := base()
	mh.PTCode = "MH"
	pt := func(female bool, monthly int64, period time.Time) st.Paise {
		e := worker()
		e.Salary = []Pay{{basic, st.Rupees(monthly)}}
		e.Female = female
		return compute(t, mh, e, period).PT
	}
	eq(t, "a man at 20,000", pt(false, 20000, nov), st.Rupees(200))
	eq(t, "a woman at 20,000", pt(true, 20000, nov), 0)
	eq(t, "a woman at 30,000", pt(true, 30000, nov), st.Rupees(200))
	eq(t, "a woman at 30,000 in February", pt(true, 30000, day("2027-02-01")), st.Rupees(300))

	// A state without a women's table: the same for everyone.
	eq(t, "Karnataka, a woman at 30,000", compute(t, base(), func() Employee {
		e := worker()
		e.Salary = []Pay{{basic, st.Rupees(30000)}}
		e.Female = true
		return e
	}(), nov).PT, st.Rupees(200))
}
