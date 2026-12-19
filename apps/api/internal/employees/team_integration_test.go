//go:build integration

package employees_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-01 (Z-11, KL-80): a manager sees their current direct reports in a limited view, with no
// grant: the list, one card, the leave balances and the attendance month. Not an indirect
// report, not anyone else, never the full record; the session says they manage a team.
func TestTheManagersTeamView(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	mgr, _ := create(t, e, s, body("Mina", "Manager", headOffice, map[string]any{"workEmail": "mina@tenant-a.example"}))
	report, _ := create(t, e, s, body("Ravi", "Report", headOffice, map[string]any{"workEmail": "ravi@tenant-a.example"}))
	e.Exec(`UPDATE employees SET personal_email = 'ravi.home@example.com' WHERE id = $1`, report.ID)
	e.Exec(`UPDATE employee_positions SET reporting_manager_id = $1 WHERE employee_id = $2`, mgr.ID, report.ID)
	indirect, _ := create(t, e, s, body("Indu", "Indirect", headOffice, nil))
	e.Exec(`UPDATE employee_positions SET reporting_manager_id = $1 WHERE employee_id = $2`, report.ID, indirect.ID)
	other, _ := create(t, e, s, body("Omar", "Other", headOffice, nil))

	u := e.User(apitest.TenantA, "mina@tenant-a.example", "Mina Manager")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, u, mgr.ID)
	m := e.SignIn("mina@tenant-a.example")

	team := apitest.JSON[struct{ Data []map[string]any }](t, e.Do(http.MethodGet, "/api/v1/team/members", m, nil), 200)
	if len(team.Data) != 1 || team.Data[0]["id"] != report.ID || team.Data[0]["workEmail"] != "ravi@tenant-a.example" {
		t.Fatalf("team: %+v", team.Data)
	}
	for k := range team.Data[0] {
		if strings.Contains(strings.ToLower(k), "personal") || k == "salary" || k == "bank" || k == "pan" {
			t.Fatalf("the team view carries %q", k)
		}
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/team/members/"+report.ID, m, nil), 200, "a direct report's card")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/team/members/"+indirect.ID, m, nil), 404, "an indirect report")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/team/members/"+other.ID, m, nil), 404, "someone else")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+report.ID, m, nil), 403, "never the full record")
	// The balances count the report's adjustment too (its row is readable by the manager).
	var lt string
	if err := e.D.Owner(t).QueryRow(t.Context(), `INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ($1, 'CL', 'Casual leave', true, 12) RETURNING id`, apitest.TenantA).Scan(&lt); err != nil {
		t.Fatal(err)
	}
	e.Exec(`INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id)
		VALUES ($1, $2, $3, extract(year FROM app.company_today($1))::int, 2, 'Synthetic adjustment', $4)`, apitest.TenantA, report.ID, lt, u)
	bal := apitest.JSON[struct {
		Data []struct {
			LeaveType struct{ Id string }
			Adjusted  string
		}
	}](t, e.Do(http.MethodGet, "/api/v1/employees/"+report.ID+"/leave/balances", m, nil), 200)
	adjusted := ""
	for _, b := range bal.Data {
		if b.LeaveType.Id == lt {
			adjusted = b.Adjusted
		}
	}
	if adjusted != "2" && adjusted != "2.0" {
		t.Fatalf("the manager sees the report's adjustment as %q", adjusted)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+other.ID+"/leave/balances", m, nil), 403, "not someone else's: without leave.view, refused")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+report.ID+"/attendance/days?month=2026-12", m, nil), 200, "the report's attendance month")

	if got := apitest.JSON[struct{ ManagesTeam bool }](t, e.Do(http.MethodGet, "/api/v1/auth/session", m, nil), 200); !got.ManagesTeam {
		t.Fatal("the manager's session does not say they manage a team")
	}
	if got := apitest.JSON[struct{ ManagesTeam bool }](t, e.Do(http.MethodGet, "/api/v1/auth/session", s, nil), 200); got.ManagesTeam {
		t.Fatal("HR's session says they manage a team")
	}
	if got := apitest.JSON[struct{ Data []map[string]any }](t, e.Do(http.MethodGet, "/api/v1/team/members", s, nil), 200); len(got.Data) != 0 {
		t.Fatalf("HR's team: %+v", got.Data)
	}
}
