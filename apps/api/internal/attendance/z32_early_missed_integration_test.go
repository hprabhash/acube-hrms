//go:build integration

package attendance_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-32a (owner decision D-22b (1), (2); KL-93, KL-119 part): a check-out more than 15 minutes
// before the shift ends marks the day early leave, recorded only; a day with a check-in and no
// check-out is marked missed check-out, and once it is still uncorrected after 3 working days it is
// flagged for HR, decided like "Absent?" (never a half day meanwhile). A pending correction waits.
// Both values are company settings. Synthetic data only.
func TestAttendanceEarlyAndMissed(t *testing.T) {
	e, h, _, a := shiftSetup(t)
	g := general(t, e, h)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": g.ID}), 200, "General for the head office")
	// November 2026 (IST), General 09:00-18:00: Mon 16 out at 17:30 (30 minutes early); Tue 17 out
	// at 17:50 (10 minutes); Wed 18 in only; Thu 19 in only, with a correction waiting; Fri 20 a full day.
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-11-16 03:30Z'), ($1, $2, 'out', '2026-11-16 12:00Z'),
		($1, $2, 'in', '2026-11-17 03:30Z'), ($1, $2, 'out', '2026-11-17 12:20Z'),
		($1, $2, 'in', '2026-11-18 03:30Z'),
		($1, $2, 'in', '2026-11-19 03:30Z'),
		($1, $2, 'in', '2026-11-20 03:30Z'), ($1, $2, 'out', '2026-11-20 12:30Z')`, apitest.TenantA, asha)
	e.Exec(`INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason, status) VALUES ($1, $2, '2026-11-19', '09:00', '18:00', 'Forgot', 'pending')`, apitest.TenantA, asha)

	type day struct {
		Date  string
		Marks []string
		Flag  *dayFlag
	}
	days := map[string]day{}
	for _, d := range apitest.JSON[struct{ Data []day }](t, e.Do(http.MethodGet, "/api/v1/me/attendance/days?month=2026-11", a, nil), 200).Data {
		days[d.Date] = d
	}
	if !slices.Contains(days["2026-11-16"].Marks, "early_leave") || slices.Contains(days["2026-11-17"].Marks, "early_leave") || slices.Contains(days["2026-11-20"].Marks, "early_leave") {
		t.Fatalf("early leave: %+v %+v %+v", days["2026-11-16"], days["2026-11-17"], days["2026-11-20"])
	}
	if !slices.Contains(days["2026-11-18"].Marks, "missed_check_out") || slices.Contains(days["2026-11-16"].Marks, "missed_check_out") {
		t.Fatalf("missed check-out: %+v", days["2026-11-18"])
	}
	if f := days["2026-11-18"].Flag; f == nil || f.Kind != "missed_check_out" {
		t.Fatalf("flagged as a missed check-out, not a half day: %+v", days["2026-11-18"])
	}
	if f := days["2026-11-19"].Flag; f != nil {
		t.Fatalf("a correction waiting: %+v", f)
	}

	// HR's queue: the missed check-out only.
	p := flagsOf(t, e, h, "/api/v1/attendance/flags?from=2026-11-16&to=2026-11-20&employeeId="+asha)
	if len(p.Data) != 1 || p.Data[0].WorkDate != "2026-11-18" || p.Data[0].Kind != "missed_check_out" || p.Data[0].Status != "open" {
		t.Fatalf("queue: %+v", p.Data)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/attendance/flags/"+p.Data[0].ID+"/decision", h,
		map[string]any{"decision": "confirm_lop", "reason": "No check-out and no correction"}), 200, "confirmed like Absent?")
	if n := e.Count(`SELECT count(*) FROM attendance_flags WHERE kind = 'missed_check_out' AND status = 'confirmed_lop'`); n != 1 {
		t.Fatalf("confirmed: %d", n)
	}

	// The settings: defaults with their bounds.
	type settings struct {
		EarlyLeaveMinutes, MissedCheckOutFlagDays, GraceMinutes int
		Version                                                 string
	}
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200)
	if s.EarlyLeaveMinutes != 15 || s.MissedCheckOutFlagDays != 3 {
		t.Fatalf("defaults: %+v", s)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "earlyLeaveMinutes": 241}, "If-Match", s.Version), 422, "early leave bound")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "missedCheckOutFlagDays": 0}, "If-Match", s.Version), 422, "missed days bound")
	u := apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "earlyLeaveMinutes": 0, "missedCheckOutFlagDays": 5}, "If-Match", s.Version), 200)
	if u.EarlyLeaveMinutes != 0 || u.MissedCheckOutFlagDays != 5 {
		t.Fatalf("saved: %+v", u)
	}
}
