//go:build integration

package leave_test

// Z-43d (IMP-355; D-37): opening leave balances from a CSV file. Each row is checked with the rules
// of adjusting a balance (the employee within the caller's leave grant and not oneself, whole or
// half days, a year, a leave type that takes adjustments), credits only, one opening balance per
// person, type and year in the file and on record. Nothing is saved while any row has a problem; a
// clean file credits every balance, each audited. Fictional data.

import (
	"net/http"
	"strconv"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type openingResult struct {
	Rows     int `json:"rows"`
	Created  int `json:"created"`
	Problems []struct {
		Line    int     `json:"line"`
		Column  *string `json:"column"`
		Message string  `json:"message"`
	} `json:"problems"`
}

func TestZ43dOpeningLeaveImport(t *testing.T) {
	e, h, _, a, _ := setup(t)
	apitest.JSON[leaveType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h,
		map[string]any{"code": "EL", "name": "Earned leave", "paid": true, "annualDays": "15"}, "Idempotency-Key", "k-el"), 201)
	e.Exec(`INSERT INTO leave_types (tenant_id, code, name, paid, kind, accrual, annual_days) VALUES ($1, 'CO', 'Compensatory off', true, 'comp_off', 'none', NULL)`, apitest.TenantA)
	// HR's own record, and a Pune employee outside a head-office-only grant.
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, user_id)
		SELECT '00000000-0000-7000-8000-0000000e4d01', $1, 'ATS-000091', 'HR', 'Person', '2026-01-01', id FROM users WHERE lower(email) = 'hr@tenant-a.example'`, apitest.TenantA)
	var pune string
	if err := e.D.Owner(t).QueryRow(t.Context(), `INSERT INTO branches (tenant_id, code, name) VALUES ($1, 'PUN', 'Pune') RETURNING id`, apitest.TenantA).Scan(&pune); err != nil {
		t.Fatal(err)
	}
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date) VALUES ('00000000-0000-7000-8000-0000000e4d02', $1, 'ATS-000092', 'Pune', 'Person', '2026-01-01')`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, '00000000-0000-7000-8000-0000000e4d02', '2026-01-01', $2, $3, $4)`, apitest.TenantA, pune, department, designation)

	post := func(who apitest.Session, csv string, save bool) (int, openingResult, string) {
		w := e.Do(http.MethodPost, "/api/v1/leave-opening-imports", who, map[string]any{"csv": csv, "save": save})
		if w.Code != 200 {
			return w.Code, openingResult{}, w.Body.String()
		}
		return 200, apitest.JSON[openingResult](t, w, 200), w.Body.String()
	}
	header := "employee_code,leave_type,year,days,reason\n"
	bad := header +
		"ATS-000001,cl,2026,4.5,Carried from the old system\n" + // 2: fine (the code in any case)
		"ATS-000001,CL,2026,2,Twice\n" + // 3: the same person, type and year again
		"ATS-000091,CL,2026,3,\n" + // 4: one's own record
		"TBX-000001,CL,2026,3,\n" + // 5: not in the company
		"ATS-000001,EL,2026,1.25,\n" + // 6: not whole or half days
		"ATS-000001,EL,2027,-2,\n" + // 7: a debit
		"ATS-000001,CO,2026,2,\n" + // 8: compensatory off is credited only by approved requests
		"ATS-000001,XX,2026,2,\n" + // 9: no such type
		"ATS-000001,EL,1999,2,\n" // 10: the year
	code, r, raw := post(h, bad, true)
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
	for _, k := range []string{"3:leave_type", "4:employee_code", "5:employee_code", "6:days", "7:days", "8:leave_type", "9:leave_type", "10:year"} {
		if !got[k] {
			t.Errorf("missing %s in %+v", k, r.Problems)
		}
	}
	if r.Rows != 9 || r.Created != 0 || e.Count(`SELECT count(*) FROM leave_adjustments WHERE employee_id = $1`, asha) != 0 {
		t.Fatalf("a file with problems saved: %+v", r)
	}

	good := header + "ATS-000001,CL,2026,4.5,Carried from the old system\nATS-000001,el,2026,10,\n"
	if _, r, _ := post(h, good, false); len(r.Problems) != 0 || r.Created != 0 || r.Rows != 2 {
		t.Fatalf("dry run: %+v", r)
	}
	if _, r, raw := post(h, good, true); len(r.Problems) != 0 || r.Created != 2 {
		t.Fatalf("save: %s", raw)
	}
	if n := e.Count(`SELECT count(*) FROM leave_adjustments a JOIN leave_types t ON t.id = a.leave_type_id WHERE a.employee_id = $1 AND a.opening AND a.year = 2026
		AND ((t.code = 'CL' AND a.days = 4.5 AND a.reason = 'Carried from the old system') OR (t.code = 'EL' AND a.days = 10 AND a.reason = 'Opening balance'))`, asha); n != 2 {
		t.Fatalf("opening balances stored wrongly: %d", n)
	}
	// Asha sees them in her balances.
	bs := apitest.JSON[struct{ Data []balance }](t, e.Do(http.MethodGet, "/api/v1/me/leave/balances?year=2026", a, nil), 200)
	adjusted := map[string]string{}
	for _, b := range bs.Data {
		adjusted[b.LeaveType.Code] = b.Adjusted
	}
	if adjusted["CL"] != "4.5" || adjusted["EL"] != "10" {
		t.Fatalf("balances: %+v", bs.Data)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'leave.balance_adjusted' AND entity_id = $1`, asha); n != 2 {
		t.Fatalf("per-balance audit rows: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'leave.opening_balances_imported' AND details ->> 'rows' = '2'`); n != 1 {
		t.Fatalf("import audit rows: %d", n)
	}
	// Importing the same file again: each row already has its opening balance; nothing more saved.
	if _, r, _ := post(h, good, true); r.Created != 0 || len(r.Problems) != 2 || r.Problems[0].Line != 2 {
		t.Fatalf("again: %+v", r)
	}

	// A head-office-only leave manager: the Pune employee is outside the grant.
	ho := e.User(apitest.TenantA, "ho-leave@tenant-a.example", "HO leave")
	e.GrantIn(ho, []string{headOffice}, "leave.manage", "leave.view")
	hs := e.SignIn("ho-leave@tenant-a.example")
	if _, r, raw := post(hs, header+"ATS-000092,CL,2026,3,\n", true); r.Created != 0 || len(r.Problems) != 1 || r.Problems[0].Line != 2 {
		t.Fatalf("another branch: %s", raw)
	}
	if n := e.Count(`SELECT count(*) FROM leave_adjustments WHERE employee_id = '00000000-0000-7000-8000-0000000e4d02'`); n != 0 {
		t.Fatalf("saved for another branch: %d", n)
	}
	// An employee may not import.
	if code, _, _ := post(a, good, false); code != 403 {
		t.Fatalf("an employee: %d", code)
	}
}
