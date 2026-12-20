package payrun

import (
	"testing"

	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-25c (owner decision D-17 (7); KL-105): the perquisite of a cheap loan is taxable pay the person
// is not paid. It raises the month's taxable pay and the year's projection, never gross or net.
func TestLoanPerquisiteIsTaxedNotPaid(t *testing.T) {
	e := worker()
	e.LoanPerquisite = st.Rupees(3000)
	l := compute(t, base(), e, nov)
	plain := compute(t, base(), worker(), nov)
	eq(t, "perquisite", l.LoanPerquisite, st.Rupees(3000))
	eq(t, "taxable", l.Taxable, plain.Taxable+st.Rupees(3000))
	eq(t, "projected", l.ProjectedTaxable, plain.ProjectedTaxable+st.Rupees(3000))
	eq(t, "gross", l.Gross, plain.Gross)
	eq(t, "net", l.Net, plain.Net-(l.TDS-plain.TDS))
}
