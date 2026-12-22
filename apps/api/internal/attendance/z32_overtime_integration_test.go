//go:build integration

package attendance_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type overtimeWeek struct {
	WeekStart                                                       string
	WorkedMinutes, DailyExcessMinutes, WeeklyExcessMinutes, Minutes int
}
type overtimeRow struct {
	Employee struct{ ID, DisplayName string }
	Weeks    []overtimeWeek
	Minutes  int
}
type overtimeMonth struct {
	Month              string
	WeeklyLimitMinutes int
	Data               []overtimeRow
}

// Z-32g1 (owner decision D-22b (5); research 2026-12-15 section 2, provisional defaults): overtime is
// counted and reported, for everyone, whether or not it is paid. A week (Monday to Sunday, counted
// in the month of its Sunday) counts the larger of the minutes beyond each day's state daily cap and
// the minutes beyond 48 hours in the week, the more favourable to the worker (OSH s.27); the week's
// total is rounded as Central Rules r.69(2): under 15 minutes of an hour nothing, 15 to 30 half an
// hour, over 30 an hour. Synthetic data only; the head office has no state, so the cap is 8 hours.
func TestOvertimeCounted(t *testing.T) {
	e, h, ltd, a := shiftSetup(t)
	g := general(t, e, h)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+headOffice+"/default-shift", h, map[string]any{"shiftId": g.ID}), 200, "General for the head office")
	e.Exec(`INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
		($1, $2, 'in', '2026-10-30 03:30Z'), ($1, $2, 'out', '2026-10-30 12:30Z'),
		($1, $2, 'in', '2026-11-02 03:30Z'), ($1, $2, 'out', '2026-11-02 13:30Z'),
		($1, $2, 'in', '2026-11-03 03:30Z'), ($1, $2, 'out', '2026-11-03 12:30Z'),
		($1, $2, 'in', '2026-11-04 03:30Z'), ($1, $2, 'out', '2026-11-04 11:30Z'),
		($1, $2, 'in', '2026-11-05 03:30Z'), ($1, $2, 'out', '2026-11-05 11:30Z'),
		($1, $2, 'in', '2026-11-06 03:30Z'), ($1, $2, 'out', '2026-11-06 11:30Z'),
		($1, $2, 'in', '2026-11-07 03:30Z'), ($1, $2, 'out', '2026-11-07 09:30Z'),
		($1, $2, 'in', '2026-11-09 03:30Z'), ($1, $2, 'out', '2026-11-09 11:50Z'),
		($1, $2, 'in', '2026-11-30 03:30Z'), ($1, $2, 'out', '2026-11-30 13:30Z')`, apitest.TenantA, asha)
	m := apitest.JSON[overtimeMonth](t, e.Do(http.MethodGet, "/api/v1/attendance/overtime?month=2026-11", h, nil), 200)
	if m.Month != "2026-11" || m.WeeklyLimitMinutes != 2880 || len(m.Data) != 1 || m.Data[0].Employee.ID != asha {
		t.Fatalf("one person with overtime: %+v", m)
	}
	r := m.Data[0]
	want := []overtimeWeek{
		// Fri 30 Oct, 9 h: the week ends on Sunday 1 November.
		{"2026-10-26", 540, 60, 0, 60},
		// 10 h, 9 h, three 8 h days and 6 h on Saturday: 180 beyond the daily caps, 60 beyond 48 h; the larger.
		{"2026-11-02", 2940, 180, 60, 180},
		// 8 h 20 m on Monday: 20 minutes, rounded to half an hour.
		{"2026-11-09", 500, 20, 0, 30},
	}
	if len(r.Weeks) != len(want) {
		t.Fatalf("weeks with overtime %+v, want %+v (the week of 30 Nov ends in December)", r.Weeks, want)
	}
	for i, w := range want {
		if r.Weeks[i] != w {
			t.Fatalf("week %d: %+v, want %+v", i, r.Weeks[i], w)
		}
	}
	if r.Minutes != 270 {
		t.Fatalf("November: %d minutes, want 270", r.Minutes)
	}
	if d := apitest.JSON[overtimeMonth](t, e.Do(http.MethodGet, "/api/v1/attendance/overtime?month=2026-12", h, nil), 200); len(d.Data) != 1 || d.Data[0].Minutes != 120 {
		t.Fatalf("December has the week of 30 Nov: %+v", d.Data)
	}
	// Another branch's attendance manager sees nobody; the employee is refused; a bad month is 422.
	if l := apitest.JSON[overtimeMonth](t, e.Do(http.MethodGet, "/api/v1/attendance/overtime?month=2026-11", ltd, nil), 200); len(l.Data) != 0 {
		t.Fatalf("another branch: %+v", l.Data)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/attendance/overtime?month=2026-11", a, nil), 403, "not for employees")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/attendance/overtime?month=2026-13", h, nil), 422, "a month")

	// The weekly limit is a company setting, versioned: a change counts from its date, never
	// rewriting past weeks (November keeps 48 hours); next month's report uses it.
	s := apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "overtimeWeeklyMinutes": 4400}, "If-Match", s.Version), 422, "at most 72 hours")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "overtimeWeeklyMinutes": 3000}, "If-Match", s.Version), 200, "50 hours")
	if got := apitest.JSON[struct{ OvertimeWeeklyMinutes int }](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200); got.OvertimeWeeklyMinutes != 3000 {
		t.Fatalf("setting %d", got.OvertimeWeeklyMinutes)
	}
	if m := apitest.JSON[overtimeMonth](t, e.Do(http.MethodGet, "/api/v1/attendance/overtime?month=2026-11", h, nil), 200); m.WeeklyLimitMinutes != 2880 || m.Data[0].Weeks[1].WeeklyExcessMinutes != 60 {
		t.Fatalf("November keeps 48 hours: %+v", m)
	}
	next := time.Now().AddDate(0, 1, 0).Format("2006-01")
	if m := apitest.JSON[overtimeMonth](t, e.Do(http.MethodGet, "/api/v1/attendance/overtime?month="+next, h, nil), 200); m.WeeklyLimitMinutes != 3000 {
		t.Fatalf("next month: %+v", m)
	}
	// Z-32g3: the overtime pay rate settings, bounded and audited.
	s2 := apitest.JSON[struct{ Version string }](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200)
	for _, bad := range []map[string]any{{"overtimeRatePercent": 500}, {"overtimeDayDivisor": 19}, {"overtimeDailyMinutes": 300}} {
		bad["graceMinutes"] = 15
		apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, bad, "If-Match", s2.Version), 422, "out of range")
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "overtimeRatePercent": 150, "overtimeDayDivisor": 30, "overtimeDailyMinutes": 540}, "If-Match", s2.Version), 200, "rate")
	if got := apitest.JSON[struct{ OvertimeRatePercent, OvertimeDayDivisor, OvertimeDailyMinutes int }](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200); got.OvertimeRatePercent != 150 || got.OvertimeDayDivisor != 30 || got.OvertimeDailyMinutes != 540 {
		t.Fatalf("rate settings: %+v", got)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance.settings_updated' AND details->>'overtimeRatePercent' = '150'`); n != 1 {
		t.Fatalf("audited: %d", n)
	}
}
