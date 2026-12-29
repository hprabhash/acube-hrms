package attendance

// Overtime counted and reported (Z-32g1; owner decision D-22b (5); research 2026-12-15 section 2,
// provisional defaults, no compliance claimed). Counted on read from the days the attendance views
// read, for everyone the caller's grant covers, whether or not it is paid. A week runs Monday to
// Sunday and counts in the month of its Sunday, so each week counts once. It counts the larger of
// the minutes beyond each day's state daily cap and the minutes beyond the weekly limit in force on
// its Monday (OSH Code s.27, "whichever is more favourable"), rounded as Central Rules r.69(2).

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// roundOvertime rounds a week's overtime as Central Rules r.69(2): of each part-hour, under 15
// minutes counts nothing, 15 to 30 minutes half an hour, over 30 minutes a whole hour.
func roundOvertime(m int) int {
	h, r := m/60*60, m%60
	switch {
	case r < 15:
		return h
	case r <= 30:
		return h + 30
	default:
		return h + 60
	}
}

// overtimeMonths are the months whose days count in the weeks ending in the month of first
// (overtimeWeeks), from the first; none when no week ends in it.
func overtimeMonths(first time.Time) []time.Time {
	last := first.AddDate(0, 1, -1)
	sunday := first.AddDate(0, 0, (7-int(first.Weekday()))%7)
	if sunday.After(last) {
		return nil
	}
	from := sunday.AddDate(0, 0, -6)
	var out []time.Time
	for m := time.Date(from.Year(), from.Month(), 1, 0, 0, 0, 0, time.UTC); !m.After(last); m = m.AddDate(0, 1, 0) {
		out = append(out, m)
	}
	return out
}

// overtimeWeeks gives an employee's weeks with overtime among those ending in the month of first.
func overtimeWeeks(ctx context.Context, tx db.Tx, emp openapi_types.UUID, first time.Time, rules rulesOn) ([]api.OvertimeWeek, error) {
	last := first.AddDate(0, 1, -1)
	sunday := first.AddDate(0, 0, (7-int(first.Weekday()))%7)
	if sunday.After(last) {
		return nil, nil
	}
	from := sunday.AddDate(0, 0, -6)
	worked := map[string]int{}
	for m := time.Date(from.Year(), from.Month(), 1, 0, 0, 0, 0, time.UTC); !m.After(last); m = m.AddDate(0, 1, 0) {
		month, _, err := monthDays(ctx, tx, emp, m, false)
		if err != nil {
			return nil, err
		}
		for _, d := range month.Data {
			worked[d.Date.Format(time.DateOnly)] = d.WorkedMinutes
		}
	}
	caps, ok := shiftCaps(ctx, emp, from, last)
	if !ok {
		caps = map[string]int{}
		rows, err := tx.Query(ctx, `SELECT work_date, daily_cap_minutes FROM app.employee_shift_days($1, $2, $3)`, emp, from, last)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var d time.Time
			var c int
			if err := rows.Scan(&d, &c); err != nil {
				rows.Close()
				return nil, err
			}
			caps[d.Format(time.DateOnly)] = c
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
	}
	var out []api.OvertimeWeek
	for mon := from; !mon.After(last.AddDate(0, 0, -6)); mon = mon.AddDate(0, 0, 7) {
		w := api.OvertimeWeek{WeekStart: openapi_types.Date{Time: mon}}
		for i := range 7 {
			k := mon.AddDate(0, 0, i).Format(time.DateOnly)
			w.WorkedMinutes += worked[k]
			if c, ok := caps[k]; ok && worked[k] > c {
				w.DailyExcessMinutes += worked[k] - c
			}
		}
		if limit := rules.on(mon).overtimeWeekly; w.WorkedMinutes > limit {
			w.WeeklyExcessMinutes = w.WorkedMinutes - limit
		}
		w.Minutes = roundOvertime(max(w.DailyExcessMinutes, w.WeeklyExcessMinutes))
		if w.Minutes > 0 {
			out = append(out, w)
		}
	}
	return out, nil
}

// ListAttendanceOvertime is the month's overtime of the people the caller's grant covers, with
// what is payable and the manager's approval (Z-32g2).
func (h *Handlers) ListAttendanceOvertime(ctx context.Context, req api.ListAttendanceOvertimeRequestObject) (api.ListAttendanceOvertimeResponseObject, error) {
	var out api.OvertimeMonth
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		var err error
		out, err = overtimeOf(ctx, tx, req.Params.Month,
			`(app.bound_user_covers_employee('attendance.view', e.id) OR app.bound_user_covers_employee('attendance.manage', e.id))`)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListAttendanceOvertime200JSONResponse{Body: out}, nil
}
