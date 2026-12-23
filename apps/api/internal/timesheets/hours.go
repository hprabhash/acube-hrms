package timesheets

// Z-91c (PRJ-004; MyProjects.dc.html "Hours logged … this month", "Hours by client"): the caller's
// own timesheet hours by project, all time and in the company's current month. Every saved entry of
// a week that is not rejected counts (draft, submitted or approved), as "logged" reads on the
// design; the reports count approved hours. Own employee record only; none gives 409 no_employee_record.

import (
	"context"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// GetMyProjectHours returns the caller's hours by project.
func (h *Handlers) GetMyProjectHours(ctx context.Context, _ api.GetMyProjectHoursRequestObject) (api.GetMyProjectHoursResponseObject, error) {
	out := api.MyProjectHours{Data: []api.MyProjectHoursRow{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var month time.Time
		if err := tx.QueryRow(ctx, `SELECT date_trunc('month', (now() AT TIME ZONE t.timezone))::date FROM tenants t`).Scan(&month); err != nil {
			return err
		}
		out.Month = month.Format("2006-01")
		rows, err := tx.Query(ctx, `SELECT p.id, p.code, p.name, c.id, c.code, c.name,
			  coalesce(sum(te.actual_hours), 0)::float8,
			  coalesce(sum(te.actual_hours) FILTER (WHERE te.work_date >= $2::date AND te.work_date < ($2::date + interval '1 month')), 0)::float8
			FROM timesheet_entries te
			JOIN timesheet_weeks w ON w.tenant_id = te.tenant_id AND w.id = te.week_id
			JOIN projects p ON p.tenant_id = te.tenant_id AND p.id = te.project_id
			JOIN clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id
			WHERE te.employee_id = $1 AND w.status <> 'rejected'
			GROUP BY p.id, p.code, p.name, c.id, c.code, c.name
			HAVING coalesce(sum(te.actual_hours), 0) > 0
			ORDER BY c.name, p.name`, me, month)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var x api.MyProjectHoursRow
			if err := rows.Scan(&x.Project.Id, &x.Project.Code, &x.Project.Name, &x.Client.Id, &x.Client.Code, &x.Client.Name, &x.TotalHours, &x.MonthHours); err != nil {
				return err
			}
			out.Data = append(out.Data, x)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyProjectHours200JSONResponse{Body: out}, nil
}
