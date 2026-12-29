//go:build integration

package attendance_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type onDuty struct {
	ID, StartDate, EndDate, Place, Reason, Status string
	FromTime, ToTime, DecisionComment             *string
	Days                                          *int
	ApprovalRequestID                             *string
}

// UX-A-034 (owner decision D-82): on duty. The employee asks for whole days or part of one day with
// the place and the reason; the leave approver decides it in the approvals inbox, and the employee is
// told. Only their own; the approver, the manager and attendance readers in scope see it. Never over
// leave, work from home or another on-duty request; work from home never over it either.
func TestOnDutyRequests(t *testing.T) {
	e, h, ltd, a := shiftSetup(t)
	mgr := e.User(apitest.TenantA, "manager@tenant-a.example", "Manager person")
	e.Grant(mgr, "approvals.decide")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date)
		VALUES ('00000000-0000-7000-8000-000000000e01', $1, $2, 'ATS-000090', 'Manager', 'Person', '2026-01-01')`, apitest.TenantA, mgr)
	e.Exec(`UPDATE employee_positions SET reporting_manager_id = '00000000-0000-7000-8000-000000000e01' WHERE employee_id = $1`, asha)
	m := e.SignIn("manager@tenant-a.example")

	// A Monday to Wednesday well ahead, inside one month.
	now := time.Now().In(ist)
	mon := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC).AddDate(0, 0, 14)
	for mon.Weekday() != time.Monday || mon.Day() > 20 {
		mon = mon.AddDate(0, 0, 1)
	}
	day := func(n int) string { return mon.AddDate(0, 0, n).Format(time.DateOnly) }
	n := 0
	ask := func(s apitest.Session, body map[string]any) *httptest.ResponseRecorder {
		n++
		return e.Do(http.MethodPost, "/api/v1/me/on-duty", s, body, "Idempotency-Key", "od-"+string(rune('a'+n)))
	}
	whole := map[string]any{"startDate": day(0), "endDate": day(2), "place": "Client office, Guindy", "reason": "Go-live support"}
	part := func(d, from, to string) map[string]any {
		return map[string]any{"startDate": d, "endDate": d, "fromTime": from, "toTime": to, "place": "Bank branch", "reason": "Document submission"}
	}
	problem(t, ask(a, map[string]any{"startDate": day(0), "endDate": day(1), "fromTime": "10:00", "toTime": "12:00", "place": "Bank", "reason": "Two days"}), 422, "invalid")
	problem(t, ask(a, part(day(0), "12:00", "10:00")), 422, "invalid")
	problem(t, ask(a, map[string]any{"startDate": day(0), "endDate": day(0), "fromTime": "10:00", "place": "Bank", "reason": "No end"}), 422, "required")
	problem(t, ask(a, map[string]any{"startDate": day(-2), "endDate": day(-1), "place": "Expo", "reason": "Weekend stall"}), 422, "no_working_days")
	problem(t, ask(a, map[string]any{"startDate": day(0), "endDate": day(0), "place": " x ", "reason": "Somewhere"}), 422, "required")
	problem(t, ask(h, whole), 409, "no_employee_record")

	r1 := apitest.JSON[onDuty](t, ask(a, whole), 201)
	if r1.Status != "pending" || r1.Days == nil || *r1.Days != 3 || r1.FromTime != nil || r1.ApprovalRequestID == nil || r1.Place != "Client office, Guindy" {
		t.Fatalf("asked: %+v", r1)
	}
	problem(t, ask(a, part(day(1), "10:00", "12:00")), 409, "overlapping_request")
	problem(t, e.Do(http.MethodPost, "/api/v1/me/work-from-home", a, map[string]any{"startDate": day(2), "endDate": day(2), "reason": "Home"}, "Idempotency-Key", "wfh-1"),
		409, "overlapping_request")
	r2 := apitest.JSON[onDuty](t, ask(a, part(day(3), "14:00", "17:30")), 201)
	if r2.Days != nil || r2.FromTime == nil || *r2.FromTime != "14:00" || *r2.ToTime != "17:30" {
		t.Fatalf("a part day: %+v", r2)
	}

	// Who sees it: the approver and attendance readers in scope; not another branch's.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/on-duty/"+r1.ID, m, nil), 200, "the approver")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/on-duty/"+r1.ID, h, nil), 200, "HR in scope")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/on-duty/"+r1.ID, ltd, nil), 404, "another branch")

	decide := func(r onDuty, decision string) {
		t.Helper()
		inbox := apitest.JSON[struct{ Data []approval }](t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", m, nil), 200)
		for _, x := range inbox.Data {
			if x.SubjectID == r.ID {
				if x.RequestType != "on_duty.request" {
					t.Fatalf("type %s", x.RequestType)
				}
				body := map[string]any{"decision": decision}
				if decision == "reject" {
					body["comment"] = "Send someone else"
				}
				apitest.Status(t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+x.ID+"/steps/"+x.Steps[0].ID+"/decision", m, body), 200, decision)
				return
			}
		}
		t.Fatalf("%s not in the inbox", r.ID)
	}
	decide(r1, "approve")
	decide(r2, "reject")
	mine := apitest.JSON[struct{ Data []onDuty }](t, e.Do(http.MethodGet, "/api/v1/me/on-duty", a, nil), 200).Data
	if len(mine) != 2 || mine[0].ID != r2.ID || mine[0].Status != "rejected" || mine[0].DecisionComment == nil || mine[1].Status != "approved" {
		t.Fatalf("mine: %+v", mine)
	}
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type IN ('on_duty.approved', 'on_duty.rejected')`) != 2 {
		t.Fatal("the employee is told")
	}

	// An approved request that has not started is withdrawn; nothing else is.
	if c := apitest.JSON[onDuty](t, e.Do(http.MethodPost, "/api/v1/me/on-duty/"+r1.ID+"/cancel", a, nil), 200); c.Status != "cancelled" {
		t.Fatalf("withdrawn: %+v", c)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/me/on-duty/"+r1.ID+"/cancel", a, nil), 409, "not_cancellable")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/on-duty/"+r2.ID+"/cancel", m, nil), 404, "only their own")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'on_duty.requested'`) != 2 || e.Count(`SELECT count(*) FROM audit_events WHERE action = 'on_duty.cancelled'`) != 1 {
		t.Fatal("audited")
	}
}

// UX-A-034 (D-82): an approved on-duty day counts as present. Asha works the General shift (09:00 to
// 18:00, Monday to Friday) at the head office; in November 2026 (IST): Mon 2 on duty all day, no
// punches; Tue 3 at the office 09:00 to 13:00, then on duty 14:00 to 18:00; Wed 4 on duty 09:00 to
// 11:00, then at the office from 11:30; Thu 5 on duty 15:00 to 16:00 only; Fri 6 nothing.
func TestOnDutyCountsAsPresent(t *testing.T) {
	e, h, _, a := shiftSetup(t)
	g := general(t, e, h)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": g.ID}), 200, "General for the head office")
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-03 03:30Z'), ($1, $2, 'out', '2026-11-03 07:30Z'),
		($1, $2, 'in', '2026-11-04 06:00Z'), ($1, $2, 'out', '2026-11-04 12:30Z')`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO on_duty_requests (tenant_id, employee_id, start_date, end_date, from_time, to_time, days, place, reason, status) VALUES
		($1, $2, '2026-11-02', '2026-11-02', NULL, NULL, 1, 'Client office', 'Go-live', 'approved'),
		($1, $2, '2026-11-03', '2026-11-03', '14:00', '18:00', NULL, 'Bank', 'Documents', 'approved'),
		($1, $2, '2026-11-04', '2026-11-04', '09:00', '11:00', NULL, 'Client office', 'Morning review', 'approved'),
		($1, $2, '2026-11-05', '2026-11-05', '15:00', '16:00', NULL, 'Courier office', 'A parcel', 'approved')`, apitest.TenantA, asha)
	type dutyDay struct {
		Date, Kind    string
		Marks         []string
		WorkedMinutes int
		OnDuty        *struct {
			Place            string
			FromTime, ToTime *string
		}
		Flag *dayFlag
	}
	got := map[string]dutyDay{}
	for _, d := range apitest.JSON[struct{ Data []dutyDay }](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2026-11", a, nil), 200).Data {
		got[d.Date] = d
	}
	if d := got["2026-11-02"]; d.Kind != "worked" || d.OnDuty == nil || d.OnDuty.Place != "Client office" || d.OnDuty.FromTime != nil || d.Flag != nil {
		t.Fatalf("Mon 2, a whole day on duty: %+v", d)
	}
	if d := got["2026-11-03"]; d.OnDuty == nil || *d.OnDuty.FromTime != "14:00" || slices.Contains(d.Marks, "early_leave") || d.Flag != nil || d.WorkedMinutes != 240 {
		t.Fatalf("Tue 3, on duty for the afternoon: %+v", d)
	}
	if d := got["2026-11-04"]; slices.Contains(d.Marks, "late") || d.Flag != nil {
		t.Fatalf("Wed 4, on duty at the start: %+v", d)
	}
	if d := got["2026-11-05"]; d.Kind != "worked" || d.Flag == nil || d.Flag.Kind != "half_day" {
		t.Fatalf("Thu 5, an hour on duty is a half day's question: %+v", d)
	}
	if d := got["2026-11-06"]; d.OnDuty != nil || d.Flag == nil || d.Flag.Kind != "absent" {
		t.Fatalf("Fri 6, nothing: %+v", d)
	}
	flags := flagsOf(t, e, h, "/api/v1/attendance/flags?from=2026-11-02&to=2026-11-06&employeeId="+asha)
	if len(flags.Data) != 2 || flags.Data[1].WorkDate != "2026-11-05" || flags.Data[1].WorkedMinutes != 60 {
		t.Fatalf("HR's flags: %+v", flags.Data)
	}
}

// UX-A-034 (D-82): today's counts. On duty (all day, or part of it without a check-in) is its own
// part, not in the office; an early departure is today's last check-out more than the early-going
// minutes (15 by default) before the shift's end, unless on duty until then.
func TestAttendanceTodayOnDutyAndEarly(t *testing.T) {
	e, h, _, _ := shiftSetup(t)
	var minute int
	var today string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata')::int * 60 + extract(minute FROM now() AT TIME ZONE 'Asia/Kolkata')::int,
		((now() AT TIME ZONE 'Asia/Kolkata')::date)::text`).Scan(&minute, &today); err != nil {
		t.Fatal(err)
	}
	if minute < 10 || minute > 1400 {
		t.Skip("too close to midnight in India for today's counts")
	}
	// A shift every day from an hour ago to two hours ahead (inside the day), so the test's punches fall in it.
	clock := func(m int) string { return fmt.Sprintf("%02d:%02d", m/60, m%60) }
	all := createShift(t, e, h, map[string]any{"name": "Around now", "kind": "fixed", "startTime": clock(max(0, minute-60)), "endTime": clock(min(1439, minute+120)),
		"breakMinutes": 0, "weekdays": []int{1, 2, 3, 4, 5, 6, 7}})
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": all.ID}), 200, "the shift")
	const ravi, divya, hema = "00000000-0000-7000-8000-000000007e01", "00000000-0000-7000-8000-000000007e02", "00000000-0000-7000-8000-000000007e03"
	for _, p := range []struct{ id, code, first string }{{ravi, "ATS-007801", "Ravi"}, {divya, "ATS-007802", "Divya"}, {hema, "ATS-007803", "Hema"}} {
		e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date) VALUES ($1, $2, $3, $4, 'Test', '2025-01-01')`, p.id, apitest.TenantA, p.code, p.first)
		e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES ($1, $2, '2025-01-01', $3, $4, $5)`,
			apitest.TenantA, p.id, headOffice, department, designation)
	}
	// Asha checked in and out a few minutes ago: an early departure. Ravi is on duty all day and
	// checked in and out at the client's: on duty, not early. Divya is on duty for an hour from now and
	// has not checked in: on duty. Hema is on duty this afternoon but checked in this morning: in the office.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', now() - interval '6 minutes'), ($1, $2, 'out', now() - interval '3 minutes'),
		($1, $3, 'in', now() - interval '6 minutes'), ($1, $3, 'out', now() - interval '3 minutes'),
		($1, $4, 'in', now() - interval '5 minutes')`, apitest.TenantA, asha, ravi, hema)
	e.Exec(`INSERT INTO on_duty_requests (tenant_id, employee_id, start_date, end_date, from_time, to_time, days, place, reason, status) VALUES
		($1, $2, $5::date, $5::date, NULL, NULL, 1, 'Client office', 'Go-live', 'approved'),
		($1, $3, $5::date, $5::date, '00:00', '00:05', NULL, 'Bank', 'Documents', 'approved'),
		($1, $4, $5::date, $5::date, '00:00', '00:05', NULL, 'Bank', 'Documents', 'approved')`, apitest.TenantA, ravi, divya, hema, today)
	type parts struct{ CheckedIn, InOffice, OnDuty, EarlyDepartures int }
	if got := apitest.JSON[parts](t, e.Do(http.MethodGet, "/api/v1/attendance/today", h, nil), 200); got != (parts{CheckedIn: 3, InOffice: 2, OnDuty: 2, EarlyDepartures: 1}) {
		t.Fatalf("today: %+v", got)
	}
}
