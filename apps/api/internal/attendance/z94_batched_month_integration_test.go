//go:build integration

package attendance_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/attendance"
)

// The flag and overtime lists read every employee's days at once (prefetch.go); the month they
// build must be the month the per-employee reads build, day by day and flag by flag. Asha's
// November 2026 (IST, General 09:00-18:00 Monday to Friday) has each input: punches (a full day,
// a short day, a check-in only), an approved and a pending correction, leave in halves and a full
// day, work from home, a holiday she worked, and a December holiday in the missed check-out's
// working days. Synthetic data only.
func TestBatchedMonthIsTheSame(t *testing.T) {
	found := attendance.CompareMonths()
	e, h, _, _ := shiftSetup(t)
	g := general(t, e, h)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": g.ID}), 200, "General for the head office")
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-10-30 03:30Z'), ($1, $2, 'out', '2026-10-30 14:30Z'),
		($1, $2, 'in', '2026-11-02 03:30Z'), ($1, $2, 'out', '2026-11-02 12:30Z'),
		($1, $2, 'in', '2026-11-03 03:30Z'), ($1, $2, 'out', '2026-11-03 06:30Z'),
		($1, $2, 'in', '2026-11-05 03:40Z'),
		($1, $2, 'in', '2026-11-10 03:30Z'), ($1, $2, 'out', '2026-11-10 07:30Z'),
		($1, $2, 'in', '2026-11-16 04:00Z'), ($1, $2, 'out', '2026-11-16 08:00Z'),
		($1, $2, 'in', '2026-11-17 03:30Z'), ($1, $2, 'out', '2026-11-17 05:00Z'), ($1, $2, 'in', '2026-11-17 06:00Z'), ($1, $2, 'out', '2026-11-17 12:45Z')`,
		apitest.TenantA, asha)
	e.Exec(`INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason, status) VALUES
		($1, $2, '2026-11-06', '09:00', '17:30', 'Forgot', 'approved'),
		($1, $2, '2026-11-09', '09:00', '18:00', 'Forgot', 'pending')`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-0000000094e1', $1, 'CL', 'Casual leave', true, 12)`, apitest.TenantA)
	e.Exec(`INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days, status) VALUES
		($1, $2, '00000000-0000-7000-8000-0000000094e1', '2026-11-10', '2026-11-11', 'second_half', 'first_half', 1, 'approved'),
		($1, $2, '00000000-0000-7000-8000-0000000094e1', '2026-11-12', '2026-11-12', 'full', 'full', 1, 'approved')`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO work_from_home_requests (tenant_id, employee_id, start_date, end_date, days, reason, status) VALUES
		($1, $2, '2026-11-13', '2026-11-13', 1, 'Plumber visit', 'approved'),
		($1, $2, '2026-10-30', '2026-11-02', 2, 'Across two months', 'approved')`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO holiday_calendars (id, tenant_id, year, status, published_at) VALUES ('00000000-0000-7000-8000-0000000094c1', $1, 2026, 'published', now())`, apitest.TenantA)
	e.Exec(`INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES
		($1, '00000000-0000-7000-8000-0000000094c1', '2026-11-16', 'Test holiday'), ($1, '00000000-0000-7000-8000-0000000094c1', '2026-12-01', 'December holiday')`, apitest.TenantA)

	for _, month := range []string{"2026-10", "2026-11", "2026-12"} {
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/attendance/days?month="+month, h, nil), 200, "HR reads "+month)
	}
	got := found()
	if len(got) != 3 {
		t.Fatalf("compared: %+v", got)
	}
	for _, r := range got {
		if r.Diff != "" {
			t.Fatalf("%s: the batched month differs: %s", r.Month, r.Diff)
		}
		t.Logf("%s: %d days; round trips per employee-month: %d alone, %d batched (plus %d for the whole batch); flags %v",
			r.Month, r.Days, r.Alone, r.Batched, r.Fetch, r.Wants)
		if r.Batched >= r.Alone {
			t.Fatalf("%s: the batched month still reads per employee: %d >= %d", r.Month, r.Batched, r.Alone)
		}
	}
	// The data reached each rule: a half day, "Absent?" and a missed check-out in November.
	nov := got[1].Wants
	if nov["2026-11-03"] != "half_day/180" || nov["2026-11-04"] != "absent/0" || nov["2026-11-05"] != "missed_check_out/0" {
		t.Fatalf("November's flags: %v", nov)
	}
	for _, d := range []string{"2026-11-06", "2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-16"} {
		if _, ok := nov[d]; ok {
			t.Fatalf("%s flagged: %v", d, nov)
		}
	}
}
