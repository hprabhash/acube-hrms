//go:build integration

package payroll_test

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type slipFacts struct {
	LineID, Period, Gross, Deductions, Net, Tds, NetInWords, JoiningDate string
	Designation, Department, Uan, BankAccount                            *string
	YearToDate                                                           struct{ Gross, Deductions, Tds string }
}

func paise(t *testing.T, v string) int64 {
	t.Helper()
	f, err := strconv.ParseFloat(v, 64)
	if err != nil {
		t.Fatalf("amount %q: %v", v, err)
	}
	if f < 0 {
		return int64(f*100 - 0.5)
	}
	return int64(f*100 + 0.5)
}

// UX-D-003, UX-D-005, UX-D-010 (Payslips.dc.html L1307-1321): the payslip names the employee's
// designation and department in its month, their date of joining, the UAN and the credited account
// masked to their last four digits (the full numbers never reach the browser or the PDF), the net pay
// in words, and the tax year's totals through the month. Only the employee's own. Fictional values.
func TestPayslipEmployeeFacts(t *testing.T) {
	e, pay, chk, _, a, _ := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO departments (id, tenant_id, name) VALUES ('00000000-0000-7000-8000-00000000d301', $1, 'Platform Test')`, apitest.TenantA)
	e.Exec(`INSERT INTO designations (id, tenant_id, name) VALUES ('00000000-0000-7000-8000-00000000d302', $1, 'Senior Test Engineer')`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2026-04-01', (SELECT id FROM branches WHERE tenant_id = $1 ORDER BY code LIMIT 1),
		        '00000000-0000-7000-8000-00000000d301', '00000000-0000-7000-8000-00000000d302')`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO employee_statutory_numbers (tenant_id, employee_id, uan) VALUES ($1, $2, '100100100777')`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '4417', 'HDFC0001234', true)`, apitest.TenantA, asha)

	paid := func(period, payDate string) string {
		t.Helper()
		r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": period, "payDate": payDate}), 201)
		base := "/api/v1/payroll/runs/" + r.ID
		apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, period+" computed")
		apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, period+" approved")
		apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, period+" paid")
		for _, s := range apitest.JSON[list[payslip]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", a, nil), 200).Data {
			if s.Period == period {
				return s.LineID
			}
		}
		t.Fatalf("no %s payslip", period)
		return ""
	}
	octLine, novLine := paid("2026-10", "2026-10-31"), paid("2026-11", "2026-11-30")

	w := e.Do(http.MethodGet, "/api/v1/me/payslips/"+novLine, a, nil)
	body := apitest.Status(t, w, 200, "November's payslip")
	if strings.Contains(body, "100100100777") || strings.Contains(body, "HDFC0001234") {
		t.Fatal("the payslip carries a full identifier")
	}
	nov := apitest.JSON[slipFacts](t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+novLine, a, nil), 200)
	if nov.Designation == nil || *nov.Designation != "Senior Test Engineer" || nov.Department == nil || *nov.Department != "Platform Test" ||
		nov.JoiningDate != "2026-01-05" {
		t.Fatalf("November's position and joining: %+v", nov)
	}
	// No bank advice paid this run, so the payslip names no account (migration 00253; the account an
	// advice paid is in TestPayslipPaidAccountAndReleasedHold).
	if nov.Uan == nil || *nov.Uan != "•••• •••• 0777" || nov.BankAccount != nil {
		t.Fatalf("November's masked identifiers: %v %v", nov.Uan, nov.BankAccount)
	}
	if !strings.HasPrefix(nov.NetInWords, "Rupees ") || !strings.HasSuffix(nov.NetInWords, " only") || strings.ContainsAny(nov.NetInWords, "0123456789") {
		t.Fatalf("November's net in words: %q", nov.NetInWords)
	}
	oct := apitest.JSON[slipFacts](t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+octLine, a, nil), 200)
	// The tax year's totals: October's are its own; November's add October's.
	if oct.YearToDate.Gross != oct.Gross || oct.YearToDate.Tds != oct.Tds || oct.YearToDate.Deductions != oct.Deductions {
		t.Fatalf("October's year to date: %+v against %s %s %s", oct.YearToDate, oct.Gross, oct.Deductions, oct.Tds)
	}
	for _, c := range [][3]string{{nov.YearToDate.Gross, oct.Gross, nov.Gross}, {nov.YearToDate.Deductions, oct.Deductions, nov.Deductions}, {nov.YearToDate.Tds, oct.Tds, nov.Tds}} {
		if paise(t, c[0]) != paise(t, c[1])+paise(t, c[2]) {
			t.Fatalf("November's year to date %+v is not October's plus November's", nov.YearToDate)
		}
	}

	// The PDF prints the same facts, masked.
	pdf := apitest.PDFText([]byte(apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+novLine+"/pdf", a, nil), 200, "the PDF")))
	for _, want := range []string{"(Senior Test Engineer) Tj", "(Platform Test) Tj", "(5 Jan 2026) Tj", "(•••• •••• 0777) Tj",
		"(" + nov.NetInWords + ") Tj"} {
		if !strings.Contains(pdf, want) {
			t.Errorf("the PDF lacks %s", want)
		}
	}
	if strings.Contains(pdf, "100100100777") {
		t.Fatal("the PDF carries the full UAN")
	}

	// Someone else's payslip stays out of reach, whatever they hold.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+novLine, pay, nil), 404, "not the payroll person's")
}
