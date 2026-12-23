package timesheets

// The timesheet deadline and rules (IMP-160; owner decision 2026-12-16 item 15, BR-TIM-001). The
// settings (area timesheets) belong to an org admin or HR, versioned and lockable through the policy
// settings framework (IMP-152); a change applies to weeks starting after the company's current week.
// A week follows the rules in force when it started, or those it was submitted under
// (app.timesheet_rules); the database flags late submissions, checks the daily note at submission
// and reopens approved weeks (app.reopen_timesheet_week); the worker reminds unsubmitted weeks.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetTimesheetSettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateTimesheetSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitReopenTimesheetWeekResponse(w http.ResponseWriter) error     { return x.Write(w) }

// rulesFor reads the rules a week starting ws follows: version (a submitted or approved week's)
// or, when nil, the version in force on its Monday.
func rulesFor(ctx context.Context, tx db.Tx, ws time.Time, version *int) (api.TimesheetRules, error) {
	var r api.TimesheetRules
	var note float64
	err := tx.QueryRow(ctx, `SELECT (r->>'version')::int, (r->>'deadline_at')::timestamptz, (r->>'note_above_hours')::float8,
		(r->>'done_percent_enabled')::boolean, (r->>'reopen_enabled')::boolean FROM app.timesheet_rules($1, $2) r`, ws, version).
		Scan(&r.Version, &r.DeadlineAt, &note, &r.DonePercentEnabled, &r.ReopenEnabled)
	r.NoteAboveHours, r.DeadlineAt = float32(note), r.DeadlineAt.UTC()
	return r, err
}

// weekRules reads the rules of the caller's week starting ws (a saved week's own, else the version
// in force on its Monday).
func weekRules(ctx context.Context, tx db.Tx, me openapi_types.UUID, ws time.Time) (api.TimesheetRules, error) {
	var version *int
	err := tx.QueryRow(ctx, `SELECT CASE WHEN status IN ('submitted', 'approved') THEN rules_version END FROM timesheet_weeks WHERE employee_id = $1 AND week_start = $2`,
		me, ws).Scan(&version)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return api.TimesheetRules{}, err
	}
	return rulesFor(ctx, tx, ws, version)
}

