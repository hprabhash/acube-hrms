//go:build integration

package attendance_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-77 (UX-A-034; HRDashboard.dc.html "Attendance today"): today's counts split without overlap: in
// the office (checked in, no approved work from home), working from home (approved for today,
// checked in or not) and on leave (approved full-day leave today, not checked in); a half day of
// leave is none of them. Over the people the caller's attendance.view grant covers, by branch.
func TestAttendanceTodayParts(t *testing.T) {
	e, h, _, _ := shiftSetup(t)
	const ravi, bina, divya, hema = "00000000-0000-7000-8000-000000007d01", "00000000-0000-7000-8000-000000007d02", "00000000-0000-7000-8000-000000007d03", "00000000-0000-7000-8000-000000007d04"
	for _, p := range []struct{ id, code, first, branch string }{
		{ravi, "ATS-007701", "Ravi", headOffice}, {bina, "ATS-007702", "Bina", "00000000-0000-7000-8000-000000000e21"},
		{divya, "ATS-007703", "Divya", headOffice}, {hema, "ATS-007704", "Hema", headOffice},
	} {
		e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date) VALUES ($1, $2, $3, $4, 'Test', '2025-01-01')`, p.id, apitest.TenantA, p.code, p.first)
		e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES ($1, $2, '2025-01-01', $3, $4, $5)`,
			apitest.TenantA, p.id, p.branch, department, designation)
	}
	var day string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date)::text`).Scan(&day); err != nil {
		t.Fatal(err)
	}
	// Asha checks in at the office; Ravi checks in on an approved work-from-home day; Bina works from
	// home without checking in; Divya is on full-day leave; Hema on the second half only.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES ($1, $2, 'in', now() - interval '1 minute'), ($1, $3, 'in', now() - interval '1 minute')`, apitest.TenantA, asha, ravi)
	e.Exec(`INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason, status) VALUES
		($1, $2, $4, $4, 1, 'Plumber', 'approved'), ($1, $3, $4, $4, 1, 'Plumber', 'approved')`, apitest.TenantA, ravi, bina, day)
	e.Exec(`WITH t AS (INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ($1, 'CL', 'Casual leave', true, 12) RETURNING id)
		INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, days, status)
		SELECT $1::uuid, $2::uuid, id, $4::date, $4::date, 'full', 1, 'approved' FROM t UNION ALL SELECT $1::uuid, $3::uuid, id, $4::date, $4::date, 'second_half', 0.5, 'approved' FROM t`, apitest.TenantA, divya, hema, day)

	type parts struct{ CheckedIn, InOffice, WorkFromHome, OnLeave int }
	for _, c := range []struct {
		name, query string
		want        parts
	}{
		{"all branches", "", parts{2, 1, 2, 1}},
		{"the head office", "?branchId=" + headOffice, parts{2, 1, 1, 1}},
	} {
		if got := apitest.JSON[parts](t, e.Do(http.MethodGet, "/api/v1/attendance/today"+c.query, h, nil), 200); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
	}
}
