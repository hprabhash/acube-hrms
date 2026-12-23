-- Migration 00225 (Z-50b; D-33; IMP-360): app.current_tenant_read_only() tells the API when the
-- bound company is past its trial and grace (the API then refuses changes), cheaply, without
-- counting seats; and at the seat limit an employee who is not a seat (onboarding, exited) cannot
-- become one (a joiner's activation or a rehire), as no new employee can be added (00224).
-- Red first: before 00225 neither exists.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''

SELECT (now() AT TIME ZONE timezone)::date AS today FROM tenants WHERE id = :A \gset
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.current_tenant_read_only()', 'EXECUTE'), true, 'the app asks');
-- The API reads it in the binding's own statement (SELECT ..., app.current_tenant_read_only() FROM
-- app.bind_session($1)); only a VOLATILE function sees the binding that statement made.
SELECT pg_temp.assert_eq((SELECT provolatile::text FROM pg_proc WHERE oid = 'app.current_tenant_read_only()'::regprocedure), 'v', 'volatile, as bound_session_former');

INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, '00000000-0000-7000-8000-0000000000a1', sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
CREATE FUNCTION pg_temp.bound(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    PERFORM app.bind_session(repeat('9', 64));
    EXECUTE q INTO v;
    v := coalesce(v, 'ok');
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;
\set ro '$q$SELECT app.current_tenant_read_only()::text$q$'

SELECT pg_temp.assert_eq(pg_temp.bound(:ro), 'false', 'no trial: not read-only');
UPDATE tenants SET trial_ends_on = :'today'::date - 14 WHERE id = :A;
SELECT pg_temp.assert_eq(pg_temp.bound(:ro), 'false', 'the last day of grace: not yet');
UPDATE tenants SET trial_ends_on = :'today'::date - 15 WHERE id = :A;
SELECT pg_temp.assert_eq(pg_temp.bound(:ro), 'true', 'after grace: read-only');
SELECT pg_temp.assert_eq((SELECT app.current_tenant_read_only()), false, 'unbound: false');
UPDATE tenants SET trial_ends_on = NULL WHERE id = :A;

-- At the limit, someone who is not a seat does not become one; a seat changing status does.
SELECT count(*)::int AS used FROM employees WHERE tenant_id = :A AND status IN ('probation', 'active', 'on_notice') \gset
INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status)
  VALUES (:A, 'ATS-090002', 'Joiner', 'Seat', CURRENT_DATE, 'onboarding') RETURNING id AS joiner \gset
SELECT id AS seat FROM employees WHERE tenant_id = :A AND status IN ('probation', 'active') ORDER BY employee_code LIMIT 1 \gset
UPDATE tenants SET seat_limit = :used WHERE id = :A;
SELECT pg_temp.assert_eq(pg_temp.bound(format('UPDATE employees SET status = %L WHERE id = %L', 'probation', :'joiner')), 'error ACB14', 'a joiner is not activated at the limit');
SELECT pg_temp.assert_true(pg_temp.bound(format('UPDATE employees SET first_name = first_name WHERE id = %L', :'joiner')) <> 'error ACB14', 'other changes go on');
SELECT pg_temp.assert_true(pg_temp.bound(format('UPDATE employees SET status = status WHERE id = %L', :'seat')) <> 'error ACB14', 'a seat keeps its seat');
UPDATE tenants SET seat_limit = :used + 1 WHERE id = :A;
SELECT pg_temp.assert_true(pg_temp.bound(format('UPDATE employees SET status = %L WHERE id = %L', 'probation', :'joiner')) <> 'error ACB14', 'below the limit the joiner may be activated');
