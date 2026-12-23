//go:build integration

package attendance_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-92d (owner decision D-46; KL-98): today's check-ins, late arrivals and outside-office
// check-ins for the people overview, counted as the attendance day view marks them (late after the
// shift's start plus the grace on a working day of the shift that is not a holiday; outside office
// for a punch outside the branch geofence on a day without approved work from home), over the
// people the caller's attendance.view grant covers, for the company's today.
func TestAttendanceToday(t *testing.T) {
	e, h, ltd, a := shiftSetup(t)
	every := createShift(t, e, h, map[string]any{"name": "Every day", "kind": "fixed", "startTime": "09:00", "endTime": "18:00", "breakMinutes": 60, "weekdays": []int{1, 2, 3, 4, 5, 6, 7}})
	for _, b := range []string{headOffice, "00000000-0000-7000-8000-000000000e21"} {
		apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+b+"/default-shift", h, map[string]any{"shiftId": every.ID}), 200, "the default shift")
	}
	const ravi, bina, divya = "00000000-0000-7000-8000-000000009d01", "00000000-0000-7000-8000-000000009d02", "00000000-0000-7000-8000-000000009d03"
	for _, p := range []struct{ id, code, first, branch string }{
		{ravi, "ATS-009201", "Ravi", headOffice}, {bina, "ATS-009202", "Bina", "00000000-0000-7000-8000-000000000e21"}, {divya, "ATS-009203", "Divya", headOffice},
	} {
		e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date) VALUES ($1, $2, $3, $4, 'Test', '2025-01-01')`, p.id, apitest.TenantA, p.code, p.first)
		e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES ($1, $2, '2025-01-01', $3, $4, $5)`,
			apitest.TenantA, p.id, p.branch, department, designation)
	}
	// Today, in the company's time zone: Asha in at 09:10 (inside the grace), Ravi at 09:40 (late)
	// from outside the office, Bina at 10:00 (late, another branch). Divya has not checked in.
	punch := func(emp, at string, location any) {
		e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at, location)
			VALUES ($1, $2, 'in', ((now() AT TIME ZONE 'Asia/Kolkata')::date + $3::time) AT TIME ZONE 'Asia/Kolkata', $4)`, apitest.TenantA, emp, at, location)
	}
	punch(asha, "09:10", "inside")
	punch(ravi, "09:40", "outside")
	punch(bina, "10:00", nil)

	type today struct {
		Date                           string
		CheckedIn, Late, OutsideOffice int
	}
	var day string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date)::text`).Scan(&day); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name  string
		s     apitest.Session
		query string
		want  today
	}{
		{"HR for all branches", h, "", today{day, 3, 2, 1}},
		{"HR, the head office only", h, "?branchId=" + headOffice, today{day, 2, 1, 1}},
		{"a branch-limited grant", ltd, "", today{day, 1, 1, 0}},
	} {
		if got := apitest.JSON[today](t, e.Do(http.MethodGet, "/api/v1/attendance/today"+c.query, c.s, nil), 200); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
	}
	// A published holiday today: nobody is late on it, as in the day view; outside office still counts.
	e.Exec(`INSERT INTO holiday_calendars (id, tenant_id, branch_id, year, status, published_at) VALUES ('00000000-0000-7000-8000-000000009dc1', $1, NULL, extract(year FROM $2::date), 'published', now())`, apitest.TenantA, day)
	e.Exec(`INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES ($1, '00000000-0000-7000-8000-000000009dc1', $2, 'A holiday')`, apitest.TenantA, day)
	if got := apitest.JSON[today](t, e.Do(http.MethodGet, "/api/v1/attendance/today", h, nil), 200); got != (today{day, 3, 0, 1}) {
		t.Errorf("on a holiday: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/attendance/today", a, nil), 403, "an employee without attendance.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/attendance/today", e.SignIn("bala@tenant-b.example"), nil), 403, "another company's employee")
}
