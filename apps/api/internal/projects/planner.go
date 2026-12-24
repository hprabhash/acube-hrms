package projects

// The resource planner (IMP-140; PRJ-006): allocation by person for a month, planned from
// assignments (not timesheets). The people and their weighted segments come from the definer
// app.resource_planner_month (migration 00065), which applies the scope: with project scope the
// people on the projects the caller manages, their other projects as one unnamed segment; with
// all scope every employee active in the month. Flags and KPIs are computed here from the
// planner thresholds, held on the IMP-131 project settings row. Never a rate.

import (
	"context"
	"errors"
	"math"
	"regexp"
	"sort"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// plannerSource names where the default thresholds come from: the design's illustrative values,
// provisional until the owner decides (target 85%, over-allocated above 100%, bench below 50%,
// held once, in app.planner_policy).
const plannerSource = "Provisional default (design Resources.dc.html, illustrative)"

// plannerMonths: how far from the current month the planner may look, either way.
const plannerMonths = 12

type plannerPolicy struct {
	target, over, bench, version int
	isDefault                    bool
}

func loadPlannerPolicy(ctx context.Context, tx db.Tx, tenant string) (plannerPolicy, error) {
	var p plannerPolicy
	err := tx.QueryRow(ctx, `SELECT target_percent, over_percent, bench_percent, is_default, version FROM app.planner_policy($1)`, tenant).
		Scan(&p.target, &p.over, &p.bench, &p.isDefault, &p.version)
	return p, err
}

func (p plannerPolicy) settings() api.PlannerSettings {
	out := api.PlannerSettings{TargetPercent: p.target, OverAllocatedAbovePercent: p.over, BenchBelowPercent: p.bench,
		IsDefault: p.isDefault, Source: "Company setting", Version: versionTag(p.version)}
	if p.isDefault {
		out.Source = plannerSource
	}
	return out
}

// plannerScope answers whether the caller reads with all scope, or 403 unless they read with
// project scope: a branch-limited grant whose holder manages at least one project. A holder
// who manages none (a team-only holder) is refused (recorded default, IMP-140).
func plannerScope(ctx context.Context, tx db.Tx, b db.Binding) (bool, error) {
	if err := module.Need(ctx, tx, assignView); err != nil {
		return false, err
	}
	all, err := allScope(ctx, tx, assignView)
	if err != nil || all {
		return all, err
	}
	if all, err = allScope(ctx, tx, assignManage); err != nil || all {
		return all, err
	}
	var manages bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM projects p JOIN employees e ON e.tenant_id = p.tenant_id AND e.id = p.manager_employee_id
		WHERE e.user_id = $1)`, b.UserID).Scan(&manages); err != nil {
		return false, err
	}
	if !manages {
		return false, module.Refuse(httpx.Forbidden())
	}
	return false, nil
}

var monthRE = regexp.MustCompile(`^(\d{4})-(0[1-9]|1[0-2])$`)

// plannerMonth is the first day of the month asked for (the current one by default), or 422
// beyond twelve months either way.
func plannerMonth(ctx context.Context, tx db.Tx, b db.Binding, q *string) (time.Time, error) {
	var today time.Time
	if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = $1`, b.TenantID).Scan(&today); err != nil {
		return time.Time{}, err
	}
	cur := time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC)
	if q == nil {
		return cur, nil
	}
	bad := module.Invalid("/month", "out_of_range", "Choose a month up to 12 months either way, as 2026-12.")
	m := monthRE.FindStringSubmatch(*q)
	if m == nil {
		return time.Time{}, bad
	}
	y, _ := strconv.Atoi(m[1])
	n, _ := strconv.Atoi(m[2])
	diff := (y-cur.Year())*12 + n - int(cur.Month())
	if diff > plannerMonths || diff < -plannerMonths {
		return time.Time{}, bad
	}
	return time.Date(y, time.Month(n), 1, 0, 0, 0, 0, time.UTC), nil
}

