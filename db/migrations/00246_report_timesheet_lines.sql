-- +goose Up
-- Migration 00246 (NFR-004; IMP-387): app.report_timesheet_lines, the timesheet reports' hours read
-- in time. The timesheet hours and utilisation reports read timesheet_entries under its row policies,
-- which check each entry; for a branch-limited reader a year of entries (some 400,000 at 2,000
-- people) took seconds, mostly in the per-entry approver check. This function answers exactly what
-- those policies let the caller read (all-scope timesheets.view, their own, their direct reports,
-- the people their timesheets.view covers, or a week they approve), checking once a person and,
-- for anyone else, once a week. p_employees is the report's own people (its reports.view scope),
-- and only narrows the answer. The answer is approved and submitted hours by person, project and
-- week status inside the period, with the billable hours: those on a day a billable assignment of
-- the person to the project covers. Assignments of a person to a project never overlap (the
-- exclusion constraint), so the join counts an entry once. Unbound, it answers nothing.
--
-- Two set versions of per-row checks, for the reports' people (internal/reports, people()): a
-- definer function with its own search_path is never inlined, and at 2,000 people one call a row
-- cost some 0.3 s a report.
-- - app.never_joined_employees(): the employees app.joiner_never_joined is true for (status
--   onboarding, or a withdrawn onboarding), in the bound company.
-- - app.bound_user_covered_branches(p_code): the branches the caller's branch-limited grants of
--   p_code name. app.bound_user_covers_branch(p_code, b) is then "covers_branch(p_code, null) (an
--   all-branch grant) or b in this set".
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose StatementBegin
CREATE FUNCTION app.report_timesheet_lines(p_from date, p_to date, p_employees uuid[])
RETURNS TABLE (employee_id uuid, project_id uuid, status text, hours numeric, billable_hours numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH t AS MATERIALIZED (SELECT app.current_tenant_id() AS id),
  asked AS MATERIALIZED (SELECT DISTINCT x AS id FROM unnest(p_employees) x WHERE x IS NOT NULL),
  seen AS MATERIALIZED (
    SELECT a.id FROM asked a
     WHERE (SELECT app.bound_user_all_scope('timesheets.view'))
        OR a.id IN (SELECT app.bound_user_employees())
        OR a.id IN (SELECT app.bound_user_reports())
        OR a.id IN (SELECT app.bound_user_covered_employees('timesheets.view'))),
  wk AS MATERIALIZED (
    SELECT w.id, w.status FROM public.timesheet_weeks w
     WHERE w.tenant_id = (SELECT id FROM t) AND w.status IN ('approved', 'submitted')
       AND w.employee_id IN (SELECT id FROM asked)
       AND w.week_start <= p_to AND w.week_start + 6 >= p_from
       AND CASE WHEN w.employee_id IN (SELECT id FROM seen) THEN true
                ELSE w.approval_request_id IS NOT NULL AND app.bound_user_approves(w.approval_request_id) END),
  -- The asked people's billable assignments, read once and hashed: probing the GiST index once an
  -- entry cost about 1 s a month at 2,000 people.
  asg AS MATERIALIZED (
    SELECT x.id, x.employee_id, x.project_id, x.start_date, x.end_date FROM public.project_assignments x
     WHERE x.tenant_id = (SELECT id FROM t) AND x.billable AND x.employee_id IN (SELECT id FROM asked))
  SELECT te.employee_id, te.project_id, wk.status, sum(te.actual_hours),
         coalesce(sum(te.actual_hours) FILTER (WHERE a.id IS NOT NULL), 0)
    FROM public.timesheet_entries te
    JOIN wk ON wk.id = te.week_id
    LEFT JOIN asg a ON a.project_id = te.project_id AND a.employee_id = te.employee_id
                   AND a.start_date <= te.work_date AND (a.end_date IS NULL OR a.end_date >= te.work_date)
   WHERE te.tenant_id = (SELECT id FROM t) AND te.work_date BETWEEN p_from AND p_to
   GROUP BY te.employee_id, te.project_id, wk.status
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.report_timesheet_lines(date, date, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.report_timesheet_lines(date, date, uuid[]) TO acube_app;
COMMENT ON FUNCTION app.report_timesheet_lines(date, date, uuid[]) IS 'NFR-004 (IMP-387): approved and submitted hours by person, project and week status in a period, with billable hours, exactly as the timesheet row policies let the caller read them, checked once a person (once a week for approvers); p_employees narrows to the report''s people.';

-- +goose StatementBegin
CREATE FUNCTION app.never_joined_employees() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT e.id FROM public.employees e WHERE e.tenant_id = app.current_tenant_id() AND e.status = 'onboarding'
  UNION
  SELECT o.employee_id FROM public.onboardings o WHERE o.tenant_id = app.current_tenant_id() AND o.stage = 'withdrawn'
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.never_joined_employees() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.never_joined_employees() TO acube_app;
COMMENT ON FUNCTION app.never_joined_employees() IS 'NFR-004 (IMP-387): the bound company''s employees app.joiner_never_joined is true for, as a set (one call a report rather than one a row).';

-- +goose StatementBegin
CREATE FUNCTION app.bound_user_covered_branches(p_code text) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT DISTINCT urb.branch_id
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
    JOIN public.user_role_branches urb ON urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
   WHERE app.current_user_id() IS NOT NULL
     AND ur.tenant_id = app.current_tenant_id() AND ur.user_id = app.current_user_id()
     AND rp.permission_code = p_code AND rp.grant_kind = 'use'
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_covered_branches(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_covered_branches(text) TO acube_app;
COMMENT ON FUNCTION app.bound_user_covered_branches(text) IS 'NFR-004 (IMP-387): the branches the caller''s branch-limited grants of p_code name; with app.bound_user_covers_branch(p_code, null) for all-branch grants, the set version of app.bound_user_covers_branch.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00246 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.report_timesheet_lines(date, date, uuid[]);
DROP FUNCTION IF EXISTS app.never_joined_employees();
DROP FUNCTION IF EXISTS app.bound_user_covered_branches(text);
