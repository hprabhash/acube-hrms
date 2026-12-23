//go:build integration

package payroll_test

// Z-43b0 (D-28 (1)): the account numbers here have 9 to 18 digits; shorter ones are now refused.

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type releasedHolds struct {
	Holds []struct {
		Employee runPeople
		Reason   string
		Release  *struct{ Reason, ReleasedBy, ReleasedAt string }
	}
}

type adviceBatch struct {
	bankAdvice
	Sequence int
}

// batchOf is adviceOf with the batch's sequence.
func batchOf(t *testing.T, e *apitest.Env, s apitest.Session, w *httptest.ResponseRecorder) adviceBatch {
	t.Helper()
	body := w.Body.String()
	seq := apitest.JSON[struct{ Sequence int }](t, w, 200).Sequence
	w2 := httptest.NewRecorder()
	w2.Code = 200
	w2.Body.WriteString(body)
	return adviceBatch{adviceOf(t, e, s, w2), seq}
}

// PAY-005 (IMP-090): a salary held in an approved run is released by an approver, with a
// reason, once the employee has a bank account, and is then paid in the next batch of the
// run's bank advice. Only salaries released since the last batch are in it; a retry repeats
// the latest batch; nobody is paid twice.
func TestHeldSalaryRelease(t *testing.T) {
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
	const nila, ravi = "00000000-0000-7000-8000-0000000007e2", "00000000-0000-7000-8000-0000000007e3"
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
		($1, $3, 'ATS-000078', 'Nila', 'Held', '2026-01-05', 'active'), ($2, $3, 'ATS-000079', 'Ravi', 'Unbanked', '2026-01-05', 'active')`,
		nila, ravi, apitest.TenantA)
	// Z-45: Nila signs in, so the release's notice to her can be checked.
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, e.User(apitest.TenantA, "nila@tenant-a.example", "Nila Held"), nila)
	addAccount(nila, "Nila Held", "111122220")
	for _, who := range []string{nila, ravi} {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+who+"/salaries", b,
			map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "360000.00", "structureId": ids["structure"], "reason": "Joining"}), 201, "salary")
	}

	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPut, base+"/holds/"+nila, pay, map[string]any{"reason": "Documents pending"}), 200, "hold Nila")
	apitest.Status(t, e.Do(http.MethodPut, base+"/holds/"+ravi, pay, map[string]any{"reason": "No bank account"}), 200, "hold Ravi")
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
	release := func(s apitest.Session, who, reason string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, base+"/holds/"+who+"/release", s, map[string]any{"reason": reason})
	}

	// Not while the run is open: then the hold is simply removed.
	problem(t, release(chk, nila, "Documents received"), 409, "not_approved")
	apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200)

	// Who releases what.
	e.Grant(e.User(apitest.TenantA, "adv@tenant-a.example", "Advice person"), "payroll.runs.manage", "employees.bank.view", "payroll.bank_advice.export")
	adv := e.SignIn("adv@tenant-a.example")
	apitest.Status(t, release(adv, nila, "Documents received"), 403, "a run manager does not release")
	apitest.Status(t, release(fin, nila, "Documents received"), 403, "a run viewer does not release")
	e.Grant(apitest.UserB1, "payroll.runs.approve")
	apitest.Status(t, release(e.SignIn("bala@tenant-b.example"), nila, "Documents received"), 404, "another company's run")
	// Whoever computed the run does not also release its held pay, even holding approve.
	problem(t, release(pay, nila, "Documents received"), 403, "maker_checker")
	problem(t, release(chk, asha, "Documents received"), 409, "not_held")
	problem(t, release(chk, ravi, "Documents received"), 409, "no_bank")
	apitest.Status(t, release(chk, nila, ""), 422, "a release says why")
	apitest.Status(t, release(chk, "00000000-0000-7000-8000-0000000007ff", "Documents received"), 404, "nobody in the run")

	// The first batch pays everyone not held.
	first := batchOf(t, e, adv, e.Do(http.MethodPost, base+"/bank-advice", adv, nil))
	if first.Sequence != 1 || first.Count != 2 {
		t.Fatalf("first batch: %+v", first)
	}

	in := apitest.JSON[releasedHolds](t, release(chk, nila, "Documents received"), 200)
	// KL-108 (Z-45): Nila is told her held payment was released.
	e.WantNotified("payroll.hold_released", "nila@tenant-a.example")
	var got bool
	for _, h := range in.Holds {
		if h.Employee.ID == nila {
			got = h.Release != nil && h.Release.Reason == "Documents received" && h.Release.ReleasedBy == "Checker person" && h.Release.ReleasedAt != ""
		} else if h.Release != nil {
			t.Fatalf("%s shows a release", h.Employee.Code)
		}
	}
	if !got {
		t.Fatalf("holds after release: %+v", in.Holds)
	}
	problem(t, release(chk, nila, "Documents received"), 409, "already_released")
	lines := apitest.JSON[struct{ Data []runLine }](t, e.Do(http.MethodGet, base+"/lines", adv, nil), 200).Data
	nilaNet := findLine(t, lines, "ATS-000078").Net
	run = apitest.JSON[runDetail](t, e.Do(http.MethodGet, base, fin, nil), 200)
	if run.Totals.Held != 2 || run.Totals.Released != 1 || run.Totals.ReleasedNet != nilaNet {
		t.Fatalf("totals after release: %+v", run.Totals)
	}

	// The next export is a second batch with Nila alone; a retry repeats it.
	second := batchOf(t, e, adv, e.Do(http.MethodPost, base+"/bank-advice", adv, nil))
	if second.Sequence != 2 || second.Reference == first.Reference || second.Count != 1 || len(second.Payments) != 1 ||
		second.Payments[0].Employee.Code != "ATS-000078" || second.Payments[0].AccountNumber != "111122220" ||
		second.Payments[0].NetPay != nilaNet || second.Total != nilaNet {
		t.Fatalf("second batch: %+v", second)
	}
	again := batchOf(t, e, adv, e.Do(http.MethodPost, base+"/bank-advice", adv, nil))
	if again.Sequence != 2 || again.Reference != second.Reference {
		t.Fatalf("retry: %+v", again)
	}

	// After payment, Ravi gets an account and is released into a third batch.
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "paid")
	addAccount(ravi, "Ravi Unbanked", "333344440")
	apitest.Status(t, release(chk, ravi, "Bank account added"), 200, "release Ravi")
	third := batchOf(t, e, adv, e.Do(http.MethodPost, base+"/bank-advice", adv, nil))
	if third.Sequence != 3 || third.Count != 1 || third.Payments[0].Employee.Code != "ATS-000079" {
		t.Fatalf("third batch: %+v", third)
	}

	if n := e.Count(`SELECT count(*) FROM payroll_bank_advice_payments`); n != 4 {
		t.Fatalf("%d payments, want 4: everyone once", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_run.hold_released' AND entity_id = $1`, run.ID); n != 2 {
		t.Fatalf("%d release audit events, want 2", n)
	}
}

