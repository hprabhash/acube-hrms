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
	caps := map[string]int{}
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

// ListAttendanceOvertime is the month's overtime of the people the caller's grant covers.
func (h *Handlers) ListAttendanceOvertime(ctx context.Context, req api.ListAttendanceOvertimeRequestObject) (api.ListAttendanceOvertimeResponseObject, error) {
	out := api.OvertimeMonth{Data: []api.OvertimeRow{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		first, err := firstOf(ctx, tx, req.Params.Month)
		if err != nil {
			return err
		}
		out.Month = first.Format("2006-01")
		last := first.AddDate(0, 1, -1)
		rules, err := attendanceRules(ctx, tx)
		if err != nil {
			return err
		}
		out.WeeklyLimitMinutes = rules.on(last).overtimeWeekly
		// Only people with punches or an approved correction in the weeks: nobody else worked.
		rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+displayName+` FROM employees e
			WHERE (app.bound_user_covers_employee('attendance.view', e.id) OR app.bound_user_covers_employee('attendance.manage', e.id))
			  AND (EXISTS (SELECT 1 FROM attendance_punches p WHERE p.employee_id = e.id AND p.punched_at >= $1::date - 8 AND p.punched_at < $2::date + 2)
			    OR EXISTS (SELECT 1 FROM attendance_corrections c WHERE c.employee_id = e.id AND c.status = 'approved' AND c.work_date BETWEEN $1::date - 7 AND $2))
			ORDER BY e.employee_code`, first, last)
		if err != nil {
			return err
		}
		var people []api.PersonRef
		for rows.Next() {
			var p api.PersonRef
			if err := rows.Scan(&p.Id, &p.EmployeeCode, &p.DisplayName); err != nil {
				rows.Close()
				return err
			}
			people = append(people, p)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for _, p := range people {
			weeks, err := overtimeWeeks(ctx, tx, p.Id, first, rules)
			if err != nil {
				return err
			}
			if len(weeks) == 0 {
				continue
			}
			row := api.OvertimeRow{Employee: p, Weeks: weeks}
			for _, w := range weeks {
				row.Minutes += w.Minutes
			}
			out.Data = append(out.Data, row)
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListAttendanceOvertime200JSONResponse{Body: out}, nil
}
