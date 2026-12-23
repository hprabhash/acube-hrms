-- +goose Up
-- Migration 00234 (Z-92e; owner decision D-47, 2026-12-23; KL-87; PRJ-006; IMP-376): the planner's
-- month leaves out holidays. app.resource_planner_month weighs each person's share by their own
-- working days of the month: weekly offs and the published holidays of their branch on the day (or
-- of every branch) left out, as leave counts them (app.leave_halves). It returns those days as
-- working_days. A person on an assignment all month stays at its allocation; a holiday changes the
-- share of an assignment that covers part of the month. The return type changes, so the function is
-- dropped and created again with the same argument, security, settings and grants.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
DROP FUNCTION app.resource_planner_month(date);
-- +goose StatementBegin
CREATE FUNCTION app.resource_planner_month(p_month date)
RETURNS TABLE (employee_id uuid, employee_code text, display_name text, designation text, branch_id uuid, department_id uuid,
               joining_date date, exit_date date, project_id uuid, project_code text, project_name text, client_name text,
               billable boolean, weighted_percent numeric, working_days integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_end date;
  v_all boolean;
  v_offs smallint[];
BEGIN
  IF p_month IS NULL OR extract(day FROM p_month) <> 1 THEN
    RAISE EXCEPTION 'a month starts on its first day' USING ERRCODE = '22023';
  END IF;
  IF app.current_user_id() IS NULL THEN
    RETURN;
  END IF;
  v_end := (p_month + interval '1 month')::date - 1;
  v_all := app.bound_user_all_scope('projects.assignments.view') OR app.bound_user_all_scope('projects.assignments.manage');
  v_offs := coalesce((SELECT s.weekly_off_days FROM public.leave_settings s WHERE s.tenant_id = v_tenant), '{6,7}'::smallint[]);
  RETURN QUERY
  WITH active AS (
    SELECT e.* FROM public.employees e
     WHERE e.tenant_id = v_tenant AND e.joining_date <= v_end AND (e.exit_date IS NULL OR e.exit_date >= p_month)
  ), wd AS (
    -- D-47 (Z-92e): each person's working days of the month: weekly offs and the published
    -- holidays of their branch on the day (or of every branch) left out, as leave counts them.
    SELECT e.id AS employee_id, x.d
      FROM active e
     CROSS JOIN LATERAL (SELECT g.ts::date AS d FROM generate_series(p_month::timestamp, v_end::timestamp, interval '1 day') g(ts)) x
     WHERE NOT (extract(isodow FROM x.d)::smallint = ANY (v_offs))
       AND NOT EXISTS (
         SELECT 1 FROM public.holidays h
           JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
          WHERE h.tenant_id = v_tenant AND c.status = 'published' AND h.holiday_date = x.d
            AND (c.branch_id IS NULL OR c.branch_id = (
                 SELECT ep.branch_id FROM public.employee_positions ep
                  WHERE ep.tenant_id = v_tenant AND ep.employee_id = e.id
                    AND ep.effective_from <= x.d AND (ep.effective_to IS NULL OR ep.effective_to > x.d)
                  ORDER BY ep.effective_from DESC LIMIT 1)))
  ), month_days AS (
    SELECT wd.employee_id, count(*)::integer AS n FROM wd GROUP BY 1
  ), asg AS (
    SELECT a.id, a.employee_id, a.project_id, a.billable, p.code, p.name AS pname, c.name AS cname, a.allocation_percent,
           (v_all OR app.bound_user_covers_project('projects.assignments.view', p.manager_employee_id)
                  OR app.bound_user_covers_project('projects.assignments.manage', p.manager_employee_id)) AS covered,
           -- Only the days the person is employed count (Codex review): a joiner's or leaver's
           -- assignment is clipped to their joining and exit dates as well as the month.
           greatest(a.start_date, p_month, e.joining_date) AS s_from,
           least(coalesce(a.end_date, v_end), v_end, coalesce(e.exit_date, v_end)) AS s_to
      FROM public.project_assignments a
      JOIN active e ON e.id = a.employee_id
      JOIN public.projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id
      JOIN public.clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id
     WHERE a.tenant_id = v_tenant
       AND greatest(a.start_date, p_month, e.joining_date) <= least(coalesce(a.end_date, v_end), v_end, coalesce(e.exit_date, v_end))
  ), weighted AS (
    -- The share over the person's working days of the month; a month with none (every day off)
    -- counts the whole allocation, as before.
    SELECT asg.*, asg.allocation_percent * CASE WHEN coalesce(md.n, 0) = 0 THEN 1 ELSE
             (SELECT count(*) FROM wd WHERE wd.employee_id = asg.employee_id AND wd.d BETWEEN asg.s_from AND asg.s_to)::numeric / md.n END AS weight
      FROM asg LEFT JOIN month_days md ON md.employee_id = asg.employee_id
  ), people AS (
    SELECT e.* FROM active e
     WHERE v_all OR EXISTS (SELECT 1 FROM asg WHERE asg.employee_id = e.id AND asg.covered)
  ), segs AS (
    SELECT w.employee_id, CASE WHEN w.covered THEN w.project_id END AS project_id, CASE WHEN w.covered THEN w.code END AS code,
           CASE WHEN w.covered THEN w.pname END AS pname, CASE WHEN w.covered THEN w.cname END AS cname,
           CASE WHEN w.covered THEN w.billable END AS billable, sum(w.weight) AS weight
      FROM weighted w
     GROUP BY 1, 2, 3, 4, 5, 6
  )
  SELECT e.id, e.employee_code, coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name), pos.dname, pos.branch_id, pos.department_id,
         e.joining_date, e.exit_date, s.project_id, s.code, s.pname, s.cname, s.billable, round(s.weight, 2), coalesce(md.n, 0)
    FROM people e
    LEFT JOIN LATERAL (SELECT ep.branch_id, ep.department_id, d.name AS dname FROM public.employee_positions ep
                         JOIN public.designations d ON d.tenant_id = ep.tenant_id AND d.id = ep.designation_id
                        WHERE ep.tenant_id = e.tenant_id AND ep.employee_id = e.id AND ep.effective_from <= least(v_end, coalesce(e.exit_date, v_end))
                          AND (ep.effective_to IS NULL OR ep.effective_to > least(v_end, coalesce(e.exit_date, v_end)))
                        ORDER BY ep.effective_from DESC LIMIT 1) pos ON true
    LEFT JOIN month_days md ON md.employee_id = e.id
    LEFT JOIN segs s ON s.employee_id = e.id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.resource_planner_month(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.resource_planner_month(date) TO acube_app;
COMMENT ON FUNCTION app.resource_planner_month(date) IS 'The resource planner''s month (IMP-140, IMP-376): the people in scope with their assignments, each share weighted by the person''s working days (weekly offs and their branch''s published holidays left out), with those days.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00234 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.resource_planner_month(date);
-- +goose StatementBegin
CREATE FUNCTION app.resource_planner_month(p_month date)
RETURNS TABLE (employee_id uuid, employee_code text, display_name text, designation text, branch_id uuid, department_id uuid,
               joining_date date, exit_date date, project_id uuid, project_code text, project_name text, client_name text,
               billable boolean, weighted_percent numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_end date;
  v_all boolean;
  v_offs smallint[];
  v_days integer;
BEGIN
  IF p_month IS NULL OR extract(day FROM p_month) <> 1 THEN
    RAISE EXCEPTION 'a month starts on its first day' USING ERRCODE = '22023';
  END IF;
  IF app.current_user_id() IS NULL THEN
    RETURN;
  END IF;
  v_end := (p_month + interval '1 month')::date - 1;
  v_all := app.bound_user_all_scope('projects.assignments.view') OR app.bound_user_all_scope('projects.assignments.manage');
  v_offs := coalesce((SELECT s.weekly_off_days FROM public.leave_settings s WHERE s.tenant_id = app.current_tenant_id()), '{6,7}'::smallint[]);
  SELECT count(*) INTO v_days FROM generate_series(p_month::timestamp, v_end::timestamp, interval '1 day') g(ts)
   WHERE NOT (extract(isodow FROM g.ts)::smallint = ANY (v_offs));
  RETURN QUERY
  WITH asg AS (
    SELECT a.employee_id, a.project_id, a.billable, p.code, p.name AS pname, c.name AS cname,
           (v_all OR app.bound_user_covers_project('projects.assignments.view', p.manager_employee_id)
                  OR app.bound_user_covers_project('projects.assignments.manage', p.manager_employee_id)) AS covered,
           -- Only the days the person is employed count (Codex review): a joiner's or leaver's
           -- assignment is clipped to their joining and exit dates as well as the month.
           a.allocation_percent * CASE WHEN v_days = 0 THEN 1 ELSE
             (SELECT count(*) FROM generate_series(greatest(a.start_date, p_month, e.joining_date)::timestamp,
                                                   least(coalesce(a.end_date, v_end), v_end, coalesce(e.exit_date, v_end))::timestamp, interval '1 day') g(ts)
               WHERE NOT (extract(isodow FROM g.ts)::smallint = ANY (v_offs)))::numeric / v_days END AS weight
      FROM public.project_assignments a
      JOIN public.employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
      JOIN public.projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id
      JOIN public.clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id
     WHERE a.tenant_id = app.current_tenant_id()
       AND greatest(a.start_date, p_month, e.joining_date) <= least(coalesce(a.end_date, v_end), v_end, coalesce(e.exit_date, v_end))
  ), people AS (
    SELECT e.* FROM public.employees e
     WHERE e.tenant_id = app.current_tenant_id() AND e.joining_date <= v_end AND (e.exit_date IS NULL OR e.exit_date >= p_month)
       AND (v_all OR EXISTS (SELECT 1 FROM asg WHERE asg.employee_id = e.id AND asg.covered))
  ), segs AS (
    SELECT asg.employee_id, CASE WHEN asg.covered THEN asg.project_id END AS project_id, CASE WHEN asg.covered THEN asg.code END AS code,
           CASE WHEN asg.covered THEN asg.pname END AS pname, CASE WHEN asg.covered THEN asg.cname END AS cname,
           CASE WHEN asg.covered THEN asg.billable END AS billable, sum(asg.weight) AS weight
      FROM asg
     GROUP BY 1, 2, 3, 4, 5, 6
  )
  SELECT e.id, e.employee_code, coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name), pos.dname, pos.branch_id, pos.department_id,
         e.joining_date, e.exit_date, s.project_id, s.code, s.pname, s.cname, s.billable, round(s.weight, 2)
    FROM people e
    LEFT JOIN LATERAL (SELECT ep.branch_id, ep.department_id, d.name AS dname FROM public.employee_positions ep
                         JOIN public.designations d ON d.tenant_id = ep.tenant_id AND d.id = ep.designation_id
                        WHERE ep.tenant_id = e.tenant_id AND ep.employee_id = e.id AND ep.effective_from <= least(v_end, coalesce(e.exit_date, v_end))
                          AND (ep.effective_to IS NULL OR ep.effective_to > least(v_end, coalesce(e.exit_date, v_end)))
                        ORDER BY ep.effective_from DESC LIMIT 1) pos ON true
    LEFT JOIN segs s ON s.employee_id = e.id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.resource_planner_month(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.resource_planner_month(date) TO acube_app;
