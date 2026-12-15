-- Migration 00065 (IMP-140): the resource planner (PRJ-006, post-MVP under BR-SCOPE-001).
-- No allocation table: allocations stay project_assignments rows. The planner's thresholds
-- extend the IMP-131 project_settings row: the planned utilisation target, over-allocation and
-- the bench. Each is null until a company saves its own; app.planner_policy gives the
-- provisional defaults (target 85%, over-allocated above 100%, bench below 50%; the design
-- Resources.dc.html, illustrative, owner directive of 2026-12-13) and the row's version.
-- app.resource_planner_month gives the month's people and their allocation segments. It is a
-- definer because the API narrows assignment reads by scope (00022) while a project manager's
-- totals need the person's other projects too: those come back as one unnamed segment, so
-- another manager's projects are never named. Weighting: each assignment's percent times the
-- company working days it covers in the month over the month's working days (weekly off days
-- from leave_settings; holidays differ by branch and are not counted). Nothing names a rate.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('project.planner_settings_updated');

ALTER TABLE project_settings
  ADD COLUMN planner_target_percent smallint CHECK (planner_target_percent BETWEEN 1 AND 100),
  ADD COLUMN planner_over_percent   smallint CHECK (planner_over_percent BETWEEN 100 AND 300),
  ADD COLUMN planner_bench_percent  smallint CHECK (planner_bench_percent BETWEEN 1 AND 99);
COMMENT ON COLUMN project_settings.planner_target_percent IS 'Resource planner: the planned utilisation target (IMP-140); null means the provisional default, 85.';
COMMENT ON COLUMN project_settings.planner_over_percent IS 'Resource planner: a person is over-allocated above this total (IMP-140); null means the provisional default, 100.';
COMMENT ON COLUMN project_settings.planner_bench_percent IS 'Resource planner: a person is on the bench below this total (IMP-140); null means the provisional default, 50.';
GRANT INSERT (planner_target_percent, planner_over_percent, planner_bench_percent),
  UPDATE (planner_target_percent, planner_over_percent, planner_bench_percent)
  ON project_settings TO acube_app;

-- The planner thresholds in force, read under the caller's row security (another company's
-- row is invisible, so it gets the defaults). is_default: none saved; version: the row's.
-- +goose StatementBegin
CREATE FUNCTION app.planner_policy(p_tenant uuid)
RETURNS TABLE (target_percent integer, over_percent integer, bench_percent integer, is_default boolean, version integer)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(s.planner_target_percent, 85)::integer, coalesce(s.planner_over_percent, 100)::integer, coalesce(s.planner_bench_percent, 50)::integer,
         (s.planner_target_percent IS NULL AND s.planner_over_percent IS NULL AND s.planner_bench_percent IS NULL), coalesce(s.version, 0)
    FROM (SELECT 1) one LEFT JOIN public.project_settings s ON s.tenant_id = p_tenant
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.planner_policy(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.planner_policy(uuid) TO acube_app;

-- The month starting p_month (its first day). All scope (an all-branch grant of
-- projects.assignments.view or .manage): every employee active in the month (joined by its
-- end, not left before its start), every project named. Otherwise the people active in the month
-- with an assignment overlapping it on a project the bound user manages; their segments on
-- other projects are summed into one row with no project. A person with no segment has one row
-- with no project and no percent. The designation is the position in force on the month's last
-- day, or the person's last day when earlier.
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00065 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.resource_planner_month(date);
DROP FUNCTION app.planner_policy(uuid);
ALTER TABLE project_settings DROP COLUMN planner_target_percent, DROP COLUMN planner_over_percent, DROP COLUMN planner_bench_percent;
DELETE FROM app.application_audit_actions WHERE action = 'project.planner_settings_updated';
