package timesheets

// Z-91c (PRJ-004; MyProjects.dc.html "Hours logged … this month", "Hours by client"): the caller's
// own timesheet hours by project, all time and in the company's current month. Every saved entry of
// a week that is not rejected counts (draft, submitted or approved), as "logged" reads on the
// design; the reports count approved hours. Own employee record only; none gives 409 no_employee_record.

import (
	"context"
	"fmt"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// financialYearStart is the 1 April on or before day: the financial year, as payroll's tax year
// (D-77, UX-C-039).
func financialYearStart(day time.Time) time.Time {
	y := day.Year()
	if day.Month() < time.April {
		y--
	}
	return time.Date(y, time.April, 1, 0, 0, 0, 0, time.UTC)
}

// hoursWeeks is how many weeks of the caller's hours each project carries.
const hoursWeeks = 8

// GetMyProjectHours returns the caller's hours by project.
func (h *Handlers) GetMyProjectHours(ctx context.Context, _ api.GetMyProjectHoursRequestObject) (api.GetMyProjectHoursResponseObject, error) {
	out := api.MyProjectHours{Data: []api.MyProjectHoursRow{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var month, today time.Time
		if err := tx.QueryRow(ctx, `SELECT date_trunc('month', (now() AT TIME ZONE t.timezone))::date, (now() AT TIME ZONE t.timezone)::date FROM tenants t`).Scan(&month, &today); err != nil {
			return err
		}
		out.Month = month.Format("2006-01")
		year := financialYearStart(today)
		out.YearFrom = &openapi_types.Date{Time: year}
		// The last eight weeks: the company's current week (from its Monday) and the seven before
		// it, oldest first. An entry belongs to its timesheet week.
		first := today.AddDate(0, 0, -int((today.Weekday()+6)%7)-7*(hoursWeeks-1))
		weekly := ""
		for i := range hoursWeeks {
			weekly += fmt.Sprintf(",\n\t\t\t  coalesce(sum(te.actual_hours) FILTER (WHERE w.week_start = $3::date + %d), 0)::float8", 7*i)
		}
		rows, err := tx.Query(ctx, `SELECT p.id, p.code, p.name, c.id, c.code, c.name,
			  coalesce(sum(te.actual_hours), 0)::float8,
			  coalesce(sum(te.actual_hours) FILTER (WHERE te.work_date >= $2::date AND te.work_date < ($2::date + interval '1 month')), 0)::float8,
			  coalesce(sum(te.actual_hours) FILTER (WHERE te.work_date >= $4::date), 0)::float8,
			  (SELECT coalesce(nullif(btrim(m.preferred_name), ''), m.first_name || ' ' || m.last_name)
			     FROM employees m WHERE m.tenant_id = p.tenant_id AND m.id = p.manager_employee_id)`+weekly+`
			FROM timesheet_entries te
			JOIN timesheet_weeks w ON w.tenant_id = te.tenant_id AND w.id = te.week_id
			JOIN projects p ON p.tenant_id = te.tenant_id AND p.id = te.project_id
			JOIN clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id
			WHERE te.employee_id = $1 AND w.status <> 'rejected'
			GROUP BY p.id, p.tenant_id, p.code, p.name, p.manager_employee_id, c.id, c.code, c.name
			HAVING coalesce(sum(te.actual_hours), 0) > 0
			ORDER BY c.name, p.name`, me, month, first, year)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var x api.MyProjectHoursRow
			weeks := make([]api.MyProjectWeekHours, hoursWeeks)
			var yearHours float32
			dest := []any{&x.Project.Id, &x.Project.Code, &x.Project.Name, &x.Client.Id, &x.Client.Code, &x.Client.Name, &x.TotalHours, &x.MonthHours, &yearHours, &x.ManagerName}
			for i := range weeks {
				weeks[i].WeekStart = openapi_types.Date{Time: first.AddDate(0, 0, 7*i)}
				dest = append(dest, &weeks[i].Hours)
			}
			if err := rows.Scan(dest...); err != nil {
				return err
			}
			x.Weeks = &weeks
			x.YearHours = &yearHours
			out.Data = append(out.Data, x)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyProjectHours200JSONResponse{Body: out}, nil
}
