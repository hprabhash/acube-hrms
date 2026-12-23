package timesheets

// Z-34a (owner decision D-23 (1), (3)): the employee withdraws a submitted week until the approver
// acts; the manager of a project sees every entry booked to it and queries one, which sends a
// submitted week back to the employee with the note. Project managers approve nothing. The
// database decides who may (app.withdraw_timesheet_week, app.query_timesheet_entry,
// app.project_timesheet_entries; migration 00185).

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// readQueries is the project managers' questions on a week, oldest first.
func readQueries(ctx context.Context, tx db.Tx, week openapi_types.UUID) ([]api.TimesheetQuery, error) {
	rows, err := tx.Query(ctx, `SELECT q.id, q.entry_id, q.project_id, coalesce(p.code, ''), coalesce(p.name, ''), q.note,
		coalesce((SELECT u.display_name FROM users u WHERE u.id = q.asked_by_user_id), ''), q.created_at, q.sent_back
		FROM timesheet_queries q LEFT JOIN projects p ON p.id = q.project_id
		WHERE q.week_id = $1 ORDER BY q.created_at, q.id`, week)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.TimesheetQuery{}
	for rows.Next() {
		var q api.TimesheetQuery
		if err := rows.Scan(&q.Id, &q.EntryId, &q.Project.Id, &q.Project.Code, &q.Project.Name, &q.Note, &q.AskedBy, &q.At, &q.SentBack); err != nil {
			return nil, err
		}
		q.At = q.At.UTC()
		out = append(out, q)
	}
	return out, rows.Err()
}

// canWithdraw: the caller's own submitted week that no approver has acted on.
func canWithdraw(ctx context.Context, tx db.Tx, status string, employee openapi_types.UUID, apr *openapi_types.UUID) (bool, error) {
	if status != "submitted" || apr == nil {
		return false, nil
	}
	var ok bool
	err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1) AND NOT EXISTS (SELECT 1 FROM approval_steps s
		WHERE s.approval_request_id = $2 AND s.decided_at IS NOT NULL)`, employee, *apr).Scan(&ok)
	return ok, err
}

// WithdrawTimesheetWeek returns the caller's submitted week to draft while no approver has acted.
func (h *Handlers) WithdrawTimesheetWeek(ctx context.Context, req api.WithdrawTimesheetWeekRequestObject) (api.WithdrawTimesheetWeekResponseObject, error) {
	var out api.TimesheetWeek
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		ws, err := monday(req.WeekStart)
		if err != nil {
			return err
		}
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if err := lock(ctx, tx, me); err != nil {
			return err
		}
		id, _, err := weekID(ctx, tx, me, ws)
		if err != nil {
			return err
		}
		if id == nil {
			return module.Conflict("not_submitted", "This week is not waiting for approval.")
		}
		var res string
		var approver *openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT outcome, approver_user_id FROM app.withdraw_timesheet_week($1)`, *id).Scan(&res, &approver); err != nil {
			return err
		}
		switch res {
		case "withdrawn":
		case "not_found":
			return module.NotFound()
		case "not_submitted":
			return module.Conflict("not_submitted", "This week is not waiting for approval.")
		case "decided":
			return module.Conflict("decided", "Your approver has already acted on this week, so it can't be withdrawn.")
		default:
			return fmt.Errorf("timesheets: withdraw answered %q", res)
		}
		if approver != nil {
			if err := module.Notify(ctx, tx, module.Notice{Type: "timesheet.withdrawn", Users: []string{approver.String()},
				Params: map[string]string{"date": module.DateTitle(ws)}}); err != nil {
				return err
			}
		}
		if out, err = readWeek(ctx, tx, *id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "timesheet.week_withdrawn", "timesheet_week", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.WithdrawTimesheetWeek200JSONResponse{Body: out}, nil
}

