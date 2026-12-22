package projects

// Assignments (PRJ-003, PRJ-004): who works on a project, with allocation and billability.
// Never carry rates.

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const assignmentSelect = `SELECT a.id, pr.id, pr.code, pr.name, cl.id, cl.code, cl.name, m.id, m.employee_code, ` + personName + `,
	a.start_date, a.end_date, a.allocation_percent::text, a.billable, a.role_on_project, a.updated_at
	FROM project_assignments a JOIN projects pr ON pr.tenant_id = a.tenant_id AND pr.id = a.project_id
	JOIN clients cl ON cl.tenant_id = pr.tenant_id AND cl.id = pr.client_id
	JOIN employees m ON m.tenant_id = a.tenant_id AND m.id = a.employee_id`

func scanAssignment(row pgx.Row) (api.Assignment, time.Time, error) {
	var a api.Assignment
	var v, start time.Time
	var end *time.Time
	err := row.Scan(&a.Id, &a.Project.Id, &a.Project.Code, &a.Project.Name, &a.Project.Client.Id, &a.Project.Client.Code, &a.Project.Client.Name,
		&a.Employee.Id, &a.Employee.EmployeeCode, &a.Employee.DisplayName,
		&start, &end, &a.AllocationPercent, &a.Billable, &a.RoleOnProject, &v)
	a.StartDate, a.EndDate, a.Version = openapi_types.Date{Time: start}, apiDate(end), module.ETag(v)
	return a, v, err
}

func loadAssignment(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Assignment, time.Time, error) {
	return scanAssignment(tx.QueryRow(ctx, assignmentSelect+` WHERE a.id = $1`, id))
}

// assignmentPage reads one page of assignments matching where (its arguments are $1 onwards),
// ordered by start date and id, newest first when desc.
func assignmentPage(ctx context.Context, tx db.Tx, where string, args []any, c *string, limit int, desc bool) (api.AssignmentPage, error) {
	out := api.AssignmentPage{Data: []api.Assignment{}, Page: api.PageInfo{Limit: limit}}
	sort, dir, cmp := "startDate", "ASC", ">"
	if desc {
		sort, dir, cmp = "-startDate", "DESC", "<"
	}
	cur, err := decodeCursor(c, sort)
	if err != nil {
		return out, err
	}
	var key, id *string
	if cur != nil {
		key, id = &cur.Key, &cur.ID
	}
	n := len(args)
	k, i, l := "$"+strconv.Itoa(n+1), "$"+strconv.Itoa(n+2), "$"+strconv.Itoa(n+3)
	rows, err := tx.Query(ctx, assignmentSelect+` WHERE `+where+` AND (`+k+`::text IS NULL OR (a.start_date::text, a.id) `+cmp+` (`+k+`, `+i+`::uuid))
		ORDER BY a.start_date `+dir+`, a.id `+dir+` LIMIT `+l, append(args, key, id, limit+1)...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		a, _, err := scanAssignment(rows)
		if err != nil {
			return out, err
		}
		if len(out.Data) == limit {
			last := out.Data[limit-1]
			out.Page.NextCursor = module.Ptr(encodeCursor(cursor{Sort: sort, Key: last.StartDate.Format("2006-01-02"), ID: last.Id.String()}))
			break
		}
		out.Data = append(out.Data, a)
	}
	return out, rows.Err()
}

// teamOf limits assignments to the caller's direct reports (their position in effect today
// names the caller's employee record as reporting manager) whose branch the caller's
// assignments.view grant covers (Codex, IMP-133); user is the placeholder of the caller's user id.
func teamOf(user string) string {
	return `(EXISTS (SELECT 1 FROM employee_positions ep JOIN employees me ON me.tenant_id = ep.tenant_id AND me.id = ep.reporting_manager_id
	WHERE ep.tenant_id = a.tenant_id AND ep.employee_id = a.employee_id AND me.user_id = ` + user + `
	  AND ep.effective_from <= (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)
	  AND (ep.effective_to IS NULL OR ep.effective_to > (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)))
	AND (app.bound_user_covers_employee('` + assignView + `', a.employee_id) OR app.bound_user_covers_employee('` + assignManage + `', a.employee_id)))`
}

