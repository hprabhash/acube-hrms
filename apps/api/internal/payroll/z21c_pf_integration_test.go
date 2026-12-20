//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type pfOptions struct {
	Uan                                      *string
	EpsMember, EpsHigherPension, EpsDeferred bool
	PfHigherWages                            string
}

// Z-21c (KL-163, KL-179): a PF member's options, recorded with the EPS membership. Joint (EPF Scheme
// 2026 para 9(4)): the ECR's EPF wages and both shares are on the full wages, EPS and EDLI on the
// ceiling. Deferred pension (EPS 2026 para 12(9)): EPS past 58. Audited; checked; an approved run never
// changes. Fictional data.
func TestPFOptionsInTheRun(t *testing.T) {
	e, pay, chk, fin, _, _ := runSetup(t, "1200000.00")
	e.Exec(`UPDATE employees SET birth_date = '1968-12-01' WHERE id = $1`, payEmployee) // 58 on 1 December 2026
	for _, x := range []string{asha} {
		e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
			VALUES ($1, $2, 'Holder', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, x)
	}
	e.Grant(e.User(apitest.TenantA, "bank@tenant-a.example", "Bank details person"), "employees.bank.manage")
	bank := e.SignIn("bank@tenant-a.example")
	put := func(s apitest.Session, id string, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPut, "/api/v1/employees/"+id+"/statutory-numbers", s, body)
	}
	with := func(uan string, extra map[string]any) map[string]any {
		m := map[string]any{"uan": uan, "esiIpNumber": nil}
		for k, v := range extra {
			m[k] = v
		}
		return m
	}

	// The defaults, and the checks.
	got := apitest.JSON[pfOptions](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/statutory-numbers", bank, nil), 200)
	if got.PfHigherWages != "none" || got.EpsHigherPension || got.EpsDeferred {
		t.Fatalf("defaults: %+v", got)
	}
	problem(t, put(bank, asha, with("100100100101", map[string]any{"epsHigherPension": true})), 422, "joint_only")
	problem(t, put(bank, asha, with("100100100101", map[string]any{"pfHigherWages": "employee", "epsHigherPension": true})), 422, "joint_only")
	problem(t, put(bank, asha, with("100100100101", map[string]any{"epsMember": false, "epsExclusion": "other", "epsDeferred": true})), 422, "eps_only")
	problem(t, put(bank, asha, with("100100100101", map[string]any{"pfHigherWages": "both"})), 422, "not_allowed")
	apitest.Status(t, put(pay, asha, with("100100100101", map[string]any{"pfHigherWages": "joint"})), 403, "payroll without bank details permission")
	apitest.Status(t, put(fin, asha, with("100100100101", map[string]any{"pfHigherWages": "joint"})), 403, "a run viewer")

	got = apitest.JSON[pfOptions](t, put(bank, asha, with("100100100101", map[string]any{"pfHigherWages": "joint"})), 200)
	if got.PfHigherWages != "joint" || !got.EpsMember {
		t.Fatalf("Asha joint: %+v", got)
	}
	got = apitest.JSON[pfOptions](t, put(bank, payEmployee, with("100100100177", map[string]any{"epsDeferred": true})), 200)
	if !got.EpsDeferred {
		t.Fatalf("Pavithra deferred: %+v", got)
	}
	// Omitting the options keeps them.
	if got = apitest.JSON[pfOptions](t, put(bank, asha, with("100100100101", nil)), 200); got.PfHigherWages != "joint" {
		t.Fatalf("kept: %+v", got)
	}

	r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-12", "payDate": "2026-12-31"}), 201)
	base := "/api/v1/payroll/runs/" + r.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "computed")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approved")
	f := exportedFile(t, e, pay, e.Do(http.MethodPost, base+"/ecr", pay, nil))
	// Fields: 0 UAN, 1 name, 2 gross, 3 EPF wages, 4 EPS wages, 5 EDLI wages, 6 employee share, 7 EPS, 8 employer EPF.
	l := ecrLine(t, f, "100100100101")
	wages, _ := strconv.Atoi(l[3])
	employee, _ := strconv.Atoi(l[6])
	epf, _ := strconv.Atoi(l[8])
	if wages <= 25000 || l[4] != "25000" || l[5] != "25000" || l[7] != "2083" ||
		float64(employee) < float64(wages)*0.12-0.5 || float64(employee) > float64(wages)*0.12+0.5 || epf != employee-2083 {
		t.Fatalf("Asha, joint: EPF on the full wages, EPS and EDLI on 25,000: %q", l)
	}
	if l := ecrLine(t, f, "100100100177"); l[7] == "0" || l[4] != l[3] {
		t.Fatalf("Pavithra, 58 and deferred: still in EPS: %q", l)
	}

	// The options are inputs of a run; an approved run does not change.
	apitest.Status(t, put(bank, asha, with("100100100101", map[string]any{"pfHigherWages": "none"})), 200, "Asha back to the ceiling")
	if l := ecrLine(t, exportedFile(t, e, pay, e.Do(http.MethodPost, base+"/ecr", pay, nil)), "100100100101"); l[3] != strconv.Itoa(wages) {
		t.Fatalf("an approved run changed: %q", l)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.pf_options_set' AND entity_id = $1
		AND details->>'pfHigherWages' IN ('joint', 'none') AND details::text NOT LIKE '%100100100101%'`, asha); n != 2 {
		t.Fatalf("Asha's options audited %d times", n)
	}
}
