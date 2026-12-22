-- +goose Up
-- Z-40c2 (owner decision D-24 (6); KL-96): project managers get utilisation and hours for their
-- projects. Timesheet, leave and employee rows are visible only to the employee, their manager and
-- their readers (00024, 00026), so, as the project dashboard does (00064), two definer readers give
-- a project manager the totals: app.report_project_people, the people assigned in the period to a
-- project whose manager is the caller's own employee record, with their approved and billable hours
-- (all their projects, as utilisation is against the whole working week; as app.pm_team_week) and
-- their approved leave days inside the period (D-24 (3)); app.report_project_hours, those projects'
-- approved and billable hours. Only for holders of projects.master.view or .manage; nothing names an
-- entry, a leave type or a reason.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- The projects the bound user manages: their own employee record is the manager, and they hold
-- projects.master.view or .manage. Empty when unbound.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_managed_projects() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.id FROM public.projects p
    JOIN public.employees e ON e.tenant_id = p.tenant_id AND e.id = p.manager_employee_id
   WHERE app.current_user_id() IS NOT NULL AND p.tenant_id = app.current_tenant_id() AND e.user_id = app.current_user_id()
     AND (app.current_user_has_permission('projects.master.view') OR app.current_user_has_permission('projects.master.manage'))
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.report_project_people(p_from date, p_to date)
RETURNS TABLE (employee_id uuid, employee_code text, display_name text, branch_id uuid, branch_name text,
               department_id uuid, department_name text, days integer, approved_hours numeric, billable_hours numeric, leave_days numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 366 THEN
    RAISE EXCEPTION 'the period runs forwards over at most 366 days' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH ppl AS (
    SELECT DISTINCT a.employee_id FROM public.project_assignments a
     WHERE a.tenant_id = app.current_tenant_id() AND a.project_id IN (SELECT app.bound_user_managed_projects())
       AND a.start_date <= p_to AND (a.end_date IS NULL OR a.end_date >= p_from)),
  emp AS (
    SELECT e.id, e.employee_code, e.first_name || ' ' || e.last_name AS name, pos.branch_id, pos.department_id,
           (least(p_to, coalesce(e.exit_date, p_to)) - greatest(p_from, e.joining_date) + 1) AS days
      FROM ppl JOIN public.employees e ON e.tenant_id = app.current_tenant_id() AND e.id = ppl.employee_id
      LEFT JOIN LATERAL (SELECT p.branch_id, p.department_id FROM public.employee_positions p
                          WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.effective_from <= p_to
                          ORDER BY p.effective_from DESC LIMIT 1) pos ON true
     WHERE e.joining_date <= p_to AND (e.exit_date IS NULL OR e.exit_date >= p_from) AND NOT app.joiner_never_joined(e.id)),
  hrs AS (
    SELECT te.employee_id, sum(te.actual_hours) AS approved, coalesce(sum(te.actual_hours) FILTER (WHERE b.billable), 0) AS billable
      FROM public.timesheet_entries te
      JOIN public.timesheet_weeks w ON w.tenant_id = te.tenant_id AND w.id = te.week_id AND w.status = 'approved'
      JOIN emp ON emp.id = te.employee_id
      LEFT JOIN LATERAL (SELECT bool_or(pa.billable) AS billable FROM public.project_assignments pa
                          WHERE pa.tenant_id = te.tenant_id AND pa.project_id = te.project_id AND pa.employee_id = te.employee_id
                            AND pa.start_date <= te.work_date AND (pa.end_date IS NULL OR pa.end_date >= te.work_date)) b ON true
     WHERE te.tenant_id = app.current_tenant_id() AND te.work_date BETWEEN p_from AND p_to
     GROUP BY te.employee_id),
  lv AS (
    SELECT l.employee_id,
           sum(CASE WHEN l.start_date >= p_from AND l.end_date <= p_to THEN l.days
                    ELSE least(l.days, app.leave_halves(l.tenant_id, l.employee_id, greatest(l.start_date, p_from), least(l.end_date, p_to),
                           CASE WHEN l.start_date >= p_from THEN l.start_half ELSE 'full' END,
                           CASE WHEN l.end_date <= p_to THEN l.end_half ELSE 'full' END) / 2.0) END) AS days
      FROM public.leave_requests l JOIN emp ON emp.id = l.employee_id
     WHERE l.tenant_id = app.current_tenant_id() AND l.status = 'approved' AND l.start_date <= p_to AND l.end_date >= p_from
     GROUP BY l.employee_id)
  SELECT emp.id, emp.employee_code::text, emp.name::text, br.id, br.name::text, d.id, d.name::text, emp.days::integer,
         coalesce(h.approved, 0)::numeric(12, 2), coalesce(h.billable, 0)::numeric(12, 2), coalesce(lv.days, 0)::numeric(6, 1)
    FROM emp
    LEFT JOIN hrs h ON h.employee_id = emp.id
    LEFT JOIN lv ON lv.employee_id = emp.id
    LEFT JOIN public.branches br ON br.tenant_id = app.current_tenant_id() AND br.id = emp.branch_id
    LEFT JOIN public.departments d ON d.tenant_id = app.current_tenant_id() AND d.id = emp.department_id;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.report_project_hours(p_from date, p_to date)
RETURNS TABLE (project_id uuid, project_code text, project_name text, client_id uuid, client_code text, client_name text,
               approved_hours numeric, billable_hours numeric, people integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 366 THEN
    RAISE EXCEPTION 'the period runs forwards over at most 366 days' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT pr.id, pr.code::text, pr.name::text, c.id, c.code::text, c.name::text,
         sum(te.actual_hours)::numeric(12, 2),
         coalesce(sum(te.actual_hours) FILTER (WHERE b.billable), 0)::numeric(12, 2),
         count(DISTINCT te.employee_id)::integer
    FROM public.timesheet_entries te
    JOIN public.timesheet_weeks w ON w.tenant_id = te.tenant_id AND w.id = te.week_id AND w.status = 'approved'
    JOIN public.projects pr ON pr.tenant_id = te.tenant_id AND pr.id = te.project_id
    JOIN public.clients c ON c.tenant_id = pr.tenant_id AND c.id = pr.client_id
    LEFT JOIN LATERAL (SELECT bool_or(pa.billable) AS billable FROM public.project_assignments pa
                        WHERE pa.tenant_id = te.tenant_id AND pa.project_id = te.project_id AND pa.employee_id = te.employee_id
                          AND pa.start_date <= te.work_date AND (pa.end_date IS NULL OR pa.end_date >= te.work_date)) b ON true
   WHERE te.tenant_id = app.current_tenant_id() AND te.work_date BETWEEN p_from AND p_to
     AND te.project_id IN (SELECT app.bound_user_managed_projects())
   GROUP BY pr.id, pr.code, pr.name, c.id, c.code, c.name;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_managed_projects(), app.report_project_people(date, date), app.report_project_hours(date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.bound_user_managed_projects(), app.report_project_people(date, date), app.report_project_hours(date, date) TO acube_app;
COMMENT ON FUNCTION app.bound_user_managed_projects() IS 'Z-40c2 (D-24 (6)): projects whose manager is the bound user''s own employee record, when they hold projects.master.view or .manage.';
COMMENT ON FUNCTION app.report_project_people(date, date) IS 'Z-40c2 (D-24 (6)): people assigned in the period to a project the bound user manages, with approved and billable hours and approved leave days inside the period, for the project manager''s utilisation report.';
COMMENT ON FUNCTION app.report_project_hours(date, date) IS 'Z-40c2 (D-24 (6)): approved and billable hours in the period on the projects the bound user manages.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00206 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.report_project_hours(date, date);
DROP FUNCTION app.report_project_people(date, date);
DROP FUNCTION app.bound_user_managed_projects();
