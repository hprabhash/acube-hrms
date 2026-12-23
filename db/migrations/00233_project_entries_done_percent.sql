-- +goose Up
-- Migration 00233 (Z-92b; owner decision D-45, 2026-12-23; KL-137; TIME-007; IMP-375): a project's
-- entries carry their Done %. app.project_timesheet_entries gains done_percent: the entry's own
-- value, null where none was given or the week's rules hide Done % (an entry refuses one then), so
-- the stored value is shown as it is and never averaged. The return type changes, so the function is
-- dropped and created again with the same arguments, security, settings and grants.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
DROP FUNCTION app.project_timesheet_entries(uuid, date, date);
-- +goose StatementBegin
CREATE FUNCTION app.project_timesheet_entries(p_project uuid, p_from date, p_to date)
RETURNS TABLE (entry_id uuid, employee_id uuid, employee_code text, first_name text, last_name text, preferred_name text,
               work_date date, title text, jira_ref text, estimated_hours numeric, actual_hours numeric, note text, week_id uuid, week_status text, done_percent smallint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NULL OR p_to < p_from OR p_to - p_from > 92 THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.tenant_id = v_tenant AND p.id = p_project
                   AND ((p.manager_employee_id IS NOT NULL AND app.bound_user_is_employee(p.manager_employee_id)) OR app.bound_user_all_scope('timesheets.view'))) THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT x.id, x.employee_id, m.employee_code, m.first_name, m.last_name, m.preferred_name, x.work_date, x.title, x.jira_ref,
         x.estimated_hours::numeric, x.actual_hours::numeric, x.note, x.week_id, w.status, x.done_percent
    FROM public.timesheet_entries x
    JOIN public.timesheet_weeks w ON w.tenant_id = x.tenant_id AND w.id = x.week_id
    JOIN public.employees m ON m.tenant_id = x.tenant_id AND m.id = x.employee_id
   WHERE x.tenant_id = v_tenant AND x.project_id = p_project AND x.work_date BETWEEN p_from AND p_to
   ORDER BY x.work_date, m.employee_code, x.id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.project_timesheet_entries(uuid, date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.project_timesheet_entries(uuid, date, date) TO acube_app;
COMMENT ON FUNCTION app.project_timesheet_entries(uuid, date, date) IS 'Z-34a (D-23 (1)), Z-92b (D-45): every entry booked to a project in a range of at most 93 days, with its Done % (null where hidden), for the project''s manager or an all-branch timesheet viewer; nothing otherwise.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00233 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.project_timesheet_entries(uuid, date, date);
-- +goose StatementBegin
CREATE FUNCTION app.project_timesheet_entries(p_project uuid, p_from date, p_to date)
RETURNS TABLE (entry_id uuid, employee_id uuid, employee_code text, first_name text, last_name text, preferred_name text,
               work_date date, title text, jira_ref text, estimated_hours numeric, actual_hours numeric, note text, week_id uuid, week_status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NULL OR p_to < p_from OR p_to - p_from > 92 THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.tenant_id = v_tenant AND p.id = p_project
                   AND ((p.manager_employee_id IS NOT NULL AND app.bound_user_is_employee(p.manager_employee_id)) OR app.bound_user_all_scope('timesheets.view'))) THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT x.id, x.employee_id, m.employee_code, m.first_name, m.last_name, m.preferred_name, x.work_date, x.title, x.jira_ref,
         x.estimated_hours::numeric, x.actual_hours::numeric, x.note, x.week_id, w.status
    FROM public.timesheet_entries x
    JOIN public.timesheet_weeks w ON w.tenant_id = x.tenant_id AND w.id = x.week_id
    JOIN public.employees m ON m.tenant_id = x.tenant_id AND m.id = x.employee_id
   WHERE x.tenant_id = v_tenant AND x.project_id = p_project AND x.work_date BETWEEN p_from AND p_to
   ORDER BY x.work_date, m.employee_code, x.id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.project_timesheet_entries(uuid, date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.project_timesheet_entries(uuid, date, date) TO acube_app;
COMMENT ON FUNCTION app.project_timesheet_entries(uuid, date, date) IS 'Z-34a (D-23 (1)): every entry booked to a project in a range of at most 93 days, for the project''s manager or an all-branch timesheet viewer; nothing otherwise.';
