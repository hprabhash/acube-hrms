-- Migration 00040 (IMP-097, HR-001, PAY-005): the employee's gender, optional (female, male or
-- other, the design's choices), used by professional tax where a state has a women's table.
-- Provisional default under the owner's directives of 2026-12-13 and 2026-12-14
-- (BUSINESS_RULE_DECISIONS.md, "Professional tax for women").
--
-- acube_app has no direct write on employees (G1R-F1). app.app_set_employee_gender applies
-- app_update_employee's checks (employees.records.manage covering the current branch, the
-- record's version) and audits employee.updated with the field name, never the value.

-- +goose Up
ALTER TABLE employees ADD COLUMN gender text CHECK (gender IN ('female', 'male', 'other'));
COMMENT ON COLUMN employees.gender IS 'Optional personal data: female, male or other (IMP-097). Shown with the record; used for professional-tax women''s tables.';

-- +goose StatementBegin
CREATE FUNCTION app.app_set_employee_gender(p_employee_id uuid, p_expected_updated_at timestamptz, p_gender text)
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
  IF e.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'employee record is stale' USING ERRCODE = 'ACB06';
  END IF;
  IF e.gender IS NOT DISTINCT FROM p_gender THEN
    RETURN e.updated_at;
  END IF;
  UPDATE public.employees x SET gender = p_gender WHERE x.tenant_id = b.tenant_id AND x.id = e.id RETURNING x.* INTO e;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.updated', 'employee', e.id,
                          jsonb_build_object('fields', jsonb_build_array('gender')));
  RETURN e.updated_at;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_set_employee_gender(uuid, timestamptz, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_set_employee_gender(uuid, timestamptz, text) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00040 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.app_set_employee_gender(uuid, timestamptz, text);
ALTER TABLE employees DROP COLUMN gender;