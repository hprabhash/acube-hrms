// Package timesheets serves weekly timesheets (S12; IMP-068; IMP-160): weeks run Monday to
// Sunday; entries are hours against projects the employee is assigned to on the day, with an
// optional plain-text Jira reference (TIME-002), a note and (when the company shows it) a Done %;
// a day holds at most 12 actual hours. The employee edits a draft or rejected week and submits it
// to the same approver as leave (app.leave_approver; X-18 open), who decides it through the
// approvals package (Lock, Settle) and may reopen it. The deadline, reminders, daily note,
// reopening and Done % are company settings (rules.go). The database enforces who reads and
// writes what (migrations 00026, 00075); this package answers with words first.
package timesheets

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const (
	// RequestType is the approval request type of a timesheet week.
	RequestType = "timesheet.week"

	// DailyLimit is the most actual hours a day (IMP-068 DEFAULT: the design's sample
	// policy value; the handbook's 8 hours with extra-hours approval waits for BR-TIM-001).
	DailyLimit = 12
)

// Handlers serves the timesheet operations.
type Handlers struct {
	module.Base
	// Store keeps the hours exports (Z-34c; owner decisions D-23 (5), D-08).
	Store storage.Storage
}

type problem struct{ module.Problem }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string) error {
	return db.RecordAudit(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx))
}

