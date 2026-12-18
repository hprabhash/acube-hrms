//go:build integration

package attendance_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-156 (owner decision 2026-12-16 items 2 and 3; BR-ATT-001 provisional defaults): a working day
// of the shift with under 4 h 30 m worked is flagged as a half day for HR, and one with no punches
// and no leave "Absent?"; holidays, weekly offs, leave and work from home never are, and a day with
// a pending correction waits for it. Nothing is automatic: HR confirms or dismisses each flag with a
// reason. Synthetic data only.

type dayFlag struct {
	ID           *string
	Kind, Status string
}
type flaggedDay struct {
	Date string
	Kind string
	Flag *dayFlag
}
type flaggedMonth struct{ Data []flaggedDay }
type attendanceFlag struct {
	ID, WorkDate, Kind, Status string
	WorkedMinutes              int
	DecidedBy, DecidedAt       *string
	Reason                     *string
	Frozen                     bool
	Employee                   struct{ ID, DisplayName string }
}
type flagPage struct {
	Data          []attendanceFlag
	ClosedThrough *string
	Page          struct{ NextCursor *string }
}

// flagWeek: Asha works the General shift (09:00-18:00, Monday to Friday) at the head office.
// November 2026 (IST): Mon 2 worked exactly 4 h 30 m; Tue 3 a minute less; Wed 4 no punches; Thu 5
// approved leave; Fri 6 approved work from home; Sat 7 and Sun 8 weekly offs; Mon 9 a holiday;
// Tue 10 no punches with a correction waiting.
func flagWeek(t *testing.T) (*apitest.Env, apitest.Session, apitest.Session, apitest.Session) {
	e, h, ltd, a := shiftSetup(t)
	g := general(t, e, h)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": g.ID}), 200, "General for the head office")
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-02 03:30Z'), ($1, $2, 'out', '2026-11-02 08:00Z'),
		($1, $2, 'in', '2026-11-03 03:30Z'), ($1, $2, 'out', '2026-11-03 07:59Z')`, apitest.TenantA, asha)
	e.Exec(`WITH t AS (INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ($1, 'CL', 'Casual leave', true, 12) RETURNING id)
		INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) SELECT $1, $2, id, '2026-11-05', '2026-11-05', 1, 'approved' FROM t`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason, status) VALUES ($1, $2, '2026-11-06', '2026-11-06', 1, 'Plumber visit', 'approved')`, apitest.TenantA, asha)
	e.Exec(`WITH c AS (INSERT INTO holiday_calendars (tenant_id, year, status, published_at) VALUES ($1, 2026, 'published', now()) RETURNING id)
		INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) SELECT $1, id, '2026-11-09', 'Test holiday' FROM c`, apitest.TenantA)
	e.Exec(`INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason, status) VALUES ($1, $2, '2026-11-10', '09:00', '18:00', 'Forgot', 'pending')`, apitest.TenantA, asha)
	return e, h, ltd, a
}

const flagsOfWeek = "/api/v1/attendance/flags?from=2026-11-02&to=2026-11-10&employeeId=" + asha

func flagsOf(t *testing.T, e *apitest.Env, s apitest.Session, path string) flagPage {
	t.Helper()
	return apitest.JSON[flagPage](t, e.Do(http.MethodGet, path, s, nil), 200)
}