// PAY-005 (IMP-090): the cases the first test does not reach. With everyone held, there is
// nothing to export: no empty batch is recorded (409 all_held). Salaries released before the
// first export are in batch 1; two released together are paid in one batch.
func TestHeldSalaryReleaseBatches(t *testing.T) {
	e, pay, chk, _, _, ids := runSetup(t, "1200000.00")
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
	addAccount(nila, "Nila Held", "111122220")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+nila+"/salaries", b,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "360000.00", "structureId": ids["structure"], "reason": "Joining"}), 201, "salary")

	// Everyone held: the payroll person's own salary by a second run manager.
	e.Grant(e.User(apitest.TenantA, "adv@tenant-a.example", "Advice person"), "payroll.runs.manage", "employees.bank.view", "payroll.bank_advice.export")
	adv := e.SignIn("adv@tenant-a.example")
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPut, base+"/holds/"+asha, pay, map[string]any{"reason": "Documents pending"}), 200, "hold Asha")
	apitest.Status(t, e.Do(http.MethodPut, base+"/holds/"+nila, pay, map[string]any{"reason": "Documents pending"}), 200, "hold Nila")
	apitest.Status(t, e.Do(http.MethodPut, base+"/holds/"+payEmployee, adv, map[string]any{"reason": "Documents pending"}), 200, "hold Pavithra")
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approve")

	problem(t, e.Do(http.MethodPost, base+"/bank-advice", adv, nil), 409, "all_held")
	if n := e.Count(`SELECT count(*) FROM payroll_bank_advices`); n != 0 {
		t.Fatalf("%d batches recorded with nothing to pay", n)
	}

	// Two released before the first export: both in batch 1, together.
	release := func(who string) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, base+"/holds/"+who+"/release", chk, map[string]any{"reason": "Documents received"}), 200, "release")
	}
	release(asha)
	release(nila)
	first := batchOf(t, e, adv, e.Do(http.MethodPost, base+"/bank-advice", adv, nil))
	if first.Sequence != 1 || first.Count != 2 || len(first.Payments) != 2 {
		t.Fatalf("first batch: %+v", first)
	}
	// Then the last one alone in batch 2.
	release(payEmployee)
	second := batchOf(t, e, adv, e.Do(http.MethodPost, base+"/bank-advice", adv, nil))
	if second.Sequence != 2 || second.Count != 1 || second.Payments[0].Employee.Code != "ATS-000077" {
		t.Fatalf("second batch: %+v", second)
	}
	if n := e.Count(`SELECT count(*) FROM payroll_bank_advice_payments`); n != 3 {
		t.Fatalf("%d payments, want 3", n)
	}
}
