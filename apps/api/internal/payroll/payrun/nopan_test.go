package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-096: without a valid PAN, the year's tax is deducted at the higher of the rates in force
// and 20% of the total income (s.206AA; CBDT Circular 08/2013 para 4.8.1), and the line says so.
func TestNoPANDeductsAtTheHigherRate(t *testing.T) {
	line := func(noPAN bool) Line {
		e := worker()
		e.Salary = []Pay{{basic, st.Rupees(500000)}}
		e.NoPAN = noPAN
		return compute(t, base(), e, nov)
	}
	// November to March projects 25,00,000; taxable 24,25,000. At the rates in force the year's
	// tax is 3,07,500 + 4% cess = 3,19,800; 20% of the total income is 4,85,000. Five months left.
	with, without := line(false), line(true)
	eq(t, "TDS with a PAN", with.TDS, st.Rupees(63960))
	eq(t, "TDS without", without.TDS, st.Rupees(97000))
	if hasFlag(with.Flags, FlagNoPAN) || !hasFlag(without.Flags, FlagNoPAN) {
		t.Fatalf("flags %v and %v: only the line without a PAN says so", with.Flags, without.Flags)
	}
}

func TestNoPANBelowTheTaxableLimitDeductsNothing(t *testing.T) {
	e := worker()
	e.NoPAN = true
	l := compute(t, base(), e, nov)
	eq(t, "TDS", l.TDS, 0)
	if !hasFlag(l.Flags, FlagNoPAN) {
		t.Fatalf("flags %v: the line still says the PAN is missing", l.Flags)
	}
}

func TestNoPANOffCycleTaxesTheMarginAtTheHigherRate(t *testing.T) {
	e := worker()
	e.Variable = []Pay{{bonus, st.Rupees(300000)}}
	e.NoPAN = true
	l := offCycle(t, e, st.Rupees(2400000))
	// Projection 24,00,000 (taxable 23,25,000): 20% = 4,65,000. With the bonus, 27,00,000
	// (taxable 26,25,000): 20% = 5,25,000, above the rates in force. Margin 60,000.
	eq(t, "TDS", l.TDS, st.Rupees(60000))
	if !hasFlag(l.Flags, FlagNoPAN) {
		t.Fatalf("flags %v", l.Flags)
	}
}

func hasFlag(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}
