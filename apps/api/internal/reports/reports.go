// Package reports serves the reports (RPT-001; S14, IMP-070): headcount, joiners and leavers,
// leave by type, attendance and timesheet hours. Each is computed on request in one query
// under the caller's binding, so the module tables' own policies apply, and is further limited
// to employees the caller's reports.view grant covers. Counts and sums only: no names of people.
// Provisional rules: a person is grouped and filtered by their position on the last day of the
// period; leave counts requests that start in the period; attrition is leavers over the
// average of opening and closing headcount. Saved reports (IMP-180, saved.go) run the same
// functions under the viewer's own binding.
package reports

import (
	"context"
	"fmt"
	"strconv"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// Handlers serve the reports. Store keeps the saved-report exports (Z-09b); without it an export
// answers 503.
type Handlers struct {
	module.Base
	Store storage.Storage
}

type problem struct{ module.Problem }

// Read is module.Base.Read with custom plans (NFR-004; IMP-387). A report's statements run again and
// again with periods from a week to a year. After five runs Postgres may switch a prepared statement
// to a generic plan, and for the timesheet reports that plan was some ten times slower (1.3 s to 14 s
// over a year at 2,000 people). Planning each run for its own period costs a few milliseconds.
func (h *Handlers) Read(ctx context.Context, fn func(context.Context, db.Tx, db.Binding) error) error {
	return h.Base.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := customPlans(ctx, tx); err != nil {
			return err
		}
		return fn(ctx, tx, b)
	})
}

// customPlans makes the transaction plan each statement for its own parameters.
func customPlans(ctx context.Context, tx db.Tx) error {
	_, err := tx.Exec(ctx, `SET LOCAL plan_cache_mode = force_custom_plan`)
	return err
}

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

// MaxDays is the longest period a report covers (RPT-004).
const MaxDays = 366

// need refuses with 403 unless the caller holds reports.view, the directory and every code; a code
// in allScope needs all branches (project billing, read company-wide only: 00022, D-26 (8)).
func need(ctx context.Context, tx db.Tx, codes ...string) error {
	for _, c := range append([]string{"reports.view", "employees.directory.view"}, codes...) {
		if err := module.Need(ctx, tx, c); err != nil {
			return err
		}
		if allScope[c] {
			var all bool
			if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, c).Scan(&all); err != nil {
				return err
			}
			if !all {
				return module.Refuse(httpx.Forbidden())
			}
		}
	}
	return nil
}

// allScope are the codes a report needs in all branches.
var allScope = map[string]bool{"projects.billing.view": true, "payroll.salary.view": true}

// moduleCodes are the read codes each report needs beyond reports.view and the directory.
var moduleCodes = map[api.SavedReportKey][]string{
	api.SavedReportKeyHeadcount:  nil,
	api.SavedReportKeyMovement:   nil,
	api.SavedReportKeyLeave:      {"leave.view"},
	api.SavedReportKeyAttendance: {"attendance.view"},
	api.SavedReportKeyTimesheets: {"timesheets.view", "projects.master.view"},
	// Z-26e (D-18 (6)): claims billable to a client project; the billing code, all branches.
	api.SavedReportKeyBillableExpenses: {"projects.master.view", "projects.billing.view"},
	// Z-36 (D-26 (8)): project income; the billing code, all branches.
	api.SavedReportKeyProjectIncome: {"projects.master.view", "projects.billing.view"},
	// Z-40b1 (D-24 (5)): utilisation reads timesheets and projects; assets the asset register; the help
	// desk report needs no code beyond reports.view, as it counts only the categories the caller handles.
	api.SavedReportKeyUtilisation: {"timesheets.view", "projects.master.view"},
	api.SavedReportKeyAssets:      {"assets.view"},
	api.SavedReportKeyHelpdesk:    nil,
	// Z-40b2 (D-24 (5), (6)): claim and advance amounts are money data, for all-branch payroll salary
	// readers (allScope), as payroll reads claims and loans (app.bound_user_reads_declarations). The
	// access review is checked by needFor: roles and accounts, not the directory.
	api.SavedReportKeyClaimsAdvances: {"payroll.salary.view"},
	api.SavedReportKeyAccessReview:   nil,
}

