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
	var tz string
	if err := tx.QueryRow(ctx, `SELECT timezone FROM tenants WHERE id = app.current_tenant_id()`).Scan(&tz); err != nil {
		return nil, err
	}
	return time.LoadLocation(tz)
}

func graceMinutes(ctx context.Context, tx db.Tx) (int, error) {
	var g int
	err := tx.QueryRow(ctx, `SELECT coalesce((SELECT grace_minutes FROM attendance_settings WHERE tenant_id = app.current_tenant_id()), 15)`).Scan(&g)
	return g, err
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
