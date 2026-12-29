package payroll

import (
	"bytes"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
)

// UX-D-027 (owner decision D-79): the payslip template. Earnings and deductions always appear; the
// switches add or leave out the PAN, the bank account, the UAN, the days paid, the year to date, the
// leave left, the projected annual tax and the signatory. The default prints what the PDF printed
// before (TestPayslipPDF).
func TestPayslipTemplatePDF(t *testing.T) {
	p := slip()
	tax := "137280.00"
	p.ProjectedTax = &tax
	has := func(b []byte, s string) bool { return bytes.Contains(b, []byte(s)) }

	// All off: only the earnings, deductions, net pay and the fixed sections.
	b, _ := payslipPDFWith(nil, "Acube", p, generated, slipExtras{})
	b = plain(b)
	for _, gone := range []string{`(•••••3412K) Tj`, "(UAN) Tj", "(Paid days) Tj", "credited to account", "(Year to date) Tj",
		"(Projected annual tax) Tj", "(Leave left on", "(Authorised signatory) Tj"} {
		if has(b, gone) {
			t.Errorf("all off, yet %s", gone)
		}
	}
	for _, kept := range []string{"(Earnings) Tj", "(Deductions) Tj", "(Net pay) Tj", "(₹1,20,000.00) Tj", "(Projected taxable salary for the year) Tj"} {
		if !has(b, kept) {
			t.Errorf("all off, missing %s", kept)
		}
	}

	// All on: the leave left, the projected annual tax and the signatory too.
	all := slipShow{pan: true, bank: true, uan: true, days: true, leave: true, ytd: true, projectedTax: true, signatory: true}
	b, _ = payslipPDFWith(nil, "Acube", p, generated, slipExtras{show: all, signatory: "Ramesh Iyer", signatoryRole: "Chief Financial Officer",
		leave: []leave.Left{{Code: "EL", Name: "Earned leave", Days: "14"}, {Code: "CL", Name: "Casual leave", Days: "1"}}})
	b = plain(b)
	for _, want := range []string{`(•••••3412K) Tj`, "(UAN) Tj", "(Paid days) Tj", "credited to account", "(Year to date) Tj",
		"(Projected annual tax) Tj", "(₹1,37,280.00) Tj", "(Leave left on 14 Dec 2026) Tj", "(Earned leave) Tj", "(14 days) Tj", "(1 day) Tj",
		"(Ramesh Iyer) Tj", "(Chief Financial Officer) Tj", "(Authorised signatory) Tj"} {
		if !has(b, want) {
			t.Errorf("all on, missing %s", want)
		}
	}

	// A month computed before the projected tax was recorded shows none; no signatory set, none drawn.
	p.ProjectedTax = nil
	b, _ = payslipPDFWith(nil, "Acube", p, generated, slipExtras{show: all})
	b = plain(b)
	if has(b, "(Projected annual tax) Tj") || has(b, "(Authorised signatory) Tj") || has(b, "(Leave left on") {
		t.Error("nothing to show, yet shown")
	}
}
