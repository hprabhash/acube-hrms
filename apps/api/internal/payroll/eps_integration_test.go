//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// hari joins on 21 November 2026 (fictional).
const hari = "00000000-0000-7000-8000-0000000007e5"

// IMP-191 (E1, E2, E3): the payroll engine charges no EPS for a member recorded outside the pension
// scheme or from the month they are 58 on its first day, the whole employer share going to EPF; the ECR
// prints the line's own EPS and EDLI wages and counts the days before joining as NCP days. An approved
// run never changes when the membership changes afterwards. Fictional data.
func TestEPSMembershipAndAgeInTheRun(t *testing.T) {
	e, pay, chk, _, _, ids := runSetup(t, "1200000.00")
	// Pavithra is 58 on 1 December 2026.
	e.Exec(`UPDATE employees SET birth_date = '1968-12-01' WHERE id = $1`, payEmployee)
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000081', 'Hari', 'Joshi', '2026-11-21', 'active')`, hari, apitest.TenantA)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+hari+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-11-21", "annualCtc": "360000.00", "structureId": ids["structure"], "reason": "Joining"}), 201, "Hari's salary")
	for _, x := range []string{asha, hari} {
		e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
			VALUES ($1, $2, 'Holder', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, x)
	}
	e.Grant(e.User(apitest.TenantA, "bank@tenant-a.example", "Bank details person"), "employees.bank.manage")
	bank := e.SignIn("bank@tenant-a.example")
	numbers := func(id string, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPut, "/api/v1/employees/"+id+"/statutory-numbers", bank, body)
	}
	apitest.Status(t, numbers(payEmployee, map[string]any{"uan": "100100100177", "esiIpNumber": nil}), 200, "Pavithra's UAN")
	apitest.Status(t, numbers(hari, map[string]any{"uan": "100100100181", "esiIpNumber": nil}), 200, "Hari's UAN")
	// Asha first joined EPF in July 2024 with pay above the ceiling: outside EPS.
	out := apitest.JSON[statutoryNumbers](t, numbers(asha, map[string]any{"uan": "100100100101", "esiIpNumber": nil,
		"epsMember": false, "epsExclusion": "joined_above_ceiling", "epfFirstJoinedOn": "2024-07-01"}), 200)
	if out.EpsMember || out.EpsExclusion == nil || *out.EpsExclusion != "joined_above_ceiling" || out.EpfFirstJoinedOn == nil || *out.EpfFirstJoinedOn != "2024-07-01" {
		t.Fatalf("Asha's membership: %+v", out)
	}

	period := func(p, payDate string) string {
		t.Helper()
		r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": p, "payDate": payDate}), 201)
		base := "/api/v1/payroll/runs/" + r.ID
		apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, p+" computed")
		apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, p+" approved")
		return r.ID
	}
	ecr := func(run string) statutoryFile {
		return apitest.JSON[statutoryFile](t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run+"/ecr", pay, nil), 200)
	}
	// Fields: 0 UAN, 1 name, 2 gross, 3 EPF wages, 4 EPS wages, 5 EDLI wages, 6 employee share, 7 EPS, 8 employer EPF, 9 NCP, 10 refunds.
	nov := period("2026-11", "2026-11-30")
	f := ecr(nov)
	if l := ecrLine(t, f, "100100100101"); l[3] != "25000" || l[4] != "0" || l[5] != "25000" || l[6] != "3000" || l[7] != "0" || l[8] != "3000" {
		t.Fatalf("Asha, outside EPS: the whole 12%% to EPF: %q", l)
	}
	if l := ecrLine(t, f, "100100100177"); l[4] != l[3] || l[7] == "0" {
		t.Fatalf("Pavithra, 57 in November, in EPS: %q", l)
	}
	if l := ecrLine(t, f, "100100100181"); l[9] != "20" {
		t.Fatalf("Hari, joined 21 November: 20 NCP days: %q", l)
	}
	if strings.HasSuffix(string(f.Content), "\n") {
		t.Fatalf("no line end after the last line: %q", f.Content)
	}

	// Asha rejoins EPS (a correction): November, approved, does not change; December follows it.
	apitest.Status(t, numbers(asha, map[string]any{"uan": "100100100101", "esiIpNumber": nil, "epsMember": true}), 200, "Asha back in EPS")
	if l := ecrLine(t, ecr(nov), "100100100101"); l[4] != "0" || l[7] != "0" {
		t.Fatalf("an approved run changed: %q", l)
	}
	dec := period("2026-12", "2026-12-31")
	f = ecr(dec)
	if l := ecrLine(t, f, "100100100101"); l[4] != "25000" || l[7] != "2083" || l[8] != "917" {
		t.Fatalf("Asha in EPS in December: %q", l)
	}
	if l := ecrLine(t, f, "100100100177"); l[4] != "0" || l[7] != "0" || l[6] != l[8] {
		t.Fatalf("Pavithra, 58 on 1 December: no EPS, the whole employer share to EPF: %q", l)
	}

	// Audited: the membership changes with their values, the numbers without them.
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.eps_membership_set' AND entity_id = $1`, asha); n != 2 {
		t.Fatalf("membership changes audited %d times", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.eps_membership_set' AND details->>'epsExclusion' = 'joined_above_ceiling'
		AND details->>'epfFirstJoinedOn' = '2024-07-01' AND details::text NOT LIKE '%100100100101%'`); n != 1 {
		t.Fatalf("the membership's audit record: %d", n)
	}
}

// IMP-191 (E1): the EPS membership's rules, permission and isolation.
func TestEPSMembershipRecord(t *testing.T) {
	e, pay, _, fin, _, _ := runSetup(t, "1200000.00")
	e.Grant(e.User(apitest.TenantA, "bank@tenant-a.example", "Bank details person"), "employees.bank.manage")
	bank := e.SignIn("bank@tenant-a.example")
	put := func(s apitest.Session, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPut, "/api/v1/employees/"+asha+"/statutory-numbers", s, body)
	}
	none := map[string]any{"uan": nil, "esiIpNumber": nil}
	with := func(extra map[string]any) map[string]any {
		m := map[string]any{"uan": nil, "esiIpNumber": nil}
		for k, v := range extra {
			m[k] = v
		}
		return m
	}
	// A member by default, with no row.
	if got := apitest.JSON[statutoryNumbers](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/statutory-numbers", bank, nil), 200); !got.EpsMember || got.EpsExclusion != nil {
		t.Fatalf("default: %+v", got)
	}
	problem(t, put(bank, with(map[string]any{"epsMember": false})), 422, "required")
	problem(t, put(bank, with(map[string]any{"epsMember": false, "epsExclusion": "joined_above_ceiling"})), 422, "required")
	problem(t, put(bank, with(map[string]any{"epsMember": false, "epsExclusion": "joined_above_ceiling", "epfFirstJoinedOn": "2014-08-31"})), 422, "before_cutoff")
	problem(t, put(bank, with(map[string]any{"epsMember": false, "epsExclusion": "joined_above_ceiling", "epfFirstJoinedOn": "2099-01-01"})), 422, "future")
	problem(t, put(bank, with(map[string]any{"epsMember": true, "epsExclusion": "other"})), 422, "not_allowed")
	problem(t, put(bank, with(map[string]any{"epsExclusion": "other"})), 422, "required")
	apitest.Status(t, put(pay, with(map[string]any{"epsMember": false, "epsExclusion": "other"})), 403, "payroll without bank details permission")
	apitest.Status(t, put(fin, with(map[string]any{"epsMember": false, "epsExclusion": "other"})), 403, "a run viewer")

	// Outside EPS with no number: a row of its own; back in EPS with no number: none.
	got := apitest.JSON[statutoryNumbers](t, put(bank, with(map[string]any{"epsMember": false, "epsExclusion": "other"})), 200)
	if got.EpsMember || got.EpsExclusion == nil || *got.EpsExclusion != "other" || got.Uan != nil {
		t.Fatalf("outside EPS: %+v", got)
	}
	// Omitting epsMember keeps the membership.
	if got = apitest.JSON[statutoryNumbers](t, put(bank, map[string]any{"uan": "100100100101", "esiIpNumber": nil}), 200); got.EpsMember || got.Uan == nil {
		t.Fatalf("kept: %+v", got)
	}
	apitest.Status(t, put(bank, with(map[string]any{"epsMember": true})), 200, "back in EPS, no number")
	if n := e.Count(`SELECT count(*) FROM employee_statutory_numbers WHERE employee_id = $1`, asha); n != 0 {
		t.Fatalf("an empty row is kept: %d", n)
	}
	apitest.Status(t, put(bank, none), 200, "nothing to change")

	// Another company's user sees nothing of it.
	e.Grant(apitest.UserB1, "employees.bank.manage")
	if w := put(e.SignIn("bala@tenant-b.example"), with(map[string]any{"epsMember": false, "epsExclusion": "other"})); w.Code != 404 {
		t.Fatalf("another company: %d %s", w.Code, w.Body.String())
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.eps_membership_set' AND entity_id = $1`, asha); n != 2 {
		t.Fatalf("membership changes audited %d times, want 2", n)
	}
}

