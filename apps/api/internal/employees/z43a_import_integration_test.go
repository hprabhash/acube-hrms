//go:build integration

package employees_test

// Z-43a (IMP-351; D-37, D-32 (2)): the employee import. A dry run lists every problem by line and
// writes nothing; a file with any problem saves nothing; a clean file saves every row, keeps given
// codes exactly, issues blank ones, links a manager on an earlier row, and is audited. Fictional data.

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type importProblem struct {
	Line    int
	Column  *string
	Message string
}

type importResult struct {
	Rows, Created int
	Problems      []importProblem
}

func importFile(t *testing.T, e *apitest.Env, s apitest.Session, csv string, save bool, want int) importResult {
	t.Helper()
	return apitest.JSON[importResult](t, e.Do(http.MethodPost, "/api/v1/employee-imports", s, map[string]any{"csv": csv, "save": save}), want)
}

func TestZ43aEmployeeImport(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	header := "employee_code,first_name,last_name,work_email,birth_date,joining_date,gender,employment_type,contract_ends,branch_code,department,designation,reporting_manager_code\n"

	// Every problem, by line, and nothing written.
	bad := header +
		"EMP/1,Kavya,Rao,kavya@tenant-a.example,1990-02-01,2024-04-01,female,,,HQ,Engineering,Engineer,\n" +
		"EMP/1,Ravi,K,not-an-email,2025-01-01,2024-04-01,x,fixed_term,,NOPE,Sales,Engineer,EMP/9\n" +
		"ATS-000001,Copy,C,,,2024-04-01,,,,HQ,engineering,ENGINEER,\n"
	r := importFile(t, e, s, bad, true, 200)
	want := map[string]bool{
		"3:employee_code": true, "3:work_email": true, "3:birth_date": true, "3:gender": true, "3:contract_ends": true,
		"3:branch_code": true, "3:department": true, "3:reporting_manager_code": true, "4:employee_code": true,
	}
	got := map[string]bool{}
	for _, p := range r.Problems {
		c := ""
		if p.Column != nil {
			c = *p.Column
		}
		got[itoa(p.Line)+":"+c] = true
	}
	for k := range want {
		if !got[k] {
			t.Errorf("missing problem %s; got %+v", k, r.Problems)
		}
	}
	if r.Rows != 3 || r.Created != 0 || e.Count(`SELECT count(*) FROM employees WHERE first_name IN ('Kavya', 'Ravi', 'Copy')`) != 0 {
		t.Fatalf("a file with problems saved something: %+v", r)
	}
	// A password column is refused outright.
	if r := importFile(t, e, s, "first_name,last_name,joining_date,branch_code,department,designation,password\n", false, 200); len(r.Problems) == 0 {
		t.Fatal("a password column was accepted")
	}

	// A clean file: the dry run writes nothing, then saving adds every row.
	good := header +
		"emp/1,Kavya,Rao,kavya@tenant-a.example,1990-02-01,2024-04-01,female,,,HQ,Engineering,Engineer,\n" +
		",Ravi,K,,,2024-05-01,,fixed_term,2025-04-30,hq,engineering,engineer,EMP/1\n"
	if r := importFile(t, e, s, good, false, 200); len(r.Problems) != 0 || r.Created != 0 || r.Rows != 2 {
		t.Fatalf("dry run: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM employees WHERE first_name IN ('Kavya', 'Ravi')`); n != 0 {
		t.Fatalf("the dry run wrote %d employees", n)
	}
	if r := importFile(t, e, s, good, true, 200); len(r.Problems) != 0 || r.Created != 2 {
		t.Fatalf("save: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM employees WHERE employee_code = 'EMP/1' AND code_legacy AND gender = 'female'`); n != 1 {
		t.Fatalf("the legacy code was not kept: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM employees r JOIN employee_positions p ON p.employee_id = r.id JOIN employees m ON m.id = p.reporting_manager_id
	  WHERE r.first_name = 'Ravi' AND NOT r.code_legacy AND r.employee_code LIKE 'ATS-%' AND r.employment_type = 'fixed_term' AND m.employee_code = 'EMP/1'`); n != 1 {
		t.Fatalf("the issued code, contract or manager is wrong: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'employee.imported' AND details ->> 'rows' = '2'`); n != 1 {
		t.Fatalf("import audit rows = %d", n)
	}
	// The same file again: both codes are now taken or issued, so Kavya's line is refused.
	if r := importFile(t, e, s, good, false, 200); len(r.Problems) == 0 {
		t.Fatal("a code in use was accepted")
	}

	// Without records manage: refused.
	other := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer")
	e.Grant(other, "employees.records.view")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employee-imports", e.SignIn("viewer@tenant-a.example"), map[string]any{"csv": good, "save": false}), 403, "records view only")
}

func itoa(n int) string {
	if n < 10 {
		return string(rune('0' + n))
	}
	return string(rune('0'+n/10)) + string(rune('0'+n%10))
}
