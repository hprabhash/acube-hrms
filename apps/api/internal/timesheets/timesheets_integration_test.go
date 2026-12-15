//go:build integration

package timesheets_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const (
	asha        = "00000000-0000-7000-8000-0000000000a5"
	headOffice  = "00000000-0000-7000-8000-0000000000a2"
	department  = "00000000-0000-7000-8000-0000000000a3"
	designation = "00000000-0000-7000-8000-0000000000a4"
	client      = "00000000-0000-7000-8000-000000000e20"
	pos         = "00000000-0000-7000-8000-000000000e21"
	claims      = "00000000-0000-7000-8000-000000000e22"
	closed      = "00000000-0000-7000-8000-000000000e23"
	week        = "2026-11-30"
)

func problem(t *testing.T, w *httptest.ResponseRecorder, want int, code string) {
	t.Helper()
	if body := apitest.Status(t, w, want, code); !strings.Contains(body, `"`+code+`"`) {
		t.Fatalf("want problem %s: %s", code, body)
	}
}

type named struct{ ID, Code, Name string }
type entry struct {
	ID, WorkDate, Title         string
	Project, Client             named
	JiraRef                     *string
	EstimatedHours, ActualHours float64
}
type tsWeek struct {
	ID                *string
	WeekStart, Status string
	ApprovalRequestID *string
	DecisionComment   *string
	Approver          *string
	DailyLimitHours   float64
	Entries           []entry
	Employee          struct{ ID, DisplayName string }
}
type summary struct {
	ID, WeekStart, Status string
	ActualHours           float64
	EntryCount            int
}
type approval struct {
	ID, Status, RequestType, SubjectID string
	Steps                              []struct{ ID, Status string }
}

// setup: Asha is on POS all week and on Claims until Wednesday 2 December; a closed project
// still has her assignment. HR views timesheets for all branches; a manager with
// approvals.decide manages Asha.
func setup(t *testing.T) (*apitest.Env, apitest.Session, apitest.Session, apitest.Session) {
	e := apitest.New(t)
	hr := e.User(apitest.TenantA, "hr@tenant-a.example", "HR person")
	e.Grant(hr, "timesheets.view")
	mgr := e.User(apitest.TenantA, "manager@tenant-a.example", "Manager person")
	e.Grant(mgr, "approvals.decide")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ('00000000-0000-7000-8000-000000000e01', $1, $2, 'ATS-000090', 'Manager', 'Person', '2026-01-01')`, apitest.TenantA, mgr)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		VALUES ($1, $2, '2026-01-01', $3, $4, $5, '00000000-0000-7000-8000-000000000e01')`, apitest.TenantA, asha, headOffice, department, designation)
	e.Exec(`INSERT INTO clients (id, tenant_id, code, name) VALUES ($1, $2, 'KAV', 'Kaveri Retail')`, client, apitest.TenantA)
	e.Exec(`INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable, status) VALUES
		($1, $4, $5, 'POS', 'POS Modernisation', '2026-01-01', true, 'active'),
		($2, $4, $5, 'CLM', 'Claims Portal', '2026-01-01', true, 'active'),
		($3, $4, $5, 'OLD', 'Old project', '2026-01-01', true, 'closed')`, pos, claims, closed, apitest.TenantA, client)
	e.Exec(`INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable) VALUES
		($1, $2, $5, '2026-11-01', NULL, 50, true), ($1, $3, $5, '2026-11-01', '2026-12-02', 50, true), ($1, $4, $5, '2026-11-01', NULL, 10, true)`,
		apitest.TenantA, pos, claims, closed, asha)
	return e, e.SignIn("hr@tenant-a.example"), e.SignIn("manager@tenant-a.example"), e.SignIn("Asha@tenant-a.example")
}

func add(e *apitest.Env, s apitest.Session, ws string, body map[string]any) *httptest.ResponseRecorder {
	return e.Do(http.MethodPost, "/api/v1/me/timesheets/"+ws+"/entries", s, body)
}

