package payroll

import (
	"bytes"
	"fmt"
	"testing"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
)

func slip() api.Payslip {
	var p api.Payslip
	p.Kind, p.Period, p.PayDate = api.PayrollRunKindRegular, "2026-11", openapi_types.Date{Time: time.Date(2026, 11, 30, 0, 0, 0, 0, time.UTC)}
	p.Employee = api.RunPeople{Code: "ATS-000001", Name: "Asha Rao"}
	branch, pan, uan, account, designation, department := "Head office", "•••••3412K", "•••• •••• 7781", "••••4417", "Senior Engineer", "Platform"
	p.Branch, p.Pan, p.Uan, p.BankAccount, p.Designation, p.Department = &branch, &pan, &uan, &account, &designation, &department
	p.JoiningDate = openapi_types.Date{Time: time.Date(2026, 1, 5, 0, 0, 0, 0, time.UTC)}
	p.NetInWords = "Rupees One lakh twenty thousand only"
	p.YearToDate.Gross, p.YearToDate.Deductions, p.YearToDate.Tds = "987652.00", "27652.00", "10052.00"
	p.PeriodDays, p.PaidDays, p.LopDays = 30, 28.5, 1.5
	p.Gross, p.Deductions, p.Net, p.Tds = "123456.50", "3456.50", "120000.00", "1256.50"
	p.Taxable, p.ProjectedTaxable = "123456.50", "1481478.00"
	p.Employer.Epf, p.Employer.Eps, p.Employer.Edli, p.Employer.Esi, p.Employer.Lwf = "1800.00", "1250.00", "75.00", "0.00", "0.00"
	p.Items = []api.PayslipItem{
		{Code: "BASIC", Name: "Basic", Kind: api.PayslipItemKindEarning, Value: "61728.25"},
		{Code: "HRA", Name: "House rent allowance", Kind: api.PayslipItemKindEarning, Value: "61728.25"},
		{Code: "PF", Name: "Provident fund", Kind: api.PayslipItemKindDeduction, Value: "1800.00"},
		{Code: "TDS", Name: "Income tax (TDS)", Kind: api.PayslipItemKindDeduction, Value: "1256.50"},
		{Code: "PT", Name: "Professional tax", Kind: api.PayslipItemKindDeduction, Value: "200.00"},
		{Code: "LWF", Name: "Labour welfare fund", Kind: api.PayslipItemKindDeduction, Value: "200.00"},
	}
	return p
}

var generated = time.Date(2026, 12, 14, 9, 0, 0, 0, time.UTC)

// IMP-100: the PDF mirrors the payslip page: title, the person, days, both tables with their
// totals, net pay, the employer contributions that are not zero, and taxable pay; amounts in
// Indian grouping with "Rs" (the standard fonts have no rupee sign). UX-D-008 to UX-D-010: the
// design's slip: the company as the heading (its registered name once entered), "Payslip" and the
// month on the right, the eight employee facts with the branch, deductions with a leading dash, and
// the net pay with the credited account, the amount in words and the tax year to date.
func TestPayslipPDF(t *testing.T) {
	b, name := payslipPDF("Acube Technologies", slip(), generated)
	if name != "Payslip_2026-11.pdf" {
		t.Fatalf("file name %q", name)
	}
	for _, want := range []string{
		"(Acube Technologies) Tj", "(Payslip) Tj", "(November 2026) Tj", "(Pay date 30 Nov 2026) Tj",
		"(Asha Rao) Tj", "(ATS-000001) Tj", `(\225\225\225\225\2253412K) Tj`, "(Head office) Tj",
		"(Senior Engineer) Tj", "(Platform) Tj", "(5 Jan 2026) Tj", `(\225\225\225\225 \225\225\225\225 7781) Tj`, "(Paid days) Tj",
		"(28.5 of 30 \\(1.5 loss of pay\\)) Tj",
		"(Earnings) Tj", "(House rent allowance) Tj", "(Rs 61,728.25) Tj", "(Gross earnings) Tj", "(Rs 1,23,456.50) Tj",
		"(Deductions) Tj", "(Income tax \\(TDS\\)) Tj", `(\226 Rs 1,256.50) Tj`, "(Total deductions) Tj", "(Rs 3,456.50) Tj",
		"(Net pay) Tj", `( \267 credited to account \225\225\225\2254417) Tj`, "(Rs 1,20,000.00) Tj",
		"(Rupees One lakh twenty thousand only) Tj",
		"(Year to date) Tj", "(Rs 9,87,652.00) Tj", "(Rs 27,652.00) Tj", "(Rs 10,052.00) Tj",
		"(EPF \\(employer\\)) Tj", "(Rs 1,800.00) Tj", "(EPS) Tj", "(EDLI) Tj",
		"(Projected taxable salary for the year) Tj", "(Rs 14,81,478.00) Tj",
		"(Generated on 14 Dec 2026. Computed by ACUBE HRMS.) Tj",
	} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %s", want)
		}
	}
	for _, absent := range []string{"(ESI \\(employer\\)) Tj", "(LWF \\(employer\\)) Tj", "(On hold", "(Not furnished)", "(Not recorded)", "(Payslip for November 2026) Tj"} {
		if bytes.Contains(b, []byte(absent)) {
			t.Errorf("unexpected %s", absent)
		}
	}
	if again, _ := payslipPDF("Acube Technologies", slip(), generated); !bytes.Equal(b, again) {
		t.Error("the same payslip must give the same file")
	}
}

func TestPayslipPDFOffCycleHeldNoPAN(t *testing.T) {
	p := slip()
	label := "Festival bonus"
	p.Kind, p.Label, p.Held, p.Pan, p.Branch, p.LopDays = api.PayrollRunKindOffCycle, &label, true, nil, nil, 0
	p.Uan, p.BankAccount, p.Designation = nil, nil, nil
	b, name := payslipPDF("Acube", p, generated)
	if name != "Payslip_2026-11-off-cycle-festival-bonus.pdf" {
		t.Fatalf("file name %q", name)
	}
	for _, want := range []string{"(Festival bonus \\267 November 2026) Tj", "(On hold: not paid to the bank) Tj", "(Not furnished) Tj", "(28.5 of 30) Tj",
		"(Not recorded) Tj", "( \\267 on hold, not paid to the bank) Tj"} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %s", want)
		}
	}
}

// A long payslip continues on a second page rather than running off the first.
func TestPayslipPDFPages(t *testing.T) {
	p := slip()
	for i := 0; i < 60; i++ {
		p.Items = append(p.Items, api.PayslipItem{Code: fmt.Sprintf("A%d", i), Name: fmt.Sprintf("Allowance %d", i), Kind: api.PayslipItemKindEarning, Value: "10.00"})
	}
	b, _ := payslipPDF("Acube", p, generated)
	if n := bytes.Count(b, []byte("/Type /Page ")); n < 2 {
		t.Fatalf("%d page(s)", n)
	}
	if !bytes.Contains(b, []byte("(Allowance 59) Tj")) || !bytes.Contains(b, []byte("(Net pay) Tj")) {
		t.Fatal("every item and the net pay are drawn")
	}
}

func TestIndianRupees(t *testing.T) {
	for in, want := range map[string]string{"0.00": "Rs 0.00", "999.5": "Rs 999.50", "1000.00": "Rs 1,000.00", "123456.78": "Rs 1,23,456.78",
		"12345678.00": "Rs 1,23,45,678.00", "-2500.00": "-Rs 2,500.00", "7": "Rs 7.00"} {
		if got := indianRupees(in); got != want {
			t.Errorf("%s: %q, want %q", in, got, want)
		}
	}
}