// endingSoonDays: an assignment in force today that ends within this many days is "ending
// soon" (provisional default, IMP-133, from the design's "Ending in 30 days").
const endingSoonDays = 30

// statusWhere is the condition for an assignment status against today ($n).
func statusWhere(s api.AssignmentStatus, today string) string {
	current := `a.start_date <= ` + today + ` AND (a.end_date IS NULL OR a.end_date >= ` + today + `)`
	switch s {
	case api.AssignmentStatusCurrent:
		return current
	case api.AssignmentStatusUpcoming:
		return `a.start_date > ` + today
	case api.AssignmentStatusEnded:
		return `a.end_date < ` + today
	default: // ending_soon
		return current + ` AND a.end_date <= ` + today + ` + ` + strconv.Itoa(endingSoonDays)
	}
}

// ListAssignments answers assignments across projects (IMP-133): those of projects the caller
// covers with assignments.view or .manage (all or project scope), and those of the caller's
// direct reports (team scope). Newest start first.
func (h *Handlers) ListAssignments(ctx context.Context, req api.ListAssignmentsRequestObject) (api.ListAssignmentsResponseObject, error) {
	var out api.AssignmentPage
	q := req.Params
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, assignView); err != nil {
			return err
		}
		if q.From != nil && q.To != nil && q.To.Before(q.From.Time) {
			return module.Invalid("/to", "before_start", "The end of the range cannot be before its start.")
		}
		where := `($1::uuid IS NULL OR a.project_id = $1) AND ($2::uuid IS NULL OR pr.client_id = $2) AND ($3::uuid IS NULL OR a.employee_id = $3)
			AND ($4::date IS NULL OR a.end_date IS NULL OR a.end_date >= $4) AND ($5::date IS NULL OR a.start_date <= $5)
			AND (app.bound_user_covers_project('` + assignView + `', pr.manager_employee_id)
			     OR app.bound_user_covers_project('` + assignManage + `', pr.manager_employee_id) OR ` + teamOf("$6") + `)`
		args := []any{q.ProjectId, q.ClientId, q.EmployeeId, dateOf(q.From), dateOf(q.To), b.UserID}
		if q.Status != nil {
			if !q.Status.Valid() {
				return module.Invalid("/status", "invalid", "Choose current, upcoming, ended or ending_soon.")
			}
			where += ` AND ` + statusWhere(*q.Status, `(SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)`)
		}
		var err error
		out, err = assignmentPage(ctx, tx, where, args, q.Cursor, limitOf(q.Limit), true)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListAssignments200JSONResponse{Body: out}, nil
}

