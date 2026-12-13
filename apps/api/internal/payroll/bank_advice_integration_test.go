//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
)

type bankAdvice struct {
	Reference, Period, PayDate, CreatedAt, CreatedBy, Total string
	Count                                                   int
	Payments                                                []struct {
		Employee                                       runPeople
		AccountHolderName, AccountNumber, Ifsc, NetPay string
	}
}

// PAY-011 (IMP-088): the bank advice of an approved run. It pays every line's net pay except
// held salaries, into each employee's primary account in full. Exporting it needs run
// management and bank details covering everyone paid (HR-009); it is audited every time.
// The first export fixes the batch: a retry gives the same reference, accounts and amounts,
// never a second payment file.
func TestPayrollBankAdvice(t *testing.T) {
	e, pay, chk, fin, _, ids := runSetup(t, "1200000.00")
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
	// Nila is paid but held this month: computed and taxed, not sent to the bank.
	const nila = "00000000-0000-7000-8000-0000000007e2"
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000078', 'Nila', 'Held', '2026-01-05', 'active')`, nila, apitest.TenantA)
	addAccount(nila, "Nila Held", "11112222")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+nila+"/salaries", b,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "360000.00", "structureId": ids["structure"], "reason": "Joining"}), 201, "Nila's salary")

	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPut, base+"/holds/"+nila, pay, map[string]any{"reason": "Documents pending"}), 200, "hold")
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")

	// Not before approval.
	problem(t, e.Do(http.MethodPost, base+"/bank-advice", pay, nil), 409, "not_approved")
	run = apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200)

	// Who may export: run managers whose bank-detail access covers everyone paid.
	problem(t, e.Do(http.MethodPost, base+"/bank-advice", pay, nil), 403, "bank_scope")
	apitest.Status(t, e.Do(http.MethodPost, base+"/bank-advice", fin, nil), 403, "a run viewer exports nothing")
	apitest.Status(t, e.Do(http.MethodPost, base+"/bank-advice", b, nil), 403, "bank details alone export nothing")
	e.Grant(apitest.UserB1, "payroll.runs.manage", "employees.bank.view")
	apitest.Status(t, e.Do(http.MethodPost, base+"/bank-advice", e.SignIn("bala@tenant-b.example"), nil), 404, "another company's run")
	if n := e.Count(`SELECT count(*) FROM payroll_bank_advices`); n != 0 {
		t.Fatalf("a refused export left %d advices", n)
	}

	e.Grant(e.User(apitest.TenantA, "adv@tenant-a.example", "Advice person"), "payroll.runs.manage", "employees.bank.view")
	adv := e.SignIn("adv@tenant-a.example")
	first := apitest.JSON[bankAdvice](t, e.Do(http.MethodPost, base+"/bank-advice", adv, nil), 200)
	if first.Reference == "" || first.Period != "2026-11" || first.PayDate != "2026-11-30" || first.CreatedBy != "Advice person" {
		t.Fatalf("advice: %+v", first)
	}
	if first.Count != 2 || len(first.Payments) != 2 {
		t.Fatalf("payments: %+v", first.Payments)
	}
	paise := func(s string) int64 {
		v, err := payroll.ParseDecimal(s)
		if err != nil {
			t.Fatal(s, err)
		}
		return v
	}
	lines := apitest.JSON[struct{ Data []runLine }](t, e.Do(http.MethodGet, base+"/lines", adv, nil), 200).Data
	var sum int64
	want := map[string]string{"ATS-000001": "000123456789", "ATS-000077": "50100099887766"}
	for _, p := range first.Payments {
		if p.Employee.Code == "ATS-000078" {
			t.Fatal("a held salary is in the bank advice")
		}
		if p.AccountNumber != want[p.Employee.Code] || p.Ifsc != "HDFC0001234" || p.AccountHolderName == "" {
			t.Fatalf("payment: %+v", p)
		}
		if p.NetPay != findLine(t, lines, p.Employee.Code).Net {
			t.Fatalf("%s paid %s, net %s", p.Employee.Code, p.NetPay, findLine(t, lines, p.Employee.Code).Net)
		}
		sum += paise(p.NetPay)
	}
	if sum != paise(first.Total) || sum != paise(run.Totals.Net)-paise(run.Totals.HeldNet) {
		t.Fatalf("total %s (sum %d), run net %s less held %s", first.Total, sum, run.Totals.Net, run.Totals.HeldNet)
	}

	// Once the batch exists, a run manager without bank access still gets nothing, not part of it.
	problem(t, e.Do(http.MethodPost, base+"/bank-advice", pay, nil), 403, "bank_scope")

	// A retry after Asha's account changes is the same batch, to the same accounts.
	addAccount(asha, "Asha A", "999988887777")
	again := apitest.JSON[bankAdvice](t, e.Do(http.MethodPost, base+"/bank-advice", adv, nil), 200)
	if again.Reference != first.Reference || again.CreatedAt != first.CreatedAt || again.Total != first.Total || len(again.Payments) != 2 {
		t.Fatalf("retry: %+v, first: %+v", again, first)
	}
	for _, p := range again.Payments {
		if p.AccountNumber != want[p.Employee.Code] {
			t.Fatalf("retry changed %s's account to %s", p.Employee.Code, p.AccountNumber)
		}
	}
	if n := e.Count(`SELECT count(*) FROM payroll_bank_advices`); n != 1 {
		t.Fatalf("%d advices for one run", n)
	}
	if n := e.Count(`SELECT count(*) FROM payroll_bank_advice_payments`); n != 2 {
		t.Fatalf("%d payments", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_run.bank_advice_exported' AND entity_id = $1`, run.ID); n != 2 {
		t.Fatalf("%d bank advice audit events, want 2 (refusals are not exports)", n)
	}

	// Still the same batch once paid.
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "paid")
	paid := apitest.JSON[bankAdvice](t, e.Do(http.MethodPost, base+"/bank-advice", adv, nil), 200)
	if paid.Reference != first.Reference {
		t.Fatalf("after payment: %s, first %s", paid.Reference, first.Reference)
	}
}
