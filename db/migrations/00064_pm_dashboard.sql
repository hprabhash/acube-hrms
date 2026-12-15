-- Migration 00064 (IMP-131): the project manager dashboard (PRJ-005, X-22).
-- project_settings: a company's working week, the hours a leave day takes, the utilisation
-- bands and how long an approval may wait before it is flagged. Until a company saves its own,
-- app.project_policy gives the provisional defaults (owner directive of 2026-12-13; the design
-- PMDashboard.dc.html, illustrative): 40 hours, 8 hours, under 60%, over 110%, 2 days. Only
-- all-branch holders of projects.master.manage write them; the resource planner (IMP-140)
-- extends this table rather than adding another.
-- Two definer readers, because timesheet and leave rows are visible only to the employee, their
-- manager and their readers (00024, 00026), while a project's readers may see its people's
-- totals (PRJ-005): app.pm_team_week gives the people assigned in a week to the projects the
-- bound user covers (projects.master.view or .manage), with their timesheet status, the hours
-- of a submitted or approved week (never a draft's) and their approved leave days on working
-- days; app.project_hours_between gives approved, billable and pending hours per covered
-- project over a range. Nothing names an entry, a leave type or a reason.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('project.settings_updated');

CREATE TABLE project_settings (
  tenant_id          uuid PRIMARY KEY REFERENCES tenants (id),
  weekly_hours       numeric(4, 1) NOT NULL CHECK (weekly_hours BETWEEN 1 AND 100 AND weekly_hours * 2 = trunc(weekly_hours * 2)),
  leave_day_hours    numeric(3, 1) NOT NULL CHECK (leave_day_hours BETWEEN 0.5 AND 24 AND leave_day_hours * 2 = trunc(leave_day_hours * 2)),
  under_percent      smallint NOT NULL CHECK (under_percent BETWEEN 1 AND 99),
  over_percent       smallint NOT NULL CHECK (over_percent BETWEEN 101 AND 300),
  approval_wait_days smallint NOT NULL CHECK (approval_wait_days BETWEEN 1 AND 30),
  updated_by         uuid NOT NULL,
  version            integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (under_percent < over_percent),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE project_settings IS 'A company''s project settings: the working week and leave day in hours, the utilisation bands and the approval wait (IMP-131; provisional defaults in app.project_policy when absent).';
SELECT app.apply_tenant_policy('project_settings');

-- Who and when are stamped; each change counts a version.
-- +goose StatementBegin
CREATE FUNCTION app.project_settings_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  NEW.updated_by := app.current_user_id();
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1; NEW.updated_at := now();
  ELSE
    NEW.tenant_id := OLD.tenant_id; NEW.version := OLD.version + 1; NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.project_settings_guard() FROM PUBLIC;
CREATE TRIGGER project_settings_guard BEFORE INSERT OR UPDATE ON project_settings FOR EACH ROW EXECUTE FUNCTION app.project_settings_guard();
CREATE TRIGGER project_settings_no_delete BEFORE DELETE ON project_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER project_settings_no_truncate BEFORE TRUNCATE ON project_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON project_settings FROM acube_app;
GRANT SELECT ON project_settings TO acube_app;
GRANT INSERT (tenant_id, weekly_hours, leave_day_hours, under_percent, over_percent, approval_wait_days),
  UPDATE (weekly_hours, leave_day_hours, under_percent, over_percent, approval_wait_days)
  ON project_settings TO acube_app;
CREATE POLICY project_settings_insert ON project_settings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('projects.master.manage'));
CREATE POLICY project_settings_update ON project_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('projects.master.manage')) WITH CHECK (app.bound_user_all_scope('projects.master.manage'));

