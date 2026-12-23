-- +goose Up
-- Z-43a (owner decisions D-37 and D-32 (2); MIG-002; IMP-351): the employee import. Each row is
-- created through app.app_import_employee, the same checks as app.app_create_employee (records
-- manage covering the branch, an active branch, probation or active, calendar dates), with the
-- employee's code either given (kept exactly, marked code_legacy; one in the company's own format
-- moves the counter past it, 00209) or issued by the counter when blank. Audited per employee as
-- employee.created with the code and imported: true; the import as a whole is audited by the API
-- as employee.imported with its row count. app.employee_codes_taken answers which of some codes
-- are in use anywhere (codes are unique across the platform), for records managers only, so the
-- dry run can name the row instead of failing on the unique index.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
INSERT INTO app.application_audit_actions (action) VALUES ('employee.imported');

-- +goose StatementBegin
CREATE FUNCTION app.app_import_employee(p_code text, p_first_name text, p_middle_name text, p_last_name text, p_preferred_name text,
  p_work_email text, p_mobile_phone text, p_birth_date date, p_joining_date date, p_status text,
  p_branch_id uuid, p_department_id uuid, p_designation_id uuid, p_reporting_manager_id uuid)
RETURNS TABLE (employee_id uuid, employee_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE b record; e_id uuid; code text; legacy boolean := p_code IS NOT NULL;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR p_branch_id IS NULL OR NOT app.records_manage_covers(p_branch_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('probation', 'active') THEN
    RAISE EXCEPTION 'initial status must be probation or active' USING ERRCODE = '22023';
  END IF;
  IF NOT isfinite(coalesce(p_joining_date, '2000-01-01')) OR NOT isfinite(coalesce(p_birth_date, '2000-01-01')) THEN
    RAISE EXCEPTION 'dates must be calendar dates' USING ERRCODE = '22023';
  END IF;
  PERFORM app.require_active_branch(b.tenant_id, p_branch_id);
  code := coalesce(upper(btrim(p_code)), app.next_employee_code());
  INSERT INTO public.employees (tenant_id, user_id, employee_code, code_legacy, first_name, middle_name, last_name, preferred_name,
                                work_email, mobile_phone, birth_date, joining_date, status)
  VALUES (b.tenant_id, NULL, code, legacy, p_first_name, p_middle_name, p_last_name, p_preferred_name,
          p_work_email, p_mobile_phone, p_birth_date, p_joining_date, p_status)
  RETURNING id INTO e_id;
  INSERT INTO public.employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
  VALUES (b.tenant_id, e_id, p_joining_date, p_branch_id, p_department_id, p_designation_id, p_reporting_manager_id);
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.created', 'employee', e_id,
                          jsonb_build_object('employee_code', code, 'imported', true));
  RETURN QUERY SELECT e_id, code;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.app_import_employee(text, text, text, text, text, text, text, date, date, text, uuid, uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_import_employee(text, text, text, text, text, text, text, date, date, text, uuid, uuid, uuid, uuid) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.employee_codes_taken(p_codes text[]) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(array_agg(e.employee_code ORDER BY e.employee_code), '{}')
    FROM public.employees e
   WHERE app.current_tenant_id() IS NOT NULL AND app.current_user_has_permission('employees.records.manage')
     AND e.employee_code = ANY (p_codes)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.employee_codes_taken(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.employee_codes_taken(text[]) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00217 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.employee_codes_taken(text[]);
DROP FUNCTION app.app_import_employee(text, text, text, text, text, text, text, date, date, text, uuid, uuid, uuid, uuid);
DELETE FROM app.application_audit_actions WHERE action = 'employee.imported';
