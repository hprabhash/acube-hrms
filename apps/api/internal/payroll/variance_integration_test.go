//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
)

type variance struct {
	Period, Gross string
	Previous      *struct{ Period, Gross string }
	Change        *string
	Categories    []struct {
		Kind   string
		People int
		Value  string
	}
}

// PAY-005 (IMP-091): a run against the approved month before. The change in gross splits
// into joiners, salary revisions, one-time pay, paid days and leavers, which add up to it
// exactly; a draft is not compared; reading it is audited under its own action.
func TestPayrollRunVariance(t *testing.T) {
	e, pay, chk, fin, a, ids := runSetup(t, "1200000.00")
	const ravi, kiran, meera = "00000000-0000-7000-8000-0000000e0f01", "00000000-0000-7000-8000-0000000e0f02", "00000000-0000-7000-8000-0000000e0f03"
	// Kiran leaves at the end of October; Ravi joins on 10 November. Meera is employed in both
	// months but has no salary until November: in October she is left out (no_salary), so in
	// November she counts as a joiner, not a revision.
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status, exit_date) VALUES
		($2, $1, 'ATS-000301', 'Kiran', 'Leaver', '2025-01-06', 'exited', '2026-10-31'),
		($3, $1, 'ATS-000302', 'Ravi', 'Joiner', '2026-11-10', 'active', NULL),
		($4, $1, 'ATS-000303', 'Meera', 'Nosalary', '2025-01-06', 'active', NULL)`, apitest.TenantA, kiran, ravi, meera)
	for _, emp := range []string{asha, kiran, ravi, meera} {
		e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
			VALUES ($1, $2, 'Someone', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, emp)
	}
	salary := func(emp, from, ctc string) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+emp+"/salaries", pay,
			map[string]any{"effectiveFrom": from, "annualCtc": ctc, "structureId": ids["structure"], "reason": "Fixture"}), 201, "salary")
	}
	salary(kiran, "2026-04-01", "480000.00")
	salary(ravi, "2026-11-10", "720000.00")
	salary(meera, "2026-11-01", "360000.00")

	// October: Asha has a ₹5,000 award; approved by someone other than whoever computed it.
	oct := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-10", "payDate": "2026-10-31"}), 201)
	octBase := "/api/v1/payroll/runs/" + oct.ID
	apitest.Status(t, e.Do(http.MethodPost, octBase+"/variable", pay, map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "5000.00"}), 201, "award")
	problem(t, e.Do(http.MethodGet, octBase+"/variance", fin, nil), 409, "not_computed")
	apitest.Status(t, e.Do(http.MethodPost, octBase+"/compute", pay, nil), 200, "compute October")
	// Nothing before October to compare with.
	first := apitest.JSON[variance](t, e.Do(http.MethodGet, octBase+"/variance", fin, nil), 200)
	if first.Previous != nil || first.Change != nil || len(first.Categories) != 0 || first.Period != "2026-10" {
		t.Fatalf("first month: %+v", first)
	}
	// November against an October that is only computed: nothing to compare with yet.
	nov := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + nov.ID
	problem(t, e.Do(http.MethodGet, base+"/variance", fin, nil), 409, "not_computed")
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute November early")
	early := apitest.JSON[variance](t, e.Do(http.MethodGet, base+"/variance", fin, nil), 200)
	if early.Previous != nil || early.Change != nil || len(early.Categories) != 0 {
		t.Fatalf("against an unapproved October: %+v", early)
	}
	oct = apitest.JSON[runDetail](t, e.Do(http.MethodPost, octBase+"/approve", chk, nil), 200)
	if findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, octBase+"/lines", fin, nil), 200).Data, "ATS-000303").Problem == nil {
		t.Fatal("Meera should have no salary in October")
	}

	// November: Asha's revision from 1 November, two days of loss of pay for the payroll person.
	salary(asha, "2026-11-01", "1320000.00")
	apitest.Status(t, e.Do(http.MethodPut, base+"/loss-of-pay/"+payEmployee, chk, map[string]any{"days": 2}), 403, "the checker records no inputs")
	e.Grant(e.User(apitest.TenantA, "pay2@tenant-a.example", "Second payroll"), "payroll.runs.manage")
	pay2 := e.SignIn("pay2@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPut, base+"/loss-of-pay/"+payEmployee, pay2, map[string]any{"days": 2}), 200, "loss of pay")
	nov = apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200)

	// Who may read it.
	apitest.Status(t, e.Do(http.MethodGet, base+"/variance", a, nil), 403, "an employee compares nothing")
	e.Grant(apitest.UserB1, "payroll.runs.view")
	apitest.Status(t, e.Do(http.MethodGet, base+"/variance", e.SignIn("bala@tenant-b.example"), nil), 404, "another company's run")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/runs/00000000-0000-7000-8000-00000000dead/variance", fin, nil), 404, "no such run")

	v := apitest.JSON[variance](t, e.Do(http.MethodGet, base+"/variance", fin, nil), 200)
	paise := func(s string) int64 {
		t.Helper()
		neg := len(s) > 0 && s[0] == '-'
		if neg {
			s = s[1:]
		}
		n, err := payroll.ParseDecimal(s)
		if err != nil {
			t.Fatal(s, err)
		}
		if neg {
			return -n
		}
		return n
	}
	if v.Period != "2026-11" || v.Gross != nov.Totals.Gross || v.Previous == nil || v.Previous.Period != "2026-10" || v.Previous.Gross != oct.Totals.Gross {
		t.Fatalf("headline: %+v (Oct %s, Nov %s)", v, oct.Totals.Gross, nov.Totals.Gross)
	}
	if v.Change == nil || paise(*v.Change) != paise(nov.Totals.Gross)-paise(oct.Totals.Gross) {
		t.Fatalf("change: %v", v.Change)
	}

	octLines := apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, octBase+"/lines", fin, nil), 200).Data
	novLines := apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", fin, nil), 200).Data
	g := func(lines []runLine, code string) int64 { return paise(findLine(t, lines, code).Gross) }
	want := []struct {
		kind   string
		people int
		amount int64
	}{
		{"joiners", 2, g(novLines, "ATS-000302") + g(novLines, "ATS-000303")},
		// Asha's change, less the award she had in October only.
		{"revisions", 1, g(novLines, "ATS-000001") - g(octLines, "ATS-000001") + 500000},
		{"variable", 1, -500000},
		{"arrears", 0, 0}, // none here; TestArrearsFromBackDatedRevisions covers them
		{"paid_days", 1, g(novLines, "ATS-000077") - g(octLines, "ATS-000077")},
		{"leavers", 1, -g(octLines, "ATS-000301")},
	}
	if len(v.Categories) != len(want) {
		t.Fatalf("categories: %+v", v.Categories)
	}
	var sum int64
	for i, w := range want {
		c := v.Categories[i]
		if c.Kind != w.kind || c.People != w.people || paise(c.Value) != w.amount {
			t.Errorf("%s: got %+v, want %d people, %d paise", w.kind, c, w.people, w.amount)
		}
		sum += paise(c.Value)
	}
	if sum != paise(*v.Change) {
		t.Fatalf("categories add up to %d, change %s", sum, *v.Change)
	}
	if w := want[1].amount; w <= 0 {
		t.Fatalf("Asha's revision should raise her pay: %d", w)
	}
	if w := want[4].amount; w >= 0 {
		t.Fatalf("loss of pay should lower pay: %d", w)
	}

	// Audited under its own action, once per successful read: the early one and this one.
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll_run.variance_viewed' AND entity_id = $1`, nov.ID); n != 2 {
		t.Fatalf("variance reads audited: %d", n)
	}
	// Still there once approved.
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approve November")
	apitest.Status(t, e.Do(http.MethodGet, base+"/variance", pay, nil), 200, "approved run's comparison")
}
