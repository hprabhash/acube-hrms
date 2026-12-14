-- Migration 00040 (IMP-097): the employee's gender, set only through
-- app.app_set_employee_gender with the record-edit checks (permission, branch scope,
-- version), audited by field name and never by value. Red first: before 00040 none of this
-- exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-000000000f21'''
\set uView '''00000000-0000-7000-8000-000000000f22'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'gender-hr@tenant-a.example', 'HR', 'active'),
  (:uView, :A, 'gender-view@tenant-a.example', 'Viewer', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000f23', :A, 'gender_hr_test', 'Gender HR test', false, false),
  ('00000000-0000-7000-8000-000000000f24', :A, 'gender_view_test', 'Gender viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000f23', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000f24', 'employees.records.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000f25', :A, :uHr, '00000000-0000-7000-8000-000000000f23', true, :uHr),
  ('00000000-0000-7000-8000-000000000f26', :A, :uView, '00000000-0000-7000-8000-000000000f24', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(token text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(token);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set hr '''8888888888888888888888888888888888888888888888888888888888888888'''
\set view '''9999999999999999999999999999999999999999999999999999999999999999'''
\set set '$q$SELECT %L FROM app.app_set_employee_gender(%L, (SELECT updated_at FROM employees WHERE id = %L), %L)$q$'

SELECT pg_temp.assert_fails($$UPDATE employees SET gender = 'unknown' WHERE id = '00000000-0000-7000-8000-0000000000a5'$$, '23514', 'gender is female, male or other');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE employees SET gender = 'female' WHERE id = %L RETURNING 'x'$q$, :asha)), 'error 42501', 'the application never writes gender directly');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:set, 'set', :asha, :asha, 'female')), 'error ACB04', 'viewing records is not editing them');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), format(:set, 'set', :asha, :asha, 'female')), 'error ACB04', 'another company cannot set it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT 'set' FROM app.app_set_employee_gender(%L, now() - interval '1 year', 'female')$q$, :asha)), 'error ACB06', 'a stale version is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:set, 'set', :asha, :asha, 'unknown')), 'error 23514', 'the function checks the value too');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:set, 'set', :asha, :asha, 'female')), 'set', 'HR sets it');
SELECT pg_temp.assert_eq((SELECT gender FROM employees WHERE id = :asha), 'female', 'stored');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'employee.updated' AND entity_id = :asha ORDER BY occurred_at DESC, id DESC LIMIT 1),
  '{"fields": ["gender"]}', 'audited by field name, never by value');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$SELECT gender FROM employees WHERE id = %L$q$, :asha)), 'female', 'shown with the record');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:set, 'set', :asha, :asha, NULL)), 'set', 'and clears it');
SELECT pg_temp.assert_eq((SELECT coalesce(gender, 'none') FROM employees WHERE id = :asha), 'none', 'cleared');