// needFor checks what a report needs: the access review the access codes, every other report
// reports.view, the directory and its module codes.
func needFor(ctx context.Context, tx db.Tx, key api.SavedReportKey) error {
	if key == api.SavedReportKeyAccessReview {
		return needAccess(ctx, tx)
	}
	return need(ctx, tx, moduleCodes[key]...)
}

// period checks from and to: to on or after from, at most MaxDays days counting both ends.
func period(from, to openapi_types.Date) error {
	if to.Time.Before(from.Time) {
		return module.Invalid("/to", "before_from", "The last day is on or after the first.")
	}
	if to.Time.Sub(from.Time) >= time.Duration(MaxDays)*24*time.Hour {
		return module.Invalid("/to", "too_long", fmt.Sprintf("A report covers at most %d days.", MaxDays))
	}
	return nil
}

// people is the CTE of employees a report may count, with their position on day $1 (or their
// last one before it): covered by reports.view both today and in their branch on day $1
// (CL-S14-1 #1), optionally in one branch or department. The cover is tested once per statement
// as a set (IMP-225's functions), not per person (Z-40a, D-24 (9)); an all-branch holder covers
// every branch, and a person with no position goes through the per-branch check as before.
//
// NFR-004 (IMP-387): the joiner and branch checks are the set versions (00246) of
// app.joiner_never_joined and app.bound_user_covers_branch, computed once a report rather than once
// an employee.
func people(s scope, args *[]any) string {
	branch, department := s.Branch, s.Department
	if s.Team {
		// Z-40c1 (D-24 (6)): a manager's team version counts their current direct reports only, placed
		// by their position on the report's last day; no branch or department filter applies.
		return `people AS (
	  SELECT e.id, e.joining_date, e.exit_date, pos.branch_id, pos.department_id
	    FROM employees e
	    LEFT JOIN LATERAL (SELECT p.branch_id, p.department_id FROM employee_positions p
	                        WHERE p.employee_id = e.id AND p.effective_from <= $1
	                        ORDER BY p.effective_from DESC LIMIT 1) pos ON true
	   WHERE e.id IN (SELECT app.bound_user_reports()) AND e.id NOT IN (SELECT app.never_joined_employees()))`
	}
	q := `people AS (
	  SELECT e.id, e.joining_date, e.exit_date, pos.branch_id, pos.department_id
	    FROM employees e
	    LEFT JOIN LATERAL (SELECT p.branch_id, p.department_id FROM employee_positions p
	                        WHERE p.employee_id = e.id AND p.effective_from <= $1
	                        ORDER BY p.effective_from DESC LIMIT 1) pos ON true
	   WHERE ((SELECT app.bound_user_all_scope('reports.view')) OR e.id IN (SELECT app.bound_user_covered_employees('reports.view')))
	     AND e.id NOT IN (SELECT app.never_joined_employees()) -- IMP-121: a joiner counts once HR confirms the joining
	     AND CASE WHEN (SELECT app.bound_user_all_scope('reports.view')) AND pos.branch_id IS NOT NULL THEN true
	              ELSE (SELECT app.bound_user_covers_branch('reports.view', NULL))
	                   OR pos.branch_id IN (SELECT app.bound_user_covered_branches('reports.view')) END`
	if branch != nil {
		*args = append(*args, uuid.UUID(*branch))
		q += fmt.Sprintf(" AND pos.branch_id = $%d", len(*args))
	}
	if department != nil {
		*args = append(*args, uuid.UUID(*department))
		q += fmt.Sprintf(" AND pos.department_id = $%d", len(*args))
	}
	return q + ")"
}

func ref(id *uuid.UUID, name *string) *api.Ref {
	if id == nil || name == nil {
		return nil
	}
	return &api.Ref{Id: *id, Name: *name}
}

const groups = `LEFT JOIN branches b ON b.id = pp.branch_id
	  LEFT JOIN departments d ON d.id = pp.department_id`

const groupOrder = `GROUP BY b.id, b.name, d.id, d.name ORDER BY b.name NULLS LAST, d.name NULLS LAST`

// scope is a report's branch and department filters, or a manager's team (Z-40c1).
type scope struct {
	Branch, Department *openapi_types.UUID
	Team               bool
}

