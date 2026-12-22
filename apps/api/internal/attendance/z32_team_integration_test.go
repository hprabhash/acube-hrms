//go:build integration

package attendance_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-32c (owner decisions D-01, D-22b (8); KL-128 part): a manager sees their current direct
// reports' month in counts, as each report's own month reads it; nobody else's. Synthetic data only.
func TestTeamAttendance(t *testing.T) {
	e, h, m, a := setup(t)
	e.Exec(`UPDATE branches SET default_shift_id = (SELECT id FROM shifts WHERE tenant_id = $1 AND name = 'General') WHERE id = $2`, apitest.TenantA, headOffice)
	// November 2026 (IST), General 09:00-18:00 Monday to Friday: Mon 2 a full day; Tue 3 in at 09:30
	// (late) and out at 17:00 (early); Wed 4 in only (a missed check-out, flagged after 3 working
	// days); Thu 5 approved leave; Fri 6 approved work from home; every other working day nothing
	// ("Absent?" flags).
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-02 03:30Z'), ($1, $2, 'out', '2026-11-02 12:30Z'),
		($1, $2, 'in', '2026-11-03 04:00Z'), ($1, $2, 'out', '2026-11-03 11:30Z'),
		($1, $2, 'in', '2026-11-04 03:30Z')`, apitest.TenantA, asha)
	e.Exec(`WITH t AS (INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ($1, 'CL', 'Casual leave', true, 12) RETURNING id)
		INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days, status) SELECT $1, $2, id, '2026-11-05', '2026-11-05', 1, 'approved' FROM t`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason, status) VALUES ($1, $2, '2026-11-06', '2026-11-06', 1, 'Plumber visit', 'approved')`, apitest.TenantA, asha)

	type row struct {
		Employee                                                  struct{ ID, DisplayName string }
		WorkedDays, LeaveDays, WorkFromHomeDays, LateDays         int
		EarlyLeaveDays, MissedCheckOuts, OpenFlags, WorkedMinutes int
	}
	type team struct {
		Month string
		Data  []row
	}
	got := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/attendance/team?month=2026-11", m, nil), 200)
	if got.Month != "2026-11" || len(got.Data) != 1 {
		t.Fatalf("team: %+v", got)
	}
	// 21 working days in November 2026; 16 with nothing are "Absent?", plus the missed check-out.
	r := got.Data[0]
	if r.Employee.ID != asha || r.WorkedDays != 4 || r.LeaveDays != 1 || r.WorkFromHomeDays != 1 || r.LateDays != 1 ||
		r.EarlyLeaveDays != 1 || r.MissedCheckOuts != 1 || r.OpenFlags != 17 || r.WorkedMinutes != 540+450 {
		t.Fatalf("Asha's November: %+v", r)
	}
	// Direct reports only: HR (attendance.view across the company) and Asha have none.
	for _, s := range []apitest.Session{h, a} {
		if l := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/attendance/team?month=2026-11", s, nil), 200); len(l.Data) != 0 {
			t.Fatalf("not a manager: %+v", l.Data)
		}
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/attendance/team?month=2026-13", m, nil), 422, "bad month")
	// A former manager has no view once the reporting line moves.
	e.Exec(`UPDATE employee_positions SET reporting_manager_id = NULL WHERE employee_id = $1`, asha)
	if l := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/attendance/team?month=2026-11", m, nil), 200); len(l.Data) != 0 {
		t.Fatalf("former manager: %+v", l.Data)
	}
}
