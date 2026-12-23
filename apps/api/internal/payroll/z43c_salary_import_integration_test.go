//go:build integration

package payroll_test

// Z-43c (IMP-354; D-37): the salary import. Each row is checked with the rules of recording one
// salary revision (PAY-004): the employee by code and not oneself, the date on or after joining and
// not already recorded, the CTC split by an active structure named in the row, a reason. Nothing is
// saved while any row has a problem; a clean file records every revision, each audited. Fictional data.

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type salaryImportResult struct {
	Rows     int `json:"rows"`
	Created  int `json:"created"`
	Problems []struct {
		Line    int     `json:"line"`
		Column  *string `json:"column"`
		Message string  `json:"message"`
	} `json:"problems"`
}

func TestZ43cSalaryImport(t *testing.T) {
	e, pay, _, fin, _, _ := setup(t)
	ids := components(t, e, pay)
	st := apitest.JSON[structure](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, standard(ids)), 201)
	old := standard(ids)
	old["name"], old["active"] = "Old", false
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, old), 201, "an inactive structure")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", pay,
		map[string]any{"effectiveFrom": "2026-02-01", "annualCtc": "900000.00", "structureId": st.ID, "reason": "Joining"}), 201, "an earlier revision")
	// The payroll person's own record.
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status, user_id)
		SELECT '00000000-0000-7000-8000-0000000e4301', $1, 'ATS-000050', 'Pay', 'Person', '2026-03-01', 'active', id FROM users WHERE lower(email) = 'pay@tenant-a.example'`, apitest.TenantA)

	post := func(who apitest.Session, csv string, save bool) (int, salaryImportResult, string) {
		w := e.Do(http.MethodPost, "/api/v1/salary-imports", who, map[string]any{"csv": csv, "save": save})
		if w.Code != 200 {
			return w.Code, salaryImportResult{}, w.Body.String()
		}
		return 200, apitest.JSON[salaryImportResult](t, w, 200), w.Body.String()
	}
	header := "employee_code,effective_from,annual_ctc,structure,reason\n"
	bad := header +
		"ATS-000001,2026-04-01,1200000.00,standard,Annual revision\n" + // 2: fine (the name in any case)
		"ats-000001,2026-04-01,1300000.00,Standard,Twice\n" + // 3: the same person and date again
		"ATS-000001,1990-01-01,1200000.00,Standard,Too early\n" + // 4: before joining
		"ATS-000050,2026-04-01,1200000.00,Standard,My own\n" + // 5: one's own salary
		"TBX-000001,2026-04-01,1200000.00,Standard,Another company\n" + // 6: not in the company
		"ATS-000001,2026-05-01,lots,Standard,Bad amount\n" + // 7: the CTC
		"ATS-000001,2026-06-01,1200000.00,Old,Inactive\n" + // 8: an inactive structure
		"ATS-000001,2026-07-01,1200000.00,Nowhere,Unknown\n" + // 9: no such structure
		"ATS-000001,2026-08-01,1200000.00,Standard,\n" + // 10: no reason
		"ATS-000001,2026-02-01,1200000.00,Standard,Recorded already\n" + // 11: a revision on that date exists
		"ATS-000001,2026-13-01,1200000.00,Standard,Bad date\n" // 12: not a date
	code, r, raw := post(pay, bad, true)
	if code != 200 {
		t.Fatalf("%d %s", code, raw)
	}
	got := map[string]bool{}
	for _, p := range r.Problems {
		c := ""
		if p.Column != nil {
			c = *p.Column
		}
		got[strconv.Itoa(p.Line)+":"+c] = true
	}
	for _, k := range []string{"3:effective_from", "4:effective_from", "5:employee_code", "6:employee_code", "7:annual_ctc",
		"8:structure", "9:structure", "10:reason", "11:effective_from", "12:effective_from"} {
		if !got[k] {
			t.Errorf("missing %s in %+v", k, r.Problems)
		}
	}
	if got["2:"] || got["2:employee_code"] || got["2:structure"] {
		t.Errorf("a good row has a problem: %+v", r.Problems)
	}
	if r.Rows != 11 || r.Created != 0 || e.Count(`SELECT count(*) FROM employee_salaries WHERE employee_id = $1`, asha) != 1 {
		t.Fatalf("a file with problems saved: %+v", r)
	}

	good := header + "ATS-000001,2026-04-01,1200000.00,standard,Annual revision\nATS-000001,2026-10-01,1320000.00,Standard,Promotion\n"
	if _, r, _ := post(pay, good, false); len(r.Problems) != 0 || r.Created != 0 || r.Rows != 2 {
		t.Fatalf("dry run: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM employee_salaries WHERE employee_id = $1`, asha); n != 1 {
		t.Fatalf("the dry run wrote: %d", n)
	}
	if _, r, raw := post(pay, good, true); len(r.Problems) != 0 || r.Created != 2 {
		t.Fatalf("save: %s", raw)
	}
	if n := e.Count(`SELECT count(*) FROM employee_salaries s JOIN employee_salary_lines l ON l.salary_id = s.id
		WHERE s.employee_id = $1 AND s.effective_from = '2026-04-01' AND s.annual_ctc = 1200000 AND s.reason = 'Annual revision' AND l.monthly_amount = 40000`, asha); n != 2 {
		t.Fatalf("the April revision's lines: %d", n) // BASIC 40,000 and SPECIAL 40,000 of 1,00,000 a month
	}
	if n := e.Count(`SELECT count(*) FROM employee_salaries WHERE employee_id = $1`, asha); n != 3 {
		t.Fatalf("revisions: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee_salary.created'`); n != 3 {
		t.Fatalf("created audit events: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee_salary.imported' AND details ->> 'rows' = '2'`); n != 1 {
		t.Fatalf("import audit events: %d", n)
	}
	if found := e.LogsMention("1320000"); len(found) > 0 {
		t.Fatalf("an amount reached the logs: %v", found)
	}
	if strings.Contains(raw, "1300000") {
		t.Fatal("a problem repeats an amount")
	}

	// Reading salaries does not let one record them.
	if code, _, _ := post(fin, good, false); code != 403 {
		t.Fatalf("finance: %d", code)
	}
}
