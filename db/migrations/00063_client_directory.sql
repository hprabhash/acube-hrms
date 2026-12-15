-- Migration 00063 (IMP-133): the client directory and project setup (PRJ-001, PRJ-002).
-- Clients gain industry, city, a primary contact (name, role, email and phone: personal data
-- of a client's contact, validated here and by the API) and a billing address. The client
-- code stays fixed once created (the API generates one from the name when none is given).
-- Projects gain "warn at", a percentage of the estimated hours (80 by default, a provisional
-- default under the owner's directive of 2026-12-13), and an optional external key (for
-- example a Jira project key), unique in the company. Statuses stay active, on_hold, closed.
-- Approved and pending hours per project come from two definer aggregates: timesheet rows
-- are visible only to the employee, their manager and timesheet readers (00026), while a
-- project's readers (projects.master.view or .manage covering the project) may see its
-- totals. Nothing names a person or an entry: only project, period and hours.

-- +goose Up
ALTER TABLE clients
  ADD COLUMN industry        text CHECK (length(btrim(industry)) BETWEEN 1 AND 100),
  ADD COLUMN city            text CHECK (length(btrim(city)) BETWEEN 1 AND 100),
  ADD COLUMN contact_name    text CHECK (length(btrim(contact_name)) BETWEEN 1 AND 200),
  ADD COLUMN contact_role    text CHECK (length(btrim(contact_role)) BETWEEN 1 AND 100),
  ADD COLUMN contact_email   text CHECK (length(contact_email) <= 254 AND contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  ADD COLUMN contact_phone   text CHECK (contact_phone ~ '^\+?[0-9][0-9 ()-]{5,23}$'),
  ADD COLUMN billing_address text CHECK (length(btrim(billing_address)) BETWEEN 1 AND 1000);
COMMENT ON COLUMN clients.contact_name IS 'Primary contact at the client: personal data (IMP-133).';
COMMENT ON COLUMN clients.contact_email IS 'Primary contact''s email: personal data (IMP-133).';
COMMENT ON COLUMN clients.contact_phone IS 'Primary contact''s phone: personal data (IMP-133).';
GRANT UPDATE (industry, city, contact_name, contact_role, contact_email, contact_phone, billing_address) ON public.clients TO acube_app;

ALTER TABLE projects
  ADD COLUMN warn_at_percent smallint NOT NULL DEFAULT 80 CHECK (warn_at_percent BETWEEN 1 AND 100),
  ADD COLUMN external_key    text CHECK (external_key ~ '^[A-Z][A-Z0-9_]{1,9}$'),
  ADD CONSTRAINT projects_tenant_id_external_key_key UNIQUE (tenant_id, external_key);
COMMENT ON COLUMN projects.warn_at_percent IS 'Warn when approved hours reach this percentage of the estimate (IMP-133; 80 is a provisional default).';
COMMENT ON COLUMN projects.external_key IS 'An optional typed reference such as a Jira project key, unique in the company (IMP-133). No integration.';
GRANT UPDATE (warn_at_percent, external_key) ON public.projects TO acube_app;

-- Approved, billable-approved and pending (submitted) hours per project the bound user may
-- read, over all time. Billable: the day falls in a billable assignment of that person to
-- that project. Projects with no hours have no row.
-- +goose StatementBegin
CREATE FUNCTION app.project_hour_totals()
RETURNS TABLE (project_id uuid, approved_hours numeric, billable_hours numeric, pending_hours numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.id,
         coalesce(sum(e.actual_hours) FILTER (WHERE w.status = 'approved'), 0)::numeric(12, 2),
         coalesce(sum(e.actual_hours) FILTER (WHERE w.status = 'approved' AND a.billable), 0)::numeric(12, 2),
         coalesce(sum(e.actual_hours) FILTER (WHERE w.status = 'submitted'), 0)::numeric(12, 2)
    FROM public.projects p
    JOIN public.timesheet_entries e ON e.tenant_id = p.tenant_id AND e.project_id = p.id
    JOIN public.timesheet_weeks w ON w.tenant_id = e.tenant_id AND w.id = e.week_id AND w.status IN ('approved', 'submitted')
    LEFT JOIN public.project_assignments a ON a.tenant_id = e.tenant_id AND a.project_id = e.project_id AND a.employee_id = e.employee_id
          AND a.start_date <= e.work_date AND (a.end_date IS NULL OR a.end_date >= e.work_date)
   WHERE p.tenant_id = app.current_tenant_id()
     AND (app.bound_user_covers_project('projects.master.view', p.manager_employee_id)
          OR app.bound_user_covers_project('projects.master.manage', p.manager_employee_id))
   GROUP BY p.id
$$;
-- +goose StatementEnd

-- The same hours by week (ISO, Monday) or month of the work date, for days from p_from to
-- p_to inclusive (at most 731 days apart). Periods with no hours have no row.
-- +goose StatementBegin
CREATE FUNCTION app.project_hour_series(p_grain text, p_from date, p_to date)
RETURNS TABLE (project_id uuid, period_start date, approved_hours numeric, pending_hours numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF p_grain IS NULL OR p_grain NOT IN ('week', 'month') THEN
    RAISE EXCEPTION 'the grain is week or month' USING ERRCODE = '22023';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 731 THEN
    RAISE EXCEPTION 'the range runs forwards over at most 731 days' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT p.id, date_trunc(p_grain, e.work_date::timestamp)::date,
         coalesce(sum(e.actual_hours) FILTER (WHERE w.status = 'approved'), 0)::numeric(12, 2),
         coalesce(sum(e.actual_hours) FILTER (WHERE w.status = 'submitted'), 0)::numeric(12, 2)
    FROM public.projects p
    JOIN public.timesheet_entries e ON e.tenant_id = p.tenant_id AND e.project_id = p.id
    JOIN public.timesheet_weeks w ON w.tenant_id = e.tenant_id AND w.id = e.week_id AND w.status IN ('approved', 'submitted')
   WHERE p.tenant_id = app.current_tenant_id() AND e.work_date BETWEEN p_from AND p_to
     AND (app.bound_user_covers_project('projects.master.view', p.manager_employee_id)
          OR app.bound_user_covers_project('projects.master.manage', p.manager_employee_id))
   GROUP BY 1, 2;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.project_hour_totals(), app.project_hour_series(text, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.project_hour_totals(), app.project_hour_series(text, date, date) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00063 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.project_hour_series(text, date, date);
DROP FUNCTION app.project_hour_totals();
REVOKE UPDATE (warn_at_percent, external_key) ON public.projects FROM acube_app;
ALTER TABLE projects DROP CONSTRAINT projects_tenant_id_external_key_key, DROP COLUMN external_key, DROP COLUMN warn_at_percent;
REVOKE UPDATE (industry, city, contact_name, contact_role, contact_email, contact_phone, billing_address) ON public.clients FROM acube_app;
ALTER TABLE clients DROP COLUMN billing_address, DROP COLUMN contact_phone, DROP COLUMN contact_email, DROP COLUMN contact_role,
  DROP COLUMN contact_name, DROP COLUMN city, DROP COLUMN industry;