// lock serialises one employee's timesheet changes, so the daily total and the week's
// state are read and written as one.
func lock(ctx context.Context, tx db.Tx, employee openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('timesheet:' || $1::text, 0))`, employee)
	return err
}

func monday(d openapi_types.Date) (time.Time, error) {
	if d.Weekday() != time.Monday {
		return time.Time{}, module.Invalid("/weekStart", "invalid", "A week starts on a Monday.")
	}
	return d.Time, nil
}

func editable(status string) bool { return status == "draft" || status == "rejected" }

const displayName = `coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name)`

// ---- Reading a week ----

const entryCols = `x.id, x.work_date, p.id, p.code, p.name, c.id, c.code, c.name, x.jira_ref, x.title, x.estimated_hours::float8, x.actual_hours::float8, x.note, x.done_percent`

const entryFrom = ` FROM timesheet_entries x
	JOIN projects p ON p.tenant_id = x.tenant_id AND p.id = x.project_id
	JOIN clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id`

// scanEntry reads an entry; its Done % only while the week's rules show it.
func scanEntry(row pgx.Row, showDone bool) (api.TimesheetEntry, error) {
	var e api.TimesheetEntry
	var d time.Time
	var est, act float64
	err := row.Scan(&e.Id, &d, &e.Project.Id, &e.Project.Code, &e.Project.Name, &e.Client.Id, &e.Client.Code, &e.Client.Name,
		&e.JiraRef, &e.Title, &est, &act, &e.Note, &e.DonePercent)
	e.WorkDate, e.EstimatedHours, e.ActualHours = openapi_types.Date{Time: d}, float32(est), float32(act)
	if !showDone {
		e.DonePercent = nil
	}
	return e, err
}

func readEntries(ctx context.Context, tx db.Tx, week openapi_types.UUID, showDone bool) ([]api.TimesheetEntry, error) {
	rows, err := tx.Query(ctx, `SELECT `+entryCols+entryFrom+` WHERE x.week_id = $1 ORDER BY x.work_date, x.created_at, x.id`, week)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.TimesheetEntry{}
	for rows.Next() {
		e, err := scanEntry(rows, showDone)
		if err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func person(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.PersonRef, error) {
	var p api.PersonRef
	err := tx.QueryRow(ctx, `SELECT e.id, e.employee_code, `+displayName+` FROM employees e WHERE e.id = $1`, employee).
		Scan(&p.Id, &p.EmployeeCode, &p.DisplayName)
	return p, err
}

// approverName is who decides the week: the step's approver once submitted, else who would
// be asked now (app.leave_approver), by display name; nil when nobody can.
func approverName(ctx context.Context, tx db.Tx, employee openapi_types.UUID, apr *openapi_types.UUID) (*string, error) {
	var uid *openapi_types.UUID
	if apr != nil {
		if err := tx.QueryRow(ctx, `SELECT approver_user_id FROM approval_steps WHERE approval_request_id = $1 ORDER BY step_number LIMIT 1`, *apr).Scan(&uid); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
	}
	if uid == nil {
		var err error
		if uid, err = leave.Approver(ctx, tx, employee); err != nil || uid == nil {
			return nil, err
		}
	}
	var name string
	if err := tx.QueryRow(ctx, `SELECT display_name FROM users WHERE id = $1`, *uid).Scan(&name); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &name, nil
}

// readWeek reads a saved week by ID (404 when the caller cannot see it), with its rules, its late
// and overdue flags, its last reopening and whether the caller may reopen it.
func readWeek(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.TimesheetWeek, error) {
	w := api.TimesheetWeek{DailyLimitHours: DailyLimit}
	var emp openapi_types.UUID
	var ws time.Time
	var status string
	var version *int
	var reopenedAt *time.Time
	var reopenedBy, reopenReason *string
	err := tx.QueryRow(ctx, `SELECT id, employee_id, week_start, status, approval_request_id, decision_comment, submitted_at,
		greatest(updated_at, coalesce((SELECT max(x.updated_at) FROM timesheet_entries x WHERE x.week_id = w.id), updated_at)),
		late, CASE WHEN status IN ('submitted', 'approved') THEN rules_version END, reopened_at,
		(SELECT u.display_name FROM users u WHERE u.id = w.reopened_by), reopen_reason
		FROM timesheet_weeks w WHERE id = $1`, id).
		Scan(&w.Id, &emp, &ws, &status, &w.ApprovalRequestId, &w.DecisionComment, &w.SubmittedAt, &w.UpdatedAt,
			&w.Late, &version, &reopenedAt, &reopenedBy, &reopenReason)
	if errors.Is(err, pgx.ErrNoRows) {
		return w, module.NotFound()
	}
	if err != nil {
		return w, err
	}
	w.WeekStart, w.Status = openapi_types.Date{Time: ws}, api.TimesheetStatus(status)
	if reopenedAt != nil && reopenReason != nil {
		w.Reopened = &api.TimesheetReopened{At: reopenedAt.UTC(), Reason: *reopenReason}
		if reopenedBy != nil {
			w.Reopened.By = *reopenedBy
		}
	}
	if w.Rules, err = rulesFor(ctx, tx, ws, version); err != nil {
		return w, err
	}
	w.Overdue = editable(status) && time.Now().After(w.Rules.DeadlineAt)
	if w.Employee, err = person(ctx, tx, emp); err != nil {
		return w, err
	}
	if w.TargetHours, err = weekTarget(ctx, tx, emp, ws); err != nil {
		return w, err
	}
	if w.Entries, err = readEntries(ctx, tx, id, w.Rules.DonePercentEnabled); err != nil {
		return w, err
	}
	// The week's approver or whoever decided it, or (D-44) an all-branch holder of
	// timesheets.settings.manage; never the employee (app.reopen_timesheet_week).
	if status == "approved" && w.Rules.ReopenEnabled && w.ApprovalRequestId != nil {
		if err := tx.QueryRow(ctx, `SELECT NOT app.bound_user_is_employee($2) AND (app.bound_user_all_scope('timesheets.settings.manage')
			OR EXISTS (SELECT 1 FROM approval_steps s WHERE s.approval_request_id = $1
			AND (s.approver_user_id = app.current_user_id() OR s.decided_by_user_id = app.current_user_id())))`, *w.ApprovalRequestId, emp).Scan(&w.CanReopen); err != nil {
			return w, err
		}
	}
	// Z-34a (D-23 (1), (3)): whether the employee may withdraw it, and the project managers' questions.
	if w.CanWithdraw, err = canWithdraw(ctx, tx, status, emp, w.ApprovalRequestId); err != nil {
		return w, err
	}
	if w.Queries, err = readQueries(ctx, tx, id); err != nil {
		return w, err
	}
	w.Approver, err = approverName(ctx, tx, emp, w.ApprovalRequestId)
	return w, err
}

// weekTarget is UX-C-009 (D-78 (3)): the week's scheduled shift hours on its working days, net of
// breaks, less published holidays and approved leave (half a day's hours for a half day); nil when
// no shift applies to any day, or app.employee_shift_days gives the caller nothing for the person.
func weekTarget(ctx context.Context, tx db.Tx, emp openapi_types.UUID, ws time.Time) (*float32, error) {
	end := ws.AddDate(0, 0, 6)
	rows, err := tx.Query(ctx, `SELECT work_date,
	    CASE WHEN shift_id IS NULL OR NOT extract(isodow FROM work_date)::smallint = ANY (weekdays) THEN NULL
	         WHEN kind = 'flexi' THEN net_minutes
	         ELSE (extract(epoch FROM end_time - start_time) / 60)::int + CASE WHEN end_time < start_time THEN 1440 ELSE 0 END - break_minutes END
	  FROM app.employee_shift_days($1, $2, $3)`, emp, ws, end)
	if err != nil {
		return nil, err
	}
	minutes := map[string]int{}
	for rows.Next() {
		var d time.Time
		var m *int
		if err := rows.Scan(&d, &m); err != nil {
			rows.Close()
			return nil, err
		}
		if m != nil && *m > 0 {
			minutes[d.Format(time.DateOnly)] = *m
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(minutes) == 0 {
		return nil, nil
	}
	cal, err := leave.ReadCalendar(ctx, tx, emp, ws, end)
	if err != nil {
		return nil, err
	}
	away := map[string]float64{} // the share of the day on approved leave: 1 or 0.5
	lr, err := tx.Query(ctx, `SELECT start_date, end_date, start_half, end_half FROM app.attendance_leave_days($1, $2, $3)`, emp, ws, end)
	if err != nil {
		return nil, err
	}
	for lr.Next() {
		var from, to time.Time
		var sh, eh string
		if err := lr.Scan(&from, &to, &sh, &eh); err != nil {
			lr.Close()
			return nil, err
		}
		for d := from; !d.After(to); d = d.AddDate(0, 0, 1) {
			share := 1.0
			if (d.Equal(from) && sh == "second_half") || (d.Equal(to) && eh == "first_half") {
				share = 0.5
			}
			if k := d.Format(time.DateOnly); share > away[k] {
				away[k] = share
			}
		}
	}
	lr.Close()
	if err := lr.Err(); err != nil {
		return nil, err
	}
	total := 0.0
	for day, m := range minutes {
		if _, holiday := cal.Holidays[day]; holiday {
			continue
		}
		total += float64(m) * (1 - away[day])
	}
	h := float32(math.Round(total/60*100) / 100)
	return &h, nil
}

// weekID is the caller's saved week starting ws, or nil.
func weekID(ctx context.Context, tx db.Tx, me openapi_types.UUID, ws time.Time) (*openapi_types.UUID, string, error) {
	var id openapi_types.UUID
	var status string
	err := tx.QueryRow(ctx, `SELECT id, status FROM timesheet_weeks WHERE employee_id = $1 AND week_start = $2`, me, ws).Scan(&id, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, "draft", nil
	}
	if err != nil {
		return nil, "", err
	}
	return &id, status, nil
}

// readMyWeek reads the caller's week, or an empty draft when nothing is saved.
func readMyWeek(ctx context.Context, tx db.Tx, me openapi_types.UUID, ws time.Time) (api.TimesheetWeek, error) {
	id, _, err := weekID(ctx, tx, me, ws)
	if err != nil {
		return api.TimesheetWeek{}, err
	}
	if id != nil {
		return readWeek(ctx, tx, *id)
	}
	w := api.TimesheetWeek{DailyLimitHours: DailyLimit, WeekStart: openapi_types.Date{Time: ws}, Status: api.TimesheetStatusDraft, Entries: []api.TimesheetEntry{}, Queries: []api.TimesheetQuery{}}
	if w.Rules, err = rulesFor(ctx, tx, ws, nil); err != nil {
		return w, err
	}
	w.Overdue = time.Now().After(w.Rules.DeadlineAt)
	if w.Employee, err = person(ctx, tx, me); err != nil {
		return w, err
	}
	if w.TargetHours, err = weekTarget(ctx, tx, me, ws); err != nil {
		return w, err
	}
	w.Approver, err = approverName(ctx, tx, me, nil)
	return w, err
}

// openWeek returns the caller's week starting ws, creating a draft if needed, and refuses
// unless it is editable.
func openWeek(ctx context.Context, tx db.Tx, b db.Binding, me openapi_types.UUID, ws time.Time) (openapi_types.UUID, error) {
	id, status, err := weekID(ctx, tx, me, ws)
	if err != nil {
		return openapi_types.UUID{}, err
	}
	if id == nil {
		var nid openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES ($1, $2, $3) RETURNING id`, b.TenantID, me, ws).Scan(&nid); err != nil {
			return nid, err
		}
		return nid, nil
	}
	if !editable(status) {
		return *id, locked(status)
	}
	return *id, nil
}

