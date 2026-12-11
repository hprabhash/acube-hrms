-- S6a (IMP-061): the read scope of an employee record. Employees are readable to the whole
-- company under row-level security (the directory, HR-004); the record, its positions and
-- its sensitive parts are not. The contract's scopes for those reads are branch and all
-- (team waits for a team-scoped grant, which user_roles cannot express yet: KL-80).

-- The bound user may use the code now (app.current_user_has_permission, with the 11.5
-- two-step rule) through a grant for all branches, or for the branch of the employee's
-- position in effect on the company's business date (decision 2). An employee of another
-- company is never covered; one without a position in effect only by an all-branch grant.
-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.current_user_covers_employee(p_code text, p_employee uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); d date; br uuid;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.current_user_has_permission(p_code)
     OR NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.tenant_id = t AND e.id = p_employee) THEN
    RETURN false;
  END IF;
  d := app.company_today(t);
  SELECT p.branch_id INTO br FROM public.employee_positions p
   WHERE p.tenant_id = t AND p.employee_id = p_employee
     AND p.effective_from <= d AND (p.effective_to IS NULL OR p.effective_to > d);
  RETURN app.current_user_code_covers(p_code, br);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.current_user_covers_employee(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.current_user_covers_employee(text, uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00019 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.current_user_covers_employee(text, uuid);