// GetProjectHours answers approved and pending hours per project and week or month, for the
// projects the caller may read (app.project_hour_series applies the scope).
func (h *Handlers) GetProjectHours(ctx context.Context, req api.GetProjectHoursRequestObject) (api.GetProjectHoursResponseObject, error) {
	q := req.Params
	out := api.ProjectHours{Grain: api.ProjectHoursGrain(q.Grain), From: q.From, To: q.To, Data: []api.ProjectHoursPeriod{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, masterView); err != nil {
			return err
		}
		if !q.Grain.Valid() {
			return module.Invalid("/grain", "invalid", "Choose week or month.")
		}
		if q.To.Before(q.From.Time) {
			return module.Invalid("/to", "before_start", "The end of the range cannot be before its start.")
		}
		if q.To.Sub(q.From.Time) > 731*24*time.Hour {
			return module.Invalid("/to", "too_long", "Ask for at most 731 days.")
		}
		rows, err := tx.Query(ctx, `SELECT project_id, period_start, approved_hours::text, pending_hours::text
			FROM app.project_hour_series($1, $2, $3) WHERE ($4::uuid IS NULL OR project_id = $4) ORDER BY period_start, project_id`,
			string(q.Grain), q.From.Time, q.To.Time, q.ProjectId)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var r api.ProjectHoursPeriod
			var start time.Time
			if err := rows.Scan(&r.ProjectId, &start, &r.ApprovedHours, &r.PendingHours); err != nil {
				return err
			}
			r.PeriodStart = openapi_types.Date{Time: start}
			out.Data = append(out.Data, r)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetProjectHours200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListProjectAssignments(ctx context.Context, req api.ListProjectAssignmentsRequestObject) (api.ListProjectAssignmentsResponseObject, error) {
	var out api.AssignmentPage
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, assignView); err != nil {
			return err
		}
		exists, ok, err := covers(ctx, tx, assignView, req.ProjectId)
		if err != nil {
			return err
		}
		if !exists {
			return module.NotFound()
		}
		if !ok {
			if _, ok, err = covers(ctx, tx, assignManage, req.ProjectId); err != nil {
				return err
			}
		}
		where := `a.project_id = $1 AND ($2::date IS NULL OR (a.start_date <= $2 AND (a.end_date IS NULL OR a.end_date >= $2)))`
		args := []any{req.ProjectId, dateOf(req.Params.OnDate)}
		if !ok {
			where += ` AND ` + teamOf("$3")
			args = append(args, b.UserID)
		}
		out, err = assignmentPage(ctx, tx, where, args, req.Params.Cursor, limitOf(req.Params.Limit), false)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListProjectAssignments200JSONResponse{Body: out}, nil
}

// ListMyAssignments answers the caller's own assignments, newest first (permission own).
func (h *Handlers) ListMyAssignments(ctx context.Context, req api.ListMyAssignmentsRequestObject) (api.ListMyAssignmentsResponseObject, error) {
	var out api.AssignmentPage
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		out, err = assignmentPage(ctx, tx, `m.user_id = $1`, []any{b.UserID}, req.Params.Cursor, limitOf(req.Params.Limit), true)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyAssignments200JSONResponse{Body: out}, nil
}

func checkPercent(p string) error {
	if percentRE.MatchString(p) {
		if f, err := strconv.ParseFloat(p, 64); err == nil && f > 0 && f <= 100 {
			return nil
		}
	}
	return module.Invalid("/allocationPercent", "invalid", "Enter an allocation above 0 and up to 100.")
}

func checkRole(r *string) error {
	if r != nil && len([]rune(*r)) > 100 {
		return module.Invalid("/roleOnProject", "too_long", "Keep the role to 100 characters.")
	}
	return nil
}

// manageable: the project exists and assignments.manage covers it; otherwise 404, so a
// project outside the caller's scope looks absent.
func manageable(ctx context.Context, tx db.Tx, project openapi_types.UUID) error {
	exists, ok, err := covers(ctx, tx, assignManage, project)
	if err != nil {
		return err
	}
	if !exists || !ok {
		return module.NotFound()
	}
	return nil
}

// assignmentRules applies owner decision D-26 (1) to (3) (Z-36): a new assignment is never on a
// closed project, never starts before the start of a project that has not started yet, and is never
// for a person who has left; no assignment runs past the person's last working day (on create, and
// when an update sets the end date). The database ends open assignments on a last working day when
// it is set (00191).
func assignmentRules(ctx context.Context, tx db.Tx, project, employee openapi_types.UUID, start time.Time, end *time.Time, create bool) error {
	var status, person string
	var projectStart, today time.Time
	var lastDay *time.Time
	if err := tx.QueryRow(ctx, `SELECT p.status, p.start_date, (now() AT TIME ZONE t.timezone)::date, e.status, e.exit_date
		FROM projects p JOIN tenants t ON t.id = p.tenant_id JOIN employees e ON e.tenant_id = p.tenant_id AND e.id = $2
		WHERE p.id = $1`, project, employee).Scan(&status, &projectStart, &today, &person, &lastDay); err != nil {
		return err
	}
	if create && status == "closed" {
		return module.Conflict("project_closed", "The project is closed; it takes no new assignments")
	}
	if create && projectStart.After(today) && start.Before(projectStart) {
		return module.Invalid("/startDate", "before_project_start", "Start on or after the project's start, "+projectStart.Format("2 Jan 2006")+".")
	}
	if create && person == "exited" {
		return module.Conflict("employee_left", "This person has left the company")
	}
	if lastDay != nil {
		day := lastDay.Format("2 Jan 2006")
		if create && start.After(*lastDay) {
			return module.Invalid("/startDate", "after_last_day", "This person's last working day is "+day+"; start on or before it.")
		}
		if end == nil || end.After(*lastDay) {
			return module.Invalid("/endDate", "after_last_day", "This person's last working day is "+day+"; end the assignment on or before it.")
		}
	}
	return nil
}

func overlap(err error) error {
	if db.SQLState(err) == stateExclusion {
		return module.Conflict("overlapping_assignment", "This person is already assigned to the project for some of these dates")
	}
	return err
}

func (h *Handlers) CreateAssignment(ctx context.Context, req api.CreateAssignmentRequestObject) (api.CreateAssignmentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	in := req.Body
	var a api.Assignment
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, assignManage); err != nil {
			return err
		}
		if err := manageable(ctx, tx, req.ProjectId); err != nil {
			return err
		}
		if !httpx.BodyHas(ctx, "billable") {
			return module.Invalid("/billable", "required", "Say whether the assignment is billable.")
		}
		if err := checkPercent(in.AllocationPercent); err != nil {
			return err
		}
		if err := checkRole(in.RoleOnProject); err != nil {
			return err
		}
		if in.EndDate != nil && in.EndDate.Before(in.StartDate.Time) {
			return module.Invalid("/endDate", "before_start", "The end date cannot be before the start date.")
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM employees WHERE id = $1`, in.EmployeeId).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return module.Invalid("/employeeId", "not_found", "Choose an employee of this company.")
		}
		if err := assignmentRules(ctx, tx, req.ProjectId, in.EmployeeId, in.StartDate.Time, dateOf(in.EndDate), true); err != nil {
			return err
		}
		var id openapi_types.UUID
		err := tx.QueryRow(ctx, `INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable, role_on_project)
			VALUES ($1, $2, $3, $4, $5, $6::numeric, $7, $8) RETURNING id`,
			b.TenantID, req.ProjectId, in.EmployeeId, in.StartDate.Time, dateOf(in.EndDate), in.AllocationPercent, in.Billable, trimmed(in.RoleOnProject)).Scan(&id)
		if err != nil {
			return overlap(err)
		}
		if a, v, err = loadAssignment(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "project.assignment_created", "project_assignment", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateAssignment201JSONResponse{Body: a, Headers: api.CreateAssignment201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/projects/%s/assignments/%s", req.ProjectId, a.Id)}}, nil
}

func (h *Handlers) UpdateAssignment(ctx context.Context, req api.UpdateAssignmentRequestObject) (api.UpdateAssignmentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	in := req.Body
	var a api.Assignment
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, assignManage); err != nil {
			return err
		}
		if err := manageable(ctx, tx, req.ProjectId); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		var curV time.Time
		err = tx.QueryRow(ctx, `SELECT updated_at FROM project_assignments WHERE id = $1 AND project_id = $2 FOR NO KEY UPDATE`,
			req.AssignmentId, req.ProjectId).Scan(&curV)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !curV.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		cur, _, err := loadAssignment(ctx, tx, req.AssignmentId)
		if err != nil {
			return err
		}
		end, pct, billable, role := dateOf(cur.EndDate), cur.AllocationPercent, cur.Billable, cur.RoleOnProject
		if httpx.BodyHas(ctx, "endDate") {
			end = dateOf(in.EndDate)
			if end != nil && end.Before(cur.StartDate.Time) {
				return module.Invalid("/endDate", "before_start", "The end date cannot be before the start date.")
			}
			if err := assignmentRules(ctx, tx, req.ProjectId, cur.Employee.Id, cur.StartDate.Time, end, false); err != nil {
				return err
			}
		}
		if in.AllocationPercent != nil {
			if err := checkPercent(*in.AllocationPercent); err != nil {
				return err
			}
			pct = *in.AllocationPercent
		}
		if in.Billable != nil {
			billable = *in.Billable
		}
		if httpx.BodyHas(ctx, "roleOnProject") {
			if err := checkRole(in.RoleOnProject); err != nil {
				return err
			}
			role = trimmed(in.RoleOnProject)
		}
		if _, err := tx.Exec(ctx, `UPDATE project_assignments SET end_date = $2, allocation_percent = $3::numeric, billable = $4, role_on_project = $5 WHERE id = $1`,
			req.AssignmentId, end, pct, billable, role); err != nil {
			return overlap(err)
		}
		if a, v, err = loadAssignment(ctx, tx, req.AssignmentId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "project.assignment_updated", "project_assignment", a.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateAssignment200JSONResponse{Body: a, Headers: api.UpdateAssignment200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