func body(date, project string, est, act float64) map[string]any {
	return map[string]any{"workDate": date, "projectId": project, "jiraRef": "KRT-1051", "title": "Fix GST rounding", "estimatedHours": est, "actualHours": act}
}

// TIME-001, TIME-002, TIME-006 (provisional): entries on assigned projects, inside the week,
// in quarter hours, at most 12 actual hours a day.
func TestEntries(t *testing.T) {
	e, h, m, a := setup(t)
	w := apitest.JSON[tsWeek](t, e.Do(http.MethodGet, "/api/v1/me/timesheets/"+week, a, nil), 200)
	if w.ID != nil || w.Status != "draft" || len(w.Entries) != 0 || w.DailyLimitHours != 12 || w.Approver == nil || *w.Approver != "Manager person" {
		t.Fatalf("empty week: %+v", w)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/timesheets/2026-12-01", a, nil), 422, "not a Monday")
	ps := apitest.JSON[struct {
		Data []struct {
			Project  named
			From, To string
		}
	}](t, e.Do(http.MethodGet, "/api/v1/me/timesheets/"+week+"/projects", a, nil), 200)
	if len(ps.Data) != 2 || ps.Data[0].Project.Code != "CLM" || ps.Data[0].To != "2026-12-02" || ps.Data[1].To != "2026-12-06" {
		t.Fatalf("projects (no closed one; Claims until Wednesday): %+v", ps.Data)
	}

	x := apitest.JSON[entry](t, add(e, a, week, body("2026-12-01", pos, 3, 3.5)), 201)
	if x.Project.Name != "POS Modernisation" || x.Client.Name != "Kaveri Retail" || x.ActualHours != 3.5 || x.JiraRef == nil || *x.JiraRef != "KRT-1051" {
		t.Fatalf("entry: %+v", x)
	}
	lower := body("2026-12-01", pos, 1, 1)
	lower["jiraRef"] = "krt-7"
	if y := apitest.JSON[entry](t, add(e, a, week, lower), 201); *y.JiraRef != "KRT-7" {
		t.Fatalf("upper-cased: %+v", y)
	}
	problem(t, add(e, a, week, body("2026-12-03", claims, 1, 1)), 422, "not_assigned")
	problem(t, add(e, a, week, body("2026-12-01", closed, 1, 1)), 422, "not_assigned")
	problem(t, add(e, a, week, body("2026-12-01", pos, 1, 7.75)), 422, "over_daily_limit")
	apitest.JSON[entry](t, add(e, a, week, body("2026-12-01", pos, 1, 7.5)), 201) // exactly 12
	apitest.Status(t, add(e, a, week, body("2026-12-07", pos, 1, 1)), 422, "outside the week")
	apitest.Status(t, add(e, a, week, body("2026-12-02", pos, 1, 1.1)), 422, "quarter hours")
	bad := body("2026-12-02", pos, 1, 1)
	bad["jiraRef"] = "KRT 1051"
	apitest.Status(t, add(e, a, week, bad), 422, "Jira format")
	bad["jiraRef"], bad["title"] = nil, "  "
	apitest.Status(t, add(e, a, week, bad), 422, "title")
	problem(t, add(e, h, week, body("2026-12-01", pos, 1, 1)), 409, "no_employee_record")

	// Replace keeps the day's limit, leaving the entry itself out of the total.
	put := func(s apitest.Session, id string, b map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPut, "/api/v1/me/timesheet-entries/"+id, s, b)
	}
	if y := apitest.JSON[entry](t, put(a, x.ID, body("2026-12-01", pos, 3, 3.5)), 200); y.ActualHours != 3.5 {
		t.Fatalf("same hours again: %+v", y)
	}
	problem(t, put(a, x.ID, body("2026-12-01", pos, 3, 3.75)), 422, "over_daily_limit")
	if y := apitest.JSON[entry](t, put(a, x.ID, body("2026-12-02", claims, 2, 2)), 200); y.WorkDate != "2026-12-02" || y.Project.Code != "CLM" {
		t.Fatalf("moved: %+v", y)
	}
	apitest.Status(t, put(m, x.ID, body("2026-12-02", claims, 2, 2)), 404, "someone else's entry")
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/timesheet-entries/"+x.ID, a, nil), 204, "deleted")
	apitest.Status(t, e.Do(http.MethodDelete, "/api/v1/me/timesheet-entries/"+x.ID, a, nil), 404, "gone")

	w = apitest.JSON[tsWeek](t, e.Do(http.MethodGet, "/api/v1/me/timesheets/"+week, a, nil), 200)
	if w.ID == nil || len(w.Entries) != 2 {
		t.Fatalf("saved week: %+v", w)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action LIKE 'timesheet.entry_%'`) != 6 {
		t.Fatal("audited")
	}
}

// TIME-004, TIME-005: submit, reject with a reason, fix and resubmit, approve; an approved
// week never changes. Others' weeks are seen by the manager and HR only.
func TestSubmitAndDecide(t *testing.T) {
	e, h, m, a := setup(t)
	problem(t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/submit", a, nil), 409, "empty_week")
	x := apitest.JSON[entry](t, add(e, a, week, body("2026-11-30", pos, 8, 8)), 201)
	w := apitest.JSON[tsWeek](t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/submit", a, nil), 200)
	if w.Status != "submitted" || w.ApprovalRequestID == nil {
		t.Fatalf("submitted: %+v", w)
	}
	problem(t, add(e, a, week, body("2026-12-01", pos, 1, 1)), 409, "week_locked")
	// Review CL-S12-1 #1: a locked week says so before any check of the entry itself.
	problem(t, add(e, a, week, body("2026-11-30", pos, 8, 8)), 409, "week_locked")
	problem(t, e.Do(http.MethodDelete, "/api/v1/me/timesheet-entries/"+x.ID, a, nil), 409, "week_locked")
	problem(t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/submit", a, nil), 409, "week_locked")

	inbox := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", m, nil), 200)
	if len(inbox.Data) != 1 || inbox.Data[0].RequestType != "timesheet.week" || inbox.Data[0].SubjectID != *w.ID {
		t.Fatalf("inbox: %+v", inbox.Data)
	}
	if got := apitest.JSON[tsWeek](t, e.Do(http.MethodGet, "/api/v1/timesheets/"+*w.ID, m, nil), 200); len(got.Entries) != 1 || got.Employee.ID != asha {
		t.Fatalf("manager reads the week: %+v", got)
	}
	if l := apitest.JSON[struct{ Data []summary }](t, e.Do(http.MethodGet, "/api/v1/timesheets?status=submitted", h, nil), 200); len(l.Data) != 1 || l.Data[0].ActualHours != 8 || l.Data[0].EntryCount != 1 {
		t.Fatalf("HR list: %+v", l.Data)
	}
	if l := apitest.JSON[struct{ Data []summary }](t, e.Do(http.MethodGet, "/api/v1/timesheets?team=true", m, nil), 200); len(l.Data) != 1 {
		t.Fatalf("team list: %+v", l.Data)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/timesheets", a, nil), 403, "employee lists all")
	e.User(apitest.TenantA, "other@tenant-a.example", "Other person")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/timesheets/"+*w.ID, e.SignIn("other@tenant-a.example"), nil), 404, "someone else's week")

	decide := func(s apitest.Session, apr string, b map[string]any) *httptest.ResponseRecorder {
		ap := apitest.JSON[approval](t, e.Do(http.MethodGet, "/api/v1/approvals/requests/"+apr, m, nil), 200)
		return e.Do(http.MethodPost, "/api/v1/approvals/requests/"+ap.ID+"/steps/"+ap.Steps[0].ID+"/decision", s, b)
	}
	apitest.Status(t, decide(a, *w.ApprovalRequestID, map[string]any{"decision": "approve"}), 403, "own week")
	apitest.JSON[approval](t, decide(m, *w.ApprovalRequestID, map[string]any{"decision": "reject", "comment": "Split Monday by project"}), 200)
	w = apitest.JSON[tsWeek](t, e.Do(http.MethodGet, "/api/v1/me/timesheets/"+week, a, nil), 200)
	if w.Status != "rejected" || w.DecisionComment == nil || *w.DecisionComment != "Split Monday by project" {
		t.Fatalf("rejected: %+v", w)
	}

	// Fixed and resubmitted: the reason clears, and a new approval request goes out.
	apitest.JSON[entry](t, e.Do(http.MethodPut, "/api/v1/me/timesheet-entries/"+x.ID, a, body("2026-11-30", pos, 8, 6)), 200)
	first := *w.ApprovalRequestID
	w = apitest.JSON[tsWeek](t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+week+"/submit", a, nil), 200)
	if w.Status != "submitted" || w.DecisionComment != nil || *w.ApprovalRequestID == first {
		t.Fatalf("resubmitted: %+v", w)
	}
	apitest.JSON[approval](t, decide(m, *w.ApprovalRequestID, map[string]any{"decision": "approve"}), 200)
	w = apitest.JSON[tsWeek](t, e.Do(http.MethodGet, "/api/v1/me/timesheets/"+week, a, nil), 200)
	if w.Status != "approved" {
		t.Fatalf("approved: %+v", w)
	}
	problem(t, e.Do(http.MethodPut, "/api/v1/me/timesheet-entries/"+x.ID, a, body("2026-11-30", pos, 8, 7)), 409, "week_locked")
	// IMP-135: the approver hears of each submission; Asha of each decision, by week.
	e.WantNotified("timesheet.submitted", "manager@tenant-a.example,manager@tenant-a.example")
	e.WantNotified("timesheet.rejected", "asha@tenant-a.example")
	e.WantNotified("timesheet.approved", "asha@tenant-a.example")
	if e.Count(`SELECT count(*) FROM notifications WHERE title = 'Your timesheet for the week of 30 Nov 2026 was approved'`) != 1 {
		t.Fatal("the week in the title")
	}
	if l := apitest.JSON[struct{ Data []summary }](t, e.Do(http.MethodGet, "/api/v1/me/timesheets", a, nil), 200); len(l.Data) != 1 || l.Data[0].Status != "approved" || l.Data[0].ActualHours != 6 {
		t.Fatalf("recent weeks: %+v", l.Data)
	}

	// With nobody to approve, no week can be submitted.
	apitest.JSON[entry](t, add(e, a, "2026-12-07", body("2026-12-07", pos, 1, 1)), 201)
	e.Exec(`DELETE FROM role_permissions WHERE permission_code = 'approvals.decide'`)
	problem(t, e.Do(http.MethodPost, "/api/v1/me/timesheets/2026-12-07/submit", a, nil), 409, "no_approver")
}

// TIME-008: copy last week's entries to the same weekdays, estimates kept and actual hours
// zero, skipping projects no longer assigned; only into an empty, editable week.
func TestCopyLastWeek(t *testing.T) {
	e, _, _, a := setup(t)
	copyTo := func(ws string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/timesheets/"+ws+"/copy-previous", a, nil)
	}
	problem(t, copyTo(week), 409, "nothing_to_copy")
	apitest.JSON[entry](t, add(e, a, "2026-11-23", body("2026-11-24", pos, 3, 4)), 201)
	apitest.JSON[entry](t, add(e, a, "2026-11-23", body("2026-11-26", claims, 2, 2)), 201)
	apitest.JSON[entry](t, add(e, a, "2026-11-23", body("2026-11-25", claims, 1, 1)), 201)
	w := apitest.JSON[tsWeek](t, copyTo(week), 200)
	// Claims ends on Wednesday 2 December, so Thursday's Claims entry is skipped.
	if len(w.Entries) != 2 || w.Entries[0].WorkDate != "2026-12-01" || w.Entries[0].EstimatedHours != 3 || w.Entries[0].ActualHours != 0 ||
		w.Entries[1].WorkDate != "2026-12-02" || w.Entries[1].Project.Code != "CLM" {
		t.Fatalf("copied: %+v", w.Entries)
	}
	problem(t, copyTo(week), 409, "week_not_empty")
}
