//go:build integration

package leave_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type teamAway struct {
	From, To string
	Entries  []struct {
		EmployeeID                                       string `json:"employeeId"`
		Name, Relation, Kind, Status, StartDate, EndDate string
	}
}

// pointerOf is the first field error's pointer in a problem body, or "".
func pointerOf(t *testing.T, body string) string {
	t.Helper()
	var p struct {
		Errors []struct{ Pointer string } `json:"errors"`
	}
	if err := json.Unmarshal([]byte(body), &p); err != nil {
		t.Fatalf("not a problem: %s", body)
	}
	if len(p.Errors) == 0 {
		return ""
	}
	return p.Errors[0].Pointer
}

func (t teamAway) lines() string {
	var b []string
	for _, x := range t.Entries {
		b = append(b, x.Name+" "+x.Relation+" "+x.Kind+" "+x.Status+" "+x.StartDate+".."+x.EndDate)
	}
	return strings.Join(b, "; ")
}

// LVE-006 (IMP-384): any employee sees who on their team is away in a week: their manager, the
// colleagues under that manager and their direct reports; others' approved requests and their own
// pending ones; never the leave type or reason. Fictional people.
func TestWhosAwayOnMyTeam(t *testing.T) {
	e := apitest.New(t)
	a := e.SignIn("asha@tenant-a.example")
	mgr := e.User(apitest.TenantA, "ta-mohan@tenant-a.example", "Mohan M")
	ravi := e.User(apitest.TenantA, "ta-ravi@tenant-a.example", "Ravi K")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
		('00000000-0000-7000-8000-0000000384f1', $1, $2, 'ATS-000384', 'Mohan', 'M', '2024-01-08', 'active'),
		('00000000-0000-7000-8000-0000000384f2', $1, $3, 'ATS-000385', 'Ravi', 'K', '2024-01-08', 'active'),
		('00000000-0000-7000-8000-0000000384f3', $1, NULL, 'ATS-000386', 'Priya', 'R', '2024-01-08', 'active')`, apitest.TenantA, mgr, ravi)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		SELECT $1, v.e, '2026-01-05', (SELECT id FROM branches WHERE tenant_id = $1 LIMIT 1), (SELECT id FROM departments WHERE tenant_id = $1 LIMIT 1),
		       (SELECT id FROM designations WHERE tenant_id = $1 LIMIT 1), v.m
		  FROM (VALUES ($2::uuid, '00000000-0000-7000-8000-0000000384f1'::uuid), ('00000000-0000-7000-8000-0000000384f2'::uuid, '00000000-0000-7000-8000-0000000384f1'::uuid),
		               ('00000000-0000-7000-8000-0000000384f3'::uuid, NULL::uuid)) v (e, m)`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-0000000384e1', $1, 'TAW', 'Sick leave', true, 12)`, apitest.TenantA)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days, reason, status) VALUES
		($1, '00000000-0000-7000-8000-0000000384f2', '00000000-0000-7000-8000-0000000384e1', '2031-03-04', '2031-03-05', 'full', 'full', 2, 'Fever', 'approved'),
		($1, '00000000-0000-7000-8000-0000000384f2', '00000000-0000-7000-8000-0000000384e1', '2031-03-06', '2031-03-06', 'full', 'full', 1, 'Check-up', 'pending'),
		($1, '00000000-0000-7000-8000-0000000384f3', '00000000-0000-7000-8000-0000000384e1', '2031-03-04', '2031-03-04', 'full', 'full', 1, 'Elsewhere', 'approved')`, apitest.TenantA)
	e.Exec(`INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason, status) VALUES
		($1, $2, '2031-03-07', '2031-03-07', 1, 'Plumber visit', 'pending')`, apitest.TenantA, asha)

	const week = "/api/v1/me/team-away?from=2031-03-03&to=2031-03-07"
	w := e.Do(http.MethodGet, week, a, nil)
	got := apitest.JSON[teamAway](t, w, 200)
	if got.From != "2031-03-03" || got.To != "2031-03-07" ||
		got.lines() != "Ravi K peer leave approved 2031-03-04..2031-03-05; Asha A self wfh pending 2031-03-07..2031-03-07" {
		t.Fatalf("Asha's team: %+v", got)
	}
	for _, secret := range []string{"Sick", "Fever", "Check-up", "Plumber", "Priya"} {
		if strings.Contains(w.Body.String(), secret) {
			t.Fatalf("the answer tells %q: %s", secret, w.Body.String())
		}
	}
	r := apitest.JSON[teamAway](t, e.Do(http.MethodGet, week, e.SignIn("ta-ravi@tenant-a.example"), nil), 200)
	if r.lines() != "Ravi K self leave approved 2031-03-04..2031-03-05; Ravi K self leave pending 2031-03-06..2031-03-06" {
		t.Fatalf("Ravi sees his own pending one, not Asha's: %+v", r)
	}

	// The window: 1 to 14 days, in order.
	if p := pointerOf(t, e.Do(http.MethodGet, "/api/v1/me/team-away?from=2031-03-01&to=2031-03-15", a, nil).Body.String()); p != "/to" {
		t.Fatalf("15 days: %q", p)
	}
	if p := pointerOf(t, e.Do(http.MethodGet, "/api/v1/me/team-away?from=2031-03-07&to=2031-03-03", a, nil).Body.String()); p != "/to" {
		t.Fatalf("backwards: %q", p)
	}
	// Without an employee record: an empty list. Another company sees none of it.
	e.User(apitest.TenantA, "ta-noemp@tenant-a.example", "No Record")
	if x := apitest.JSON[teamAway](t, e.Do(http.MethodGet, week, e.SignIn("ta-noemp@tenant-a.example"), nil), 200); len(x.Entries) != 0 {
		t.Fatalf("no record: %+v", x)
	}
	e.User(apitest.TenantB, "ta-b@tenant-b.example", "B Person")
	if x := apitest.JSON[teamAway](t, e.Do(http.MethodGet, week, e.SignIn("ta-b@tenant-b.example"), nil), 200); len(x.Entries) != 0 {
		t.Fatalf("another company: %+v", x)
	}
	apitest.Status(t, e.Do(http.MethodGet, week, apitest.Session{}, nil), 401, "signed out")
}
