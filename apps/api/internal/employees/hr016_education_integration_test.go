//go:build integration

package employees_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type educationView struct {
	EmployeeID     string `json:"employeeId"`
	Qualifications []struct {
		ID, Qualification, Institution string
		Place                          *string
		YearCompleted                  *int
		Version                        int
	}
	PreviousEmployment []struct {
		ID, Designation, Employer, StartedOn, EndedOn string
		ReasonForLeaving                              *string
		Version                                       int
	}
	PreviousExperienceMonths, TotalExperienceMonths int
	CanEdit                                         bool
}

// HR-016 (IMP-383; IMP-142): education and previous employment, HR-owned. HR managing the records
// writes; the employee and records viewers read; the reporting manager and colleagues do not.
// Fictional people.
func TestEducationAndPreviousEmployment(t *testing.T) {
	e := apitest.New(t)
	h := hr(e)
	a := e.SignIn("asha@tenant-a.example")
	viewer := e.User(apitest.TenantA, "ed-view@tenant-a.example", "Viewer")
	e.Grant(viewer, "employees.records.view")
	v := e.SignIn("ed-view@tenant-a.example")
	mgr := e.User(apitest.TenantA, "ed-mohan@tenant-a.example", "Mohan M")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
		('00000000-0000-7000-8000-0000000383f1', $1, $2, 'ATS-000383', 'Mohan', 'M', '2024-01-08', 'active')`, apitest.TenantA, mgr)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		SELECT $1, $2, '2026-01-05', (SELECT id FROM branches WHERE tenant_id = $1 LIMIT 1), (SELECT id FROM departments WHERE tenant_id = $1 LIMIT 1),
		       (SELECT id FROM designations WHERE tenant_id = $1 LIMIT 1), '00000000-0000-7000-8000-0000000383f1'`, apitest.TenantA, asha)
	e.Exec(`UPDATE employees SET joining_date = '2021-07-01' WHERE id = $1`, asha)
	m := e.SignIn("ed-mohan@tenant-a.example")
	defer func() {
		if t.Failed() {
			t.Log(e.Logs())
		}
	}()
	mine := "/api/v1/me/education"
	hers := "/api/v1/employees/" + asha + "/education"

	x := apitest.JSON[educationView](t, e.Do(http.MethodGet, mine, a, nil), 200)
	if len(x.Qualifications) != 0 || len(x.PreviousEmployment) != 0 || x.CanEdit || x.PreviousExperienceMonths != 0 {
		t.Fatalf("an empty record of one's own: %+v", x)
	}

	// HR adds; the year and the dates are checked.
	qual := map[string]any{"qualification": "B.E. Computer Science", "institution": "College of Engineering, Guindy", "place": "Chennai", "yearCompleted": 2015}
	x = apitest.JSON[educationView](t, e.Do(http.MethodPost, hers+"/qualifications", h, qual), 201)
	if len(x.Qualifications) != 1 || x.Qualifications[0].Version != 1 || !x.CanEdit {
		t.Fatalf("added: %+v", x)
	}
	q := x.Qualifications[0].ID
	apitest.Status(t, e.Do(http.MethodPost, hers+"/qualifications", h, map[string]any{"qualification": "Higher secondary", "institution": "State board", "yearCompleted": 2011}), 201, "a second")
	if p := pointerOf(t, e.Do(http.MethodPost, hers+"/qualifications", h, map[string]any{"qualification": "PhD", "institution": "IIT", "yearCompleted": 2099}).Body.String()); p != "/yearCompleted" {
		t.Fatalf("a future year: %q", p)
	}
	if p := pointerOf(t, e.Do(http.MethodPost, hers+"/qualifications", h, map[string]any{"qualification": " ", "institution": "IIT"}).Body.String()); p != "/qualification" {
		t.Fatalf("a blank qualification: %q", p)
	}
	job := map[string]any{"designation": "Software Engineer", "employer": "Zentrix Systems", "city": "Chennai", "startedOn": "2015-06-01", "endedOn": "2021-06-30",
		"duty": "Billing services", "reasonForLeaving": "Career growth"}
	x = apitest.JSON[educationView](t, e.Do(http.MethodPost, hers+"/previous-employment", h, job), 201)
	if len(x.PreviousEmployment) != 1 || x.PreviousExperienceMonths != 73 {
		t.Fatalf("six years and a month: %+v", x)
	}
	j := x.PreviousEmployment[0].ID
	// A period that overlaps another counts once.
	apitest.Status(t, e.Do(http.MethodPost, hers+"/previous-employment", h, map[string]any{"designation": "Consultant", "employer": "Moonlight Labs",
		"startedOn": "2020-01-01", "endedOn": "2020-12-31"}), 201, "an overlapping one")
	x = apitest.JSON[educationView](t, e.Do(http.MethodGet, hers, h, nil), 200)
	if x.PreviousExperienceMonths != 73 || x.TotalExperienceMonths < 73+60 || x.PreviousEmployment[0].ID != j {
		t.Fatalf("overlaps once, latest end first, and the service here: %+v", x)
	}
	if p := pointerOf(t, e.Do(http.MethodPost, hers+"/previous-employment", h, map[string]any{"designation": "X", "employer": "Y", "startedOn": "2019-01-01", "endedOn": "2018-01-01"}).Body.String()); p != "/endedOn" {
		t.Fatalf("an end before the start: %q", p)
	}

	// Readers: the employee and a viewer; not the manager. Writers: HR only.
	if got := apitest.JSON[educationView](t, e.Do(http.MethodGet, mine, a, nil), 200); len(got.Qualifications) != 2 || got.CanEdit {
		t.Fatalf("Asha reads her own, read-only: %+v", got)
	}
	if got := apitest.JSON[educationView](t, e.Do(http.MethodGet, hers, v, nil), 200); len(got.PreviousEmployment) != 2 || got.CanEdit {
		t.Fatalf("a viewer reads: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, hers, m, nil), 403, "the manager does not read it")
	apitest.Status(t, e.Do(http.MethodPost, hers+"/qualifications", v, qual), 403, "a viewer adds nothing")
	apitest.Status(t, e.Do(http.MethodPost, hers+"/qualifications", a, qual), 403, "nor the employee")

	// Changes carry the version read.
	qual["institution"] = "Anna University"
	apitest.Status(t, e.Do(http.MethodPut, hers+"/qualifications/"+q, h, qual, "If-Match", `"9"`), 412, "a stale version")
	x = apitest.JSON[educationView](t, e.Do(http.MethodPut, hers+"/qualifications/"+q, h, qual, "If-Match", `"1"`), 200)
	for _, w := range x.Qualifications {
		if w.ID == q && (w.Institution != "Anna University" || w.Version != 2) {
			t.Fatalf("changed: %+v", w)
		}
	}
	job["reasonForLeaving"] = nil
	x = apitest.JSON[educationView](t, e.Do(http.MethodPut, hers+"/previous-employment/"+j, h, job, "If-Match", `"1"`), 200)
	if x.PreviousEmployment[0].ReasonForLeaving != nil {
		t.Fatalf("a reason cleared: %+v", x.PreviousEmployment[0])
	}
	apitest.Status(t, e.Do(http.MethodDelete, hers+"/previous-employment/"+j, h, nil, "If-Match", `"2"`), 200, "removed")
	apitest.Status(t, e.Do(http.MethodDelete, hers+"/qualifications/"+q, h, nil, "If-Match", `"2"`), 200, "removed")
	apitest.Status(t, e.Do(http.MethodDelete, hers+"/qualifications/"+q, h, nil, "If-Match", `"2"`), 404, "gone")

	// Audited by name, never a value; another company sees nothing.
	for action, want := range map[string]int{"employee.qualification_added": 2, "employee.qualification_updated": 1, "employee.qualification_removed": 1,
		"employee.previous_employment_added": 2, "employee.previous_employment_updated": 1, "employee.previous_employment_removed": 1} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n != want {
			t.Fatalf("%s audited %d times, want %d", action, n, want)
		}
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action LIKE 'employee.%' AND (details::text LIKE '%Zentrix%' OR details::text LIKE '%Guindy%')`); n != 0 {
		t.Fatalf("%d audits carry a value", n)
	}
	if strings.Contains(e.Logs(), "Zentrix") || strings.Contains(e.Logs(), "Career growth") {
		t.Fatal("the logs carry a value")
	}
	e.Grant(e.User(apitest.TenantB, "hr@tenant-b.example", "HR B"), "employees.records.manage")
	apitest.Status(t, e.Do(http.MethodGet, hers, e.SignIn("hr@tenant-b.example"), nil), 404, "another company")
}