func locked(status string) error {
	if status == "approved" {
		return module.Conflict("week_locked", "This week is approved, so it can't change.")
	}
	return module.Conflict("week_locked", "This week is waiting for approval, so it can't change.")
}

func (h *Handlers) GetMyTimesheetWeek(ctx context.Context, req api.GetMyTimesheetWeekRequestObject) (api.GetMyTimesheetWeekResponseObject, error) {
	var out api.TimesheetWeek
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		ws, err := monday(req.WeekStart)
		if err != nil {
			return err
		}
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		out, err = readMyWeek(ctx, tx, me, ws)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyTimesheetWeek200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetTimesheetWeek(ctx context.Context, req api.GetTimesheetWeekRequestObject) (api.GetTimesheetWeekResponseObject, error) {
	var out api.TimesheetWeek
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		out, err = readWeek(ctx, tx, req.WeekId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetTimesheetWeek200JSONResponse{Body: out}, nil
}

// ---- Lists of weeks ----

type cursor struct {
	D string `json:"d"`
	I string `json:"i"`
}

func decodeCursor(s *string) (*cursor, error) {
	if s == nil {
		return nil, nil
	}
	b, err := base64.RawURLEncoding.DecodeString(*s)
	var c cursor
	var id openapi_types.UUID
	if err != nil || json.Unmarshal(b, &c) != nil || id.UnmarshalText([]byte(c.I)) != nil {
		return nil, module.Invalid("/cursor", "invalid", "The page cursor is not valid.")
	}
	if _, err := time.Parse(time.DateOnly, c.D); err != nil {
		return nil, module.Invalid("/cursor", "invalid", "The page cursor is not valid.")
	}
	return &c, nil
}

func limitOf(l *int) int {
	if l == nil || *l < 1 {
		return 25
	}
	return min(*l, 100)
}

// pageWeeks lists saved weeks newest first, under where (args from $1).
func pageWeeks(ctx context.Context, tx db.Tx, where []string, args []any, cur *string, lim *int) (api.TimesheetWeekPage, error) {
	out := api.TimesheetWeekPage{Data: []api.TimesheetWeekSummary{}}
	c, err := decodeCursor(cur)
	if err != nil {
		return out, err
	}
	if c != nil {
		args = append(args, c.D, c.I)
		where = append(where, fmt.Sprintf("(w.week_start, w.id) < ($%d::date, $%d::uuid)", len(args)-1, len(args)))
	}
	limit := limitOf(lim)
	args = append(args, limit+1)
	q := `SELECT w.id, e.id, e.employee_code, ` + displayName + `, w.week_start, w.status,
		coalesce(s.actual, 0)::float8, coalesce(s.estimated, 0)::float8, coalesce(s.n, 0)::int, w.submitted_at, w.late,
		w.status IN ('draft', 'rejected') AND now() > (app.timesheet_rules(w.week_start, NULL)->>'deadline_at')::timestamptz
		FROM timesheet_weeks w JOIN employees e ON e.tenant_id = w.tenant_id AND e.id = w.employee_id
		LEFT JOIN LATERAL (SELECT sum(x.actual_hours) actual, sum(x.estimated_hours) estimated, count(*) n FROM timesheet_entries x WHERE x.week_id = w.id) s ON true`
	if len(where) > 0 {
		q += ` WHERE ` + strings.Join(where, " AND ")
	}
	q += fmt.Sprintf(` ORDER BY w.week_start DESC, w.id DESC LIMIT $%d`, len(args))
	rows, err := tx.Query(ctx, q, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var s api.TimesheetWeekSummary
		var ws time.Time
		var status string
		var act, est float64
		if err := rows.Scan(&s.Id, &s.Employee.Id, &s.Employee.EmployeeCode, &s.Employee.DisplayName, &ws, &status, &act, &est, &s.EntryCount, &s.SubmittedAt, &s.Late, &s.Overdue); err != nil {
			return out, err
		}
		s.WeekStart, s.Status, s.ActualHours, s.EstimatedHours = openapi_types.Date{Time: ws}, api.TimesheetStatus(status), float32(act), float32(est)
		out.Data = append(out.Data, s)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.Page.Limit = limit
	if len(out.Data) > limit {
		last := out.Data[limit-1]
		out.Data = out.Data[:limit]
		b, _ := json.Marshal(cursor{D: last.WeekStart.Format(time.DateOnly), I: last.Id.String()})
		out.Page.NextCursor = module.Ptr(base64.RawURLEncoding.EncodeToString(b))
	}
	return out, nil
}

func (h *Handlers) ListMyTimesheetWeeks(ctx context.Context, req api.ListMyTimesheetWeeksRequestObject) (api.ListMyTimesheetWeeksResponseObject, error) {
	var out api.TimesheetWeekPage
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		out, err = pageWeeks(ctx, tx, []string{"w.employee_id = $1"}, []any{me}, req.Params.Cursor, req.Params.Limit)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyTimesheetWeeks200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListTimesheetWeeks(ctx context.Context, req api.ListTimesheetWeeksRequestObject) (api.ListTimesheetWeeksResponseObject, error) {
	var out api.TimesheetWeekPage
	p := req.Params
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var where []string
		var args []any
		if p.Team != nil && *p.Team {
			// Direct reports, and (IMP-160, after Codex) weeks the caller approves or decided, so an
			// approver who is not the manager finds a week to reopen. Row security still applies.
			where = append(where, `(w.employee_id IN (SELECT app.bound_user_reports()) OR (w.approval_request_id IS NOT NULL AND EXISTS (
				SELECT 1 FROM approval_steps s WHERE s.approval_request_id = w.approval_request_id
				AND (s.approver_user_id = app.current_user_id() OR s.decided_by_user_id = app.current_user_id()))))`)
		} else {
			if err := module.Need(ctx, tx, "timesheets.view"); err != nil {
				return err
			}
			// An all-branch holder covers everyone: checked once; otherwise the covered employees as a set, also once (IMP-225).
			where = append(where, "((SELECT app.bound_user_all_scope('timesheets.view')) OR w.employee_id IN (SELECT app.bound_user_covered_employees('timesheets.view')))")
		}
		if p.Status != nil {
			args = append(args, string(*p.Status))
			where = append(where, fmt.Sprintf("w.status = $%d", len(args)))
		}
		var err error
		out, err = pageWeeks(ctx, tx, where, args, p.Cursor, p.Limit)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListTimesheetWeeks200JSONResponse{Body: out}, nil
}

// GetTimesheetReviewSummary (UX-C-019, D-79): over the weeks ListTimesheetWeeks shows with the
// same team flag, the approved weeks' actual hours in each of the last 6 weeks (the company's current
// week last) and the median time from submission to approval of those weeks. Row security keeps it
// to the caller's company, and the turnaround to the approvals the caller may read (their requester
// and approvers): a timesheets.view holder who approved none of them gets no median.
func (h *Handlers) GetTimesheetReviewSummary(ctx context.Context, req api.GetTimesheetReviewSummaryRequestObject) (api.GetTimesheetReviewSummaryResponseObject, error) {
	out := api.TimesheetReviewSummary{Weeks: make([]struct {
		ApprovedHours float32            `json:"approvedHours"`
		WeekStart     openapi_types.Date `json:"weekStart"`
	}, 0, 6)}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		scope := `(w.employee_id IN (SELECT app.bound_user_reports()) OR EXISTS (
			SELECT 1 FROM approval_steps s WHERE s.approval_request_id = w.approval_request_id
			AND (s.approver_user_id = app.current_user_id() OR s.decided_by_user_id = app.current_user_id())))`
		if req.Params.Team == nil || !*req.Params.Team {
			if err := module.Need(ctx, tx, "timesheets.view"); err != nil {
				return err
			}
			scope = "((SELECT app.bound_user_all_scope('timesheets.view')) OR w.employee_id IN (SELECT app.bound_user_covered_employees('timesheets.view')))"
		}
		rows, err := tx.Query(ctx, `WITH span AS (
				SELECT generate_series(m - interval '35 days', m, interval '7 days')::date AS week_start
				  FROM (SELECT date_trunc('week', now() AT TIME ZONE t.timezone) AS m FROM tenants t) x),
			approved AS (
				SELECT w.week_start, w.id, extract(epoch FROM r.decided_at - r.submitted_at) / 3600 AS hours_taken
				  FROM timesheet_weeks w LEFT JOIN approval_requests r ON r.tenant_id = w.tenant_id AND r.id = w.approval_request_id
				 WHERE w.status = 'approved' AND w.week_start >= (SELECT min(week_start) FROM span) AND `+scope+`)
			SELECT s.week_start,
				coalesce((SELECT sum(e.actual_hours) FROM approved a JOIN timesheet_entries e ON e.week_id = a.id WHERE a.week_start = s.week_start), 0)::float4,
				(SELECT count(*) FROM approved)::int,
				(SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY hours_taken))::numeric, 1)::float4 FROM approved)
			  FROM span s ORDER BY s.week_start`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var ws time.Time
			var hours float32
			if err := rows.Scan(&ws, &hours, &out.ApprovedWeeks, &out.MedianTurnaroundHours); err != nil {
				return err
			}
			out.Weeks = append(out.Weeks, struct {
				ApprovedHours float32            `json:"approvedHours"`
				WeekStart     openapi_types.Date `json:"weekStart"`
			}{hours, openapi_types.Date{Time: ws}})
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetTimesheetReviewSummary200JSONResponse{Body: out}, nil
}

// ---- Projects ----

func (h *Handlers) ListMyTimesheetProjects(ctx context.Context, req api.ListMyTimesheetProjectsRequestObject) (api.ListMyTimesheetProjectsResponseObject, error) {
	out := api.TimesheetProjectList{Data: []api.TimesheetProject{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		ws, err := monday(req.WeekStart)
		if err != nil {
			return err
		}
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT p.id, p.code, p.name, c.id, c.code, c.name,
			greatest(min(a.start_date), $2::date), least(max(coalesce(a.end_date, $2::date + 6)), $2::date + 6)
			FROM project_assignments a
			JOIN projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id
			JOIN clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id
			WHERE a.employee_id = $1 AND p.status <> 'closed' AND a.start_date <= $2::date + 6 AND (a.end_date IS NULL OR a.end_date >= $2::date)
			GROUP BY p.id, p.code, p.name, c.id, c.code, c.name ORDER BY c.name, p.name`, me, ws)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var x api.TimesheetProject
			var from, to time.Time
			if err := rows.Scan(&x.Project.Id, &x.Project.Code, &x.Project.Name, &x.Client.Id, &x.Client.Code, &x.Client.Name, &from, &to); err != nil {
				return err
			}
			x.From, x.To = openapi_types.Date{Time: from}, openapi_types.Date{Time: to}
			out.Data = append(out.Data, x)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyTimesheetProjects200JSONResponse{Body: out}, nil
}

// ---- Entries ----

var jira = regexp.MustCompile(`^[A-Z][A-Z0-9_]{0,19}-[0-9]{1,9}$`)

func quarter(v float32, field string) error {
	f := float64(v)
	if f < 0 || f > 24 || math.Abs(f*4-math.Round(f*4)) > 1e-9 {
		return module.Invalid(field, "invalid", "Use hours from 0 to 24 in quarter hours (0.25).")
	}
	return nil
}

type entryIn struct {
	date    time.Time
	project openapi_types.UUID
	jira    *string
	title   string
	est     float32
	act     float32
	note    *string
	done    *int
	// showDone is whether the week's rules show Done %.
	showDone bool
}

// checkEntry validates an entry for the caller's week starting ws; except is the entry being
// replaced (left out of the day's total).
func checkEntry(ctx context.Context, tx db.Tx, me openapi_types.UUID, ws time.Time, in api.TimesheetEntryWrite, except *openapi_types.UUID) (entryIn, error) {
	e := entryIn{date: in.WorkDate.Time, project: in.ProjectId, est: in.EstimatedHours, act: in.ActualHours, title: strings.TrimSpace(in.Title)}
	if e.title == "" || len([]rune(e.title)) > 120 {
		return e, module.Invalid("/title", "invalid", "Give a title of up to 120 characters.")
	}
	if in.JiraRef != nil && strings.TrimSpace(*in.JiraRef) != "" {
		j := strings.ToUpper(strings.TrimSpace(*in.JiraRef))
		if !jira.MatchString(j) {
			return e, module.Invalid("/jiraRef", "invalid", "Write the Jira reference like KRT-1051.")
		}
		e.jira = &j
	}
	if err := quarter(in.EstimatedHours, "/estimatedHours"); err != nil {
		return e, err
	}
	if err := quarter(in.ActualHours, "/actualHours"); err != nil {
		return e, err
	}
	var err error
	if e.note, err = cleanNote(in.Note); err != nil {
		return e, err
	}
	r, err := weekRules(ctx, tx, me, ws)
	if err != nil {
		return e, err
	}
	if err := checkDone(in.DonePercent, r); err != nil {
		return e, err
	}
	e.done, e.showDone = in.DonePercent, r.DonePercentEnabled
	if e.date.Before(ws) || e.date.After(ws.AddDate(0, 0, 6)) {
		return e, module.Invalid("/workDate", "invalid", "Choose a day in this week.")
	}
	var assigned bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM project_assignments a JOIN projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id
		WHERE a.employee_id = $1 AND a.project_id = $2 AND p.status <> 'closed' AND a.start_date <= $3 AND (a.end_date IS NULL OR a.end_date >= $3))`,
		me, e.project, e.date).Scan(&assigned); err != nil {
		return e, err
	}
	if !assigned {
		return e, module.Invalid("/projectId", "not_assigned", "You aren't assigned to this project on that day.")
	}
	var total float64
	if err := tx.QueryRow(ctx, `SELECT coalesce(sum(actual_hours), 0)::float8 FROM timesheet_entries WHERE employee_id = $1 AND work_date = $2 AND ($3::uuid IS NULL OR id <> $3)`,
		me, e.date, except).Scan(&total); err != nil {
		return e, err
	}
	if total+float64(e.act) > DailyLimit {
		return e, module.Invalid("/actualHours", "over_daily_limit",
			fmt.Sprintf("A day holds at most %d hours; %s already has %s.", DailyLimit, e.date.Format("Mon 2 Jan"), hoursText(total)))
	}
	return e, nil
}

func hoursText(h float64) string {
	return strings.TrimSuffix(strings.TrimSuffix(fmt.Sprintf("%.2f", h), "0"), ".0") + " h"
}

func readEntry(ctx context.Context, tx db.Tx, id openapi_types.UUID, showDone bool) (api.TimesheetEntry, error) {
	e, err := scanEntry(tx.QueryRow(ctx, `SELECT `+entryCols+entryFrom+` WHERE x.id = $1`, id), showDone)
	if errors.Is(err, pgx.ErrNoRows) {
		return e, module.NotFound()
	}
	return e, err
}

func (h *Handlers) AddTimesheetEntry(ctx context.Context, req api.AddTimesheetEntryRequestObject) (api.AddTimesheetEntryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("timesheets: no body")
	}
	var out api.TimesheetEntry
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
		// A locked week says so before any check of the entry (CL-S12-1 #1).
		if _, status, err := weekID(ctx, tx, me, ws); err != nil {
			return err
		} else if !editable(status) {
			return locked(status)
		}
		e, err := checkEntry(ctx, tx, me, ws, *req.Body, nil)
		if err != nil {
			return err
		}
		week, err := openWeek(ctx, tx, b, me, ws)
		if err != nil {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, jira_ref, title, estimated_hours, actual_hours, note, done_percent)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`, b.TenantID, week, me, e.date, e.project, e.jira, e.title, e.est, e.act, e.note, e.done).Scan(&id); err != nil {
			return err
		}
		if out, err = readEntry(ctx, tx, id, e.showDone); err != nil {
			return err
		}
		return audit(ctx, tx, b, "timesheet.entry_added", "timesheet_entry", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddTimesheetEntry201JSONResponse{Body: out, Headers: api.AddTimesheetEntry201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Id)), Location: module.Location("/me/timesheet-entries/%s", out.Id)}}, nil
}

// ownEntry finds the caller's entry and its week, under the caller's lock; 404 otherwise.
func ownEntry(ctx context.Context, tx db.Tx, me, id openapi_types.UUID) (time.Time, string, error) {
	var ws time.Time
	var status string
	err := tx.QueryRow(ctx, `SELECT w.week_start, w.status FROM timesheet_entries x JOIN timesheet_weeks w ON w.tenant_id = x.tenant_id AND w.id = x.week_id
		WHERE x.id = $1 AND x.employee_id = $2`, id, me).Scan(&ws, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return ws, status, module.NotFound()
	}
	return ws, status, err
}

func (h *Handlers) ReplaceTimesheetEntry(ctx context.Context, req api.ReplaceTimesheetEntryRequestObject) (api.ReplaceTimesheetEntryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("timesheets: no body")
	}
	var out api.TimesheetEntry
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if err := lock(ctx, tx, me); err != nil {
			return err
		}
		ws, status, err := ownEntry(ctx, tx, me, req.EntryId)
		if err != nil {
			return err
		}
		if !editable(status) {
			return locked(status)
		}
		e, err := checkEntry(ctx, tx, me, ws, *req.Body, &req.EntryId)
		if err != nil {
			return err
		}
		// While the week hides Done %, a stored value is kept as it was.
		if _, err := tx.Exec(ctx, `UPDATE timesheet_entries SET work_date = $2, project_id = $3, jira_ref = $4, title = $5, estimated_hours = $6, actual_hours = $7,
			note = $8, done_percent = CASE WHEN $10::boolean THEN $9::smallint ELSE done_percent END WHERE id = $1`,
			req.EntryId, e.date, e.project, e.jira, e.title, e.est, e.act, e.note, e.done, e.showDone); err != nil {
			return err
		}
		if out, err = readEntry(ctx, tx, req.EntryId, e.showDone); err != nil {
			return err
		}
		return audit(ctx, tx, b, "timesheet.entry_updated", "timesheet_entry", req.EntryId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ReplaceTimesheetEntry200JSONResponse{Body: out}, nil
}

func (h *Handlers) DeleteTimesheetEntry(ctx context.Context, req api.DeleteTimesheetEntryRequestObject) (api.DeleteTimesheetEntryResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if err := lock(ctx, tx, me); err != nil {
			return err
		}
		_, status, err := ownEntry(ctx, tx, me, req.EntryId)
		if err != nil {
			return err
		}
		if !editable(status) {
			return locked(status)
		}
		if _, err := tx.Exec(ctx, `DELETE FROM timesheet_entries WHERE id = $1`, req.EntryId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "timesheet.entry_deleted", "timesheet_entry", req.EntryId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.DeleteTimesheetEntry204Response{}, nil
}

// ---- Copy and submit ----

func (h *Handlers) CopyPreviousTimesheetWeek(ctx context.Context, req api.CopyPreviousTimesheetWeekRequestObject) (api.CopyPreviousTimesheetWeekResponseObject, error) {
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
		prev, _, err := weekID(ctx, tx, me, ws.AddDate(0, 0, -7))
		if err != nil {
			return err
		}
		var n int
		if prev != nil {
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM timesheet_entries WHERE week_id = $1`, *prev).Scan(&n); err != nil {
				return err
			}
		}
		if n == 0 {
			return module.Conflict("nothing_to_copy", "Last week has no entries to copy.")
		}
		week, err := openWeek(ctx, tx, b, me, ws)
		if err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM timesheet_entries WHERE week_id = $1`, week).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return module.Conflict("week_not_empty", "This week already has entries, so last week isn't copied.")
		}
		// Same weekday, estimates kept, actual hours zero; projects not assigned on the new day are skipped.
		if _, err := tx.Exec(ctx, `INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, jira_ref, title, estimated_hours, actual_hours)
			SELECT x.tenant_id, $2, x.employee_id, x.work_date + 7, x.project_id, x.jira_ref, x.title, x.estimated_hours, 0
			  FROM timesheet_entries x JOIN projects p ON p.tenant_id = x.tenant_id AND p.id = x.project_id
			 WHERE x.week_id = $1 AND p.status <> 'closed'
			   AND EXISTS (SELECT 1 FROM project_assignments a WHERE a.employee_id = x.employee_id AND a.project_id = x.project_id
			               AND a.start_date <= x.work_date + 7 AND (a.end_date IS NULL OR a.end_date >= x.work_date + 7))
			 ORDER BY x.work_date, x.created_at, x.id`, *prev, week); err != nil {
			return err
		}
		if out, err = readWeek(ctx, tx, week); err != nil {
			return err
		}
		return audit(ctx, tx, b, "timesheet.week_copied", "timesheet_week", week.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CopyPreviousTimesheetWeek200JSONResponse{Body: out}, nil
}

func (h *Handlers) SubmitTimesheetWeek(ctx context.Context, req api.SubmitTimesheetWeekRequestObject) (api.SubmitTimesheetWeekResponseObject, error) {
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
		id, status, err := weekID(ctx, tx, me, ws)
		if err != nil {
			return err
		}
		var n int
		if id != nil {
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM timesheet_entries WHERE week_id = $1`, *id).Scan(&n); err != nil {
				return err
			}
		}
		if n == 0 {
			return module.Conflict("empty_week", "Add at least one entry before submitting the week.")
		}
		if !editable(status) {
			return locked(status)
		}
		r, err := weekRules(ctx, tx, me, ws)
		if err != nil {
			return err
		}
		if err := checkNotes(ctx, tx, *id, r); err != nil {
			return err
		}
		approver, err := leave.Approver(ctx, tx, me)
		if err != nil {
			return err
		}
		if approver == nil {
			return module.Conflict("no_approver", "Nobody can approve your timesheet yet. Ask HR to set your reporting manager.")
		}
		var apr openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
			VALUES ($1, $2, $3, $4) RETURNING id`, b.TenantID, RequestType, *id, b.UserID).Scan(&apr); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`,
			b.TenantID, apr, *approver); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = $2, decision_comment = NULL, submitted_at = now() WHERE id = $1`,
			*id, apr); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "timesheet.submitted", Users: []string{approver.String()}, Email: true}); err != nil {
			return err
		}
		if out, err = readWeek(ctx, tx, *id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "timesheet.week_submitted", "timesheet_week", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SubmitTimesheetWeek200JSONResponse{Body: out}, nil
}

// ---- Decisions (through the approvals package) ----

// Lock takes the row lock on the week behind an approval request before the approval rows
// change.
func Lock(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM timesheet_weeks WHERE approval_request_id = $1 FOR NO KEY UPDATE`, approvalRequest)
	return err
}

// Settle records the approver's decision on the week behind an approval request: approved
// locks it; rejected returns it to the employee with the reason.
func Settle(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID, approved bool, comment *string) error {
	status := "rejected"
	if approved {
		status = "approved"
	}
	tag, err := tx.Exec(ctx, `UPDATE timesheet_weeks SET status = $2, decision_comment = $3 WHERE approval_request_id = $1 AND status = 'submitted'`,
		approvalRequest, status, comment)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("settle timesheet_weeks: %d submitted weeks for approval request %s", tag.RowsAffected(), approvalRequest)
	}
	return nil
}
