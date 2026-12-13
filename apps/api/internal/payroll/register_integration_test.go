//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
)

type registerLine struct {
	runLine
	Deductions string
	Employer   struct{ Epf, Eps, Edli, PfAdmin, Esi, Lwf string }
}

type register struct {
	Run   runDetail
	Lines []registerLine
}

// PAY-010 (IMP-087): the salary register of a locked run. Every paid employee's line with
// each earning and deduction and the employer's contributions; its totals are the run's
// totals; it waits for approval; reading it is audited under its own action.
func TestPayrollRegister(t *testing.T) {
	e, pay, chk, fin, a, ids := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	// Someone employed with no salary is left out of the run, and so out of the register.
	e.Exec(`INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, 'ATS-000078', 'Nila', 'Nosalary', '2026-01-05', 'active')`, apitest.TenantA)
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	// Asha has one-time pay and a day and a half of loss of pay, so her items are prorated.
	apitest.Status(t, e.Do(http.MethodPost, base+"/variable", pay, map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "5000.00"}), 201, "one-time pay")
	apitest.Status(t, e.Do(http.MethodPut, base+"/loss-of-pay/"+asha, pay, map[string]any{"days": 1.5}), 200, "loss of pay")
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")

	// Not before approval: the figures can still change.
	problem(t, e.Do(http.MethodGet, base+"/register", fin, nil), 409, "not_approved")
	run = apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200)

	// Who may read it: anyone who reads runs; not an employee; not another company.
	apitest.Status(t, e.Do(http.MethodGet, base+"/register", a, nil), 403, "an employee reads no register")
	e.Grant(apitest.UserB1, "payroll.runs.view")
	apitest.Status(t, e.Do(http.MethodGet, base+"/register", e.SignIn("bala@tenant-b.example"), nil), 404, "another company's run")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/runs/00000000-0000-7000-8000-00000000dead/register", fin, nil), 404, "no such run")

	before := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_run.viewed'`)
	reg := apitest.JSON[register](t, e.Do(http.MethodGet, base+"/register", fin, nil), 200)
	if reg.Run.ID != run.ID || reg.Run.Status != "approved" || reg.Run.Period != "2026-11" {
		t.Fatalf("run: %+v", reg.Run)
	}
	if len(reg.Lines) != run.Totals.Employees || len(reg.Lines) != 2 {
		t.Fatalf("%d lines for %d employees", len(reg.Lines), run.Totals.Employees)
	}
	paise := func(s string) int64 {
		v, err := payroll.ParseDecimal(s)
		if err != nil {
			t.Fatal(s, err)
		}
		return v
	}
	var gross, net int64
	for _, l := range reg.Lines {
		if l.Employee.Code == "ATS-000078" {
			t.Fatal("an employee with no salary is in the register")
		}
		if len(l.Items) == 0 || l.Employer.Eps == "" {
			t.Fatalf("line without detail: %+v", l)
		}
		// Each line stands alone: its earnings make its gross; its deductions and net make it too.
		var earned int64
		for _, i := range l.Items {
			if i.Kind == "earning" {
				earned += paise(i.Value)
			}
		}
		if earned != paise(l.Gross) || paise(l.Deductions)+paise(l.Net) != paise(l.Gross) {
			t.Fatalf("%s does not add up: earnings %d, gross %s, deductions %s, net %s", l.Employee.Code, earned, l.Gross, l.Deductions, l.Net)
		}
		gross += paise(l.Gross)
		net += paise(l.Net)
	}
	if gross != paise(run.Totals.Gross) || net != paise(run.Totals.Net) {
		t.Fatalf("register totals %v/%v, run totals %s/%s", gross, net, run.Totals.Gross, run.Totals.Net)
	}
	asha := findLine(t, linesOf(reg.Lines), "ATS-000001")
	if asha.LopDays != 1.5 || asha.Epf != "3000.00" || !hasItem(asha, "BONUS", "5000.00") {
		t.Fatalf("Asha: %+v", asha)
	}

	// Its own audit action, once per read; the ordinary "viewed" count is unchanged.
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_run.register_viewed' AND entity_id = $1`, run.ID); n != 1 {
		t.Fatalf("register reads audited: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_run.viewed'`); n != before {
		t.Fatalf("viewed: %d, was %d", n, before)
	}

	// Still there once paid.
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "paid")
	apitest.Status(t, e.Do(http.MethodGet, base+"/register", pay, nil), 200, "paid run's register")
}

func linesOf(r []registerLine) []runLine {
	out := make([]runLine, len(r))
	for i, l := range r {
		out[i] = l.runLine
	}
	return out
}

func hasItem(l runLine, code, value string) bool {
	for _, i := range l.Items {
		if i.Code == code && i.Value == value {
			return true
		}
	}
	return false
}