-- The policy in force: the company's settings, or the provisional defaults (the only place they
-- are held; version 0 means the defaults). Read under the caller's row security.
-- +goose StatementBegin
CREATE FUNCTION app.project_policy(p_tenant uuid)
RETURNS TABLE (weekly_hours numeric, leave_day_hours numeric, under_percent integer, over_percent integer, approval_wait_days integer, version integer)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(s.weekly_hours, 40.0)::numeric(4, 1), coalesce(s.leave_day_hours, 8.0)::numeric(3, 1), coalesce(s.under_percent, 60)::integer,
         coalesce(s.over_percent, 110)::integer, coalesce(s.approval_wait_days, 2)::integer, coalesce(s.version, 0)
    FROM (SELECT 1) one LEFT JOIN public.project_settings s ON s.tenant_id = p_tenant
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.project_policy(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.project_policy(uuid) TO acube_app;

-- The people assigned in the week starting p_week (a Monday) to a project the bound user covers.
-- logged_hours: the hours of the person's week when it is submitted or approved, over every
-- project (utilisation is against the whole working week); null for a draft, rejected or missing
-- week. leave_days: approved leave on the company's working days of that week (weekly off days
-- from leave_settings; holidays differ by branch and are not counted), half days as 0.5.
-- +goose StatementBegin
CREATE FUNCTION app.pm_team_week(p_week date)
RETURNS TABLE (employee_id uuid, employee_code text, display_name text, week_status text, logged_hours numeric, leave_days numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF p_week IS NULL OR extract(isodow FROM p_week) <> 1 THEN
    RAISE EXCEPTION 'a week starts on a Monday' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH team AS (
    SELECT DISTINCT a.employee_id AS id
      FROM public.project_assignments a
      JOIN public.projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id
     WHERE a.tenant_id = app.current_tenant_id()
       AND a.start_date <= p_week + 6 AND (a.end_date IS NULL OR a.end_date >= p_week)
       AND (app.bound_user_covers_project('projects.master.view', p.manager_employee_id)
            OR app.bound_user_covers_project('projects.master.manage', p.manager_employee_id))
  ), offs AS (
    SELECT coalesce((SELECT s.weekly_off_days FROM public.leave_settings s WHERE s.tenant_id = app.current_tenant_id()), '{6,7}'::smallint[]) AS days
  )
  SELECT e.id, e.employee_code, coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name),
         coalesce(w.status, 'none'),
         CASE WHEN w.status IN ('submitted', 'approved') THEN
           (SELECT coalesce(sum(x.actual_hours), 0) FROM public.timesheet_entries x WHERE x.tenant_id = w.tenant_id AND x.week_id = w.id)::numeric(6, 2)
         END,
         (SELECT coalesce(sum(CASE WHEN (g.ts::date = l.start_date AND l.start_half = 'second_half')
                                     OR (g.ts::date = l.end_date AND l.end_half = 'first_half') THEN 0.5 ELSE 1 END), 0)
            FROM public.leave_requests l
            CROSS JOIN offs
            CROSS JOIN LATERAL generate_series(greatest(l.start_date, p_week)::timestamp, least(l.end_date, p_week + 6)::timestamp, interval '1 day') g(ts)
           WHERE l.tenant_id = e.tenant_id AND l.employee_id = e.id AND l.status = 'approved'
             AND l.start_date <= p_week + 6 AND l.end_date >= p_week
             AND NOT (extract(isodow FROM g.ts)::smallint = ANY (offs.days)))::numeric(4, 1)
    FROM team t
    JOIN public.employees e ON e.tenant_id = app.current_tenant_id() AND e.id = t.id
    LEFT JOIN public.timesheet_weeks w ON w.tenant_id = e.tenant_id AND w.employee_id = e.id AND w.week_start = p_week;
END
$$;
-- +goose StatementEnd

-- Approved, approved-billable and pending (submitted) hours per covered project for work dates
-- from p_from to p_to inclusive (at most 731 days apart). Billable: the day falls in a billable
-- assignment of that person to that project. Projects with no hours have no row.
-- +goose StatementBegin
CREATE FUNCTION app.project_hours_between(p_from date, p_to date)
RETURNS TABLE (project_id uuid, approved_hours numeric, billable_hours numeric, pending_hours numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 731 THEN
    RAISE EXCEPTION 'the range runs forwards over at most 731 days' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT p.id,
         coalesce(sum(e.actual_hours) FILTER (WHERE w.status = 'approved'), 0)::numeric(12, 2),
         coalesce(sum(e.actual_hours) FILTER (WHERE w.status = 'approved' AND a.billable), 0)::numeric(12, 2),
         coalesce(sum(e.actual_hours) FILTER (WHERE w.status = 'submitted'), 0)::numeric(12, 2)
    FROM public.projects p
    JOIN public.timesheet_entries e ON e.tenant_id = p.tenant_id AND e.project_id = p.id
    JOIN public.timesheet_weeks w ON w.tenant_id = e.tenant_id AND w.id = e.week_id AND w.status IN ('approved', 'submitted')
    LEFT JOIN public.project_assignments a ON a.tenant_id = e.tenant_id AND a.project_id = e.project_id AND a.employee_id = e.employee_id
          AND a.start_date <= e.work_date AND (a.end_date IS NULL OR a.end_date >= e.work_date)
   WHERE p.tenant_id = app.current_tenant_id() AND e.work_date BETWEEN p_from AND p_to
     AND (app.bound_user_covers_project('projects.master.view', p.manager_employee_id)
          OR app.bound_user_covers_project('projects.master.manage', p.manager_employee_id))
   GROUP BY p.id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.pm_team_week(date), app.project_hours_between(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.pm_team_week(date), app.project_hours_between(date, date) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00064 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.project_hours_between(date, date);
DROP FUNCTION app.pm_team_week(date);
DROP FUNCTION app.project_policy(uuid);
DROP TABLE project_settings;
DROP FUNCTION app.project_settings_guard();
DELETE FROM app.application_audit_actions WHERE action = 'project.settings_updated';
