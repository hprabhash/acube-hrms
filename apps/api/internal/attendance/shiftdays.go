package attendance

// Each day's shift and what it means for the attendance view (IMP-146; BR-ATT-001 provisional
// defaults): the late mark after the grace minutes and the daily cap. A night shift's punches are stamped on its start date by the database (app.attendance_day).

import (
	"context"
	"slices"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

type dayShift struct {
	id             openapi_types.UUID
	name, kind     string
	start, end     int
	breakMinutes   int
	weekdays       []int
	coreStart      *int
	net            int
	fromAssignment bool
	capMinutes     int
	capSource      string
}

// lateAfter is the last minute of the day that is not late: the start (a flexi shift's core
// start) plus the grace.
func (s *dayShift) lateAfter(grace int) int {
	if s.kind == "flexi" && s.coreStart != nil {
		return *s.coreStart + grace
	}
	return s.start + grace
}

// endMinute is the shift's end in minutes after its start day's midnight (Z-32a): a night shift
// ends the next day.
func (s *dayShift) endMinute() int {
	if s.end <= s.start {
		return s.end + 1440
	}
	return s.end
}

func (s *dayShift) works(d time.Time) bool {
	iso := int(d.Weekday())
	if iso == 0 {
		iso = 7
	}
	return slices.Contains(s.weekdays, iso)
}

// readShiftDays is each day's shift from the assignment or the branch default; days without
// one are absent.
func readShiftDays(ctx context.Context, tx db.Tx, employee openapi_types.UUID, from, to time.Time) (map[string]*dayShift, error) {
	if b := batchOf(ctx); b.has(employee, from, to) {
		out := map[string]*dayShift{}
		for k, r := range b.shifts[empMonth{employee, from}] {
			if r.shift != nil {
				out[k] = r.shift
			}
		}
		return out, nil
	}
	rows, err := tx.Query(ctx, `SELECT work_date, shift_id, name, kind, (extract(epoch FROM start_time) / 60)::int, (extract(epoch FROM end_time) / 60)::int,
		break_minutes, weekdays::int[], (extract(epoch FROM core_start) / 60)::int, net_minutes, from_assignment, daily_cap_minutes, cap_source
		FROM app.employee_shift_days($1, $2, $3) WHERE shift_id IS NOT NULL`, employee, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]*dayShift{}
	for rows.Next() {
		var d time.Time
		s := &dayShift{}
		var net *int
		if err := rows.Scan(&d, &s.id, &s.name, &s.kind, &s.start, &s.end, &s.breakMinutes, &s.weekdays, &s.coreStart, &net,
			&s.fromAssignment, &s.capMinutes, &s.capSource); err != nil {
			return nil, err
		}
		if net != nil {
			s.net = *net
		} else {
			s.net = span(s.start, s.end) - s.breakMinutes
		}
		out[d.Format(time.DateOnly)] = s
	}
	return out, rows.Err()
}

func companyZone(ctx context.Context, tx db.Tx) (*time.Location, error) {
	m := memoOf(ctx)
	if m != nil && m.zone != nil {
		return m.zone, nil
	}
	var tz string
	if err := tx.QueryRow(ctx, `SELECT timezone FROM tenants WHERE id = app.current_tenant_id()`).Scan(&tz); err != nil {
		return nil, err
	}
	loc, err := time.LoadLocation(tz)
	if err == nil && m != nil {
		m.zone = loc
	}
	return loc, err
}

// Defaults of the flags for HR when a version predates them (IMP-156; owner decision 2026-12-16
// item 3, provisional, BR-ATT-001): a half day under 4 h 30 m worked, and "Absent?" flagged.
const (
	defaultHalfDayMinutes = 270
	defaultAbsentFlag     = true
	// Z-32a (owner decision D-22b (1), (2)): early leave after 15 minutes before the end; a missed
	// check-out flagged after 3 working days.
	defaultEarlyLeaveMinutes = 15
	defaultMissedDays        = 3
	// Z-32g1 (D-22b (5)): overtime beyond 48 hours a week (research 2026-12-15 section 2).
	defaultOvertimeWeekly = 2880
)

// dayRules are the attendance rules in force on a day.
type dayRules struct {
	grace, halfDay    int
	absent            bool
	early, missedDays int
	overtimeWeekly    int
}

// ruleVersion is one version of the attendance settings, from its date (nil: from the start);
// a key the version does not hold keeps the value before it.
type ruleVersion struct {
	from    *time.Time
	grace   *int
	halfDay *int
	absent  *bool
	early   *int
	missed  *int
	weekly  *int
}

// rulesOn gives the rules in force on each day (IMP-152, IMP-156): for each value, the highest
// version of the attendance settings dated on or before the day that holds it, so a change never
// rewrites a past day's late mark or flag. Without versions they are the current settings.
type rulesOn struct {
	versions []ruleVersion
	current  dayRules
}

func (g rulesOn) on(d time.Time) dayRules {
	if len(g.versions) == 0 {
		return g.current
	}
	r := dayRules{grace: g.current.grace, halfDay: defaultHalfDayMinutes, absent: defaultAbsentFlag, early: defaultEarlyLeaveMinutes, missedDays: defaultMissedDays,
		overtimeWeekly: defaultOvertimeWeekly}
	for _, v := range g.versions {
		if v.from != nil && v.from.After(d) {
			continue
		}
		if v.grace != nil {
			r.grace = *v.grace
		}
		if v.halfDay != nil {
			r.halfDay = *v.halfDay
		}
		if v.absent != nil {
			r.absent = *v.absent
		}
		if v.early != nil {
			r.early = *v.early
		}
		if v.missed != nil {
			r.missedDays = *v.missed
		}
		if v.weekly != nil {
			r.overtimeWeekly = *v.weekly
		}
	}
	return r
}

func attendanceRules(ctx context.Context, tx db.Tx) (rulesOn, error) {
	if m := memoOf(ctx); m != nil && m.rules != nil {
		return *m.rules, nil
	}
	g, err := readAttendanceRules(ctx, tx)
	if m := memoOf(ctx); err == nil && m != nil {
		m.rules = &g
	}
	return g, err
}

func readAttendanceRules(ctx context.Context, tx db.Tx) (rulesOn, error) {
	var g rulesOn
	if err := tx.QueryRow(ctx, `SELECT coalesce(s.grace_minutes, 15), coalesce(s.half_day_minutes, $1), coalesce(s.absent_flag_enabled, $2),
		coalesce(s.early_leave_minutes, $3), coalesce(s.missed_checkout_flag_days, $4), coalesce(s.overtime_weekly_minutes, $5)
		FROM (SELECT 1) one LEFT JOIN attendance_settings s ON s.tenant_id = app.current_tenant_id()`, defaultHalfDayMinutes, defaultAbsentFlag,
		defaultEarlyLeaveMinutes, defaultMissedDays, defaultOvertimeWeekly).
		Scan(&g.current.grace, &g.current.halfDay, &g.current.absent, &g.current.early, &g.current.missedDays, &g.current.overtimeWeekly); err != nil {
		return g, err
	}
	// Versions in order: the last dated on or before a day wins, value by value.
	rows, err := tx.Query(ctx, `SELECT effective_from, (value->>'grace_minutes')::int, (value->>'half_day_minutes')::int, (value->>'absent_flag_enabled')::boolean,
		(value->>'early_leave_minutes')::int, (value->>'missed_checkout_flag_days')::int, (value->>'overtime_weekly_minutes')::int
		FROM policy_setting_versions WHERE tenant_id = app.current_tenant_id() AND area = 'attendance' ORDER BY version`)
	if err != nil {
		return g, err
	}
	defer rows.Close()
	for rows.Next() {
		var v ruleVersion
		if err := rows.Scan(&v.from, &v.grace, &v.halfDay, &v.absent, &v.early, &v.missed, &v.weekly); err != nil {
			return g, err
		}
		g.versions = append(g.versions, v)
	}
	return g, rows.Err()
}

// currentDay is the employee's attendance day now, as a punch now would be stamped
// (app.attendance_day), and its punches.
func currentDay(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (time.Time, []api.Punch, error) {
	var day time.Time
	if err := tx.QueryRow(ctx, `SELECT app.attendance_day($1, now())`, employee).Scan(&day); err != nil {
		return day, nil, err
	}
	ps, err := readPunches(ctx, tx, employee, day, day)
	if err != nil {
		return day, nil, err
	}
	out := ps[day.Format(time.DateOnly)]
	if out == nil {
		out = []api.Punch{}
	}
	return day, out, nil
}

// minutesInto is how many minutes after the day's company midnight an instant falls.
func minutesInto(at time.Time, d time.Time, zone *time.Location) int {
	midnight := time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, zone)
	return int(at.Sub(midnight).Minutes())
}