// headcountOf is the headcount on a day, under the caller's binding.
func headcountOf(ctx context.Context, tx db.Tx, on openapi_types.Date, s scope) (api.HeadcountReport, error) {
	out := api.HeadcountReport{On: on, Rows: []api.HeadcountRow{}}
	args := []any{on.Time}
	// UX-A-033 (D-78 (8)): active leaves out the people on notice or on long leave that day.
	rows, err := tx.Query(ctx, `WITH `+people(s, &args)+`,
	  away AS (SELECT u.employee_id FROM app.report_unavailable_employees($1::date) u)
	  SELECT b.id, b.name, d.id, d.name, count(*)::int, count(*) FILTER (WHERE pp.id NOT IN (SELECT employee_id FROM away))::int
	    FROM people pp `+groups+`
	   WHERE pp.joining_date <= $1 AND (pp.exit_date IS NULL OR pp.exit_date >= $1)
	  `+groupOrder, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var bid, did *uuid.UUID
		var bname, dname *string
		var r api.HeadcountRow
		if err := rows.Scan(&bid, &bname, &did, &dname, &r.Total, &r.Active); err != nil {
			return out, err
		}
		r.Branch, r.Department = ref(bid, bname), ref(did, dname)
		out.Total += r.Total
		out.Active += r.Active
		out.Rows = append(out.Rows, r)
	}
	return out, rows.Err()
}

func (h *Handlers) GetHeadcountReport(ctx context.Context, req api.GetHeadcountReportRequestObject) (api.GetHeadcountReportResponseObject, error) {
	p := req.Params
	var out api.HeadcountReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := need(ctx, tx); err != nil {
			return err
		}
		var err error
		out, err = headcountOf(ctx, tx, p.On, scope{Branch: p.BranchId, Department: p.DepartmentId})
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetHeadcountReport200JSONResponse{Body: out}, nil
}

