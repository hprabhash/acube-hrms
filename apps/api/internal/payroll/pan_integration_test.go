//go:build integration

package payroll_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// givePAN files a PAN for an employee, as the employee's record would (IMP-096). Payroll never
// opens the ciphertext, so a stub of the minimum length stands in for it.
func givePAN(e *apitest.Env, emp, last5, status string) {
	e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5, pan_status)
		VALUES ($1, $2, decode(repeat('00', 16), 'hex'), $3, $4)
		ON CONFLICT (tenant_id, employee_id) DO UPDATE SET pan_last5 = EXCLUDED.pan_last5, pan_status = EXCLUDED.pan_status`,
		apitest.TenantA, emp, last5, status)
}

// PAY-005, IMP-096: without an operative PAN on file, salary TDS is the higher of the tax at the
// rates in force and 20% of the taxable salary (s.206AA as applied by CBDT Circular 08/2013);
// the line is flagged and counted for review, approval is not blocked, and the payslip shows
// the PAN the line was computed with, masked.
func TestSalaryTDSWithoutPAN(t *testing.T) {
	e, pay, chk, _, a, _ := runSetup(t, "3600000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	givePAN(e, payEmployee, "7788Q", "operative")
	oct := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-10", "payDate": "2026-10-31"}), 201)
	base := "/api/v1/payroll/runs/" + oct.ID
	compute := func(what string) (runLine, runDetail) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, what)
		l := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data, "ATS-000001")
		return l, apitest.JSON[runDetail](t, e.Do(http.MethodGet, base, pay, nil), 200)
	}

	// ₹3,00,000 a month: ₹18,00,000 projected, ₹17,25,000 taxable after the standard deduction.
	// At the rates in force ₹1,50,800 for the year; without a PAN 20% of ₹17,25,000 = ₹3,45,000,
	// over the six months left: ₹57,500.
	l, run := compute("no PAN")
	if l.Tds != "57500.00" || !slices.Contains(l.Flags, "no_pan") || run.Counts.NoPan != 1 {
		t.Fatalf("without a PAN: %+v, counts %+v", l, run.Counts)
	}

	givePAN(e, asha, "3412K", "operative")
	l, run = compute("with a PAN")
	if l.Tds != "25133.00" || slices.Contains(l.Flags, "no_pan") || run.Counts.NoPan != 0 {
		t.Fatalf("with a PAN: %+v, counts %+v", l, run.Counts)
	}

	// An inoperative PAN counts as none.
	givePAN(e, asha, "3412K", "inoperative")
	if l, run = compute("inoperative PAN"); l.Tds != "57500.00" || !slices.Contains(l.Flags, "no_pan") || run.Counts.NoPan != 1 {
		t.Fatalf("inoperative: %+v, counts %+v", l, run.Counts)
	}
	if n := e.Count(`SELECT count(*) FROM payroll_run_lines WHERE run_id = $1 AND employee_id = $2 AND pan_last5 IS NULL`, oct.ID, asha); n != 1 {
		t.Fatal("a line without an operative PAN keeps none")
	}

	// Approval is not blocked; the payslip keeps the PAN it was computed with, masked, even
	// after the record changes.
	givePAN(e, asha, "3412K", "operative")
	compute("operative again")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approved")
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "paid")
	givePAN(e, asha, "9999Z", "operative")
	slips := apitest.JSON[list[payslip]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", a, nil), 200)
	slip := apitest.JSON[payslip](t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+slips.Data[0].LineID, a, nil), 200)
	if slip.Pan == nil || *slip.Pan != "•••••3412K" {
		t.Fatalf("payslip PAN: %v", slip.Pan)
	}
}
