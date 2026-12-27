package filings

import (
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-25c (owner decision D-17 (7); KL-105): a loan perquisite is taxable salary that was not paid.
// Part C adds it as perquisites, apart from the salary paid, and the earnings not taxable stay the
// earnings paid less the taxable salary paid (never below zero because of it).
func TestForm130LoanPerquisite(t *testing.T) {
	in := form130Input()
	in.Months[8].Taxable += rs(2750) // December: ₹2,750 perquisite in taxable pay
	in.Months[8].Perquisite = rs(2750)
	in.Months[0].Gross += rs(5000) // April: a ₹5,000 reimbursement, not taxable
	c, err := ComputeForm130(statutory.Defaults(), in)
	if err != nil {
		t.Fatal(err)
	}
	if c.Perquisites != rs(2750) || c.NotTaxable != rs(5000) || c.Salary != rs(1202750) {
		t.Fatalf("perquisite in Part C: %+v", c)
	}
	s := string(plain(Form130PDF(in, c, time.Date(2027, 4, 10, 0, 0, 0, 0, time.UTC)).Content))
	if !strings.Contains(s, "value of perquisites, section 17") {
		t.Fatal("Part C lacks the perquisites") // the PDF escapes parentheses, so the search stops before them
	}
	if c, _ = ComputeForm130(statutory.Defaults(), form130Input()); c.Perquisites != 0 {
		t.Fatalf("none without one: %+v", c)
	}
	if s = string(plain(Form130PDF(form130Input(), c, time.Date(2027, 4, 10, 0, 0, 0, 0, time.UTC)).Content)); strings.Contains(s, "value of perquisites") {
		t.Fatal("no perquisites row without one")
	}
}
