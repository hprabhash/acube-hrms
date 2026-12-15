//go:build integration

package attendance_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const (
	asha        = "00000000-0000-7000-8000-0000000000a5"
	headOffice  = "00000000-0000-7000-8000-0000000000a2"
	department  = "00000000-0000-7000-8000-0000000000a3"
	designation = "00000000-0000-7000-8000-0000000000a4"
)

var ist = time.FixedZone("IST", 5*3600+1800)

// problem fails the test unless the response has the status and the problem code.
func problem(t *testing.T, w *httptest.ResponseRecorder, want int, code string) {
	t.Helper()
	if body := apitest.Status(t, w, want, code); !strings.Contains(body, `"`+code+`"`) {
		t.Fatalf("want problem %s: %s", code, body)
	}
}

type punch struct{ ID, PunchedAt, Direction, Source string }
type today struct {
	Date      string
	CheckedIn bool
	Punches   []punch
}
type day struct {
	Date, Kind                 string
	Punches                    []punch
	FirstIn, LastOut           *string
	WorkedMinutes              int
	Leave, Holiday, Correction *string
}
type month struct {
	Month string
	Data  []day
}
type correction struct {
	ID, WorkDate, CheckIn, CheckOut, Reason, Status string
	ApprovalRequestID                               *string
	DecisionComment                                 *string
	Employee                                        struct{ ID, DisplayName string }
}
type approval struct {
	ID, Status, RequestType, SubjectID string
	Steps                              []struct{ ID, Status string }
}

// setup: the company is in India; HR views attendance for all branches; a manager with
// approvals.decide manages Asha.
func setup(t *testing.T) (*apitest.Env, apitest.Session, apitest.Session, apitest.Session) {
	e := apitest.New(t)
	e.Exec(`UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = $1`, apitest.TenantA)
	hr := e.User(apitest.TenantA, "hr@tenant-a.example", "HR person")
	e.Grant(hr, "attendance.view")
	mgr := e.User(apitest.TenantA, "manager@tenant-a.example", "Manager person")
	e.Grant(mgr, "approvals.decide")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ('00000000-0000-7000-8000-000000000e01', $1, $2, 'ATS-000090', 'Manager', 'Person', '2026-01-01')`, apitest.TenantA, mgr)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		VALUES ($1, $2, '2026-01-01', $3, $4, $5, '00000000-0000-7000-8000-000000000e01')`, apitest.TenantA, asha, headOffice, department, designation)
	return e, e.SignIn("hr@tenant-a.example"), e.SignIn("manager@tenant-a.example"), e.SignIn("Asha@tenant-a.example")
}

