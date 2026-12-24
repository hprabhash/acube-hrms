-- +goose Up
-- Migration 00248 (D-61 (c), owner decision 2026-12-25; KL-87): an employee's working share for
-- part-time staff, 10 to 100 % in steps of 5, 100 (full time) by default. It is a planning input, not
-- a pay or leave rule: the project dashboard scales a person's available hours by it, and the resource
-- planner their month's capacity. HR sets it through app.app_set_employee_work_percent, with the
-- record-edit checks of app.app_set_employee_employment (employees.records.manage covering the
-- current branch), audited by field name. Project readers read it through
-- app.employee_work_percents, for the employees of their own company only. Test 262.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
ALTER TABLE employees
  ADD COLUMN work_percent smallint NOT NULL DEFAULT 100,
  ADD CONSTRAINT employees_work_percent_check CHECK (work_percent BETWEEN 10 AND 100 AND work_percent % 5 = 0);
COMMENT ON COLUMN employees.work_percent IS 'The working share of a full-time week, 10 to 100 in steps of 5; 100 is full time (D-61 (c)). A planning input for the project dashboard and resource planner only.';

-- +goose StatementBegin
CREATE FUNCTION app.app_set_employee_work_percent(p_employee_id uuid, p_expected_updated_at timestamptz, p_percent integer)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; e public.employees; br uuid; d date;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('employees.records.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO e FROM public.employees x WHERE x.tenant_id = b.tenant_id AND x.id = p_employee_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  d := app.company_today(b.tenant_id);
  SELECT p.branch_id INTO br FROM public.employee_positions p
   WHERE p.tenant_id = b.tenant_id AND p.employee_id = e.id
     AND p.effective_from <= d AND (p.effective_to IS NULL OR p.effective_to > d);
  IF NOT app.records_manage_covers(br) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_percent IS NULL OR p_percent < 10 OR p_percent > 100 OR p_percent % 5 <> 0 THEN
    RAISE EXCEPTION 'work percent out of range' USING ERRCODE = '22023';
  END IF;
  IF e.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'employee record is stale' USING ERRCODE = 'ACB06';
  END IF;
  IF e.work_percent = p_percent THEN
    RETURN e.updated_at;
  END IF;
  UPDATE public.employees x SET work_percent = p_percent
   WHERE x.tenant_id = b.tenant_id AND x.id = e.id RETURNING x.* INTO e;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.updated', 'employee', e.id, jsonb_build_object('fields', jsonb_build_array('work_percent')));
  RETURN e.updated_at;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_set_employee_work_percent(uuid, timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_set_employee_work_percent(uuid, timestamptz, integer) TO acube_app;
COMMENT ON FUNCTION app.app_set_employee_work_percent(uuid, timestamptz, integer) IS 'Sets an employee''s working share (D-61 (c)) with the record-edit checks, audited by field name.';

-- +goose StatementBegin
CREATE FUNCTION app.employee_work_percents(p_employees uuid[]) RETURNS TABLE (employee_id uuid, work_percent smallint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL
     OR NOT (app.current_user_has_permission('projects.master.view') OR app.current_user_has_permission('projects.assignments.view')) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY SELECT e.id, e.work_percent FROM public.employees e
   WHERE e.tenant_id = app.current_tenant_id() AND e.id = ANY (p_employees);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_work_percents(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.employee_work_percents(uuid[]) TO acube_app;
COMMENT ON FUNCTION app.employee_work_percents(uuid[]) IS 'The working shares of the given employees of the caller''s company, for project readers (the PM dashboard and the resource planner; D-61 (c)).';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00248 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION IF EXISTS app.employee_work_percents(uuid[]);
DROP FUNCTION IF EXISTS app.app_set_employee_work_percent(uuid, timestamptz, integer);
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_work_percent_check, DROP COLUMN IF EXISTS work_percent;
