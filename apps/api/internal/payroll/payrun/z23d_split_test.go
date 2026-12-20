package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-23d (KL-101 part; owner decision D-16 (4)): arrears are shown on the payslip split by month and
// by tax year, for relief on arrears (section 89): one earning a month, oldest first, named with the
// month and the tax year it belongs to.
func TestComputeSplitsArrearsByMonthAndTaxYear(t *testing.T) {
	e := worker()
	e.Arrears = []Arrear{
		{Period: day("2026-03-01"), Amount: st.Rupees(1000), Taxable: st.Rupees(1000)},
		{Period: day("2026-04-01"), Amount: st.Rupees(1200), Taxable: st.Rupees(1200)},
		{Period: oct, Amount: st.Rupees(1500), Taxable: st.Rupees(1500)},
	}
	l := compute(t, Settings{Basis: Calendar, PF: true, Regime: st.RegimeNew}, e, nov)
	type line struct {
		name   string
		amount Paise
	}
	var got []line
	for _, i := range l.Items {
		if i.Code == ArrearsCode {
			got = append(got, line{i.Name, i.Amount})
		}
	}
	want := []line{
		{"Salary arrears for Mar 2026 (tax year 2025-26)", st.Rupees(1000)},
		{"Salary arrears for Apr 2026 (tax year 2026-27)", st.Rupees(1200)},
		{"Salary arrears for Oct 2026 (tax year 2026-27)", st.Rupees(1500)},
	}
	if len(got) != len(want) {
		t.Fatalf("arrears lines %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("line %d: %v, want %v", i, got[i], want[i])
		}
	}
	eq(t, "arrears earnings", l.ArrearsEarnings, st.Rupees(3700))
}

func TestTaxYearName(t *testing.T) {
	for m, want := range map[string]string{"2026-03-01": "2025-26", "2026-04-01": "2026-27", "2099-12-01": "2099-00", "2000-01-01": "1999-00"} {
		eq(t, m, taxYearName(day(m)), want)
	}
}
