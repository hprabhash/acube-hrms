package attendance

// The team attendance view (Z-32c; owner decisions D-01, D-22b (8); KL-128 part): a manager's
// current direct reports, each month read as the report's own month reads it, in counts. Direct
// reports only (app.bound_user_reports, the reporting line on the company's date); flags are
// computed on read, so a manager sees a day's question for HR before HR has listed it.

import (
	"context"
	"slices"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// ListTeamAttendance returns the caller's direct reports' month.
func (h *Handlers) ListTeamAttendance(ctx context.Context, req api.ListTeamAttendanceRequestObject) (api.ListTeamAttendanceResponseObject, error) {
	out := api.TeamAttendance{Data: []api.TeamAttendanceRow{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		first, err := firstOf(ctx, tx, req.Params.Month)
		if err != nil {
			return err
		}
		out.Month = first.Format("2006-01")
		zone, err := companyZone(ctx, tx)
		if err != nil {
			return err
		}
		today := time.Now().In(zone).Format(time.DateOnly)
		rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+displayName+` FROM employees e
			WHERE e.id IN (SELECT app.bound_user_reports()) ORDER BY 3, 2 LIMIT 500`)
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
			r, err := teamRow(ctx, tx, p, first, today)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, r)
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListTeamAttendance200JSONResponse{Body: out}, nil
}

// teamRow counts one report's month from their month view.
// today (the company's date) puts that day on the row when the month holds it (D-77, UX-C-030).
func teamRow(ctx context.Context, tx db.Tx, p api.PersonRef, first time.Time, today string) (api.TeamAttendanceRow, error) {
	r := api.TeamAttendanceRow{Employee: p}
	m, err := readMonth(ctx, tx, openapi_types.UUID(p.Id), first, false)
	if err != nil {
		return r, err
	}
	for _, d := range m.Data {
		if d.Date.Format(time.DateOnly) == today {
			r.Today = &d
		}
		switch d.Kind {
		case api.AttendanceDayKindWorked:
			r.WorkedDays++
		case api.AttendanceDayKindLeave:
			r.LeaveDays++
		}
		if d.WorkFromHome {
			r.WorkFromHomeDays++
		}
		if slices.Contains(d.Marks, api.DayMarkLate) {
			r.LateDays++
		}
		if slices.Contains(d.Marks, api.DayMarkEarlyLeave) {
			r.EarlyLeaveDays++
		}
		if slices.Contains(d.Marks, api.DayMarkMissedCheckOut) {
			r.MissedCheckOuts++
		}
		if d.Flag != nil && d.Flag.Status == api.AttendanceFlagStatusOpen {
			r.OpenFlags++
		}
		r.WorkedMinutes += d.WorkedMinutes
	}
	return r, nil
}