func TestFlagsForHR(t *testing.T) {
	e, h, ltd, a := flagWeek(t)
	p := flagsOf(t, e, h, flagsOfWeek)
	if len(p.Data) != 2 {
		t.Fatalf("flags: %+v", p.Data)
	}
	// Newest day first: Wed 4 "Absent?", then Tue 3 a half day of 269 minutes; Mon 2 at exactly
	// 4 h 30 m is not a half day.
	if f := p.Data[0]; f.WorkDate != "2026-11-04" || f.Kind != "absent" || f.Status != "open" || f.WorkedMinutes != 0 || f.Frozen || f.Employee.ID != asha {
		t.Fatalf("Wed 4: %+v", f)
	}
	if f := p.Data[1]; f.WorkDate != "2026-11-03" || f.Kind != "half_day" || f.Status != "open" || f.WorkedMinutes != 269 {
		t.Fatalf("Tue 3: %+v", f)
	}
	// Listing again changes nothing.
	if again := flagsOf(t, e, h, flagsOfWeek); len(again.Data) != 2 || again.Data[0].ID != p.Data[0].ID {
		t.Fatalf("listed again: %+v", again.Data)
	}
	// The day facts carry the flags, for Asha and HR alike.
	for _, s := range []apitest.Session{a, h} {
		path := "/api/v1/me/attendance/days?month=2026-11"
		if s == h {
			path = "/api/v1/employees/" + asha + "/attendance/days?month=2026-11"
		}
		m := apitest.JSON[flaggedMonth](t, e.Do(http.MethodGet, path, s, nil), 200)
		for i, d := range m.Data[1:10] {
			switch d.Date {
			case "2026-11-03":
				if d.Flag == nil || d.Flag.Kind != "half_day" || d.Flag.Status != "open" || d.Flag.ID == nil || *d.Flag.ID != p.Data[1].ID {
					t.Fatalf("day %d: %+v", i, d)
				}
			case "2026-11-04":
				if d.Flag == nil || d.Flag.Kind != "absent" || d.Flag.Status != "open" {
					t.Fatalf("day %d: %+v", i, d)
				}
			default:
				// Exactly 4 h 30 m, leave, work from home, the weekend, the holiday, and a pending correction.
				if d.Flag != nil {
					t.Fatalf("%s flagged: %+v", d.Date, d.Flag)
				}
			}
		}
	}
	// HR's queue is for attendance managers covering the employee.
	apitest.Status(t, e.Do(http.MethodGet, flagsOfWeek, a, nil), 403, "an employee has no queue")
	if l := flagsOf(t, e, ltd, flagsOfWeek); len(l.Data) != 0 {
		t.Fatalf("another branch's manager sees Asha's flags: %+v", l.Data)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/attendance/flags?from=2026-11-10&to=2026-11-02", h, nil), 422, "from after to")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/attendance/flags?from=2026-09-01&to=2026-11-30", h, nil), 422, "more than 62 days")
	if l := flagsOf(t, e, h, flagsOfWeek+"&status=open&kind=half_day"); len(l.Data) != 1 || l.Data[0].WorkDate != "2026-11-03" {
		t.Fatalf("half days: %+v", l.Data)
	}

	// HR decides with a reason; never automatic, never by the employee.
	decide := func(s apitest.Session, id, decision, reason string) attendanceFlag {
		t.Helper()
		return apitest.JSON[attendanceFlag](t, e.Do(http.MethodPost, "/api/v1/attendance/flags/"+id+"/decision", s, map[string]any{"decision": decision, "reason": reason}), 200)
	}
	absent, half := p.Data[0].ID, p.Data[1].ID
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/attendance/flags/"+absent+"/decision", h, map[string]any{"decision": "confirm_lop", "reason": "No"}), 422, "a reason of 3 characters or more")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/attendance/flags/"+absent+"/decision", a, map[string]any{"decision": "dismiss", "reason": "I was there"}), 403, "not the employee")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/attendance/flags/00000000-0000-7000-8000-00000000ffff/decision", h, map[string]any{"decision": "dismiss", "reason": "Nobody"}), 404, "unknown flag")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/attendance/flags/"+absent+"/decision", ltd, map[string]any{"decision": "dismiss", "reason": "Not mine"}), 404, "another branch's manager")
	f := decide(h, absent, "confirm_lop", "No call and no leave applied")
	if f.Status != "confirmed_lop" || f.DecidedBy == nil || *f.DecidedBy != "HR person" || f.Reason == nil || *f.Reason != "No call and no leave applied" || f.DecidedAt == nil {
		t.Fatalf("confirmed: %+v", f)
	}
	if f := decide(h, half, "dismiss", "Doctor's visit, agreed"); f.Status != "dismissed" {
		t.Fatalf("dismissed: %+v", f)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance.flag_decided' AND entity_id = $1`, absent) != 1 {
		t.Fatal("the decision is not audited")
	}
	// KL-128: the employee is told of each decision, with the day and nothing of the reason.
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'attendance.flag_confirmed'
		AND title = 'Your attendance on 4 Nov 2026 was confirmed as loss of pay' AND title NOT ILIKE '%call%'`); n != 1 {
		t.Fatalf("%d confirmation notices", n)
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'attendance.flag_dismissed'`); n != 1 {
		t.Fatalf("%d dismissal notices", n)
	}
	// A decided flag stays when listed again, and HR may change its mind while the month is open.
	if l := flagsOf(t, e, h, flagsOfWeek+"&status=confirmed_lop"); len(l.Data) != 1 || l.Data[0].ID != absent {
		t.Fatalf("confirmed: %+v", l.Data)
	}
	if f := decide(h, half, "confirm_lop", "Left without telling anyone"); f.Status != "confirmed_lop" {
		t.Fatalf("changed: %+v", f)
	}
	m := apitest.JSON[flaggedMonth](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2026-11", a, nil), 200)
	if d := m.Data[3]; d.Flag == nil || d.Flag.Status != "confirmed_lop" {
		t.Fatalf("Wed 4 for Asha: %+v", d)
	}

	// Leave approved after the day was flagged: an open flag leaves the queue; a confirmed one
	// stays for HR (who may dismiss it) and can no longer be confirmed again.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES ($1, $2, 'in', '2026-11-11 03:30Z'), ($1, $2, 'out', '2026-11-11 05:30Z')`, apitest.TenantA, asha)
	l := flagsOf(t, e, h, "/api/v1/attendance/flags?from=2026-11-11&to=2026-11-11&employeeId="+asha)
	if len(l.Data) != 1 || l.Data[0].Kind != "half_day" {
		t.Fatalf("Wed 11: %+v", l.Data)
	}
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) SELECT $1, $2, id, '2026-11-11', '2026-11-11', 1, 'approved' FROM leave_types WHERE tenant_id = $1 AND code = 'CL'`, apitest.TenantA, asha)
	problem(t, e.Do(http.MethodPost, "/api/v1/attendance/flags/"+l.Data[0].ID+"/decision", h, map[string]any{"decision": "confirm_lop", "reason": "Too short a day"}), 409, "flag_outdated")
	if l := flagsOf(t, e, h, "/api/v1/attendance/flags?from=2026-11-11&to=2026-11-11&employeeId="+asha); len(l.Data) != 0 {
		t.Fatalf("an open flag that no longer applies stays: %+v", l.Data)
	}
}

// HR never decides their own flag.
func TestOwnFlag(t *testing.T) {
	e, h, _, _ := flagWeek(t)
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		SELECT '00000000-0000-7000-8000-000000000e97', $1, id, 'ATS-000097', 'HR', 'Person', '2026-01-01' FROM users WHERE email = 'hr@tenant-a.example'`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES ($1, '00000000-0000-7000-8000-000000000e97', '2026-01-01', $2, $3, $4)`,
		apitest.TenantA, headOffice, department, designation)
	l := flagsOf(t, e, h, "/api/v1/attendance/flags?from=2026-11-02&to=2026-11-02&employeeId=00000000-0000-7000-8000-000000000e97")
	if len(l.Data) != 1 || l.Data[0].Kind != "absent" {
		t.Fatalf("HR's own Monday: %+v", l.Data)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/attendance/flags/"+l.Data[0].ID+"/decision", h, map[string]any{"decision": "dismiss", "reason": "I was in a meeting"}), 403, "their own flag")
}

// The threshold and the "Absent?" switch are company settings (IMP-152): versioned, dated from
// today (a past day keeps the rule in force then), and lockable.
func TestFlagSettings(t *testing.T) {
	e, h, _, _ := flagWeek(t)
	st := e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil)
	s := apitest.JSON[struct {
		GraceMinutes, HalfDayMinutes int
		AbsentFlagEnabled            bool
		Source, Version              string
	}](t, st, 200)
	if s.HalfDayMinutes != 270 || !s.AbsentFlagEnabled || s.GraceMinutes != 15 || s.Source == "" {
		t.Fatalf("defaults: %+v", s)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "halfDayMinutes": 721}, "If-Match", st.Header().Get("ETag")), 422, "over 12 hours")
	w := e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "halfDayMinutes": 300, "absentFlagEnabled": false}, "If-Match", st.Header().Get("ETag"))
	if got := apitest.JSON[struct {
		HalfDayMinutes    int
		AbsentFlagEnabled bool
	}](t, w, 200); got.HalfDayMinutes != 300 || got.AbsentFlagEnabled {
		t.Fatalf("saved: %+v", got)
	}
	// From today: November keeps 270 and the "Absent?" flag.
	if l := flagsOf(t, e, h, flagsOfWeek); len(l.Data) != 2 {
		t.Fatalf("a change rewrote November: %+v", l.Data)
	}
	// A version dated from 1 November (as if changed in October) applies to November's days:
	// Mon 2 (270 minutes) becomes a half day, and Wed 4 is no longer "Absent?".
	e.Exec(`INSERT INTO policy_setting_versions (tenant_id, area, version, value, effective_from, source)
		SELECT $1, 'attendance', max(version) + 1, jsonb_build_object('grace_minutes', 15, 'half_day_minutes', 300, 'absent_flag_enabled', false), '2026-11-01', 'Company setting'
		FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'attendance'`, apitest.TenantA)
	l := flagsOf(t, e, h, flagsOfWeek)
	if len(l.Data) != 2 || l.Data[0].WorkDate != "2026-11-03" || l.Data[1].WorkDate != "2026-11-02" || l.Data[1].Kind != "half_day" || l.Data[1].WorkedMinutes != 270 {
		t.Fatalf("from 1 November: %+v", l.Data)
	}
	// Threshold 0 turns half days off.
	e.Exec(`INSERT INTO policy_setting_versions (tenant_id, area, version, value, effective_from, source)
		SELECT $1, 'attendance', max(version) + 1, jsonb_build_object('grace_minutes', 15, 'half_day_minutes', 0, 'absent_flag_enabled', true), '2026-11-01', 'Company setting'
		FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'attendance'`, apitest.TenantA)
	if l := flagsOf(t, e, h, flagsOfWeek); len(l.Data) != 1 || l.Data[0].Kind != "absent" {
		t.Fatalf("no half days: %+v", l.Data)
	}
	// Locked by an org admin: the API refuses, until unlocked.
	adm := e.User(apitest.TenantA, "admin-flags@tenant-a.example", "Org admin")
	e.Grant(adm, "organization.settings.manage")
	as := e.SignIn("admin-flags@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/attendance/lock", as, map[string]any{"reason": "Agreed with the managers"}), 200, "lock")
	st = e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil)
	problem(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "halfDayMinutes": 240}, "If-Match", st.Header().Get("ETag")), 409, "setting_locked")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/attendance/unlock", as, map[string]any{"reason": "Review finished"}), 200, "unlock")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "halfDayMinutes": 240}, "If-Match", st.Header().Get("ETag")), 200, "unlocked: saved")
	if got := apitest.JSON[struct {
		HalfDayMinutes    int
		AbsentFlagEnabled bool
	}](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200); got.HalfDayMinutes != 240 || got.AbsentFlagEnabled {
		t.Fatalf("left out, unchanged: %+v", got)
	}
}