// QueryTimesheetEntry records the project manager's question on an entry of their project; a
// submitted week goes back to the employee.
func (h *Handlers) QueryTimesheetEntry(ctx context.Context, req api.QueryTimesheetEntryRequestObject) (api.QueryTimesheetEntryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("timesheets: no body")
	}
	var out api.TimesheetQuery
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var res string
		var qid, emp *openapi_types.UUID
		var ws *time.Time
		var code, name *string
		var at *time.Time
		if err := tx.QueryRow(ctx, `SELECT outcome, query_id, employee_id, week_start, project_code, project_name, created_at
			FROM app.query_timesheet_entry($1, $2)`, req.EntryId, req.Body.Note).Scan(&res, &qid, &emp, &ws, &code, &name, &at); err != nil {
			return err
		}
		switch res {
		case "queried", "sent_back":
		case "not_found":
			return module.NotFound()
		case "own_entry":
			return module.Conflict("own_entry", "You can't query your own timesheet entry.")
		case "approved":
			return module.Conflict("approved", "This week is approved. Ask the employee's approver to reopen it.")
		case "note":
			return module.Invalid("/note", "length", "Write a note of 3 to 1,000 characters.")
		default:
			return fmt.Errorf("timesheets: query answered %q", res)
		}
		out = api.TimesheetQuery{Id: *qid, EntryId: req.EntryId, Note: strings.TrimSpace(req.Body.Note), At: at.UTC(), SentBack: res == "sent_back"}
		out.Project.Code, out.Project.Name = *code, *name
		if err := tx.QueryRow(ctx, `SELECT q.project_id, coalesce((SELECT u.display_name FROM users u WHERE u.id = q.asked_by_user_id), '')
			FROM timesheet_queries q WHERE q.id = $1`, *qid).Scan(&out.Project.Id, &out.AskedBy); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "timesheet.queried", Employees: []string{emp.String()},
			Params: map[string]string{"date": module.DateTitle(*ws)}, Email: true}); err != nil {
			return err
		}
		return audit(ctx, tx, b, "timesheet.entry_queried", "timesheet_query", qid.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.QueryTimesheetEntry200JSONResponse{Body: out}, nil
}

// ListProjectTimesheetEntries lists every entry booked to a project in a range of at most 93 days,
// for its manager or an all-branch timesheet viewer; anyone else gets an empty list.
func (h *Handlers) ListProjectTimesheetEntries(ctx context.Context, req api.ListProjectTimesheetEntriesRequestObject) (api.ListProjectTimesheetEntriesResponseObject, error) {
	out := api.ProjectTimesheetEntryList{Data: []api.ProjectTimesheetEntry{}}
	from, to := req.Params.From.Time, req.Params.To.Time
	if to.Before(from) {
		p, _, err := answer(ctx, module.Invalid("/to", "range", "The end comes on or after the start."))
		return p, err
	}
	if to.Sub(from) > 92*24*time.Hour {
		p, _, err := answer(ctx, module.Invalid("/to", "range", "Choose at most 93 days."))
		return p, err
	}
	var total float64
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// Whether the caller manages the project: only they may query its entries. A project the
		// company does not have is 404 (every project is readable within the company).
		var manager *bool
		if err := tx.QueryRow(ctx, `SELECT (SELECT p.manager_employee_id IS NOT NULL AND app.bound_user_is_employee(p.manager_employee_id)
			FROM projects p WHERE p.id = $1)`, req.ProjectId).Scan(&manager); err != nil {
			return err
		}
		if manager == nil {
			return module.NotFound()
		}
		rows, err := tx.Query(ctx, `SELECT entry_id, employee_id, employee_code,
			coalesce(nullif(btrim(preferred_name), ''), first_name || ' ' || last_name), work_date, title, jira_ref,
			actual_hours::float8, done_percent::int, note, week_id, week_status, app.bound_user_is_employee(employee_id) FROM app.project_timesheet_entries($1, $2, $3)`, req.ProjectId, from, to)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var e api.ProjectTimesheetEntry
			var day time.Time
			var hours float64
			var status string
			var own bool
			if err := rows.Scan(&e.Id, &e.Employee.Id, &e.Employee.EmployeeCode, &e.Employee.DisplayName, &day, &e.Title, &e.JiraRef,
				&hours, &e.DonePercent, &e.Note, &e.WeekId, &status, &own); err != nil {
				return err
			}
			e.CanQuery = *manager && !own && status != "approved"
			e.WorkDate, e.ActualHours, e.WeekStatus = openapi_types.Date{Time: day}, float32(hours), api.TimesheetStatus(status)
			total += hours
			out.Data = append(out.Data, e)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	out.TotalHours = float32(total)
	return api.ListProjectTimesheetEntries200JSONResponse{Body: out}, nil
}
