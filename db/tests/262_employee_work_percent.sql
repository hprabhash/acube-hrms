-- Migration 00248 (D-61 (c), 2026-12-25; KL-87): an employee's working share, 10 to 100 % in steps of
-- 5 (100, full time, by default), for part-time staff. HR sets it with the record-edit checks
-- (employees.records.manage covering the current branch), audited by field name. The project
-- dashboard and the resource planner read it through app.employee_work_percents, for project readers
-- only. Red first: the column and functions do not exist before 00248. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uHr '''00000000-0000-7000-8000-0000000047c1'''
\set uPm '''00000000-0000-7000-8000-0000000047c2'''
\set uNo '''00000000-0000-7000-8000-0000000047c3'''
\set e1 '''00000000-0000-7000-8000-0000000047e1'''
\set e2 '''00000000-0000-7000-8000-0000000047e2'''
\set ho '''00000000-0000-7000-8000-0000000000a2'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'w262-hr@tenant-a.example', 'HR 262', 'active'),
  (:uPm, :A, 'w262-pm@tenant-a.example', 'PM 262', 'active'),
  (:uNo, :A, 'w262-none@tenant-a.example', 'None 262', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:e1, :A, 'ATS-000471', 'Ena', 'E', '2025-01-01', 'active'),
  (:e2, :A, 'ATS-000472', 'Dev', 'D', '2025-01-01', 'active'),
  ('00000000-0000-7000-8000-0000000047e9', '00000000-0000-7000-8000-00000000000b', 'TBX-000479', 'Bo', 'B', '2025-01-01', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :e1, '2025-01-01', :ho, :dep, :des), (:A, :e2, '2025-01-01', :ho, :dep, :des);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000047d1', :A, 'w_two_sixty_two_hr', 'Records 262', false, false),
  ('00000000-0000-7000-8000-0000000047d2', :A, 'w_two_sixty_two_pm', 'Projects 262', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000047d1', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000047d2', 'projects.master.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :uHr, '00000000-0000-7000-8000-0000000047d1', true, :uHr),
  (:A, :uPm, '00000000-0000-7000-8000-0000000047d2', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPm, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uNo, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat(tok, 64));
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.as_app(text, text) TO acube_app;

SELECT pg_temp.assert_eq((SELECT work_percent FROM employees WHERE id = :e1)::int, 100, 'full time by default');
SELECT pg_temp.assert_fails($q$UPDATE employees SET work_percent = 5 WHERE id = '00000000-0000-7000-8000-0000000047e1'$q$, '23514', 'at least 10 %');
SELECT pg_temp.assert_fails($q$UPDATE employees SET work_percent = 55 + 2 WHERE id = '00000000-0000-7000-8000-0000000047e1'$q$, '23514', 'in steps of 5');
SELECT pg_temp.assert_eq((SELECT string_agg(grantee, ',' ORDER BY grantee) FROM information_schema.routine_privileges
   WHERE routine_schema = 'app' AND routine_name IN ('app_set_employee_work_percent', 'employee_work_percents') AND grantee <> 'acube_owner'), 'acube_app,acube_app', 'the app role only');

SELECT updated_at AS v1 FROM employees WHERE id = :e1 \gset
SELECT pg_temp.as_app('3', format($q$SELECT app.app_set_employee_work_percent(%L, %L, 50)::text$q$, :e1, :'v1')) AS r0 \gset
SELECT pg_temp.assert_eq(:'r0'::text, 'error ACB04', 'without employees.records.manage');
SELECT pg_temp.as_app('1', format($q$SELECT app.app_set_employee_work_percent(%L, %L, 7)::text$q$, :e1, :'v1')) AS r1 \gset
SELECT pg_temp.assert_eq(:'r1'::text, 'error 22023', 'from 10 to 100 in steps of 5');
SELECT pg_temp.as_app('1', format($q$SELECT app.app_set_employee_work_percent(%L, %L, 50)::text$q$, :e1, '2020-01-01 00:00:00+00')) AS r2 \gset
SELECT pg_temp.assert_eq(:'r2'::text, 'error ACB06', 'a stale record');
SELECT pg_temp.as_app('1', format($q$SELECT app.app_set_employee_work_percent(%L, %L, 50) IS NOT NULL$q$, :e1, :'v1')) AS r3 \gset
SELECT pg_temp.assert_eq(:'r3'::text, 'true', 'HR sets half time');
SELECT pg_temp.assert_eq((SELECT work_percent FROM employees WHERE id = :e1)::int, 50, 'saved');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'employee.updated' AND entity_id = :e1 ORDER BY occurred_at DESC LIMIT 1), '{"fields": ["work_percent"]}', 'audited by field name');

SELECT pg_temp.as_app('2', format($q$SELECT string_agg(employee_id || '=' || work_percent, ',' ORDER BY work_percent) FROM app.employee_work_percents(ARRAY[%L, %L]::uuid[])$q$, :e1, :e2)) AS w1 \gset
SELECT pg_temp.assert_eq(:'w1'::text, '00000000-0000-7000-8000-0000000047e1=50,00000000-0000-7000-8000-0000000047e2=100', 'a project reader reads the shares');
SELECT pg_temp.as_app('3', format($q$SELECT count(*)::text FROM app.employee_work_percents(ARRAY[%L]::uuid[])$q$, :e1)) AS w2 \gset
SELECT pg_temp.assert_eq(:'w2'::text, 'error ACB04', 'nobody else');
SELECT pg_temp.as_app('2', $q$SELECT count(*)::text FROM app.employee_work_percents(ARRAY['00000000-0000-7000-8000-0000000047e9']::uuid[])$q$) AS w3 \gset
SELECT pg_temp.assert_eq(:'w3'::text, '0', 'another company''s employee is not answered');
