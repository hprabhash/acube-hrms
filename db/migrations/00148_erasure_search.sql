-- +goose Up
-- Z-42b (KL-174): the data-erasure screen lists the latest 1,000 former employees; HR now finds
-- anyone beyond that by employee code or name. At least 2 characters, wildcards taken literally,
-- at most 50 matches, newest exits first; the same all-branch employees.erasure.manage check as the list.
-- +goose StatementBegin
CREATE FUNCTION app.erasure_former_employees_search(p_query text) RETURNS TABLE (id uuid, employee_code text, name text, exit_date date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_q text := btrim(coalesce(p_query, ''));
  v_like text;
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('employees.erasure.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF length(v_q) < 2 OR length(v_q) > 100 THEN
    RAISE EXCEPTION 'search for 2 to 100 characters' USING ERRCODE = '22023';
  END IF;
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  RETURN QUERY
    SELECT e.id, e.employee_code, concat_ws(' ', e.first_name, e.last_name), e.exit_date
      FROM public.employees e
     WHERE e.tenant_id = app.current_tenant_id() AND e.status = 'exited'
       AND (e.employee_code ILIKE v_like ESCAPE '\' OR concat_ws(' ', e.first_name, e.last_name) ILIKE v_like ESCAPE '\')
     ORDER BY e.exit_date DESC NULLS LAST, e.employee_code
     LIMIT 50;
END
$$;
REVOKE ALL ON FUNCTION app.erasure_former_employees_search(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.erasure_former_employees_search(text) TO acube_app;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00148 Down is for local test databases only';
  END IF;
END
$$;
DROP FUNCTION app.erasure_former_employees_search(text);
-- +goose StatementEnd