// GetResourcePlanner answers project-scope (the projects they manage) and all-scope holders of
// projects.assignments.view.
func (h *Handlers) GetResourcePlanner(ctx context.Context, req api.GetResourcePlannerRequestObject) (api.GetResourcePlannerResponseObject, error) {
	out := api.ResourcePlanner{Rows: []api.ResourcePlannerRow{}, Scope: api.ResourcePlannerScopeProject}
	q := req.Params
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		all, err := plannerScope(ctx, tx, b)
		if err != nil {
			return err
		}
		if all {
			out.Scope = api.ResourcePlannerScopeAll
		}
		m, err := plannerMonth(ctx, tx, b, q.Month)
		if err != nil {
			return err
		}
		end := m.AddDate(0, 1, -1)
		out.Month.Month, out.Month.Start, out.Month.End = m.Format("2006-01"), date(m), date(end)
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM generate_series($1::date::timestamp, $2::date::timestamp, interval '1 day') g(ts)
			WHERE NOT (extract(isodow FROM g.ts)::smallint = ANY (coalesce((SELECT s.weekly_off_days FROM leave_settings s), '{6,7}'::smallint[])))
			-- D-47 (Z-92e): the published holidays of every branch are left out too.
			AND NOT EXISTS (SELECT 1 FROM holidays h JOIN holiday_calendars c ON c.id = h.holiday_calendar_id
				WHERE c.status = 'published' AND c.branch_id IS NULL AND h.holiday_date = g.ts::date)`,
			m, end).Scan(&out.Month.WorkingDays); err != nil {
			return err
		}
		p, err := loadPlannerPolicy(ctx, tx, b.TenantID)
		if err != nil {
			return err
		}
		out.Settings = p.settings()
		if err := plannerRows(ctx, tx, &out, m, q.BranchId, q.DepartmentId); err != nil {
			return err
		}
		plannerFlags(&out, p)
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetResourcePlanner200JSONResponse{Body: out}, nil
}

// plannerRows reads the month's people and segments, filtered by branch and department (the
// position in force at the month's end), by name; named projects by name, the unnamed last.
func plannerRows(ctx context.Context, tx db.Tx, out *api.ResourcePlanner, m time.Time, branch, department *openapi_types.UUID) error {
	rows, err := tx.Query(ctx, `SELECT employee_id, employee_code, display_name, designation, joining_date, exit_date,
		project_id, project_code, project_name, client_name, billable, weighted_percent::float8, working_days
		FROM app.resource_planner_month($1)
		WHERE ($2::uuid IS NULL OR branch_id = $2) AND ($3::uuid IS NULL OR department_id = $3)
		ORDER BY display_name, employee_code, project_id IS NULL, project_name, project_code`, m, branch, department)
	if err != nil {
		return err
	}
	defer rows.Close()
	index := map[openapi_types.UUID]int{}
	for rows.Next() {
		var r api.ResourcePlannerRow
		var g api.ResourcePlannerSegment
		var joined time.Time
		var exit *time.Time
		var pct *float64
		if err := rows.Scan(&r.Employee.Id, &r.Employee.EmployeeCode, &r.Employee.DisplayName, &r.Designation, &joined, &exit,
			&g.ProjectId, &g.ProjectCode, &g.ProjectName, &g.ClientName, &g.Billable, &pct, &r.WorkingDays); err != nil {
			return err
		}
		i, seen := index[r.Employee.Id]
		if !seen {
			r.JoiningDate, r.ExitDate, r.Segments = date(joined), apiDate(exit), []api.ResourcePlannerSegment{}
			out.Rows = append(out.Rows, r)
			i = len(out.Rows) - 1
			index[r.Employee.Id] = i
		}
		if pct != nil {
			g.Percent = *pct
			out.Rows[i].Segments = append(out.Rows[i].Segments, g)
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	ids := make([]openapi_types.UUID, len(out.Rows))
	for i := range out.Rows {
		ids[i] = out.Rows[i].Employee.Id
	}
	shares, err := workPercents(ctx, tx, ids)
	if err != nil {
		return err
	}
	for i := range out.Rows {
		out.Rows[i].WorkPercent = shares[out.Rows[i].Employee.Id]
	}
	return nil
}

// plannerFlags totals each row, flags it against the thresholds and fills the KPIs: planned
// utilisation is the mean over the rows of min(100, total).
func plannerFlags(out *api.ResourcePlanner, p plannerPolicy) {
	sum := 0
	for i := range out.Rows {
		r := &out.Rows[i]
		total := 0.0
		for _, g := range r.Segments {
			total += g.Percent
		}
		r.TotalPercent = int(math.Round(total))
		// D-61 (c): judged against the person's own capacity; 100 % of a half-time person is 50 %
		// of a full-time month.
		share := r.WorkPercent
		if share <= 0 {
			share = 100
		}
		own := int(math.Round(total * 100 / float64(share)))
		r.OverAllocated, r.Bench = own > p.over, own < p.bench
		if r.OverAllocated {
			out.Kpis.OverAllocatedCount++
		}
		if r.Bench {
			out.Kpis.BenchCount++
		}
		sum += min(100, own)
	}
	out.Kpis.People = len(out.Rows)
	if len(out.Rows) > 0 {
		out.Kpis.PlannedUtilisationPercent = module.Ptr(int(math.Round(float64(sum) / float64(len(out.Rows)))))
	}
	sort.SliceStable(out.Rows, func(i, j int) bool { return out.Rows[i].Employee.DisplayName < out.Rows[j].Employee.DisplayName })
}

// GetPlannerSettings answers the planner's readers.
func (h *Handlers) GetPlannerSettings(ctx context.Context, _ api.GetPlannerSettingsRequestObject) (api.GetPlannerSettingsResponseObject, error) {
	var out api.PlannerSettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if _, err := plannerScope(ctx, tx, b); err != nil {
			return err
		}
		p, err := loadPlannerPolicy(ctx, tx, b.TenantID)
		out = p.settings()
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPlannerSettings200JSONResponse{Body: out, Headers: api.GetPlannerSettings200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func checkPlannerSettings(in api.PlannerSettingsInput) error {
	switch {
	case in.TargetPercent < 1 || in.TargetPercent > 100:
		return module.Invalid("/targetPercent", "range", "Choose from 1 to 100.")
	case in.OverAllocatedAbovePercent < 100 || in.OverAllocatedAbovePercent > 300:
		return module.Invalid("/overAllocatedAbovePercent", "range", "Choose from 100 to 300.")
	case in.BenchBelowPercent < 1 || in.BenchBelowPercent > 99:
		return module.Invalid("/benchBelowPercent", "range", "Choose from 1 to 99.")
	}
	return nil
}

// UpdatePlannerSettings is for all-branch holders of projects.master.manage. The thresholds share
// the project settings' row and version; a first save from the defaults writes the row with the
// project settings' provisional values.
func (h *Handlers) UpdatePlannerSettings(ctx context.Context, req api.UpdatePlannerSettingsRequestObject) (api.UpdatePlannerSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	in := *req.Body
	var out api.PlannerSettings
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
		if err := checkPlannerSettings(in); err != nil {
			return err
		}
		// As for the project settings (Codex IMP-131): the write checks the version itself.
		q := `UPDATE project_settings SET planner_target_percent = $2, planner_over_percent = $3, planner_bench_percent = $4
			WHERE tenant_id = $1 AND version = $5`
		if want == 0 {
			q = `INSERT INTO project_settings (tenant_id, weekly_hours, leave_day_hours, under_percent, over_percent, approval_wait_days,
					planner_target_percent, planner_over_percent, planner_bench_percent)
				SELECT $1, d.weekly_hours, d.leave_day_hours, d.under_percent, d.over_percent, d.approval_wait_days, $2, $3, $4
				  FROM app.project_policy($1) d WHERE $5::int = 0
				ON CONFLICT (tenant_id) DO NOTHING`
		}
		tag, err := tx.Exec(ctx, q, b.TenantID, in.TargetPercent, in.OverAllocatedAbovePercent, in.BenchBelowPercent, want)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return module.Refuse(httpx.StaleVersion())
		}
		p, err := loadPlannerPolicy(ctx, tx, b.TenantID)
		if err != nil {
			return err
		}
		out = p.settings()
		return audit(ctx, tx, b, "project.planner_settings_updated", "project_settings", "")
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UpdatePlannerSettings200JSONResponse{Body: out, Headers: api.UpdatePlannerSettings200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}