// IMP-191 (E1, P1): the EPS and professional tax statement settings, versioned and checked.
func TestStatutoryCorrectionSettings(t *testing.T) {
	e, pay, _, _, _, _ := runSetup(t, "1200000.00")
	path := "/api/v1/payroll/statutory-output-settings"
	w := e.Do(http.MethodGet, path, pay, nil)
	cur := apitest.JSON[correctionSettings](t, w, 200)
	if cur.EpsAgeLimit != 58 || cur.EpsNewMemberCutoff != "2014-09-01" || cur.PtStatementFrequency != "by_amount" || cur.PtQuarterlyThreshold != "5000.00" {
		t.Fatalf("defaults: %+v", cur)
	}
	ifMatch := w.Header().Get("ETag")
	for _, bad := range []map[string]any{
		{"ecrNcpRounding": "up", "epsAgeLimit": 49}, {"ecrNcpRounding": "up", "epsAgeLimit": 71},
		{"ecrNcpRounding": "up", "ptStatementFrequency": "yearly"}, {"ecrNcpRounding": "up", "ptQuarterlyThreshold": "-1.00"},
	} {
		if w := e.Do(http.MethodPut, path, pay, bad, "If-Match", ifMatch); w.Code != 422 {
			t.Fatalf("%v: %d %s", bad, w.Code, w.Body.String())
		}
	}
	got := apitest.JSON[correctionSettings](t, e.Do(http.MethodPut, path, pay, map[string]any{"ecrNcpRounding": "up", "epsAgeLimit": 60,
		"ptStatementFrequency": "monthly", "ptQuarterlyThreshold": "2500.00"}, "If-Match", ifMatch), 200)
	if got.EpsAgeLimit != 60 || got.PtStatementFrequency != "monthly" || got.PtQuarterlyThreshold != "2500.00" || got.EpsNewMemberCutoff != "2014-09-01" {
		t.Fatalf("changed: %+v", got)
	}
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'statutory_outputs'
		AND (value->>'eps_age_limit')::int = 60 AND value->>'pt_statement_frequency' = 'monthly'`, apitest.TenantA); n != 1 {
		t.Fatalf("the change is a version: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.statutory_output_settings_updated' AND details->>'epsAgeLimit' = '60'`); n != 1 {
		t.Fatalf("audited: %d", n)
	}
}

type statutoryNumbers struct {
	Uan, EsiIpNumber, EpsExclusion, EpfFirstJoinedOn *string
	EpsMember                                        bool
}

type correctionSettings struct {
	EpsAgeLimit                                                             int
	EpsNewMemberCutoff, PtStatementFrequency, PtQuarterlyThreshold, Version string
}
