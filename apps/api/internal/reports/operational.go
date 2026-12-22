package reports

import (
	"context"
	"math"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// Z-40b1 (owner decision D-24 (5)): timesheet utilisation, assets held and returned, and help desk
// volumes and times. Each counts only the people the caller's reports.view covers (people()).

// two rounds to two decimals, as the reports show hours and percentages.
func two(f float64) float32 { return float32(math.Round(f*100) / 100) }

// utilisationOf is billable hours over available hours by person and by project (IMP-332). Available
// hours are the project settings' weekly hours over the days a person was employed in the period, a
// seventh of the week a day, less approved leave days inside the period (app.report_leave_days) at a
// leave day's hours; never below zero. Billable hours are approved hours on a project the person was
// assigned to as billable on the work date, as the project dashboard counts them (00064).
func utilisationOf(ctx context.Context, tx db.Tx, b db.Binding, from, to openapi_types.Date, s scope) (api.UtilisationReport, error) {
	out := api.UtilisationReport{From: from, To: to, People: []api.UtilisationPerson{}, Projects: []api.UtilisationProject{}}
	var weekly, leaveDay float64
	if err := tx.QueryRow(ctx, `SELECT weekly_hours::float8, leave_day_hours::float8 FROM app.project_policy($1)`, b.TenantID).Scan(&weekly, &leaveDay); err != nil {
		return out, err
	}
	out.WeeklyHours, out.LeaveDayHours = two(weekly), two(leaveDay)
	args := []any{to.Time, from.Time}
	rows, err := tx.Query(ctx, `WITH `+people(s.Branch, s.Department, &args)+`,
	  emp AS (
	    SELECT pp.id, pp.branch_id, pp.department_id,
	           (least($1::date, coalesce(pp.exit_date, $1::date)) - greatest($2::date, pp.joining_date) + 1) AS days
	      FROM people pp
	     WHERE pp.joining_date <= $1 AND (pp.exit_date IS NULL OR pp.exit_date >= $2)),
	  hrs AS (
	    SELECT te.employee_id, sum(te.actual_hours) AS approved, coalesce(sum(te.actual_hours) FILTER (WHERE a.billable), 0) AS billable
	      FROM timesheet_entries te
	      JOIN timesheet_weeks w ON w.id = te.week_id AND w.status = 'approved'
	      JOIN emp ON emp.id = te.employee_id
	      LEFT JOIN LATERAL (SELECT bool_or(pa.billable) AS billable FROM project_assignments pa
	                          WHERE pa.project_id = te.project_id AND pa.employee_id = te.employee_id
	                            AND pa.start_date <= te.work_date AND (pa.end_date IS NULL OR pa.end_date >= te.work_date)) a ON true
	     WHERE te.work_date BETWEEN $2 AND $1
	     GROUP BY te.employee_id),
	  lv AS (SELECT employee_id, days FROM app.report_leave_days($2, $1))
	  SELECT e.id, e.employee_code, e.first_name || ' ' || e.last_name, br.id, br.name, d.id, d.name, emp.days,
	         coalesce(h.approved, 0)::float8, coalesce(h.billable, 0)::float8, coalesce(lv.days, 0)::float8
	    FROM emp
	    JOIN employees e ON e.id = emp.id
	    LEFT JOIN hrs h ON h.employee_id = emp.id
	    LEFT JOIN lv ON lv.employee_id = emp.id
	    LEFT JOIN branches br ON br.id = emp.branch_id
	    LEFT JOIN departments d ON d.id = emp.department_id
	   ORDER BY e.first_name, e.last_name, e.employee_code`, args...)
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
		avail := math.Max(0, weekly*float64(days)/7-leave*leaveDay)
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
	args = []any{to.Time, from.Time}
	prow, err := tx.Query(ctx, `WITH `+people(s.Branch, s.Department, &args)+`
	  SELECT c.id, c.code, c.name, pr.id, pr.code, pr.name,
	         sum(te.actual_hours)::float8,
	         coalesce(sum(te.actual_hours) FILTER (WHERE a.billable), 0)::float8,
	         count(DISTINCT te.employee_id)::int
	    FROM timesheet_entries te
	    JOIN timesheet_weeks w ON w.id = te.week_id AND w.status = 'approved'
	    JOIN people pp ON pp.id = te.employee_id
	    JOIN projects pr ON pr.id = te.project_id
	    JOIN clients c ON c.id = pr.client_id
	    LEFT JOIN LATERAL (SELECT bool_or(pa.billable) AS billable FROM project_assignments pa
	                        WHERE pa.project_id = te.project_id AND pa.employee_id = te.employee_id
	                          AND pa.start_date <= te.work_date AND (pa.end_date IS NULL OR pa.end_date >= te.work_date)) a ON true
	   WHERE te.work_date BETWEEN $2 AND $1
	   GROUP BY c.id, c.code, c.name, pr.id, pr.code, pr.name
	   ORDER BY c.name, pr.name`, args...)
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

// assetCategories is the fixed order of asset categories (00027).
var assetCategories = []api.AssetReportCategoryCategory{api.AssetReportCategoryCategoryLaptop, api.AssetReportCategoryCategoryDesktop,
	api.AssetReportCategoryCategoryMonitor, api.AssetReportCategoryCategoryPhone, api.AssetReportCategoryCategoryTablet,
	api.AssetReportCategoryCategoryAccessory, api.AssetReportCategoryCategoryOther}

// custody is the handovers that overlap the period, of holders the caller covers ($1 to, $2 from).
const custody = `custody AS (
	    SELECT c.employee_id, c.assigned_on, c.returned_on, c.condition_in, c.due_on, a.category, a.tag,
	           (c.returned_on IS NULL OR c.returned_on > $1) AS held_at_end
	      FROM asset_custody c
	      JOIN assets a ON a.id = c.asset_id
	      JOIN people pp ON pp.id = c.employee_id
	     WHERE c.assigned_on <= $1 AND (c.returned_on IS NULL OR c.returned_on >= $2))`

// assetsOf is assets held, handed over and returned by category and holder. An asset is held on the
// last day when handed over by then and not returned by then; it is overdue when its return date
// has passed by then; a return counts as damaged or lost by its condition in.
func assetsOf(ctx context.Context, tx db.Tx, from, to openapi_types.Date, s scope) (api.AssetReport, error) {
	out := api.AssetReport{From: from, To: to, Categories: []api.AssetReportCategory{}, Holders: []api.AssetReportHolder{}}
	args := []any{to.Time, from.Time}
	rows, err := tx.Query(ctx, `WITH `+people(s.Branch, s.Department, &args)+`, `+custody+`
	  SELECT category,
	         count(*) FILTER (WHERE held_at_end)::int,
	         count(*) FILTER (WHERE assigned_on >= $2)::int,
	         count(*) FILTER (WHERE returned_on BETWEEN $2 AND $1)::int,
	         count(*) FILTER (WHERE returned_on BETWEEN $2 AND $1 AND condition_in IN ('damaged', 'lost'))::int,
	         count(*) FILTER (WHERE held_at_end AND due_on < $1)::int
	    FROM custody GROUP BY category`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	byCategory := map[api.AssetReportCategoryCategory]api.AssetReportCategory{}
	for rows.Next() {
		var r api.AssetReportCategory
		if err := rows.Scan(&r.Category, &r.Held, &r.Issued, &r.Returned, &r.ReturnedDamagedOrLost, &r.Overdue); err != nil {
			return out, err
		}
		byCategory[r.Category] = r
		out.Held, out.Issued, out.Returned, out.Overdue = out.Held+r.Held, out.Issued+r.Issued, out.Returned+r.Returned, out.Overdue+r.Overdue
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	for _, c := range assetCategories {
		if r, ok := byCategory[c]; ok {
			out.Categories = append(out.Categories, r)
		}
	}
	args = []any{to.Time, from.Time}
	hrows, err := tx.Query(ctx, `WITH `+people(s.Branch, s.Department, &args)+`, `+custody+`
	  SELECT e.id, e.employee_code, e.first_name || ' ' || e.last_name, br.id, br.name, d.id, d.name,
	         count(*)::int, count(*) FILTER (WHERE x.due_on < $1)::int, array_agg(x.tag ORDER BY x.tag)
	    FROM custody x
	    JOIN employees e ON e.id = x.employee_id
	    JOIN people pp ON pp.id = x.employee_id
	    LEFT JOIN branches br ON br.id = pp.branch_id
	    LEFT JOIN departments d ON d.id = pp.department_id
	   WHERE x.held_at_end
	   GROUP BY e.id, e.employee_code, e.first_name, e.last_name, br.id, br.name, d.id, d.name
	   ORDER BY e.first_name, e.last_name, e.employee_code`, args...)
	if err != nil {
		return out, err
	}
	defer hrows.Close()
	for hrows.Next() {
		var r api.AssetReportHolder
		var bid, did *uuid.UUID
		var bname, dname *string
		if err := hrows.Scan(&r.Employee.Id, &r.Employee.EmployeeCode, &r.Employee.DisplayName, &bid, &bname, &did, &dname, &r.Held, &r.Overdue, &r.Tags); err != nil {
			return out, err
		}
		r.Branch, r.Department = ref(bid, bname), ref(did, dname)
		out.Holders = append(out.Holders, r)
	}
	return out, hrows.Err()
}

// helpdeskCategories is the fixed order of help desk categories (00053).
var helpdeskCategories = []api.HelpdeskReportCategoryCategory{api.HelpdeskReportCategoryCategoryIt, api.HelpdeskReportCategoryCategoryHr,
	api.HelpdeskReportCategoryCategoryPayroll, api.HelpdeskReportCategoryCategoryFacilities}

// helpdeskOf is help desk volumes and times by category, for tickets of people the caller covers, in
// the categories and branches the caller handles (app.bound_user_handles_ticket). Days are the
// company's; times are medians in hours from raising, over tickets raised in the period.
func helpdeskOf(ctx context.Context, tx db.Tx, from, to openapi_types.Date, s scope) (api.HelpdeskReport, error) {
	out := api.HelpdeskReport{From: from, To: to, Categories: []api.HelpdeskReportCategory{}}
	handled := []api.HelpdeskReportCategoryCategory{}
	for _, c := range helpdeskCategories {
		ok, err := db.HasPermission(ctx, tx, "helpdesk."+string(c)+".handle")
		if err != nil {
			return out, err
		}
		if ok {
			handled = append(handled, c)
		}
	}
	if len(handled) == 0 {
		return out, nil
	}
	args := []any{to.Time, from.Time}
	rows, err := tx.Query(ctx, `WITH `+people(s.Branch, s.Department, &args)+`,
	  t AS (
	    SELECT t.category, (t.created_at AT TIME ZONE tn.timezone)::date AS raised_on,
	           (t.resolved_at AT TIME ZONE tn.timezone)::date AS resolved_on, (t.closed_at AT TIME ZONE tn.timezone)::date AS closed_on,
	           extract(epoch FROM t.first_response_at - t.created_at) / 3600 AS response, extract(epoch FROM t.resolved_at - t.created_at) / 3600 AS resolution
	      FROM helpdesk_tickets t
	      JOIN tenants tn ON tn.id = t.tenant_id
	      JOIN people pp ON pp.id = t.requester_employee_id
	     WHERE app.bound_user_handles_ticket(t.category, t.branch_id) AND (t.created_at AT TIME ZONE tn.timezone)::date <= $1)
	  SELECT category,
	         count(*) FILTER (WHERE raised_on >= $2)::int,
	         count(*) FILTER (WHERE resolved_on BETWEEN $2 AND $1)::int,
	         count(*) FILTER (WHERE (resolved_on IS NULL OR resolved_on > $1) AND (closed_on IS NULL OR closed_on > $1))::int,
	         percentile_cont(0.5) WITHIN GROUP (ORDER BY response) FILTER (WHERE raised_on >= $2 AND response IS NOT NULL),
	         percentile_cont(0.5) WITHIN GROUP (ORDER BY resolution) FILTER (WHERE raised_on >= $2 AND resolution IS NOT NULL)
	    FROM t GROUP BY GROUPING SETS ((category), ())`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	byCategory := map[api.HelpdeskReportCategoryCategory]api.HelpdeskReportCategory{}
	for rows.Next() {
		var c *string
		var r api.HelpdeskReportCategory
		var response, resolution *float64
		if err := rows.Scan(&c, &r.Raised, &r.Resolved, &r.OpenAtEnd, &response, &resolution); err != nil {
			return out, err
		}
		r.MedianFirstResponseHours, r.MedianResolutionHours = hoursPtr(response), hoursPtr(resolution)
		if c == nil {
			out.Raised, out.Resolved, out.OpenAtEnd = r.Raised, r.Resolved, r.OpenAtEnd
			out.MedianFirstResponseHours, out.MedianResolutionHours = r.MedianFirstResponseHours, r.MedianResolutionHours
			continue
		}
		r.Category = api.HelpdeskReportCategoryCategory(*c)
		byCategory[r.Category] = r
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	for _, c := range handled {
		r, ok := byCategory[c]
		if !ok {
			r = api.HelpdeskReportCategory{Category: c}
		}
		out.Categories = append(out.Categories, r)
	}
	return out, nil
}

func hoursPtr(f *float64) *float32 {
	if f == nil {
		return nil
	}
	return ptr(two(*f))
}

func ptr[T any](v T) *T { return &v }

func (h *Handlers) GetUtilisationReport(ctx context.Context, req api.GetUtilisationReportRequestObject) (api.GetUtilisationReportResponseObject, error) {
	p := req.Params
	var out api.UtilisationReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := need(ctx, tx, moduleCodes[api.SavedReportKeyUtilisation]...); err != nil {
			return err
		}
		if err := period(p.From, p.To); err != nil {
			return err
		}
		var err error
		out, err = utilisationOf(ctx, tx, b, p.From, p.To, scope{p.BranchId, p.DepartmentId})
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetUtilisationReport200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetAssetReport(ctx context.Context, req api.GetAssetReportRequestObject) (api.GetAssetReportResponseObject, error) {
	p := req.Params
	var out api.AssetReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := need(ctx, tx, moduleCodes[api.SavedReportKeyAssets]...); err != nil {
			return err
		}
		if err := period(p.From, p.To); err != nil {
			return err
		}
		var err error
		out, err = assetsOf(ctx, tx, p.From, p.To, scope{p.BranchId, p.DepartmentId})
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetAssetReport200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetHelpdeskReport(ctx context.Context, req api.GetHelpdeskReportRequestObject) (api.GetHelpdeskReportResponseObject, error) {
	p := req.Params
	var out api.HelpdeskReport
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := need(ctx, tx, moduleCodes[api.SavedReportKeyHelpdesk]...); err != nil {
			return err
		}
		if err := period(p.From, p.To); err != nil {
			return err
		}
		var err error
		out, err = helpdeskOf(ctx, tx, p.From, p.To, scope{p.BranchId, p.DepartmentId})
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetHelpdeskReport200JSONResponse{Body: out}, nil
}
