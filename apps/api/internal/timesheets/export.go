package timesheets

// The timesheet hours export (Z-34c; owner decisions D-23 (5), D-08): the entries of a date range of
// at most 93 days, for the people the caller's timesheets.view grant covers or, with a project,
// every entry booked to a project the caller manages (or any project for an all-branch timesheet
// viewer), kept through app.record_export as a private export file of the caller's (kind
// timesheet_hours) and audited without its content. Exporting needs timesheets.export, never only
// reading timesheets.

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/csvfile"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const exportCode = "timesheets.export"

var exportHeader = []string{"Employee code", "Employee", "Date", "Project code", "Project", "Client", "Jira", "Title",
	"Estimated hours", "Actual hours", "Done %", "Note", "Week status"}

var statusWords = map[string]string{"draft": "Draft", "submitted": "Waiting for approval", "approved": "Approved", "rejected": "Returned"}

// ExportTimesheetHours makes the hours of a date range into a private CSV export file of the caller's.
func (h *Handlers) ExportTimesheetHours(ctx context.Context, req api.ExportTimesheetHoursRequestObject) (api.ExportTimesheetHoursResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("timesheets: no body")
	}
	from, to := req.Body.From.Time, req.Body.To.Time
	if to.Before(from) {
		p, _, err := answer(ctx, module.Invalid("/to", "range", "The end comes on or after the start."))
		return p, err
	}
	if to.Sub(from) > 92*24*time.Hour {
		p, _, err := answer(ctx, module.Invalid("/to", "range", "Choose at most 93 days."))
		return p, err
	}
	var out api.SavedReportExport
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, exportCode); err != nil {
			return err
		}
		content, rows, err := hoursFile(ctx, tx, from, to, req.Body.ProjectId)
		if err != nil {
			return err
		}
		params := map[string]any{"from": from.Format(time.DateOnly), "to": to.Format(time.DateOnly)}
		if req.Body.ProjectId != nil {
			params["projectId"] = req.Body.ProjectId.String()
		}
		name := "timesheet-hours-" + from.Format(time.DateOnly) + "-to-" + to.Format(time.DateOnly) + ".csv"
		outcome, m, err := exports.Record(ctx, tx, h.Store, b.TenantID, "timesheet_hours", name, "text/csv", content, rows, params)
		if errors.Is(err, storage.ErrUnavailable) {
			return module.Refuse(httpx.Unavailable())
		}
		if err != nil {
			return err
		}
		if err := exports.Refusal(outcome, "rows"); err != nil {
			return err
		}
		out = api.SavedReportExport{ExportId: uuid.MustParse(m.ExportID), FileId: uuid.MustParse(m.FileID), FileName: exports.SafeName(name),
			Rows: rows, ExpiresAt: m.ExpiresAt}
		details := map[string]string{"rows": strconv.Itoa(rows), "exportId": m.ExportID, "from": params["from"].(string), "to": params["to"].(string)}
		if req.Body.ProjectId != nil {
			details["projectId"] = req.Body.ProjectId.String()
		}
		return db.RecordAuditDetails(ctx, tx, b, "timesheet.hours_exported", "export", m.ExportID, httpx.RequestIDFrom(ctx), details)
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportTimesheetHours200JSONResponse{Body: out}, nil
}

// hoursFile lays out the entries, by date, then employee code, then project.
func hoursFile(ctx context.Context, tx db.Tx, from, to time.Time, project *openapi_types.UUID) ([]byte, int, error) {
	var sql string
	args := []any{from, to}
	if project != nil {
		// The project's entries, for its manager or an all-branch timesheet viewer (the function
		// answers anyone else with nothing).
		sql = `SELECT f.employee_code, coalesce(nullif(btrim(f.preferred_name), ''), f.first_name || ' ' || f.last_name), f.work_date,
			p.code, p.name, coalesce(c.name, ''), coalesce(f.jira_ref, ''), f.title, f.estimated_hours::float8, f.actual_hours::float8,
			coalesce(f.done_percent::text, ''), coalesce(f.note, ''), f.week_status
			FROM app.project_timesheet_entries($3, $1, $2) f
			JOIN projects p ON p.id = $3
			LEFT JOIN clients c ON c.id = p.client_id
			ORDER BY f.work_date, f.employee_code, f.entry_id`
		args = append(args, *project)
	} else {
		// The people the caller's timesheets.view grant covers.
		sql = `SELECT e.employee_code, ` + displayName + `, x.work_date, p.code, p.name, coalesce(c.name, ''), coalesce(x.jira_ref, ''), x.title,
			x.estimated_hours::float8, x.actual_hours::float8, coalesce(x.done_percent::text, ''), coalesce(x.note, ''), w.status
			FROM timesheet_entries x
			JOIN timesheet_weeks w ON w.id = x.week_id
			JOIN employees e ON e.id = x.employee_id
			JOIN projects p ON p.id = x.project_id
			LEFT JOIN clients c ON c.id = p.client_id
			WHERE x.work_date BETWEEN $1 AND $2 AND app.bound_user_covers_employee('timesheets.view', x.employee_id)
			ORDER BY x.work_date, e.employee_code, p.code, x.id`
	}
	q, err := tx.Query(ctx, sql, args...)
	if err != nil {
		return nil, 0, err
	}
	defer q.Close()
	rows := [][]string{}
	for q.Next() {
		// done is the entry's Done % as entered (D-45), blank where none; never averaged.
		var code, name, pcode, pname, client, jira, title, done, note, status string
		var day time.Time
		var est, act float64
		if err := q.Scan(&code, &name, &day, &pcode, &pname, &client, &jira, &title, &est, &act, &done, &note, &status); err != nil {
			return nil, 0, err
		}
		rows = append(rows, []string{code, name, day.Format(time.DateOnly), pcode, pname, client, jira, title,
			strconv.FormatFloat(est, 'f', -1, 64), strconv.FormatFloat(act, 'f', -1, 64), done, note, statusWords[status]})
	}
	if err := q.Err(); err != nil {
		return nil, 0, err
	}
	if len(rows) == 0 {
		if project != nil {
			return nil, 0, module.Invalid("/projectId", "empty", "No hours you may see are booked to this project in those dates.")
		}
		return nil, 0, module.Invalid("/from", "empty", "No hours you may see are booked in those dates.")
	}
	return csvfile.Bytes(exportHeader, rows), len(rows), nil
}
