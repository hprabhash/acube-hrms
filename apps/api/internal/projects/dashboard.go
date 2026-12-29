package projects

// The project manager dashboard (IMP-131; PRJ-005, X-22) and the project settings it uses.
// A week on the projects the caller covers (projects.master.view or .manage: all scope, or the
// projects they manage): the people assigned that week, their utilisation against the working
// week less approved leave, flags, a six-week approval trend, hours against budget and the
// caller's own timesheet approvals. The people and hours come from definer functions
// (migration 00064) that apply the project scope; nothing names an entry or a leave reason.

import (
	"context"
	"errors"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// settingsSource names where the defaults come from: provisional, until the owner decides. The
// values are held once, in app.project_policy (40 h a week, 8 h a leave day, under 60%, over
// 110%, an approval waiting over 2 days).
const settingsSource = "Provisional default (IMP-131, owner directive 2026-12-13)"

const (
	trendWeeks    = 6
	weeksBack     = 52
	queueLimit    = 20
	timesheetType = "timesheet.week"
	wfhType       = "wfh.request" // D-61 (b): work-from-home requests share the queue
	// repeatWeeks: how far back a person's flag is followed to count its weeks in a row (D-61 (a)).
	repeatWeeks = 4
)

// policy is the company's settings or the provisional defaults (version 0).
type policy struct {
	weekly, leaveDay  float64
	under, over, wait int
	version           int
}

func loadPolicy(ctx context.Context, tx db.Tx, tenant string) (policy, error) {
	var p policy
	err := tx.QueryRow(ctx, `SELECT weekly_hours::float8, leave_day_hours::float8, under_percent, over_percent, approval_wait_days, version
		FROM app.project_policy($1)`, tenant).Scan(&p.weekly, &p.leaveDay, &p.under, &p.over, &p.wait, &p.version)
	return p, err
}

func (p policy) settings() api.ProjectSettings {
	out := api.ProjectSettings{WeeklyHours: p.weekly, LeaveDayHours: p.leaveDay, UnderUtilisationPercent: p.under, OverUtilisationPercent: p.over,
		ApprovalWaitDays: p.wait, IsDefault: p.version == 0, Source: "Company setting", Version: versionTag(p.version)}
	if out.IsDefault {
		out.Source = settingsSource
	}
	return out
}

func versionTag(v int) string { return `"` + strconv.Itoa(v) + `"` }

// parseSettingsVersion reads an If-Match written by versionTag ("0" for the defaults); a
// malformed one is stale (412).
func parseSettingsVersion(ifMatch string) (int, error) {
	n, err := strconv.Atoi(strings.Trim(strings.TrimPrefix(strings.TrimSpace(ifMatch), "W/"), `"`))
	if err != nil || n < 0 {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return n, nil
}

// GetProjectSettings answers holders of projects.master.view.
func (h *Handlers) GetProjectSettings(ctx context.Context, _ api.GetProjectSettingsRequestObject) (api.GetProjectSettingsResponseObject, error) {
	var out api.ProjectSettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, masterView); err != nil {
			return err
		}
		p, err := loadPolicy(ctx, tx, b.TenantID)
		out = p.settings()
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetProjectSettings200JSONResponse{Body: out, Headers: api.GetProjectSettings200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// halfHours: a value in half hours from lo to hi.
func halfHours(v, lo, hi float64) bool { return v >= lo && v <= hi && v*2 == math.Trunc(v*2) }

// checkProjectSettings answers 422 on the first field in error.
func checkProjectSettings(in api.ProjectSettingsInput) error {
	switch {
	case !halfHours(in.WeeklyHours, 1, 100):
		return module.Invalid("/weeklyHours", "range", "Enter 1 to 100 hours, in half hours.")
	case !halfHours(in.LeaveDayHours, 0.5, 24):
		return module.Invalid("/leaveDayHours", "range", "Enter 0.5 to 24 hours, in half hours.")
	case in.UnderUtilisationPercent < 1 || in.UnderUtilisationPercent > 99:
		return module.Invalid("/underUtilisationPercent", "range", "Choose from 1 to 99.")
	case in.OverUtilisationPercent < 101 || in.OverUtilisationPercent > 300:
		return module.Invalid("/overUtilisationPercent", "range", "Choose from 101 to 300.")
	case in.ApprovalWaitDays < 1 || in.ApprovalWaitDays > 30:
		return module.Invalid("/approvalWaitDays", "range", "Choose from 1 to 30.")
	}
	return nil
}

// UpdateProjectSettings is for all-branch holders of projects.master.manage.
func (h *Handlers) UpdateProjectSettings(ctx context.Context, req api.UpdateProjectSettingsRequestObject) (api.UpdateProjectSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	in := *req.Body
	var out api.ProjectSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, masterManage); err != nil {
			return err
		}
		want, err := parseSettingsVersion(req.Params.IfMatch)
		if err != nil {
			return err
		}
		var version int
		err = tx.QueryRow(ctx, `SELECT version FROM project_settings FOR NO KEY UPDATE`).Scan(&version)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if version != want {
			return module.Refuse(httpx.StaleVersion())
		}
		if err := checkProjectSettings(in); err != nil {
			return err
		}
		// The write itself checks the version (Codex IMP-131, High): from the defaults it inserts
		// only if no row exists, so a racing first save waits on the key and then writes nothing;
		// otherwise it updates only the version read. Nothing written is stale (412).
		q := `UPDATE project_settings SET weekly_hours = $2, leave_day_hours = $3, under_percent = $4, over_percent = $5, approval_wait_days = $6
			WHERE tenant_id = $1 AND version = $7`
		if want == 0 {
			q = `INSERT INTO project_settings (tenant_id, weekly_hours, leave_day_hours, under_percent, over_percent, approval_wait_days)
				SELECT $1, $2, $3, $4, $5, $6 WHERE $7::int = 0
				ON CONFLICT (tenant_id) DO NOTHING`
		}
		tag, err := tx.Exec(ctx, q, b.TenantID, in.WeeklyHours, in.LeaveDayHours, in.UnderUtilisationPercent, in.OverUtilisationPercent, in.ApprovalWaitDays, want)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return module.Refuse(httpx.StaleVersion())
		}
		p, err := loadPolicy(ctx, tx, b.TenantID)
		if err != nil {
			return err
		}
		out = p.settings()
		return audit(ctx, tx, b, "project.settings_updated", "project_settings", "")
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UpdateProjectSettings200JSONResponse{Body: out, Headers: api.UpdateProjectSettings200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

var isoWeekRE = regexp.MustCompile(`^(\d{4})-W(\d{2})$`)

// mondayOfISOWeek is the Monday of an ISO week such as 2026-W48, or false when there is none.
func mondayOfISOWeek(s string) (time.Time, bool) {
	m := isoWeekRE.FindStringSubmatch(s)
	if m == nil {
		return time.Time{}, false
	}
	y, _ := strconv.Atoi(m[1])
	n, _ := strconv.Atoi(m[2])
	jan4 := time.Date(y, time.January, 4, 0, 0, 0, 0, time.UTC)
	monday := jan4.AddDate(0, 0, -int((jan4.Weekday()+6)%7)+7*(n-1))
	if yy, nn := monday.ISOWeek(); yy != y || nn != n {
		return time.Time{}, false
	}
	return monday, true
}

func isoWeekOf(d time.Time) string {
	y, w := d.ISOWeek()
	return strconv.Itoa(y) + "-W" + pad(w)
}

func pad(n int) string {
	if n < 10 {
		return "0" + strconv.Itoa(n)
	}
	return strconv.Itoa(n)
}

func hours(v float64) api.Hours { return strconv.FormatFloat(math.Round(v*100)/100, 'f', 2, 64) }

func percentOf(part, whole float64) int { return int(math.Round(part * 100 / whole)) }

func date(t time.Time) openapi_types.Date { return openapi_types.Date{Time: t} }

// GetPmDashboard answers holders of projects.master.view, for the projects they cover.
func (h *Handlers) GetPmDashboard(ctx context.Context, req api.GetPmDashboardRequestObject) (api.GetPmDashboardResponseObject, error) {
	out := api.PmDashboard{People: []api.PmPerson{}, Flags: []api.PmFlag{}, Projects: []api.PmProject{}, Queue: []api.PmApproval{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, masterView); err != nil {
			return err
		}
		var today time.Time
		if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = $1`, b.TenantID).Scan(&today); err != nil {
			return err
		}
		thisWeek := today.AddDate(0, 0, -int((today.Weekday()+6)%7))
		w := thisWeek.AddDate(0, 0, -7)
		if req.Params.Week != nil {
			var ok bool
			if w, ok = mondayOfISOWeek(*req.Params.Week); !ok || w.After(thisWeek) || w.Before(thisWeek.AddDate(0, 0, -7*weeksBack)) {
				return module.Invalid("/week", "out_of_range", "Choose this week or one of the 52 weeks before it, as 2026-W48.")
			}
		}
		sunday := w.AddDate(0, 0, 6)
		out.Week.IsoWeek, out.Week.Start, out.Week.End, out.Week.Ended = isoWeekOf(w), date(w), date(sunday), sunday.Before(today)
		p, err := loadPolicy(ctx, tx, b.TenantID)
		if err != nil {
			return err
		}
		out.Settings = p.settings()
		if err := teamWeek(ctx, tx, &out, p, w); err != nil {
			return err
		}
		if err := projectsWeek(ctx, tx, &out, w); err != nil {
			return err
		}
		if err := trend(ctx, tx, &out, w); err != nil {
			return err
		}
		if err := approvalQueue(ctx, tx, &out, b, today); err != nil {
			return err
		}
		if out.MyActions, err = myActions(ctx, tx, b); err != nil {
			return err
		}
		run, err := repeats(ctx, tx, &out, p, w)
		if err != nil {
			return err
		}
		flags(&out, p, run)
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPmDashboard200JSONResponse{Body: out}, nil
}

// teamWeek fills the people and the team KPIs from app.pm_team_week. Available hours are the
// working week less approved leave days at the leave day's hours, never below zero; utilisation
// is shown only for a submitted or approved week with hours available.
func teamWeek(ctx context.Context, tx db.Tx, out *api.PmDashboard, p policy, w time.Time) error {
	rows, err := tx.Query(ctx, `SELECT employee_id, employee_code, display_name, week_status, logged_hours::float8, leave_days::float8
		FROM app.pm_team_week($1) ORDER BY display_name, employee_code`, w)
	if err != nil {
		return err
	}
	defer rows.Close()
	type raw struct {
		r   api.PmPerson
		hrs *float64
	}
	var read []raw
	for rows.Next() {
		var x raw
		var status string
		if err := rows.Scan(&x.r.Employee.Id, &x.r.Employee.EmployeeCode, &x.r.Employee.DisplayName, &status, &x.hrs, &x.r.LeaveDays); err != nil {
			return err
		}
		x.r.TimesheetStatus = api.TimesheetWeekStatus(status)
		read = append(read, x)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	ids := make([]openapi_types.UUID, len(read))
	for i, x := range read {
		ids[i] = x.r.Employee.Id
	}
	shares, err := workPercents(ctx, tx, ids)
	if err != nil {
		return err
	}
	var logged, available float64
	for _, x := range read {
		r, hrs := x.r, x.hrs
		r.WorkPercent = shares[r.Employee.Id]
		// D-61 (c): a part-time week is the share of the full one.
		avail := math.Max(0, (p.weekly-r.LeaveDays*p.leaveDay)*float64(r.WorkPercent)/100)
		r.AvailableHours = hours(avail)
		if hrs != nil {
			r.LoggedHours = module.Ptr(hours(*hrs))
			out.Kpis.SubmittedCount++
			logged += *hrs
			available += avail
			if avail > 0 {
				r.UtilisationPercent = module.Ptr(percentOf(*hrs, avail))
			}
		} else {
			out.Kpis.NotSubmittedCount++
		}
		out.People = append(out.People, r)
	}
	out.Kpis.TeamSize = len(out.People)
	out.Kpis.LoggedHours, out.Kpis.AvailableHours = hours(logged), hours(available)
	if available > 0 {
		out.Kpis.TeamUtilisationPercent = module.Ptr(percentOf(logged, available))
	}
	return nil
}

// projectsWeek fills the covered projects that are not closed, with their hours against budget
// to date and in the month the week starts in.
func projectsWeek(ctx context.Context, tx db.Tx, out *api.PmDashboard, w time.Time) error {
	monthStart := time.Date(w.Year(), w.Month(), 1, 0, 0, 0, 0, time.UTC)
	monthEnd := monthStart.AddDate(0, 1, -1)
	out.Month.Start = date(monthStart)
	var approved, billable float64
	if err := tx.QueryRow(ctx, `SELECT coalesce(sum(approved_hours), 0)::float8, coalesce(sum(billable_hours), 0)::float8 FROM app.project_hours_between($1, $2)`,
		monthStart, monthEnd).Scan(&approved, &billable); err != nil {
		return err
	}
	out.Month.ApprovedHours, out.Month.BillableHours = hours(approved), hours(billable)
	rows, err := tx.Query(ctx, `SELECT p.id, p.code, p.name, c.id, c.code, c.name, p.status, coalesce(t.approved_hours, 0)::float8, p.estimated_hours::float8,
		p.warn_at_percent, p.end_date, coalesce(m.approved_hours, 0)::float8, p.id IN (SELECT app.bound_user_managed_projects())
		FROM projects p JOIN clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id
		LEFT JOIN app.project_hour_totals() t ON t.project_id = p.id
		LEFT JOIN app.project_hours_between($1, $2) m ON m.project_id = p.id
		WHERE p.status <> 'closed'
		  AND (app.bound_user_covers_project('`+masterView+`', p.manager_employee_id) OR app.bound_user_covers_project('`+masterManage+`', p.manager_employee_id))
		ORDER BY p.name, p.code`, monthStart, monthEnd)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var r api.PmProject
		var status string
		var approvedHours, month float64
		var estimate *float64
		var end *time.Time
		if err := rows.Scan(&r.Id, &r.Code, &r.Name, &r.Client.Id, &r.Client.Code, &r.Client.Name, &status, &approvedHours, &estimate, &r.WarnAtPercent, &end, &month, &r.ManagedByMe); err != nil {
			return err
		}
		r.Status, r.ApprovedHours, r.MonthApprovedHours, r.EndDate = api.ProjectStatus(status), hours(approvedHours), hours(month), apiDate(end)
		if estimate != nil {
			r.EstimatedHours = module.Ptr(hours(*estimate))
			if *estimate > 0 {
				used := percentOf(approvedHours, *estimate)
				r.UsedPercent, r.AtWarn = &used, used >= int(r.WarnAtPercent)
			}
		}
		if r.AtWarn {
			out.Kpis.ProjectsAtWarn++
		}
		out.Projects = append(out.Projects, r)
	}
	out.Kpis.ProjectCount = len(out.Projects)
	return rows.Err()
}

// trend fills the six weeks to w: submitted (pending plus approved), approved and pending hours
// on the covered projects.
func trend(ctx context.Context, tx db.Tx, out *api.PmDashboard, w time.Time) error {
	from := w.AddDate(0, 0, -7*(trendWeeks-1))
	byWeek := map[string][2]float64{}
	rows, err := tx.Query(ctx, `SELECT period_start, sum(approved_hours)::float8, sum(pending_hours)::float8
		FROM app.project_hour_series('week', $1, $2) GROUP BY period_start`, from, w.AddDate(0, 0, 6))
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var start time.Time
		var a, pnd float64
		if err := rows.Scan(&start, &a, &pnd); err != nil {
			return err
		}
		byWeek[start.Format(time.DateOnly)] = [2]float64{a, pnd}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for i := 0; i < trendWeeks; i++ {
		d := from.AddDate(0, 0, 7*i)
		v := byWeek[d.Format(time.DateOnly)]
		out.Trend = append(out.Trend, struct {
			ApprovedHours  api.Hours          `json:"approvedHours"`
			PendingHours   api.Hours          `json:"pendingHours"`
			SubmittedHours api.Hours          `json:"submittedHours"`
			WeekStart      openapi_types.Date `json:"weekStart"`
		}{ApprovedHours: hours(v[0]), PendingHours: hours(v[1]), SubmittedHours: hours(v[0] + v[1]), WeekStart: date(d)})
	}
	return nil
}

// approvalQueue fills the caller's pending timesheet and work-from-home steps (named, delegated
// or escalated to them, KL-129; D-61 (b)), oldest first, read under the caller's own row security
// (as the approvals inbox): a week and its hours, or a request's days, when the caller may read
// them, else null.
func approvalQueue(ctx context.Context, tx db.Tx, out *api.PmDashboard, b db.Binding, today time.Time) error {
	types := []string{timesheetType, wfhType}
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM approval_requests r
		WHERE r.status = 'pending' AND r.request_type = ANY ($2) AND EXISTS (SELECT 1 FROM approval_steps s WHERE s.approval_request_id = r.id
		      AND (s.approver_user_id = $1 OR app.approval_step_role(s.id) IN ('escalated', 'delegate')) AND s.status = 'pending')`, b.UserID, types).Scan(&out.Kpis.PendingApprovals); err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `SELECT r.id, r.request_type, u.display_name, w.week_start,
		  (SELECT sum(e.actual_hours) FROM timesheet_entries e WHERE e.tenant_id = w.tenant_id AND e.week_id = w.id)::float8,
		  f.start_date, f.end_date, f.days::int, r.submitted_at,
		  floor(extract(epoch FROM now() - r.submitted_at) / 86400)::int
		FROM approval_requests r
		JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.requested_by_user_id
		LEFT JOIN timesheet_weeks w ON r.request_type = '`+timesheetType+`' AND w.tenant_id = r.tenant_id AND w.id = r.subject_id
		LEFT JOIN work_from_home_requests f ON r.request_type = '`+wfhType+`' AND f.tenant_id = r.tenant_id AND f.id = r.subject_id
		WHERE r.status = 'pending' AND r.request_type = ANY ($2::text[]) AND EXISTS (SELECT 1 FROM approval_steps s WHERE s.approval_request_id = r.id
		      AND (s.approver_user_id = $1 OR app.approval_step_role(s.id) IN ('escalated', 'delegate')) AND s.status = 'pending')
		ORDER BY r.submitted_at, r.id LIMIT $3`, b.UserID, types, queueLimit)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var r api.PmApproval
		var kind string
		var week, from, to *time.Time
		var hrs *float64
		if err := rows.Scan(&r.RequestId, &kind, &r.RequestedBy, &week, &hrs, &from, &to, &r.Days, &r.SubmittedAt, &r.WaitingDays); err != nil {
			return err
		}
		r.Kind = api.PmApprovalKindTimesheetWeek
		if kind == wfhType {
			r.Kind = api.PmApprovalKindWorkFromHome
		}
		r.WeekStart, r.StartDate, r.EndDate = apiDate(week), apiDate(from), apiDate(to)
		if hrs != nil {
			r.Hours = module.Ptr(hours(*hrs))
		}
		out.Queue = append(out.Queue, r)
	}
	return rows.Err()
}

// myActions counts the caller's own timesheet actions in the company's current month: the weeks
// with an approval step they rejected (a week rejected twice counts once) and the questions they
// asked on entries. Both are rows the caller already reads: the steps they decided and the
// questions they asked.
func myActions(ctx context.Context, tx db.Tx, b db.Binding) (*api.PmMyActions, error) {
	var out api.PmMyActions
	var start time.Time
	err := tx.QueryRow(ctx, `SELECT m.start,
		  (SELECT count(DISTINCT r.subject_id) FROM approval_steps s
		     JOIN approval_requests r ON r.tenant_id = s.tenant_id AND r.id = s.approval_request_id
		    WHERE r.request_type = '`+timesheetType+`' AND s.status = 'rejected' AND s.decided_by_user_id = $1
		      AND s.decided_at >= m.since AND s.decided_at < m.until),
		  (SELECT count(*) FROM timesheet_queries q WHERE q.asked_by_user_id = $1 AND q.created_at >= m.since AND q.created_at < m.until)
		FROM (SELECT x.month::date AS start, x.month AT TIME ZONE x.timezone AS since, (x.month + interval '1 month') AT TIME ZONE x.timezone AS until
		        FROM (SELECT date_trunc('month', now() AT TIME ZONE t.timezone) AS month, t.timezone FROM tenants t WHERE t.id = $2) x) m`,
		b.UserID, b.TenantID).Scan(&start, &out.RejectedWeeks, &out.EntryQueries)
	out.MonthStart = date(start)
	return &out, err
}

// workPercents reads the employees' working shares (D-61 (c); migration 00248), 100 for anyone
// not answered.
func workPercents(ctx context.Context, tx db.Tx, ids []openapi_types.UUID) (map[openapi_types.UUID]int, error) {
	out := make(map[openapi_types.UUID]int, len(ids))
	for _, id := range ids {
		out[id] = 100
	}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := tx.Query(ctx, `SELECT employee_id, work_percent FROM app.employee_work_percents($1)`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id openapi_types.UUID
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		out[id] = n
	}
	return out, rows.Err()
}

// personKind is the person flag a week gives: a missing timesheet once the week is over (with
// hours available), else utilisation outside the bands; "" for none.
func personKind(r api.PmPerson, ended bool, p policy) api.PmFlagKind {
	switch {
	case r.LoggedHours == nil:
		if ended && r.AvailableHours != hours(0) {
			return "missing_timesheet"
		}
	case r.UtilisationPercent != nil && *r.UtilisationPercent > p.over:
		return "over_utilised"
	case r.UtilisationPercent != nil && *r.UtilisationPercent < p.under:
		return "under_utilised"
	}
	return ""
}

// repeats counts, for each person flagged in week w, the weeks in a row the same flag held,
// reading up to repeatWeeks-1 earlier (ended) weeks with the same team rules (D-61 (a)).
func repeats(ctx context.Context, tx db.Tx, out *api.PmDashboard, p policy, w time.Time) (map[openapi_types.UUID]int, error) {
	run := map[openapi_types.UUID]int{}
	want := map[openapi_types.UUID]api.PmFlagKind{}
	for _, r := range out.People {
		if k := personKind(r, out.Week.Ended, p); k != "" {
			run[r.Employee.Id], want[r.Employee.Id] = 1, k
		}
	}
	for back := 1; back < repeatWeeks && len(want) > 0; back++ {
		var prev api.PmDashboard
		if err := teamWeek(ctx, tx, &prev, p, w.AddDate(0, 0, -7*back)); err != nil {
			return nil, err
		}
		held := map[openapi_types.UUID]bool{}
		for _, r := range prev.People {
			if k, ok := want[r.Employee.Id]; ok && personKind(r, true, p) == k {
				held[r.Employee.Id] = true
			}
		}
		for id := range want {
			if held[id] {
				run[id]++
			} else {
				delete(want, id)
			}
		}
	}
	return run, nil
}

var flagOrder = map[api.PmFlagKind]int{"missing_timesheet": 0, "over_utilised": 1, "under_utilised": 2, "budget": 3, "approval_waiting": 4}

// flags derives the "needs your attention" list from the week: a timesheet not submitted once
// the week is over (for someone with hours available), utilisation outside the bands, a project
// at its warn level, and an approval waiting longer than the settings allow. Sorted by kind,
// then by name.
func flags(out *api.PmDashboard, p policy, run map[openapi_types.UUID]int) {
	for _, r := range out.People {
		id := r.Employee.Id
		k := personKind(r, out.Week.Ended, p)
		if k == "" {
			continue
		}
		f := api.PmFlag{Kind: k, Name: r.Employee.DisplayName, EmployeeId: &id}
		if k != "missing_timesheet" {
			f.Percent = r.UtilisationPercent
		}
		if n := run[id]; n > 1 {
			f.WeeksInARow = module.Ptr(n)
		}
		out.Flags = append(out.Flags, f)
	}
	for _, pr := range out.Projects {
		if pr.AtWarn {
			id := pr.Id
			out.Flags = append(out.Flags, api.PmFlag{Kind: "budget", Name: pr.Name, ProjectId: &id, Percent: pr.UsedPercent})
		}
	}
	for _, q := range out.Queue {
		if q.WaitingDays > p.wait {
			id, days := q.RequestId, q.WaitingDays
			out.Flags = append(out.Flags, api.PmFlag{Kind: "approval_waiting", Name: q.RequestedBy, RequestId: &id, Days: &days})
		}
	}
	sort.SliceStable(out.Flags, func(i, j int) bool {
		a, b := out.Flags[i], out.Flags[j]
		if flagOrder[a.Kind] != flagOrder[b.Kind] {
			return flagOrder[a.Kind] < flagOrder[b.Kind]
		}
		return a.Name < b.Name
	})
}
