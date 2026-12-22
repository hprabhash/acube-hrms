package reports

import (
	"context"
	"math"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// Z-40b2 (owner decision D-24 (5), (6)): claims and advances, money data for all-branch payroll
// salary readers only; and the access review, every account's roles as of now.

// claimsAdvancesOf is claim amounts by type and status for expense dates in the period (withdrawn
// claims left out), and advances and loans requested in the period by kind and status, by the
// company's days, for the people the caller covers.
func claimsAdvancesOf(ctx context.Context, tx db.Tx, from, to openapi_types.Date, s scope) (api.ClaimsAdvancesReport, error) {
	out := api.ClaimsAdvancesReport{From: from, To: to, Claims: []api.ClaimsReportRow{}, Advances: []api.AdvancesReportRow{}}
	args := []any{to.Time, from.Time}
	rows, err := tx.Query(ctx, `WITH `+people(s, &args)+`
	  SELECT ct.id, ct.code, ct.name,
	         count(*) FILTER (WHERE c.status IN ('submitted', 'approved'))::int,
	         coalesce(sum(c.amount) FILTER (WHERE c.status IN ('submitted', 'approved')), 0)::numeric(14, 2)::text,
	         count(*) FILTER (WHERE c.status = 'verified')::int,
	         coalesce(sum(c.amount) FILTER (WHERE c.status = 'verified'), 0)::numeric(14, 2)::text,
	         count(*) FILTER (WHERE c.status = 'rejected')::int,
	         coalesce(sum(c.amount) FILTER (WHERE c.status = 'rejected'), 0)::numeric(14, 2)::text,
	         count(DISTINCT c.employee_id)::int
	    FROM reimbursement_claims c
	    JOIN people pp ON pp.id = c.employee_id
	    JOIN claim_types ct ON ct.id = c.claim_type_id
	   WHERE c.expense_date BETWEEN $2 AND $1 AND c.status <> 'withdrawn'
	   GROUP BY ct.id, ct.code, ct.name
	   ORDER BY ct.name, ct.code`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var r api.ClaimsReportRow
		if err := rows.Scan(&r.ClaimType.Id, &r.ClaimType.Code, &r.ClaimType.Name, &r.WaitingClaims, &r.WaitingAmount,
			&r.VerifiedClaims, &r.VerifiedAmount, &r.RejectedClaims, &r.RejectedAmount, &r.People); err != nil {
			return out, err
		}
		out.Claims = append(out.Claims, r)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	args = []any{to.Time, from.Time}
	lrows, err := tx.Query(ctx, `WITH `+people(s, &args)+`
	  SELECT l.kind, count(*)::int, sum(l.principal)::numeric(14, 2)::text,
	         count(*) FILTER (WHERE l.status = 'pending')::int,
	         count(*) FILTER (WHERE l.status = 'approved')::int,
	         coalesce(sum(l.principal) FILTER (WHERE l.status = 'approved'), 0)::numeric(14, 2)::text,
	         count(*) FILTER (WHERE l.status = 'rejected')::int,
	         count(*) FILTER (WHERE l.status = 'cancelled')::int
	    FROM employee_loans l
	    JOIN people pp ON pp.id = l.employee_id
	    JOIN tenants tn ON tn.id = l.tenant_id
	   WHERE (l.requested_at AT TIME ZONE tn.timezone)::date BETWEEN $2 AND $1
	   GROUP BY l.kind
	   ORDER BY l.kind`, args...)
	if err != nil {
		return out, err
	}
	defer lrows.Close()
	for lrows.Next() {
		var r api.AdvancesReportRow
		if err := lrows.Scan(&r.Kind, &r.Requested, &r.RequestedAmount, &r.Pending, &r.Approved, &r.ApprovedAmount, &r.Rejected, &r.Cancelled); err != nil {
			return out, err
		}
		out.Advances = append(out.Advances, r)
	}
	return out, lrows.Err()
}

// accessCodes are what the access review needs: the roles and the accounts, as the access pages.
var accessCodes = []string{"reports.view", "access.roles.view", "users.view"}

func needAccess(ctx context.Context, tx db.Tx) error {
	for _, c := range accessCodes {
		if err := module.Need(ctx, tx, c); err != nil {
			return err
		}
	}
	return nil
}

// accessReviewOf is every account of the company with its roles, their branches and the sensitive
// codes they give to use, as of now: grants keep no history (D-24 (5)).
func accessReviewOf(ctx context.Context, tx db.Tx) (api.AccessReviewReport, error) {
	out := api.AccessReviewReport{Rows: []api.AccessReviewUser{}}
	if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE timezone)::date FROM tenants WHERE id = app.current_tenant_id()`).Scan(&out.AsOf.Time); err != nil {
		return out, err
	}
	roles := map[uuid.UUID][]api.AccessReviewRole{}
	rrows, err := tx.Query(ctx, `SELECT ur.user_id, r.id, r.key, r.name, ur.all_branches,
	         coalesce(array_agg(b.id ORDER BY b.name) FILTER (WHERE b.id IS NOT NULL), '{}'),
	         coalesce(array_agg(b.name ORDER BY b.name) FILTER (WHERE b.id IS NOT NULL), '{}')
	    FROM user_roles ur
	    JOIN roles r ON r.id = ur.role_id
	    LEFT JOIN user_role_branches urb ON urb.user_role_id = ur.id
	    LEFT JOIN branches b ON b.id = urb.branch_id
	   GROUP BY ur.id, ur.user_id, r.id, r.key, r.name, ur.all_branches
	   ORDER BY r.name, ur.id`)
	if err != nil {
		return out, err
	}
	defer rrows.Close()
	for rrows.Next() {
		var user uuid.UUID
		var g api.AccessReviewRole
		var ids []uuid.UUID
		var names []string
		if err := rrows.Scan(&user, &g.Role.Id, &g.Role.Key, &g.Role.Name, &g.AllBranches, &ids, &names); err != nil {
			return out, err
		}
		g.Branches = []api.Ref{}
		for i := range ids {
			g.Branches = append(g.Branches, api.Ref{Id: ids[i], Name: names[i]})
		}
		roles[user] = append(roles[user], g)
	}
	if err := rrows.Err(); err != nil {
		return out, err
	}
	type held struct {
		n         int
		sensitive []string
	}
	codes := map[uuid.UUID]held{}
	crows, err := tx.Query(ctx, `SELECT ur.user_id, count(DISTINCT rp.permission_code)::int,
	         coalesce(array_agg(DISTINCT rp.permission_code ORDER BY rp.permission_code) FILTER (WHERE pc.sensitive), '{}')
	    FROM user_roles ur
	    JOIN role_permissions rp ON rp.role_id = ur.role_id AND rp.grant_kind = 'use'
	    JOIN app.permission_catalogue() pc ON pc.code = rp.permission_code
	   GROUP BY ur.user_id`)
	if err != nil {
		return out, err
	}
	defer crows.Close()
	for crows.Next() {
		var user uuid.UUID
		var h held
		if err := crows.Scan(&user, &h.n, &h.sensitive); err != nil {
			return out, err
		}
		codes[user] = h
	}
	if err := crows.Err(); err != nil {
		return out, err
	}
	urows, err := tx.Query(ctx, `SELECT id, display_name, email, status FROM users ORDER BY display_name, email`)
	if err != nil {
		return out, err
	}
	defer urows.Close()
	for urows.Next() {
		var r api.AccessReviewUser
		if err := urows.Scan(&r.User.Id, &r.User.DisplayName, &r.Email, &r.Status); err != nil {
			return out, err
		}
		r.Roles = roles[r.User.Id]
		if r.Roles == nil {
			r.Roles = []api.AccessReviewRole{}
		}
		h := codes[r.User.Id]
		r.Permissions, r.SensitivePermissions = h.n, h.sensitive
		if r.SensitivePermissions == nil {
			r.SensitivePermissions = []string{}
		}
		out.Users++
		if len(r.Roles) > 0 {
			out.WithRoles++
			if r.Status == api.AccessReviewUserStatusDisabled {
				out.DisabledWithRoles++
			}
		}
		out.Rows = append(out.Rows, r)
	}
	return out, urows.Err()
}

func (h *Handlers) GetClaimsAdvancesReport(ctx context.Context, req api.GetClaimsAdvancesReportRequestObject) (api.GetClaimsAdvancesReportResponseObject, error) {
	p := req.Params
	var out api.ClaimsAdvancesReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := need(ctx, tx, moduleCodes[api.SavedReportKeyClaimsAdvances]...); err != nil {
			return err
		}
		if err := period(p.From, p.To); err != nil {
			return err
		}
		var err error
		out, err = claimsAdvancesOf(ctx, tx, p.From, p.To, scope{Branch: p.BranchId, Department: p.DepartmentId})
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetClaimsAdvancesReport200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetAccessReviewReport(ctx context.Context, _ api.GetAccessReviewReportRequestObject) (api.GetAccessReviewReportResponseObject, error) {
	var out api.AccessReviewReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAccess(ctx, tx); err != nil {
			return err
		}
		var err error
		out, err = accessReviewOf(ctx, tx)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetAccessReviewReport200JSONResponse{Body: out}, nil
}

// ---- Z-40c1 (owner decision D-24 (6)): a manager's team versions of leave, attendance and
// timesheet hours, for their current direct reports; no grant needed, as the team pages. ----

func teamPeriod(from, to openapi_types.Date) (scope, error) {
	return scope{Team: true}, period(from, to)
}

func (h *Handlers) GetTeamLeaveReport(ctx context.Context, req api.GetTeamLeaveReportRequestObject) (api.GetTeamLeaveReportResponseObject, error) {
	var out api.LeaveReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		s, err := teamPeriod(req.Params.From, req.Params.To)
		if err != nil {
			return err
		}
		out, err = leaveOf(ctx, tx, req.Params.From, req.Params.To, s)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetTeamLeaveReport200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetTeamAttendanceReport(ctx context.Context, req api.GetTeamAttendanceReportRequestObject) (api.GetTeamAttendanceReportResponseObject, error) {
	var out api.AttendanceReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		s, err := teamPeriod(req.Params.From, req.Params.To)
		if err != nil {
			return err
		}
		out, err = attendanceOf(ctx, tx, req.Params.From, req.Params.To, s)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetTeamAttendanceReport200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetTeamTimesheetReport(ctx context.Context, req api.GetTeamTimesheetReportRequestObject) (api.GetTeamTimesheetReportResponseObject, error) {
	var out api.TimesheetReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		s, err := teamPeriod(req.Params.From, req.Params.To)
		if err != nil {
			return err
		}
		out, err = timesheetsOf(ctx, tx, req.Params.From, req.Params.To, s)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetTeamTimesheetReport200JSONResponse{Body: out}, nil
}

// ---- Z-40c2 (owner decision D-24 (6)): a project manager's utilisation and hours, for the projects
// whose manager is their own employee record (app.report_project_people and app.report_project_hours,
// definers as the project dashboard's, 00206). ----

// availableHours is the project settings' weekly hours over the days employed, a seventh of the week a
// day, less approved leave days at a leave day's hours; never below zero (IMP-332).
func availableHours(weekly, leaveDay float64, days int, leave float64) float64 {
	return math.Max(0, weekly*float64(days)/7-leave*leaveDay)
}

func projectUtilisationOf(ctx context.Context, tx db.Tx, b db.Binding, from, to openapi_types.Date) (api.UtilisationReport, error) {
	out := api.UtilisationReport{From: from, To: to, People: []api.UtilisationPerson{}, Projects: []api.UtilisationProject{}}
	var weekly, leaveDay float64
	if err := tx.QueryRow(ctx, `SELECT weekly_hours::float8, leave_day_hours::float8 FROM app.project_policy($1)`, b.TenantID).Scan(&weekly, &leaveDay); err != nil {
		return out, err
	}
	out.WeeklyHours, out.LeaveDayHours = two(weekly), two(leaveDay)
	rows, err := tx.Query(ctx, `SELECT employee_id, employee_code, display_name, branch_id, branch_name, department_id, department_name,
	        days, approved_hours::float8, billable_hours::float8, leave_days::float8
	   FROM app.report_project_people($1, $2) ORDER BY display_name, employee_code`, from.Time, to.Time)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	var approved, billable, available float64
	for rows.Next() {
		var r api.UtilisationPerson
		var bid, did *uuid.UUID
		var bname, dname *string
		var days int
		var appr, bill, leave float64
		if err := rows.Scan(&r.Employee.Id, &r.Employee.EmployeeCode, &r.Employee.DisplayName, &bid, &bname, &did, &dname, &days, &appr, &bill, &leave); err != nil {
			return out, err
		}
		avail := availableHours(weekly, leaveDay, days, leave)
		r.Branch, r.Department = ref(bid, bname), ref(did, dname)
		r.ApprovedHours, r.BillableHours, r.AvailableHours, r.LeaveDays = two(appr), two(bill), two(avail), two(leave)
		if avail > 0 {
			r.UtilisationPercent = ptr(two(bill / avail * 100))
		}
		approved, billable, available = approved+appr, billable+bill, available+avail
		out.People = append(out.People, r)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.ApprovedHours, out.BillableHours, out.AvailableHours = two(approved), two(billable), two(available)
	if available > 0 {
		out.UtilisationPercent = ptr(two(billable / available * 100))
	}
	prow, err := tx.Query(ctx, `SELECT client_id, client_code, client_name, project_id, project_code, project_name,
	        approved_hours::float8, billable_hours::float8, people
	   FROM app.report_project_hours($1, $2) ORDER BY client_name, project_name`, from.Time, to.Time)
	if err != nil {
		return out, err
	}
	defer prow.Close()
	for prow.Next() {
		var r api.UtilisationProject
		var appr, bill float64
		if err := prow.Scan(&r.Client.Id, &r.Client.Code, &r.Client.Name, &r.Project.Id, &r.Project.Code, &r.Project.Name, &appr, &bill, &r.People); err != nil {
			return out, err
		}
		r.ApprovedHours, r.BillableHours = two(appr), two(bill)
		out.Projects = append(out.Projects, r)
	}
	return out, prow.Err()
}

func (h *Handlers) GetProjectUtilisationReport(ctx context.Context, req api.GetProjectUtilisationReportRequestObject) (api.GetProjectUtilisationReportResponseObject, error) {
	var out api.UtilisationReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		view, err := db.HasPermission(ctx, tx, "projects.master.view")
		if err != nil {
			return err
		}
		manage, err := db.HasPermission(ctx, tx, "projects.master.manage")
		if err != nil {
			return err
		}
		if !view && !manage {
			return module.Refuse(httpx.Forbidden())
		}
		if err := period(req.Params.From, req.Params.To); err != nil {
			return err
		}
		out, err = projectUtilisationOf(ctx, tx, b, req.Params.From, req.Params.To)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetProjectUtilisationReport200JSONResponse{Body: out}, nil
}