// checkNotes refuses a submission while a day's actual hours exceed the threshold and none of its
// entries has a note (the database checks again at submission).
func checkNotes(ctx context.Context, tx db.Tx, week openapi_types.UUID, r api.TimesheetRules) error {
	rows, err := tx.Query(ctx, `SELECT work_date, sum(actual_hours)::float8 FROM timesheet_entries WHERE week_id = $1
		GROUP BY work_date HAVING sum(actual_hours) > $2 AND NOT bool_or(note IS NOT NULL) ORDER BY work_date`, week, r.NoteAboveHours)
	if err != nil {
		return err
	}
	defer rows.Close()
	var days []string
	for rows.Next() {
		var d time.Time
		var h float64
		if err := rows.Scan(&d, &h); err != nil {
			return err
		}
		days = append(days, fmt.Sprintf("%s (%s)", d.Format("Mon 2 Jan"), hoursText(h)))
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if len(days) > 0 {
		return module.Invalid("/entries", "note_required",
			fmt.Sprintf("A day over %s needs a note on one of its entries: %s.", hoursText(float64(r.NoteAboveHours)), strings.Join(days, ", ")))
	}
	return nil
}

// cleanNote trims a note; blank is no note.
func cleanNote(n *string) (*string, error) {
	if n == nil || strings.TrimSpace(*n) == "" {
		return nil, nil
	}
	s := strings.TrimSpace(*n)
	if utf8.RuneCountInString(s) > 500 {
		return nil, module.Invalid("/note", "invalid", "Keep the note to 500 characters.")
	}
	return &s, nil
}

// checkDone takes a Done % only while the week's rules show it.
func checkDone(d *int, r api.TimesheetRules) error {
	if d == nil {
		return nil
	}
	if !r.DonePercentEnabled {
		return module.Invalid("/donePercent", "done_percent_off", "Done % is not used for this week.")
	}
	if *d < 0 || *d > 100 {
		return module.Invalid("/donePercent", "invalid", "Give a Done % from 0 to 100.")
	}
	return nil
}

// ---- Reopening ----

func (h *Handlers) ReopenTimesheetWeek(ctx context.Context, req api.ReopenTimesheetWeekRequestObject) (api.ReopenTimesheetWeekResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("timesheets: no body")
	}
	var out api.TimesheetWeek
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var emp openapi_types.UUID
		var ws time.Time
		// Row security: a week the caller cannot see is absent.
		err := tx.QueryRow(ctx, `SELECT employee_id, week_start FROM timesheet_weeks WHERE id = $1`, req.WeekId).Scan(&emp, &ws)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if err := lock(ctx, tx, emp); err != nil {
			return err
		}
		// The week as the caller sees it before reopening: an approver who does not manage the
		// employee no longer sees the draft afterwards (row security), so it answers from this.
		before, err := readWeek(ctx, tx, req.WeekId)
		if err != nil {
			return err
		}
		var res string
		if err := tx.QueryRow(ctx, `SELECT app.reopen_timesheet_week($1, $2)`, req.WeekId, req.Body.Reason).Scan(&res); err != nil {
			return err
		}
		switch res {
		case "reopened":
		case "not_found":
			return module.NotFound()
		case "not_approved":
			return module.Conflict("not_approved", "Only an approved week can be reopened.")
		case "not_approver":
			return module.Refuse(httpx.Forbidden())
		case "reopen_off":
			return module.Conflict("reopen_off", "Your company does not allow reopening this week.")
		case "reason":
			return module.Invalid("/reason", "length", "Give a reason of 3 to 500 characters.")
		default:
			return fmt.Errorf("timesheets: reopen answered %q", res)
		}
		var visible bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM timesheet_weeks WHERE id = $1)`, req.WeekId).Scan(&visible); err != nil {
			return err
		}
		if visible {
			out, err = readWeek(ctx, tx, req.WeekId)
		} else {
			out, err = reopenedView(ctx, tx, before, emp, ws, strings.TrimSpace(req.Body.Reason))
		}
		if err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "timesheet.reopened", Employees: []string{emp.String()},
			Params: map[string]string{"date": module.DateTitle(ws)}, Email: true}); err != nil {
			return err
		}
		// Reopened by HR rather than a decider: app.reopen_timesheet_week tells the deciders (D-44).
		return db.RecordAuditDetails(ctx, tx, b, "timesheet.week_reopened", "timesheet_week", req.WeekId.String(), httpx.RequestIDFrom(ctx),
			map[string]string{"week": ws.Format(time.DateOnly)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ReopenTimesheetWeek200JSONResponse{Body: out}, nil
}

// reopenedView is the week just reopened, built from the caller's view before it, for a caller who
// can no longer read the draft: back to draft with no request or decision, the rules in force for
// its Monday, and who reopened it and why.
func reopenedView(ctx context.Context, tx db.Tx, w api.TimesheetWeek, emp openapi_types.UUID, ws time.Time, reason string) (api.TimesheetWeek, error) {
	var by string
	if err := tx.QueryRow(ctx, `SELECT coalesce((SELECT display_name FROM users WHERE id = app.current_user_id()), '')`).Scan(&by); err != nil {
		return w, err
	}
	w.Status, w.ApprovalRequestId, w.DecisionComment, w.CanReopen = api.TimesheetStatusDraft, nil, nil, false
	w.Reopened = &api.TimesheetReopened{At: time.Now().UTC(), By: by, Reason: reason}
	var err error
	if w.Rules, err = rulesFor(ctx, tx, ws, nil); err != nil {
		return w, err
	}
	w.Overdue = time.Now().After(w.Rules.DeadlineAt)
	if !w.Rules.DonePercentEnabled {
		for i := range w.Entries {
			w.Entries[i].DonePercent = nil
		}
	}
	w.Approver, err = approverName(ctx, tx, emp, nil)
	return w, err
}

// ---- Settings ----

func needSettings(ctx context.Context, tx db.Tx) error {
	// Z-34b (owner decision D-23 (4)): its own permission, org admins and HR by default.
	return module.NeedAllBranches(ctx, tx, "timesheets.settings.manage")
}

func readSettings(ctx context.Context, tx db.Tx) (api.TimesheetSettings, time.Time, error) {
	var s api.TimesheetSettings
	var v, from time.Time
	var dw, ww, uw int
	var note float64
	// The source is the latest version's (IMP-152), else the area's default.
	err := tx.QueryRow(ctx, `SELECT s.deadline_weekday, to_char(s.deadline_time, 'HH24:MI'), s.week_reminder_enabled, s.week_reminder_weekday,
		to_char(s.week_reminder_time, 'HH24:MI'), s.due_reminder_enabled, s.due_reminder_weekday, to_char(s.due_reminder_time, 'HH24:MI'),
		s.note_above_hours::float8, s.reopen_enabled, s.done_percent_enabled, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.area = 'timesheets' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'timesheets')),
		app.policy_closed_through('timesheets') + 1
		FROM timesheet_settings s WHERE s.tenant_id = app.current_tenant_id()`).Scan(&dw, &s.DeadlineTime, &s.WeekReminderEnabled, &ww,
		&s.WeekReminderTime, &s.DueReminderEnabled, &uw, &s.DueReminderTime, &note, &s.ReopenEnabled, &s.DonePercentEnabled, &v, &s.Source, &from)
	s.DeadlineWeekday, s.WeekReminderWeekday, s.DueReminderWeekday = api.WeekdayIso(dw), api.WeekdayIso(ww), api.WeekdayIso(uw)
	s.NoteAboveHours, s.ChangesApplyFrom, s.Version = float32(note), openapi_types.Date{Time: from}, module.ETag(v)
	return s, v, err
}

func (h *Handlers) GetTimesheetSettings(ctx context.Context, _ api.GetTimesheetSettingsRequestObject) (api.GetTimesheetSettingsResponseObject, error) {
	var s api.TimesheetSettings
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needSettings(ctx, tx); err != nil {
			return err
		}
		var err error
		s, v, err = readSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetTimesheetSettings200JSONResponse{Body: s, Headers: api.GetTimesheetSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

var clock = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)

// validSettings checks a change before it is written (the database checks again).
func validSettings(in api.TimesheetSettingsPut) error {
	for _, d := range []struct {
		v     int
		field string
	}{{int(in.DeadlineWeekday), "/deadlineWeekday"}, {int(in.WeekReminderWeekday), "/weekReminderWeekday"}, {int(in.DueReminderWeekday), "/dueReminderWeekday"}} {
		if d.v < 1 || d.v > 7 {
			return module.Invalid(d.field, "invalid", "Choose a day from Monday to Sunday.")
		}
	}
	for _, c := range []struct{ v, field string }{{in.DeadlineTime, "/deadlineTime"}, {in.WeekReminderTime, "/weekReminderTime"}, {in.DueReminderTime, "/dueReminderTime"}} {
		if !clock.MatchString(c.v) {
			return module.Invalid(c.field, "invalid", "Give a time as HH:MM, from 00:00 to 23:59.")
		}
	}
	n := float64(in.NoteAboveHours)
	if n < 1 || n > 12 || n*4 != float64(int(n*4)) {
		return module.Invalid("/noteAboveHours", "invalid", "Give 1 to 12 hours in quarter hours (12: never).")
	}
	// HH:MM strings compare in time order.
	if in.DueReminderEnabled && (in.DueReminderWeekday > in.DeadlineWeekday ||
		(in.DueReminderWeekday == in.DeadlineWeekday && in.DueReminderTime >= in.DeadlineTime)) {
		return module.Invalid("/dueReminderTime", "after_deadline", "Send the reminder before the deadline.")
	}
	return nil
}

func (h *Handlers) UpdateTimesheetSettings(ctx context.Context, req api.UpdateTimesheetSettingsRequestObject) (api.UpdateTimesheetSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("timesheets: no body")
	}
	var s api.TimesheetSettings
	var v time.Time
	in := *req.Body
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needSettings(ctx, tx); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		if err := validSettings(in); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE timesheet_settings SET deadline_weekday = $2, deadline_time = $3::time, week_reminder_enabled = $4,
			week_reminder_weekday = $5, week_reminder_time = $6::time, due_reminder_enabled = $7, due_reminder_weekday = $8, due_reminder_time = $9::time,
			note_above_hours = $10, reopen_enabled = $11, done_percent_enabled = $12
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, int(in.DeadlineWeekday), in.DeadlineTime, in.WeekReminderEnabled,
			int(in.WeekReminderWeekday), in.WeekReminderTime, in.DueReminderEnabled, int(in.DueReminderWeekday), in.DueReminderTime,
			float64(in.NoteAboveHours), in.ReopenEnabled, in.DonePercentEnabled)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, v, err = readSettings(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), with this source.
		s.Source = "Company setting"
		return db.RecordAuditDetails(ctx, tx, b, "timesheet.settings_updated", "timesheet_settings", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{
				"deadline":           fmt.Sprintf("%d %s", in.DeadlineWeekday, in.DeadlineTime),
				"weekReminder":       fmt.Sprintf("%t %d %s", in.WeekReminderEnabled, in.WeekReminderWeekday, in.WeekReminderTime),
				"dueReminder":        fmt.Sprintf("%t %d %s", in.DueReminderEnabled, in.DueReminderWeekday, in.DueReminderTime),
				"noteAboveHours":     fmt.Sprint(in.NoteAboveHours),
				"reopenEnabled":      fmt.Sprint(in.ReopenEnabled),
				"donePercentEnabled": fmt.Sprint(in.DonePercentEnabled),
			})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateTimesheetSettings200JSONResponse{Body: s, Headers: api.UpdateTimesheetSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
