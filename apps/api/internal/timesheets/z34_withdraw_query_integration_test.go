//go:build integration

package timesheets_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type tsQuery struct {
	ID, EntryID, Note, AskedBy, At string
	Project                        named
	SentBack                       bool
}
type withdrawWeek struct {
	tsWeek
	CanWithdraw bool
	Queries     []tsQuery
}
type projectEntries struct {
	Data []struct {
		ID, WorkDate, Title, WeekStatus string
		Employee                        struct{ EmployeeCode, DisplayName string }
		ActualHours                     float64
		CanQuery                        bool
	}
	TotalHours float64
}

// Z-34a (owner decision D-23 (1), (3)): withdraw until the approver acts; the project manager sees
// every entry booked to their project and queries one, which sends a submitted week back; they
// approve nothing.
func TestTimesheetWithdrawQuery(t *testing.T) {
	e, h, m, a := setup(t)
	pmUser := e.User(apitest.TenantA, "pm@tenant-a.example", "Project manager")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ('00000000-0000-7000-8000-000000000e02', $1, $2, 'ATS-000091', 'Pooja', 'Manager', '2026-01-01')`, apitest.TenantA, pmUser)
	e.Exec(`UPDATE projects SET manager_employee_id = '00000000-0000-7000-8000-000000000e02' WHERE id = $1`, pos)
	pm := e.SignIn("pm@tenant-a.example")

	x := apitest.JSON[entry](t, add(e, a, week, body("2026-11-30", pos, 3, 3.5)), 201)
	apitest.JSON[entry](t, add(e, a, week, body("2026-12-01", claims, 2, 2)), 201)

	// Withdraw: only a submitted week, and only before the approver acts.
	problem(t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/withdraw", a, nil), 409, "not_submitted")
	w := apitest.JSON[withdrawWeek](t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/submit", a, nil), 200)
	if !w.CanWithdraw || len(w.Queries) != 0 {
		t.Fatalf("submitted, withdrawable: %+v", w)
	}
	first := *w.ApprovalRequestID
	w = apitest.JSON[withdrawWeek](t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/withdraw", a, nil), 200)
	if w.Status != "draft" || w.ApprovalRequestID != nil || w.CanWithdraw {
		t.Fatalf("withdrawn: %+v", w)
	}
	if n := e.Count(`SELECT count(*) FROM approval_requests WHERE id = $1 AND status = 'cancelled'`, first); n != 1 {
		t.Fatalf("the request is cancelled: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'timesheet.week_withdrawn'`); n != 1 {
		t.Fatalf("audited: %d", n)
	}
	e.WantNotified("timesheet.withdrawn", "manager@tenant-a.example")
	inbox := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", m, nil), 200)
	for _, r := range inbox.Data {
		if r.ID == first {
			t.Fatalf("a withdrawn week leaves the approver's inbox: %+v", inbox.Data)
		}
	}

	// The project manager sees every entry of POS, nothing of Claims, and no other project's.
	pe := apitest.JSON[projectEntries](t, e.Do(http.MethodGet, "/api/v1/projects/"+pos+"/timesheet-entries?from=2026-11-01&to=2026-12-31", pm, nil), 200)
	if len(pe.Data) != 1 || pe.Data[0].ID != x.ID || pe.Data[0].Employee.EmployeeCode != "ATS-000001" || pe.TotalHours != 3.5 || pe.Data[0].WeekStatus != "draft" || !pe.Data[0].CanQuery {
		t.Fatalf("POS hours: %+v", pe)
	}
	if c := apitest.JSON[projectEntries](t, e.Do(http.MethodGet, "/api/v1/projects/"+claims+"/timesheet-entries?from=2026-11-01&to=2026-12-31", pm, nil), 200); len(c.Data) != 0 {
		t.Fatalf("another project's hours: %+v", c)
	}
	if c := apitest.JSON[projectEntries](t, e.Do(http.MethodGet, "/api/v1/projects/"+claims+"/timesheet-entries?from=2026-11-01&to=2026-12-31", h, nil), 200); len(c.Data) != 1 || c.Data[0].CanQuery {
		t.Fatalf("HR sees every project: %+v", c)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/projects/"+pos+"/timesheet-entries?from=2026-01-01&to=2026-12-31", pm, nil), 422, "more than 93 days")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/projects/00000000-0000-7000-8000-000000000999/timesheet-entries?from=2026-11-01&to=2026-12-31", pm, nil), 404, "no such project")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/projects/"+pos+"/timesheet-entries?from=2026-12-31&to=2026-12-01", pm, nil), 422, "backwards")

	// A query on a draft week leaves it in draft with the note.
	q := apitest.JSON[tsQuery](t, e.Do(http.MethodPost, "/api/v1/timesheets/entries/"+x.ID+"/query", pm, map[string]any{"note": "Which ticket is Monday?"}), 200)
	if q.SentBack || q.Project.Code != "POS" || q.AskedBy != "Project manager" || q.EntryID != x.ID {
		t.Fatalf("query on a draft: %+v", q)
	}
	// On a submitted week it sends the week back, and the approver can no longer decide it.
	w = apitest.JSON[withdrawWeek](t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/submit", a, nil), 200)
	second := *w.ApprovalRequestID
	q = apitest.JSON[tsQuery](t, e.Do(http.MethodPost, "/api/v1/timesheets/entries/"+x.ID+"/query", pm, map[string]any{"note": "Split the review from the fix, please."}), 200)
	if !q.SentBack {
		t.Fatalf("sent back: %+v", q)
	}
	w = apitest.JSON[withdrawWeek](t, e.Do(http.MethodGet, "/api/v1/me/timesheets/"+week, a, nil), 200)
	if w.Status != "draft" || len(w.Queries) != 2 || w.Queries[1].Note != "Split the review from the fix, please." || !w.Queries[1].SentBack || w.Queries[0].SentBack {
		t.Fatalf("Asha sees both questions: %+v", w)
	}
	if n := e.Count(`SELECT count(*) FROM approval_requests WHERE id = $1 AND status = 'cancelled'`, second); n != 1 {
		t.Fatalf("the request is cancelled: %d", n)
	}
	e.WantNotified("timesheet.queried", "asha@tenant-a.example,asha@tenant-a.example")

	// Refusals: the note, someone else's project, the manager's own entry, an approved week.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/timesheets/entries/"+x.ID+"/query", pm, map[string]any{"note": "ok"}), 422, "short note")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/timesheets/entries/"+x.ID+"/query", m, map[string]any{"note": "Not my project"}), 404, "not the project's manager")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/timesheets/entries/"+x.ID+"/query", a, map[string]any{"note": "My own entry"}), 404, "the employee is not the manager")
	e.Exec(`INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable)
		VALUES ($1, $2, '00000000-0000-7000-8000-000000000e02', '2026-11-01', 50, true)`, apitest.TenantA, pos)
	own := apitest.JSON[entry](t, add(e, pm, week, body("2026-12-02", pos, 1, 1)), 201)
	problem(t, e.Do(http.MethodPost, "/api/v1/timesheets/entries/"+own.ID+"/query", pm, map[string]any{"note": "My own entry"}), 409, "own_entry")
	for _, x := range apitest.JSON[projectEntries](t, e.Do(http.MethodGet, "/api/v1/projects/"+pos+"/timesheet-entries?from=2026-11-01&to=2026-12-31", pm, nil), 200).Data {
		if x.CanQuery != (x.ID != own.ID) {
			t.Fatalf("not the manager's own entry: %+v", x)
		}
	}

	w = apitest.JSON[withdrawWeek](t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/submit", a, nil), 200)
	ap := apitest.JSON[approval](t, e.Do(http.MethodGet, "/api/v1/approvals/requests/"+*w.ApprovalRequestID, m, nil), 200)
	apitest.JSON[approval](t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+ap.ID+"/steps/"+ap.Steps[0].ID+"/decision", m, map[string]any{"decision": "approve"}), 200)
	problem(t, e.Do(http.MethodPost, "/api/v1/timesheets/entries/"+x.ID+"/query", pm, map[string]any{"note": "Too late now"}), 409, "approved")
	problem(t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/withdraw", a, nil), 409, "not_submitted")
	if n := e.Count(`SELECT count(*) FROM timesheet_queries`); n != 2 {
		t.Fatalf("two questions kept: %d", n)
	}
}