// ATT-001: check in and out on the web, alternating, now.
func TestPunch(t *testing.T) {
	e, h, _, a := setup(t)
	d := apitest.JSON[today](t, e.Do(http.MethodGet, "/api/v1/me/attendance/today", a, nil), 200)
	if d.CheckedIn || len(d.Punches) != 0 || d.Date != time.Now().In(ist).Format(time.DateOnly) {
		t.Fatalf("today: %+v", d)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/me/attendance/punches", a, map[string]any{"direction": "out"}), 409, "not_checked_in")
	in := apitest.JSON[punch](t, e.Do(http.MethodPost, "/api/v1/me/attendance/punches", a, map[string]any{"direction": "in"}), 201)
	if in.Direction != "in" || in.Source != "web" {
		t.Fatalf("punch: %+v", in)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/me/attendance/punches", a, map[string]any{"direction": "in"}), 409, "already_checked_in")
	d = apitest.JSON[today](t, e.Do(http.MethodGet, "/api/v1/me/attendance/today", a, nil), 200)
	if !d.CheckedIn || len(d.Punches) != 1 {
		t.Fatalf("checked in: %+v", d)
	}
	apitest.JSON[punch](t, e.Do(http.MethodPost, "/api/v1/me/attendance/punches", a, map[string]any{"direction": "out"}), 201)
	if d = apitest.JSON[today](t, e.Do(http.MethodGet, "/api/v1/me/attendance/today", a, nil), 200); d.CheckedIn || len(d.Punches) != 2 {
		t.Fatalf("checked out: %+v", d)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/attendance/punches", a, map[string]any{"direction": "sideways"}), 422, "direction")
	problem(t, e.Do(http.MethodPost, "/api/v1/me/attendance/punches", h, map[string]any{"direction": "in"}), 409, "no_employee_record")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance.punched'`) != 2 {
		t.Fatal("audited")
	}
}

// ATT-003: a month of days with punches, hours and only facts: weekly offs, holidays, leave.
func TestMonth(t *testing.T) {
	e, h, m, a := setup(t)
	// November 2026: Monday 2 worked 09:00 to 13:00 and 14:00 to 18:30 IST; Tuesday 3 a
	// holiday; Wednesday 4 approved casual leave; Thursday 5 no record; Friday 6 an approved
	// correction 09:00 to 17:30; Saturday 7 a weekly off.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-02 03:30Z'), ($1, $2, 'out', '2026-11-02 07:30Z'), ($1, $2, 'in', '2026-11-02 08:30Z'), ($1, $2, 'out', '2026-11-02 13:00Z')`, apitest.TenantA, asha)
	e.Exec(`WITH c AS (INSERT INTO holiday_calendars (tenant_id, year, status, published_at) VALUES ($1, 2026, 'published', now()) RETURNING id)
		INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) SELECT $1, id, '2026-11-03', 'Test holiday' FROM c`, apitest.TenantA)
	e.Exec(`WITH t AS (INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ($1, 'CL', 'Casual leave', true, 12) RETURNING id)
		INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) SELECT $1, $2, id, '2026-11-04', '2026-11-04', 1, 'approved' FROM t`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason, status) VALUES ($1, $2, '2026-11-06', '09:00', '17:30', 'Forgot', 'approved')`, apitest.TenantA, asha)

	mo := apitest.JSON[month](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2026-11", a, nil), 200)
	if mo.Month != "2026-11" || len(mo.Data) != 30 {
		t.Fatalf("month: %s %d", mo.Month, len(mo.Data))
	}
	byDate := map[string]day{}
	for _, d := range mo.Data {
		byDate[d.Date] = d
	}
	if d := byDate["2026-11-02"]; d.Kind != "worked" || d.WorkedMinutes != 510 || len(d.Punches) != 4 || d.FirstIn == nil || *d.FirstIn != "2026-11-02T03:30:00Z" || d.LastOut == nil || *d.LastOut != "2026-11-02T13:00:00Z" {
		t.Fatalf("worked: %+v", d)
	}
	if d := byDate["2026-11-03"]; d.Kind != "holiday" || d.Holiday == nil || *d.Holiday != "Test holiday" {
		t.Fatalf("holiday: %+v", d)
	}
	if d := byDate["2026-11-04"]; d.Kind != "leave" || d.Leave == nil || *d.Leave != "Casual leave" {
		t.Fatalf("leave: %+v", d)
	}
	if d := byDate["2026-11-05"]; d.Kind != "no_record" || d.WorkedMinutes != 0 {
		t.Fatalf("no record: %+v", d)
	}
	if d := byDate["2026-11-06"]; d.Kind != "worked" || d.WorkedMinutes != 510 || d.Correction == nil || *d.Correction != "approved" || d.FirstIn == nil || *d.FirstIn != "2026-11-06T03:30:00Z" {
		t.Fatalf("corrected: %+v", d)
	}
	if d := byDate["2026-11-07"]; d.Kind != "weekly_off" {
		t.Fatalf("weekly off: %+v", d)
	}
	future := time.Now().In(ist).AddDate(0, 2, 0).Format("2006-01")
	for _, d := range apitest.JSON[month](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month="+future, a, nil), 200).Data {
		if d.Kind != "upcoming" && d.Kind != "weekly_off" && d.Kind != "holiday" {
			t.Fatalf("future: %+v", d)
		}
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2026-13", a, nil), 422, "bad month")

	// Who reads Asha's month: her manager and HR; not someone else.
	path := "/api/v1/employees/" + asha + "/attendance/days?month=2026-11"
	if len(apitest.JSON[month](t, e.Do(http.MethodGet, path, m, nil), 200).Data) != 30 {
		t.Fatal("manager")
	}
	// HR holds attendance.view only, not leave.view: the leave day still shows (review CL-S9-1 #1).
	for _, d := range apitest.JSON[month](t, e.Do(http.MethodGet, path, h, nil), 200).Data {
		if d.Date == "2026-11-04" && (d.Kind != "leave" || d.Leave == nil) {
			t.Fatalf("leave for an attendance-only reader: %+v", d)
		}
	}
	e.User(apitest.TenantA, "other@tenant-a.example", "Other")
	apitest.Status(t, e.Do(http.MethodGet, path, e.SignIn("other@tenant-a.example"), nil), 403, "other")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/00000000-0000-7000-8000-000000000e01/attendance/days", a, nil), 403, "Asha reads her manager")
}

// ATT-005: corrections go to the approver, who alone decides them; approved, they set the day.
func TestCorrections(t *testing.T) {
	e, h, m, a := setup(t)
	now := time.Now().In(ist)
	day1 := now.AddDate(0, 0, -1).Format(time.DateOnly)
	day2 := now.AddDate(0, 0, -2).Format(time.DateOnly)
	ask := func(s apitest.Session, date, in, out string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/me/attendance/corrections", s, map[string]any{"workDate": date, "checkIn": in, "checkOut": out, "reason": "Forgot to check out"})
	}
	apitest.Status(t, ask(a, now.AddDate(0, 0, 1).Format(time.DateOnly), "09:00", "18:00"), 422, "future")
	apitest.Status(t, ask(a, now.AddDate(0, 0, -61).Format(time.DateOnly), "09:00", "18:00"), 422, "too old")
	apitest.Status(t, ask(a, day1, "09:07", "18:00"), 422, "15-minute steps")
	e.Exec(`UPDATE employees SET joining_date = $2 WHERE id = $1`, asha, day2)
	apitest.Status(t, ask(a, now.AddDate(0, 0, -3).Format(time.DateOnly), "09:00", "18:00"), 422, "before joining (review CL-S9-1 #5)")
	apitest.Status(t, ask(a, day1, "18:00", "09:00"), 422, "backwards")
	c := apitest.JSON[correction](t, ask(a, day1, "09:00", "18:00"), 201)
	if c.Status != "pending" || c.ApprovalRequestID == nil || c.CheckIn != "09:00" || c.Employee.ID != asha {
		t.Fatalf("correction: %+v", c)
	}
	problem(t, ask(a, day1, "10:00", "18:00"), 409, "correction_pending")

	// The manager sees it in the inbox and the team list, and approves it; Asha cannot.
	inbox := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", m, nil), 200)
	if len(inbox.Data) != 1 || inbox.Data[0].RequestType != "attendance.correction" || inbox.Data[0].SubjectID != c.ID {
		t.Fatalf("inbox: %+v", inbox.Data)
	}
	if l := apitest.JSON[struct{ Data []correction }](t, e.Do(http.MethodGet, "/api/v1/attendance/corrections?team=true", m, nil), 200); len(l.Data) != 1 {
		t.Fatalf("team: %+v", l.Data)
	}
	if l := apitest.JSON[struct{ Data []correction }](t, e.Do(http.MethodGet, "/api/v1/attendance/corrections?status=pending", h, nil), 200); len(l.Data) != 1 {
		t.Fatalf("HR: %+v", l.Data)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/attendance/corrections", a, nil), 403, "employee lists all")
	apitest.JSON[correction](t, e.Do(http.MethodGet, "/api/v1/attendance/corrections/"+c.ID, m, nil), 200)
	ap := apitest.JSON[approval](t, e.Do(http.MethodGet, "/api/v1/approvals/requests/"+*c.ApprovalRequestID, m, nil), 200)
	decide := "/api/v1/approvals/requests/" + ap.ID + "/steps/" + ap.Steps[0].ID + "/decision"
	apitest.Status(t, e.Do(http.MethodPost, decide, a, map[string]any{"decision": "approve"}), 403, "own")
	apitest.JSON[approval](t, e.Do(http.MethodPost, decide, m, map[string]any{"decision": "approve"}), 200)
	got := apitest.JSON[correction](t, e.Do(http.MethodGet, "/api/v1/attendance/corrections/"+c.ID, a, nil), 200)
	if got.Status != "approved" {
		t.Fatalf("approved: %+v", got)
	}
	mo := apitest.JSON[month](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month="+day1[:7], a, nil), 200)
	for _, d := range mo.Data {
		if d.Date == day1 && (d.Kind != "worked" || d.WorkedMinutes != 540 || d.Correction == nil || *d.Correction != "approved") {
			t.Fatalf("day after approval: %+v", d)
		}
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/me/attendance/corrections/"+c.ID+"/cancel", a, nil), 409, "not_cancellable")

	// Another, cancelled by Asha: the approval request goes with it.
	c2 := apitest.JSON[correction](t, ask(a, day2, "10:00", "19:00"), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/attendance/corrections/"+c2.ID+"/cancel", m, nil), 404, "someone else's")
	if x := apitest.JSON[correction](t, e.Do(http.MethodPost, "/api/v1/me/attendance/corrections/"+c2.ID+"/cancel", a, nil), 200); x.Status != "cancelled" {
		t.Fatalf("cancelled: %+v", x)
	}
	if len(apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", m, nil), 200).Data) != 0 {
		t.Fatal("withdrawn from the inbox")
	}
	if l := apitest.JSON[struct{ Data []correction }](t, e.Do(http.MethodGet, "/api/v1/me/attendance/corrections", a, nil), 200); len(l.Data) != 2 || l.Data[0].WorkDate != day1 {
		t.Fatalf("mine, newest day first: %+v", l.Data)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('attendance.correction_requested', 'attendance.correction_cancelled')`) != 3 {
		t.Fatal("audited")
	}
	// IMP-135: the approver hears of each correction asked for; Asha of the decision.
	e.WantNotified("attendance.correction_requested", "manager@tenant-a.example,manager@tenant-a.example")
	e.WantNotified("attendance.correction_approved", "asha@tenant-a.example")
	e.WantNotified("attendance.correction_rejected", "")
}

// Rejected corrections carry the reason, and leave the day as it was.
func TestRejectCorrection(t *testing.T) {
	e, _, m, a := setup(t)
	day1 := time.Now().In(ist).AddDate(0, 0, -1).Format(time.DateOnly)
	c := apitest.JSON[correction](t, e.Do(http.MethodPost, "/api/v1/me/attendance/corrections", a,
		map[string]any{"workDate": day1, "checkIn": "09:00", "checkOut": "18:00", "reason": "Forgot"}), 201)
	ap := apitest.JSON[approval](t, e.Do(http.MethodGet, "/api/v1/approvals/requests/"+*c.ApprovalRequestID, m, nil), 200)
	apitest.JSON[approval](t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+ap.ID+"/steps/"+ap.Steps[0].ID+"/decision", m,
		map[string]any{"decision": "reject", "comment": "You were on leave"}), 200)
	got := apitest.JSON[correction](t, e.Do(http.MethodGet, "/api/v1/attendance/corrections/"+c.ID, a, nil), 200)
	if got.Status != "rejected" || got.DecisionComment == nil || *got.DecisionComment != "You were on leave" {
		t.Fatalf("rejected: %+v", got)
	}
	e.WantNotified("attendance.correction_rejected", "asha@tenant-a.example")
	if e.Count(`SELECT count(*) FROM notifications WHERE title ILIKE '%on leave%'`) != 0 {
		t.Fatal("the decision's reason stays out of the title")
	}
	// With nobody to approve, no correction can be filed.
	e.Exec(`DELETE FROM role_permissions WHERE permission_code = 'approvals.decide'`)
	problem(t, e.Do(http.MethodPost, "/api/v1/me/attendance/corrections", a,
		map[string]any{"workDate": time.Now().In(ist).AddDate(0, 0, -3).Format(time.DateOnly), "checkIn": "09:00", "checkOut": "18:00", "reason": "Forgot"}), 409, "no_approver")
}
