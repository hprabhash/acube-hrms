//go:build integration

package leave_test

import (
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-30c (KL-91 part; owner decision D-20 (4)): a weekly-off or holiday change recounts pending
// leave and approved leave not yet started, by the calendar as it now stands; leave already
// started, decided otherwise or rejected keeps its count; each change is audited and the
// employee told once per change. The database's count matches the API's day count.
func TestLeaveRecount(t *testing.T) {
	e, h, _, a, _ := setup(t)
	type leaveType struct{ ID string }
	lop := apitest.JSON[leaveType](t, e.Do(http.MethodPost, "/api/v1/leave-types", h,
		map[string]any{"code": "LOP", "name": "Loss of pay", "paid": false, "annualDays": nil}, "Idempotency-Key", "k-lop"), 201)

	// Mondays from the company's today, each at least a week ahead, whose Friday is in the same year.
	days := e.Count(`SELECT (now() AT TIME ZONE timezone)::date - date '2000-01-01' FROM tenants WHERE id = $1`, apitest.TenantA)
	today := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, days)
	monday := today.AddDate(0, 0, 7)
	for monday.Weekday() != time.Monday {
		monday = monday.AddDate(0, 0, 1)
	}
	var weeks []time.Time
	for len(weeks) < 5 {
		if monday.Year() == monday.AddDate(0, 0, 4).Year() && e.Count(`SELECT count(*) FROM holidays h JOIN holiday_calendars c ON c.id = h.holiday_calendar_id
			WHERE c.tenant_id = $1 AND c.status = 'published' AND h.holiday_date BETWEEN $2::date AND $2::date + 4`, apitest.TenantA, monday) == 0 {
			weeks = append(weeks, monday)
		}
		monday = monday.AddDate(0, 0, 7)
	}
	d := func(t time.Time) string { return t.Format(time.DateOnly) }
	type request struct {
		ID   string
		Days string
	}
	apply := func(body map[string]any) request {
		t.Helper()
		body["leaveTypeId"] = lop.ID
		return apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a, body), 201)
	}
	w1 := apply(map[string]any{"startDate": d(weeks[0]), "endDate": d(weeks[0].AddDate(0, 0, 4))})
	w2 := apply(map[string]any{"startDate": d(weeks[1]), "endDate": d(weeks[1].AddDate(0, 0, 4)), "startHalf": "second_half", "endHalf": "first_half"})
	fri := apply(map[string]any{"startDate": d(weeks[2].AddDate(0, 0, 4)), "endDate": d(weeks[2].AddDate(0, 0, 4))})
	approved := apply(map[string]any{"startDate": d(weeks[3].AddDate(0, 0, 2)), "endDate": d(weeks[3].AddDate(0, 0, 4))})
	rejected := apply(map[string]any{"startDate": d(weeks[4].AddDate(0, 0, 4)), "endDate": d(weeks[4].AddDate(0, 0, 4))})
	if w1.Days != "5" || w2.Days != "4" || fri.Days != "1" || approved.Days != "3" {
		t.Fatalf("counted: %+v %+v %+v %+v", w1, w2, fri, approved)
	}
	own := e.D.Owner(t)
	if _, err := own.Exec(t.Context(), `UPDATE leave_requests SET status = 'approved' WHERE id = $1`, approved.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := own.Exec(t.Context(), `UPDATE leave_requests SET status = 'rejected' WHERE id = $1`, rejected.ID); err != nil {
		t.Fatal(err)
	}
	// Approved leave already started: its count stays, whatever it is.
	var started string
	if err := own.QueryRow(t.Context(), `INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status)
		SELECT $1, employee_id, leave_type_id, $2, $2, 9, 'approved' FROM leave_requests WHERE id = $3 RETURNING id`,
		apitest.TenantA, today, w1.ID).Scan(&started); err != nil {
		t.Fatal(err)
	}
	// A new request still needs half a day.
	if _, err := own.Exec(t.Context(), `INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days)
		SELECT $1, employee_id, leave_type_id, $2, $2, 0 FROM leave_requests WHERE id = $3`, apitest.TenantA, today, w1.ID); err == nil {
		t.Fatal("a request of 0 days was filed")
	}
	count := func(id string) string {
		t.Helper()
		var s string
		if err := own.QueryRow(t.Context(), `SELECT days::text FROM leave_requests WHERE id = $1`, id).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	want := func(when string, w1d, w2d, frid, appd string) {
		t.Helper()
		got := []string{count(w1.ID), count(w2.ID), count(fri.ID), count(approved.ID), count(rejected.ID), count(started)}
		exp := []string{w1d, w2d, frid, appd, "1.0", "9.0"}
		for i := range got {
			if got[i] != exp[i] {
				t.Fatalf("%s: counts %v, want %v", when, got, exp)
			}
		}
	}
	told := func() int {
		return e.Count(`SELECT count(*) FROM notifications n JOIN employees m ON m.user_id = n.recipient_user_id
			WHERE n.notification_type = 'leave.recounted' AND m.id = (SELECT employee_id FROM leave_requests WHERE id = $1)`, w1.ID)
	}

	// Friday becomes a weekly off.
	type settings struct{ Version string }
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/leave/settings", h, nil), 200)
	s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/leave/settings", h, map[string]any{"weeklyOffDays": []int{5, 6, 7}}, "If-Match", s.Version), 200)
	want("Friday off", "4.0", "3.5", "0.0", "2.0")
	if n := told(); n != 1 {
		t.Fatalf("told %d times, want once", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'leave.recounted' AND details ? 'from_days'`); n != 4 {
		t.Fatalf("audited %d recounts, want 4", n)
	}
	// The database's count is the API's.
	type dayCount struct{ Days string }
	c := apitest.JSON[dayCount](t, e.Do(http.MethodGet, "/api/v1/me/leave/day-count?startDate="+d(weeks[1])+"&endDate="+d(weeks[1].AddDate(0, 0, 4))+
		"&startHalf=second_half&endHalf=first_half", a, nil), 200)
	if c.Days != "3.5" {
		t.Fatalf("API day count %q, the recount 3.5", c.Days)
	}
	// The same days again change nothing.
	s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/leave/settings", h, map[string]any{"weeklyOffDays": []int{7, 6, 5}}, "If-Match", s.Version), 200)
	if n := told(); n != 1 {
		t.Fatalf("an unchanged week told the employee again (%d)", n)
	}
	// Back to Saturday and Sunday: counted up again.
	apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/leave/settings", h, map[string]any{"weeklyOffDays": []int{6, 7}}, "If-Match", s.Version), 200)
	want("Friday working", "5.0", "4.0", "1.0", "3.0")
	if n := told(); n != 2 {
		t.Fatalf("told %d times, want 2", n)
	}

	// A holiday calendar published by someone who manages calendars only, for a branch the employee
	// moves to: the Tuesday of the first week becomes a holiday.
	cm := e.User(apitest.TenantA, "calendars@tenant-a.example", "Calendar person")
	e.Grant(cm, "holidays.calendar.manage")
	var branch, cal string
	if err := own.QueryRow(t.Context(), `INSERT INTO branches (tenant_id, code, name, city, state) VALUES ($1, 'RCT', 'Recount branch', 'Pune', 'Maharashtra') RETURNING id`,
		apitest.TenantA).Scan(&branch); err != nil {
		t.Fatal(err)
	}
	if _, err := own.Exec(t.Context(), `UPDATE employee_positions SET branch_id = $2 WHERE employee_id = (SELECT employee_id FROM leave_requests WHERE id = $1)`,
		w1.ID, branch); err != nil {
		t.Fatal(err)
	}
	if err := own.QueryRow(t.Context(), `INSERT INTO holiday_calendars (tenant_id, year, branch_id) VALUES ($1, $2, $3) RETURNING id`,
		apitest.TenantA, weeks[0].Year(), branch).Scan(&cal); err != nil {
		t.Fatal(err)
	}
	c2 := e.SignIn("calendars@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+cal+"/holidays", c2,
		map[string]any{"date": d(weeks[0].AddDate(0, 0, 1)), "name": "Recount day"}), 201, "holiday")
	want("still a draft", "5.0", "4.0", "1.0", "3.0")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/holiday-calendars/"+cal+"/publish", c2, nil), 200, "publish")
	want("holiday published", "4.0", "4.0", "1.0", "3.0")
	if n := told(); n != 3 {
		t.Fatalf("told %d times, want 3", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'leave.recounted' AND actor_user_id = (SELECT id FROM users WHERE email = 'calendars@tenant-a.example')`); n != 1 {
		t.Fatalf("the publisher's recount audited %d times, want 1", n)
	}
	// The balance follows the count: the employee's pending and taken days of the type.
	type balance struct {
		LeaveType struct{ ID string }
		Pending   string
	}
	// Pending in the first week's year: the first week (now 4), the second (4) and the Friday (1),
	// each counted only if it falls in that year.
	year := weeks[0].Year()
	exp := 4
	if weeks[1].Year() == year {
		exp += 4
	}
	if weeks[2].Year() == year {
		exp++
	}
	var pending string
	for _, b := range apitest.JSON[struct{ Data []balance }](t, e.Do(http.MethodGet, "/api/v1/me/leave/balances?year="+strconv.Itoa(year), a, nil), 200).Data {
		if b.LeaveType.ID == lop.ID {
			pending = b.Pending
		}
	}
	if pending != strconv.Itoa(exp) {
		t.Fatalf("pending after the recount %q, want %d", pending, exp)
	}
}
