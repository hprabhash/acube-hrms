//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type slipPaid struct {
	LineID      string
	Held        bool
	BankAccount *string
}

// Review of 2026-12-25 (migration 00253). The payslip names a bank account only when the run's bank
// advice paid the employee into it: never the primary account on file when no advice paid the line,
// and not a later primary account once one did. A held salary reads as on hold until it is released;
// after that the payslip no longer says so, in the list, the payslip and the PDF, and it names an
// account once the batch that pays it exists. Fictional values.
func TestPayslipPaidAccountAndReleasedHold(t *testing.T) {
	e, pay, chk, _, a, ids := runSetup(t, "1200000.00")
	bank := e.User(apitest.TenantA, "bank@tenant-a.example", "Bank details person")
	e.Grant(bank, "employees.bank.manage", "payroll.salary.manage")
	b := e.SignIn("bank@tenant-a.example")
	addAccount := func(employee, holder, number string) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+employee+"/bank-accounts", b,
			map[string]any{"accountHolderName": holder, "accountNumber": number, "ifsc": "HDFC0001234", "isPrimary": true}), 201, "account for "+holder)
	}
	addAccount(asha, "Asha A", "000123456789")
	addAccount(payEmployee, "Pavithra Payroll", "50100099887766")
	const nila = "00000000-0000-7000-8000-0000000007e2"
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
		($1, $2, 'ATS-000078', 'Nila', 'Held', '2026-01-05', 'active')`, nila, apitest.TenantA)
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, e.User(apitest.TenantA, "nila@tenant-a.example", "Nila Held"), nila)
	addAccount(nila, "Nila Held", "111122220")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+nila+"/salaries", b,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "360000.00", "structureId": ids["structure"], "reason": "Joining"}), 201, "salary")
	n := e.SignIn("nila@tenant-a.example")
	e.Grant(e.User(apitest.TenantA, "adv@tenant-a.example", "Advice person"), "payroll.runs.manage", "employees.bank.view", "payroll.bank_advice.export")
	adv := e.SignIn("adv@tenant-a.example")

	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPut, base+"/holds/"+nila, pay, map[string]any{"reason": "Documents pending"}), 200, "hold Nila")
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approve")
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "paid")

	// Each reads their own payslip: from the list (its hold mark) and the payslip itself.
	read := func(s apitest.Session, who string) (slipPaid, bool) {
		t.Helper()
		rows := apitest.JSON[list[slipPaid]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", s, nil), 200).Data
		if len(rows) != 1 {
			t.Fatalf("%s: %d payslips", who, len(rows))
		}
		return apitest.JSON[slipPaid](t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+rows[0].LineID, s, nil), 200), rows[0].Held
	}
	account := func(p slipPaid) string {
		if p.BankAccount == nil {
			return "none"
		}
		return *p.BankAccount
	}

	// Paid, and no bank advice yet: the primary account on file is not said to have been credited.
	if p, _ := read(a, "Asha"); account(p) != "none" || p.Held {
		t.Fatalf("Asha before any advice: account %s, held %v", account(p), p.Held)
	}
	held, inList := read(n, "Nila")
	if !held.Held || !inList || account(held) != "none" {
		t.Fatalf("Nila while held: held %v, in the list %v, account %s", held.Held, inList, account(held))
	}
	if pdf := apitest.PDFText([]byte(apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+held.LineID+"/pdf", n, nil), 200, "Nila's PDF, held"))); !strings.Contains(pdf, "On hold: not paid to the bank") {
		t.Fatal("the held payslip's PDF does not say it is on hold")
	}

	// The first batch pays Asha: that account, and still that one after her primary account changes.
	apitest.Status(t, e.Do(http.MethodPost, base+"/bank-advice", adv, nil), 200, "first batch")
	if p, _ := read(a, "Asha"); account(p) != "••••6789" {
		t.Fatalf("Asha after the advice: account %s", account(p))
	}
	addAccount(asha, "Asha A", "999900001111")
	if p, _ := read(a, "Asha"); account(p) != "••••6789" {
		t.Fatalf("Asha after a new primary account: account %s", account(p))
	}
	if p, l := read(n, "Nila"); !p.Held || !l || account(p) != "none" {
		t.Fatalf("Nila after the first batch: held %v, in the list %v, account %s", p.Held, l, account(p))
	}

	// Released: no longer on hold, and no account until the batch that pays her.
	apitest.Status(t, e.Do(http.MethodPost, base+"/holds/"+nila+"/release", chk, map[string]any{"reason": "Documents received"}), 200, "release")
	released, inList := read(n, "Nila")
	if released.Held || inList || account(released) != "none" {
		t.Fatalf("Nila once released: held %v, in the list %v, account %s", released.Held, inList, account(released))
	}
	if pdf := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/payslips/"+released.LineID+"/pdf", n, nil), 200, "Nila's PDF, released"); strings.Contains(pdf, "hold") {
		t.Fatal("the released payslip's PDF still speaks of a hold")
	}
	apitest.Status(t, e.Do(http.MethodPost, base+"/bank-advice", adv, nil), 200, "second batch")
	if p, l := read(n, "Nila"); p.Held || l || account(p) != "••••2220" {
		t.Fatalf("Nila after her batch: held %v, in the list %v, account %s", p.Held, l, account(p))
	}
	// Asha's payslip is untouched by Nila's release.
	if p, _ := read(a, "Asha"); account(p) != "••••6789" || p.Held {
		t.Fatalf("Asha at the end: account %s, held %v", account(p), p.Held)
	}
}
