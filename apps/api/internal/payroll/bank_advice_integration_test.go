//go:build integration

package payroll_test

// Z-43b0 (D-28 (1)): the account numbers here have 9 to 18 digits; shorter ones are now refused.

import (
	"encoding/csv"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
)

type bankPayment struct {
	Employee                                       runPeople
	AccountHolderName, AccountNumber, Ifsc, NetPay string
}

// bankAdvice is a bank advice batch. Its payments are not in the answer (owner decision D-08):
// adviceOf reads them from its CSV file, through the download link.
type bankAdvice struct {
	Reference, Period, PayDate, CreatedAt, CreatedBy, Total string
	Count                                                   int
	FileName, ExportID, FileID, ExpiresAt                   string
	Payments                                                []bankPayment `json:"-"`
	Raw                                                     string        `json:"-"`
}

// adviceOf reads an exported bank advice as s, who exported it: the batch, then its CSV's
// payments. The answer itself carries no account number.
func adviceOf(t *testing.T, e *apitest.Env, s apitest.Session, w *httptest.ResponseRecorder) bankAdvice {
	t.Helper()
	if strings.Contains(w.Body.String(), "accountNumber") || strings.Contains(w.Body.String(), "payments") {
		t.Fatalf("the answer carries the payments: %s", w.Body.String())
	}
	a := apitest.JSON[bankAdvice](t, w, 200)
	a.Raw = string(e.Download(s, a.FileID))
	if !strings.HasPrefix(a.Raw, "\ufeffBatch reference,Payment date,Employee code,Beneficiary name,Account number,IFSC,Amount,Narration\r\n") {
		t.Fatalf("bank advice file: %q", a.Raw)
	}
	rows, err := csv.NewReader(strings.NewReader(strings.TrimPrefix(a.Raw, "\ufeff"))).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range rows[1:] {
		if len(r) != 8 || r[0] != a.Reference || r[1] != a.PayDate || !strings.HasPrefix(r[7], "Salary ") {
			t.Fatalf("bank advice line: %q (batch %s, paid %s)", r, a.Reference, a.PayDate)
		}
		a.Payments = append(a.Payments, bankPayment{Employee: runPeople{Code: r[2]}, AccountHolderName: r[3], AccountNumber: r[4], Ifsc: r[5], NetPay: r[6]})
	}
	return a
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
	addAccount(nila, "Nila Held", "111122220")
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
	e.Grant(apitest.UserB1, "payroll.runs.manage", "employees.bank.view", "payroll.bank_advice.export")
	apitest.Status(t, e.Do(http.MethodPost, base+"/bank-advice", e.SignIn("bala@tenant-b.example"), nil), 404, "another company's run")
	if n := e.Count(`SELECT count(*) FROM payroll_bank_advices`); n != 0 {
		t.Fatalf("a refused export left %d advices", n)
	}

	// D-08: the bank advice has its own export permission; payroll.runs.manage with bank access is
	// not enough, and a refusal records no batch.
	advID := e.User(apitest.TenantA, "adv@tenant-a.example", "Advice person")
	e.Grant(advID, "payroll.runs.manage", "employees.bank.view")
	adv := e.SignIn("adv@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, base+"/bank-advice", adv, nil), 403, "without payroll.bank_advice.export")
	if n := e.Count(`SELECT count(*) FROM payroll_bank_advices`); n != 0 {
		t.Fatalf("a refused export left %d advices", n)
	}
	e.Grant(advID, "payroll.bank_advice.export")
	adv = e.SignIn("adv@tenant-a.example")
	first := adviceOf(t, e, adv, e.Do(http.MethodPost, base+"/bank-advice", adv, nil))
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

	// The file is private to the person who exported it, and named for the run.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+first.FileID+"/download-link", pay, nil), 404, "another payroll person cannot download it")
	if first.FileName != "payroll-bank-advice-2026-11.csv" || !strings.HasSuffix(first.Raw, ",Salary November 2026\r\n") {
		t.Fatalf("file %s: %q", first.FileName, first.Raw)
	}

	// Once the batch exists, a run manager without bank access still gets nothing, not part of it.
	problem(t, e.Do(http.MethodPost, base+"/bank-advice", pay, nil), 403, "bank_scope")

	// A retry after Asha's account changes is the same batch, to the same accounts.
	addAccount(asha, "Asha A", "999988887777")
	again := adviceOf(t, e, adv, e.Do(http.MethodPost, base+"/bank-advice", adv, nil))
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
	// Each names its export (D-08), and no account number or pay.
	if n := e.Count(`SELECT count(*) FROM audit_events a JOIN export_jobs x ON x.id::text = a.details->>'exportId'
		WHERE a.action = 'payroll_run.bank_advice_exported' AND a.entity_id = $1 AND x.kind = 'bank_advice'`, run.ID); n != 2 {
		t.Fatalf("%d bank advice audit events name their export, want 2", n)
	}

	// Still the same batch once paid.
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "paid")
	paid := adviceOf(t, e, adv, e.Do(http.MethodPost, base+"/bank-advice", adv, nil))
	if paid.Reference != first.Reference {
		t.Fatalf("after payment: %s, first %s", paid.Reference, first.Reference)
	}
}