// movementOf is joiners and leavers over a checked period, under the caller's binding.
// Owner decision D-24 (2) (Z-40a): attrition is leavers over the average of opening and closing
// headcount, for the period, each month of it and the 12 months to its last day; leavers who
// resigned are voluntary and every other leaver involuntary (app.report_voluntary_leavers).
func movementOf(ctx context.Context, tx db.Tx, from, to openapi_types.Date, s scope) (api.MovementReport, error) {
	out := api.MovementReport{From: from, To: to, Months: []api.MovementMonth{}}
	rollFrom := to.Time.AddDate(-1, 0, 1)
	args := []any{to.Time, from.Time, rollFrom}
	cte := `WITH ` + people(s, &args) + `,
	  vol AS (SELECT v AS id FROM app.report_voluntary_leavers(least($2::date, $3::date), $1::date) v)`
	// counts over [a, b] as opening, closing, joiners, leavers, voluntary leavers.
	counts := func(a, b string) string {
		return `count(*) FILTER (WHERE joining_date <= ` + a + ` AND (exit_date IS NULL OR exit_date >= ` + a + `))::int,
	         count(*) FILTER (WHERE joining_date <= ` + b + ` AND (exit_date IS NULL OR exit_date >= ` + b + `))::int,
	         count(*) FILTER (WHERE joining_date BETWEEN ` + a + ` AND ` + b + `)::int,
	         count(*) FILTER (WHERE exit_date BETWEEN ` + a + ` AND ` + b + `)::int,
	         count(*) FILTER (WHERE exit_date BETWEEN ` + a + ` AND ` + b + ` AND id IN (SELECT id FROM vol))::int`
	}
	var vol, rollJoiners, rollVol int
	r := &out.Rolling12
	if err := tx.QueryRow(ctx, cte+`
	  SELECT `+counts("$2::date", "$1::date")+`, `+counts("$3::date", "$1::date")+`
	    FROM people`, args...).Scan(&out.Opening, &out.Closing, &out.Joiners, &out.Leavers, &vol,
		&r.Opening, &r.Closing, &rollJoiners, &r.Leavers, &rollVol); err != nil {
		return out, err
	}
	out.VoluntaryLeavers, out.InvoluntaryLeavers = vol, out.Leavers-vol
	r.From, r.To = openapi_types.Date{Time: rollFrom}, to
	r.VoluntaryLeavers, r.InvoluntaryLeavers = rollVol, r.Leavers-rollVol
	r.AttritionPercent = Attrition(r.Leavers, r.Opening, r.Closing)
	rows, err := tx.Query(ctx, cte+`
	  SELECT to_char(g.m, 'YYYY-MM'), `+counts("b.a", "b.z")+`
	    FROM generate_series(date_trunc('month', $2::date)::date, $1::date, interval '1 month') g(m)
	   CROSS JOIN LATERAL (SELECT greatest(g.m::date, $2::date) AS a, least((g.m + interval '1 month')::date - 1, $1::date) AS z) b
	   LEFT JOIN people ON true
	   GROUP BY g.m, b.a, b.z
	   ORDER BY g.m`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var m api.MovementMonth
		var v int
		if err := rows.Scan(&m.Month, &m.Opening, &m.Closing, &m.Joiners, &m.Leavers, &v); err != nil {
			return out, err
		}
		m.VoluntaryLeavers, m.InvoluntaryLeavers = v, m.Leavers-v
		m.AttritionPercent = Attrition(m.Leavers, m.Opening, m.Closing)
		out.Months = append(out.Months, m)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.AttritionPercent = Attrition(out.Leavers, out.Opening, out.Closing)
	return out, nil
}

func (h *Handlers) GetMovementReport(ctx context.Context, req api.GetMovementReportRequestObject) (api.GetMovementReportResponseObject, error) {
	p := req.Params
	var out api.MovementReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := need(ctx, tx); err != nil {
			return err
		}
		if err := period(p.From, p.To); err != nil {
			return err
		}
		var err error
		out, err = movementOf(ctx, tx, p.From, p.To, scope{Branch: p.BranchId, Department: p.DepartmentId})
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMovementReport200JSONResponse{Body: out}, nil
}

// Attrition is leavers over the average of opening and closing headcount, as a percentage to
// two places (owner decision D-24 (2)); nil when there is nobody to divide by.
func Attrition(leavers, opening, closing int) *string {
	if opening+closing == 0 {
		return nil
	}
	// leavers / ((opening + closing) / 2) * 100, rounded half up at two places, in integers.
	hundredths := (leavers*20000*2 + (opening + closing)) / (2 * (opening + closing))
	s := strconv.Itoa(hundredths/100) + "." + fmt.Sprintf("%02d", hundredths%100)
	return &s
}

// leaveOf is leave by type over a checked period, under the caller's binding: requests with a
// day in the period, counting only their days inside it (owner decision D-24 (3), Z-40a); the
// database splits the few that cross the period's ends (app.report_leave_days_inside).
func leaveOf(ctx context.Context, tx db.Tx, from, to openapi_types.Date, s scope) (api.LeaveReport, error) {
	out := api.LeaveReport{From: from, To: to, Rows: []api.LeaveReportRow{}}
	args := []any{to.Time, from.Time}
	rows, err := tx.Query(ctx, `WITH `+people(s, &args)+`
	  SELECT t.id, t.code, t.name, t.paid,
	         coalesce(sum(CASE WHEN r.start_date >= $2 AND r.end_date <= $1 THEN r.days
	                           ELSE app.report_leave_days_inside(r.id, $2, $1) END) FILTER (WHERE r.status = 'approved'), 0)::float8,
	         count(*) FILTER (WHERE r.status = 'approved')::int,
	         count(*) FILTER (WHERE r.status = 'pending')::int,
	         count(DISTINCT r.employee_id) FILTER (WHERE r.status = 'approved')::int
	    FROM leave_requests r
	    JOIN people pp ON pp.id = r.employee_id
	    JOIN leave_types t ON t.id = r.leave_type_id
	   WHERE r.start_date <= $1 AND r.end_date >= $2 AND r.status IN ('approved', 'pending')
	   GROUP BY t.id, t.code, t.name, t.paid
	   ORDER BY t.code`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var r api.LeaveReportRow
		if err := rows.Scan(&r.LeaveType.Id, &r.LeaveType.Code, &r.LeaveType.Name, &r.LeaveType.Paid,
			&r.ApprovedDays, &r.ApprovedRequests, &r.PendingRequests, &r.People); err != nil {
			return out, err
		}
		out.Rows = append(out.Rows, r)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.Crowding, err = crowdingOf(ctx, tx, from, to, s)
	return out, err
}

// crowdingOf is UX-A-035 (D-78 (2)): for each branch in scope, its busiest working day in the
// period (weekly off days left out) by the share of its active people on approved leave that day,
// the earliest when several tie; listed when that share reaches the leave settings' percentage.
// People are placed by their position on the period's last day, as in the other reports.
func crowdingOf(ctx context.Context, tx db.Tx, from, to openapi_types.Date, s scope) (api.LeaveCrowding, error) {
	out := api.LeaveCrowding{Branches: []api.LeaveCrowdedBranch{}}
	if err := tx.QueryRow(ctx, `SELECT crowd_warn_percent FROM leave_settings`).Scan(&out.ThresholdPercent); err != nil {
		return out, err
	}
	args := []any{to.Time, from.Time, out.ThresholdPercent}
	rows, err := tx.Query(ctx, `WITH `+people(s, &args)+`,
	  days AS (SELECT g::date AS d FROM generate_series($2::date, $1::date, interval '1 day') g
	            WHERE NOT extract(isodow FROM g)::smallint = ANY (coalesce((SELECT weekly_off_days FROM leave_settings), '{}'::smallint[]))),
	  staff AS (SELECT pp.branch_id, days.d, count(*)::int AS n FROM people pp
	              JOIN days ON pp.joining_date <= days.d AND (pp.exit_date IS NULL OR pp.exit_date >= days.d)
	             WHERE pp.branch_id IS NOT NULL GROUP BY pp.branch_id, days.d),
	  away AS (SELECT pp.branch_id, days.d, count(DISTINCT r.employee_id)::int AS n FROM leave_requests r
	             JOIN people pp ON pp.id = r.employee_id
	             JOIN days ON days.d BETWEEN r.start_date AND r.end_date
	            WHERE r.status = 'approved' AND r.start_date <= $1 AND r.end_date >= $2 AND pp.branch_id IS NOT NULL
	            GROUP BY pp.branch_id, days.d),
	  ranked AS (SELECT a.branch_id, a.d, a.n, st.n AS hc,
	                    row_number() OVER (PARTITION BY a.branch_id ORDER BY a.n::float8 / st.n DESC, a.d) AS rk
	               FROM away a JOIN staff st ON st.branch_id = a.branch_id AND st.d = a.d)
	  SELECT b.id, b.name, x.d, x.n, x.hc FROM ranked x JOIN branches b ON b.id = x.branch_id
	   WHERE x.rk = 1 AND x.n * 100 >= $3 * x.hc
	   ORDER BY x.n::float8 / x.hc DESC, b.name, b.id`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var c api.LeaveCrowdedBranch
		var d time.Time
		if err := rows.Scan(&c.Branch.Id, &c.Branch.Name, &d, &c.OnLeave, &c.Headcount); err != nil {
			return out, err
		}
		c.Date = openapi_types.Date{Time: d}
		out.Branches = append(out.Branches, c)
	}
	return out, rows.Err()
}

func (h *Handlers) GetLeaveReport(ctx context.Context, req api.GetLeaveReportRequestObject) (api.GetLeaveReportResponseObject, error) {
	p := req.Params
	var out api.LeaveReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := need(ctx, tx, moduleCodes[api.SavedReportKeyLeave]...); err != nil {
			return err
		}
		if err := period(p.From, p.To); err != nil {
			return err
		}
		var err error
		out, err = leaveOf(ctx, tx, p.From, p.To, scope{Branch: p.BranchId, Department: p.DepartmentId})
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetLeaveReport200JSONResponse{Body: out}, nil
}

// attendanceOf is attendance by branch and department over a checked period, under the caller's binding.
func attendanceOf(ctx context.Context, tx db.Tx, from, to openapi_types.Date, s scope) (api.AttendanceReport, error) {
	out := api.AttendanceReport{From: from, To: to, Rows: []api.AttendanceReportRow{}}
	args := []any{to.Time, from.Time}
	rows, err := tx.Query(ctx, `WITH `+people(s, &args)+`,
	  days AS (SELECT DISTINCT a.employee_id, a.work_date FROM attendance_punches a
	            WHERE a.direction = 'in' AND a.work_date BETWEEN $2 AND $1)
	  SELECT b.id, b.name, d.id, d.name, count(DISTINCT pp.id)::int, count(*)::int
	    FROM days JOIN people pp ON pp.id = days.employee_id `+groups+`
	  `+groupOrder, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var bid, did *uuid.UUID
		var bname, dname *string
		var r api.AttendanceReportRow
		if err := rows.Scan(&bid, &bname, &did, &dname, &r.People, &r.DaysPresent); err != nil {
			return out, err
		}
		r.Branch, r.Department = ref(bid, bname), ref(did, dname)
		out.Rows = append(out.Rows, r)
	}
	return out, rows.Err()
}

func (h *Handlers) GetAttendanceReport(ctx context.Context, req api.GetAttendanceReportRequestObject) (api.GetAttendanceReportResponseObject, error) {
	p := req.Params
	var out api.AttendanceReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := need(ctx, tx, moduleCodes[api.SavedReportKeyAttendance]...); err != nil {
			return err
		}
		if err := period(p.From, p.To); err != nil {
			return err
		}
		var err error
		out, err = attendanceOf(ctx, tx, p.From, p.To, scope{Branch: p.BranchId, Department: p.DepartmentId})
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetAttendanceReport200JSONResponse{Body: out}, nil
}

// timesheetsOf is timesheet hours by project over a checked period, under the caller's binding: the
// hours the timesheet row policies let the caller read (app.report_timesheet_lines, 00246, NFR-004),
// narrowed to the report's people.
func timesheetsOf(ctx context.Context, tx db.Tx, from, to openapi_types.Date, s scope) (api.TimesheetReport, error) {
	out := api.TimesheetReport{From: from, To: to, Rows: []api.TimesheetReportRow{}}
	args := []any{to.Time, from.Time}
	rows, err := tx.Query(ctx, `WITH `+people(s, &args)+`
	  SELECT c.id, c.code, c.name, pr.id, pr.code, pr.name,
	         coalesce(sum(l.hours) FILTER (WHERE l.status = 'approved'), 0)::float8,
	         coalesce(sum(l.hours) FILTER (WHERE l.status = 'submitted'), 0)::float8,
	         count(DISTINCT l.employee_id)::int
	    FROM app.report_timesheet_lines($2, $1, (SELECT array_agg(people.id) FROM people)) l
	    JOIN projects pr ON pr.id = l.project_id
	    JOIN clients c ON c.id = pr.client_id
	   GROUP BY c.id, c.code, c.name, pr.id, pr.code, pr.name
	   ORDER BY c.name, pr.name`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var r api.TimesheetReportRow
		if err := rows.Scan(&r.Client.Id, &r.Client.Code, &r.Client.Name, &r.Project.Id, &r.Project.Code, &r.Project.Name,
			&r.ApprovedHours, &r.AwaitingHours, &r.People); err != nil {
			return out, err
		}
		out.Rows = append(out.Rows, r)
	}
	return out, rows.Err()
}

// billableExpensesOf is the claims billable to a client project by client and project over a
// checked period (Z-26e; owner decision D-18 (6)), for the people the caller's reports.view covers.
// app.billable_expense_claims gives the claims to all-branch billing viewers only.
func billableExpensesOf(ctx context.Context, tx db.Tx, from, to openapi_types.Date, s scope) (api.BillableExpenseReport, error) {
	out := api.BillableExpenseReport{From: from, To: to, Rows: []api.BillableExpenseReportRow{}}
	args := []any{to.Time, from.Time}
	rows, err := tx.Query(ctx, `WITH `+people(s, &args)+`
	  SELECT c.id, c.code, c.name, pr.id, pr.code, pr.name,
	         coalesce(sum(x.amount) FILTER (WHERE x.status = 'verified'), 0)::numeric(14, 2)::text,
	         coalesce(sum(x.amount) FILTER (WHERE x.status <> 'verified'), 0)::numeric(14, 2)::text,
	         count(*)::int, count(DISTINCT x.employee_id)::int
	    FROM app.billable_expense_claims($2, $1) x
	    JOIN people pp ON pp.id = x.employee_id
	    JOIN projects pr ON pr.id = x.project_id
	    JOIN clients c ON c.id = pr.client_id
	   GROUP BY c.id, c.code, c.name, pr.id, pr.code, pr.name
	   ORDER BY c.name, pr.name`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var r api.BillableExpenseReportRow
		if err := rows.Scan(&r.Client.Id, &r.Client.Code, &r.Client.Name, &r.Project.Id, &r.Project.Code, &r.Project.Name,
			&r.Verified, &r.Waiting, &r.Claims, &r.People); err != nil {
			return out, err
		}
		out.Rows = append(out.Rows, r)
	}
	return out, rows.Err()
}

// projectIncomeOf is the income from timesheet hours by month, client, project and currency over a
// checked period (Z-36; owner decision D-26 (5) to (7)), for the people the caller's reports.view
// covers, with the billable claims beside it. app.project_income gives the hours to all-branch
// billing viewers only.
func projectIncomeOf(ctx context.Context, tx db.Tx, from, to openapi_types.Date, s scope) (api.ProjectIncomeReport, error) {
	out := api.ProjectIncomeReport{From: from, To: to, Rows: []api.ProjectIncomeRow{}, Expenses: []api.BillableExpenseReportRow{}}
	args := []any{to.Time, from.Time}
	rows, err := tx.Query(ctx, `WITH `+people(s, &args)+`
	  SELECT to_char(x.month, 'YYYY-MM'), c.id, c.code, c.name, pr.id, pr.code, pr.name, x.currency,
	         coalesce(sum(x.hours) FILTER (WHERE x.approved), 0)::float4, coalesce(sum(x.amount) FILTER (WHERE x.approved), 0)::numeric(16, 2)::text,
	         coalesce(sum(x.hours) FILTER (WHERE NOT x.approved), 0)::float4, coalesce(sum(x.amount) FILTER (WHERE NOT x.approved), 0)::numeric(16, 2)::text
	    FROM app.project_income($2, $1) x
	    JOIN people pp ON pp.id = x.employee_id
	    JOIN projects pr ON pr.id = x.project_id
	    JOIN clients c ON c.id = pr.client_id
	   GROUP BY x.month, c.id, c.code, c.name, pr.id, pr.code, pr.name, x.currency
	   ORDER BY x.month, c.name, pr.name, x.currency`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var r api.ProjectIncomeRow
		if err := rows.Scan(&r.Month, &r.Client.Id, &r.Client.Code, &r.Client.Name, &r.Project.Id, &r.Project.Code, &r.Project.Name, &r.Currency,
			&r.ApprovedHours, &r.ApprovedAmount, &r.PendingHours, &r.PendingAmount); err != nil {
			return out, err
		}
		out.Rows = append(out.Rows, r)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	ex, err := billableExpensesOf(ctx, tx, from, to, s)
	out.Expenses = ex.Rows
	return out, err
}

func (h *Handlers) GetBillableExpenseReport(ctx context.Context, req api.GetBillableExpenseReportRequestObject) (api.GetBillableExpenseReportResponseObject, error) {
	p := req.Params
	var out api.BillableExpenseReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := need(ctx, tx, moduleCodes[api.SavedReportKeyBillableExpenses]...); err != nil {
			return err
		}
		if err := period(p.From, p.To); err != nil {
			return err
		}
		var err error
		out, err = billableExpensesOf(ctx, tx, p.From, p.To, scope{Branch: p.BranchId, Department: p.DepartmentId})
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetBillableExpenseReport200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetTimesheetReport(ctx context.Context, req api.GetTimesheetReportRequestObject) (api.GetTimesheetReportResponseObject, error) {
	p := req.Params
	var out api.TimesheetReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := need(ctx, tx, moduleCodes[api.SavedReportKeyTimesheets]...); err != nil {
			return err
		}
		if err := period(p.From, p.To); err != nil {
			return err
		}
		var err error
		out, err = timesheetsOf(ctx, tx, p.From, p.To, scope{Branch: p.BranchId, Department: p.DepartmentId})
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetTimesheetReport200JSONResponse{Body: out}, nil
}
