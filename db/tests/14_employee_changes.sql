-- Gate 1 final corrections (owner decisions, 2026-12-07).
-- G1R-F1: acube_app has no direct write on employees or employee_positions. Employee
-- edits go through app.app_update_employee (contract updateEmployee: the eight editable
-- fields, If-Match version check) and position changes through
-- app.app_change_employee_position (contract changeEmployeePosition: the current position
-- ends the day before the new one starts). Both check the binding, employees.records.manage
-- with branch scope (the 11.5 two-step rule included) and lock the employee. The contract
-- has no operation that edits or deletes a position, so none exists: history is kept.
-- G1R-F6: new employees and new positions only in active branches, checked in the
-- database; existing positions may keep referring to a branch that later closes.
-- G1R-F5: event names the database writes are reserved; acube_app cannot use them.
-- occurred_at is the transaction start time (owner accepted).
-- Fixtures are committed by db/scripts/test.sh.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''
\set a5 '''00000000-0000-7000-8000-0000000000a5'''
\set e2 '''00000000-0000-7000-8000-000000000e02'''
\set e3 '''00000000-0000-7000-8000-000000000e03'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set br2 '''00000000-0000-7000-8000-000000000a12'''
\set br3 '''00000000-0000-7000-8000-000000000a13'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''

-- Company A: branches HQ (fixture), BR2 and BR3; employees a5 (HQ), e2 (BR2), e3 (BR3).
-- Users: h1 HR in every branch, m1 HR in BR2 only, d1 directory viewer in every branch,
-- p3 privileged HR (role requires two-step), a1 employee without a role (fixture).
-- Company B: HR user b9 in every branch.
INSERT INTO branches (id, tenant_id, code, name) VALUES (:br2, :A, 'BR2', 'Branch two A'), (:br3, :A, 'BR3', 'Branch three A');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:e2, :A, 'ATS-000002', 'Esha', 'Two', '2026-01-05', 'active'),
  (:e3, :A, 'ATS-000003', 'Eben', 'Three', '2026-01-05', 'active');
UPDATE employee_id_sequences SET next_value = 4 WHERE tenant_id = :A;
UPDATE employee_id_sequences SET next_value = 2 WHERE tenant_id = :B;
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :a5, '2026-01-05', :hq, :dep, :des),
  (:A, :e2, '2026-01-05', :br2, :dep, :des),
  (:A, :e3, '2026-01-05', :br3, :dep, :des),
  (:B, '00000000-0000-7000-8000-0000000000b5', '2026-02-02', '00000000-0000-7000-8000-0000000000b2',
   '00000000-0000-7000-8000-0000000000b3', '00000000-0000-7000-8000-0000000000b4');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000a21', :A, 'hr@tenant-a.example', 'HR A', 'active'),
  ('00000000-0000-7000-8000-000000000a22', :A, 'manager@tenant-a.example', 'Manager A', 'active'),
  ('00000000-0000-7000-8000-000000000a23', :A, 'directory@tenant-a.example', 'Directory A', 'active'),
  ('00000000-0000-7000-8000-000000000a24', :A, 'privileged@tenant-a.example', 'Privileged A', 'active'),
  ('00000000-0000-7000-8000-0000000000b9', :B, 'hr@tenant-b.example', 'HR B', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000a27', :A, 'hr', 'HR', false, false),
  ('00000000-0000-7000-8000-000000000a28', :A, 'directory', 'Directory', false, false),
  ('00000000-0000-7000-8000-000000000a29', :A, 'hr_admin', 'HR admin', false, true),
  ('00000000-0000-7000-8000-0000000000b7', :B, 'hr', 'HR', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000a27', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000a28', 'employees.directory.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000000a29', 'employees.records.manage', 'use'),
  (:B, '00000000-0000-7000-8000-0000000000b7', 'employees.records.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000a31', :A, '00000000-0000-7000-8000-000000000a21', '00000000-0000-7000-8000-000000000a27', true, '00000000-0000-7000-8000-000000000a21'),
  ('00000000-0000-7000-8000-000000000a32', :A, '00000000-0000-7000-8000-000000000a22', '00000000-0000-7000-8000-000000000a27', false, '00000000-0000-7000-8000-000000000a22'),
  ('00000000-0000-7000-8000-000000000a33', :A, '00000000-0000-7000-8000-000000000a23', '00000000-0000-7000-8000-000000000a28', true, '00000000-0000-7000-8000-000000000a23'),
  ('00000000-0000-7000-8000-000000000a34', :A, '00000000-0000-7000-8000-000000000a24', '00000000-0000-7000-8000-000000000a29', true, '00000000-0000-7000-8000-000000000a24'),
  ('00000000-0000-7000-8000-000000000b31', :B, '00000000-0000-7000-8000-0000000000b9', '00000000-0000-7000-8000-0000000000b7', true, '00000000-0000-7000-8000-0000000000b9');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000a32', :br2);
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000000a41', :A, '00000000-0000-7000-8000-000000000a21', sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000a42', :A, '00000000-0000-7000-8000-000000000a22', sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000a43', :A, '00000000-0000-7000-8000-000000000a23', sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000a44', :A, '00000000-0000-7000-8000-000000000a24', sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-0000000000b8', :B, '00000000-0000-7000-8000-0000000000b9', sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- The functions under test (by signature) and helpers to call them as a bound user.
\set upd 'app.app_update_employee(uuid,timestamptz,text,text,text,text,text,text,date,date)'
\set chg 'app.app_change_employee_position(uuid,date,uuid,uuid,uuid,uuid)'
SELECT pg_temp.assert_true(to_regprocedure(:'upd') IS NOT NULL AND to_regprocedure(:'chg') IS NOT NULL, 'update and position-change functions exist');
-- Version (If-Match) of an employee, as the application reads it.
CREATE FUNCTION pg_temp.ver(e uuid) RETURNS timestamptz LANGUAGE sql AS $$ SELECT updated_at FROM public.employees WHERE id = e $$;
-- Rename an employee as the bound user (first name only; other fields kept).
CREATE FUNCTION pg_temp.rename(e uuid, v timestamptz, n text) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM (SELECT * FROM public.employees WHERE id = e) x,
    LATERAL app.app_update_employee(e, v, n, x.middle_name, x.last_name, x.preferred_name, x.work_email,
                                    x.mobile_phone, x.birth_date, x.joining_date) $$;
-- Refusal probes: fixed values, so the call happens even when the caller cannot see the row.
CREATE FUNCTION pg_temp.try_upd(e uuid, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.assert_fails(format($q$SELECT count(*) FROM app.app_update_employee(%L, now(), 'X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-01-05')$q$, e), 'ACB04', why);
END $$;
CREATE FUNCTION pg_temp.try_mov(e uuid, br uuid, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.assert_fails(format($q$SELECT count(*) FROM app.app_change_employee_position(%L, '2026-07-01', %L, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$q$, e, br), 'ACB04', why);
END $$;
CREATE FUNCTION pg_temp.imp(act text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.assert_fails(format($q$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id)
    VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', %L, 'employee', '00000000-0000-7000-8000-000000000e02')$q$, act),
    '42501', 'application writes ' || act);
END $$;
CREATE FUNCTION pg_temp.move(e uuid, d date, br uuid) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM app.app_change_employee_position(e, d, br, '00000000-0000-7000-8000-0000000000a3',
                                                        '00000000-0000-7000-8000-0000000000a4', NULL) $$;

-- Privileges: no direct write on employees or positions; each function only to acube_app.
SELECT pg_temp.assert_true(NOT has_any_column_privilege('acube_app', 'employees', 'UPDATE')
  AND NOT has_table_privilege('acube_app', 'employees', 'INSERT, UPDATE, DELETE, TRUNCATE'), 'acube_app cannot write employees directly');
SELECT pg_temp.assert_true(NOT has_any_column_privilege('acube_app', 'employee_positions', 'INSERT, UPDATE')
  AND NOT has_table_privilege('acube_app', 'employee_positions', 'INSERT, UPDATE, DELETE, TRUNCATE')
  AND has_table_privilege('acube_app', 'employee_positions', 'SELECT'), 'acube_app reads but cannot write positions');
SELECT pg_temp.assert_eq((SELECT string_agg(r || ':' || f, ',' ORDER BY r, f) FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform']) r,
    unnest(ARRAY[:'upd', :'chg']) f WHERE has_function_privilege(r, f, 'EXECUTE')),
  'acube_app:' || :'chg' || ',acube_app:' || :'upd', 'roles that can call the change functions');
-- No input names a company, an account, an employee ID, a status or an exit date.
SELECT pg_temp.assert_eq((SELECT string_agg(a, ',' ORDER BY a) FROM pg_proc p, unnest(p.proargnames, p.proargmodes) AS x(a, m)
    WHERE p.oid IN (:'upd'::regprocedure, :'chg'::regprocedure) AND m = 'i' AND a ~ 'tenant|user|code|status|exit|account'),
  NULL::text, 'change-function inputs naming a company, account, ID, status or exit');
-- Neither function builds SQL at run time.
SELECT pg_temp.assert_eq((SELECT string_agg(proname, ',') FROM pg_proc WHERE oid IN (:'upd'::regprocedure, :'chg'::regprocedure)
    AND (prosrc ~* '\mexecute\M' OR prosrc ~* '\mformat\s*\('
         OR EXISTS (SELECT 1 FROM unnest(proargtypes::oid[]) t WHERE t IN ('json'::regtype, 'jsonb'::regtype)))), NULL::text, 'dynamic SQL or JSON input in the change functions');

-- Direct writes are refused (the reviewer's reproductions), for a user without a role and
-- for HR alike.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.assert_blocked(format($$UPDATE employees SET status = 'exited', exit_date = '2026-05-01', first_name = 'Hacked' WHERE id = %L$$, :e2), 'mark a co-worker exited');
SELECT pg_temp.assert_blocked(format($$UPDATE employees SET first_name = 'Hacked' WHERE id = %L$$, :e2), 'rename a co-worker');
SELECT pg_temp.assert_blocked(format($$UPDATE employee_positions SET branch_id = %L WHERE employee_id = %L$$, :hq, :e2), 'move a co-worker by rewriting the position');
SELECT pg_temp.assert_blocked(format($$DELETE FROM employee_positions WHERE employee_id = %L$$, :e2), 'delete position history');
SELECT pg_temp.assert_blocked(format($$INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
  VALUES (%L, %L, '2026-09-01', %L, %L, %L)$$, :A, :e2, :hq, :dep, :des), 'add a position directly');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.assert_blocked(format($$UPDATE employee_positions SET branch_id = %L WHERE employee_id = %L$$, :hq, :e2), 'branch-limited HR moves an employee out of its branch directly');
SELECT pg_temp.assert_blocked(format($$UPDATE employees SET joining_date = '2026-01-06' WHERE id = %L$$, :e2), 'HR edits an employee directly');
COMMIT;

-- Unauthorized employee updates: no binding, no role, another permission, another branch,
-- another company, a privileged user without two-step.
SELECT pg_temp.try_upd(:e2, 'update without a binding');
SELECT pg_temp.try_mov(:e2, :br2, 'position change without a binding');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.try_upd(:e2, 'update by an employee without a role');
SELECT pg_temp.try_mov(:e2, :br2, 'position change by an employee without a role');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('3', 64)) \gset
SELECT pg_temp.try_upd(:e2, 'update by a user holding another permission');
SELECT pg_temp.try_mov(:e2, :br2, 'position change by a user holding another permission');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
SELECT pg_temp.try_upd(:e2, 'update by a privileged user without two-step');
SELECT pg_temp.try_mov(:e2, :br2, 'position change by a privileged user without two-step');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.try_upd(:e2, 'update of another company''s employee');
SELECT pg_temp.try_mov(:e2, '00000000-0000-7000-8000-0000000000b2', 'position change of another company''s employee');
COMMIT;

-- Branch-limited HR (BR2): may not edit or move a head-office employee, may not move its
-- own employee into head office.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT pg_temp.rename(%L, pg_temp.ver(%L), %L)', :a5, :a5, 'X'), 'ACB04', 'update of an employee in another branch');
SELECT pg_temp.assert_fails(format('SELECT pg_temp.move(%L, %L, %L)', :a5, '2026-07-01', :br2), 'ACB04', 'move an employee from a branch outside the scope');
SELECT pg_temp.assert_fails(format('SELECT pg_temp.move(%L, %L, %L)', :e2, '2026-07-01', :hq), 'ACB04', 'move an employee into a branch outside the scope');
COMMIT;
SELECT pg_temp.assert_eq((SELECT string_agg(first_name, ',' ORDER BY employee_code) FROM employees WHERE tenant_id = :A), 'Asha,Esha,Eben', 'no refused update changed a name');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_positions WHERE tenant_id = :A), 3::bigint, 'no refused change touched a position');

-- Legitimate updates: branch-limited HR in its own branch, with the current version.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.ver(:e2) AS v0 \gset
SELECT employee_code AS c, first_name AS f FROM app.app_update_employee(:e2, :'v0', 'Eshana', 'M', 'Two', 'Esh', 'esha@tenant-a.example',
  '+91 98765 43210', '1990-02-03', '2026-01-05') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'c' || ' ' || :'f', 'ATS-000002 Eshana', 'branch-limited HR updates an employee in its branch');
SELECT pg_temp.assert_eq((SELECT id || ' ' || tenant_id || ' ' || employee_code || ' ' || status || ' ' || coalesce(exit_date::text, '-') || ' ' || coalesce(user_id::text, '-')
    FROM employees WHERE id = :e2), :e2 || ' ' || :A || ' ATS-000002 active - -', 'update keeps row ID, company, employee ID, status, exit and account');
SELECT pg_temp.assert_true((SELECT updated_at > :'v0'::timestamptz FROM employees WHERE id = :e2), 'update moves the version');
SELECT pg_temp.assert_eq((SELECT action || ' ' || entity_id || ' ' || actor_user_id || ' ' || (details->'fields')::text FROM audit_events WHERE action = 'employee.updated'),
  'employee.updated ' || :e2 || ' 00000000-0000-7000-8000-000000000a22 ["first_name", "middle_name", "preferred_name", "work_email", "mobile_phone", "birth_date"]',
  'update audited with the changed field names only');
-- A stale version is refused (If-Match), and the record is unchanged.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT pg_temp.rename(%L, %L, %L)', :e2, :'v0', 'Stale'), 'ACB06', 'update with a stale version');
SELECT pg_temp.assert_fails(format('SELECT pg_temp.rename(%L, NULL, %L)', :e2, 'Stale'), 'ACB06', 'update without a version');
-- Field rules still come from the table.
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_update_employee(%L, pg_temp.ver(%L), ' ', NULL, 'Two', NULL, NULL, NULL, NULL, '2026-01-05')$$, :e2, :e2), '23514', 'blank first name');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_update_employee(%L, pg_temp.ver(%L), 'E', NULL, 'Two', NULL, NULL, NULL, '2026-02-01', '2026-01-05')$$, :e2, :e2), '23514', 'birth date after joining');
COMMIT;
SELECT pg_temp.assert_eq((SELECT first_name FROM employees WHERE id = :e2), 'Eshana', 'refused updates changed nothing');
-- A privileged user with a two-step verified session may update.
UPDATE sessions SET mfa_verified_at = now() WHERE id = '00000000-0000-7000-8000-000000000a44';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
SELECT pg_temp.rename(:a5, pg_temp.ver(:a5), 'Ashaa') AS n \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT first_name FROM employees WHERE id = :a5), 'Ashaa', 'privileged user with two-step updates');

-- Position changes. History rule: the current position ends where the new one starts.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT id AS p_new FROM app.app_change_employee_position(:e2, '2026-07-01', :br2, :dep, :des, :a5) \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT string_agg(effective_from || '..' || coalesce(effective_to::text, 'now') || ' ' || (branch_id = :br2)::text, ',' ORDER BY effective_from)
    FROM employee_positions WHERE employee_id = :e2), '2026-01-05..2026-07-01 true,2026-07-01..now true', 'branch-limited HR changes a position within its branch; history kept');
SELECT pg_temp.assert_eq((SELECT action || ' ' || entity_id || ' ' || (details->>'position_id') FROM audit_events WHERE action = 'employee.position_changed'),
  'employee.position_changed ' || :e2 || ' ' || :'p_new', 'position change audited');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
-- A new position may not start on or before the current one (that would rewrite history).
SELECT pg_temp.assert_fails(format('SELECT pg_temp.move(%L, %L, %L)', :e2, '2026-07-01', :hq), '22023', 'new position starting with the current one');
SELECT pg_temp.assert_fails(format('SELECT pg_temp.move(%L, %L, %L)', :e2, '2026-03-01', :hq), '22023', 'new position starting before the current one');
-- New assignments must belong to the employee's company.
SELECT pg_temp.assert_fails(format('SELECT pg_temp.move(%L, %L, %L)', :a5, '2026-07-01', '00000000-0000-7000-8000-0000000000b2'), '23503', 'position in another company''s branch');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_change_employee_position(%L, '2026-07-01', %L, '00000000-0000-7000-8000-0000000000b3', %L, NULL)$$, :a5, :hq, :des),
  '23503', 'position in another company''s department');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_change_employee_position(%L, '2026-07-01', %L, %L, %L, '00000000-0000-7000-8000-0000000000b5')$$, :a5, :hq, :dep, :des),
  '23503', 'reporting manager from another company');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_change_employee_position(%L, '2026-07-01', %L, %L, %L, %L)$$, :a5, :hq, :dep, :des, :a5),
  '23514', 'employee as their own manager');
SELECT pg_temp.assert_fails(format('SELECT pg_temp.move(%L, %L, NULL)', :a5, '2026-07-01'), 'ACB04', 'position without a branch');
SELECT pg_temp.assert_fails(format('SELECT pg_temp.move(%L, %L, %L)', '00000000-0000-7000-8000-0000000000b5', '2026-07-01', :hq), 'ACB04', 'all-branch HR moves another company''s employee');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_positions WHERE tenant_id = :A), 4::bigint, 'refused position changes left history alone');

-- G1R-F6: inactive branches. BR3 closes: its existing positions stay as they are.
UPDATE branches SET status = 'inactive' WHERE id = :br3;
SELECT pg_temp.assert_eq((SELECT count(*) || ' ' || count(*) FILTER (WHERE effective_to IS NULL) FROM employee_positions WHERE branch_id = :br3), '1 1', 'closing a branch leaves its positions untouched');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT pg_temp.move(%L, %L, %L)', :a5, '2026-07-01', :br3), '22023', 'position in an inactive branch');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_create_employee('New', NULL, 'Joiner', NULL, NULL, NULL, NULL, '2026-04-01', 'active', %L, %L, %L, NULL)$$, :br3, :dep, :des),
  '22023', 'new employee in an inactive branch');
-- An employee whose current position is in the closed branch can still be edited and moved out.
SELECT pg_temp.rename(:e3, pg_temp.ver(:e3), 'Ebenezer') AS n \gset
SELECT pg_temp.move(:e3, '2026-08-01', :hq) AS n \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT string_agg(effective_from || '..' || coalesce(effective_to::text, 'now') || ' ' || CASE branch_id WHEN :br3 THEN 'BR3' WHEN :hq THEN 'HQ' END, ',' ORDER BY effective_from)
    FROM employee_positions WHERE employee_id = :e3), '2026-01-05..2026-08-01 BR3,2026-08-01..now HQ', 'history keeps the closed branch; employee moved out');
SELECT pg_temp.assert_eq((SELECT first_name FROM employees WHERE id = :e3), 'Ebenezer', 'employee in a closed branch edited');
SELECT pg_temp.assert_eq((SELECT employee_code FROM employees WHERE tenant_id = :A ORDER BY employee_code DESC LIMIT 1), 'ATS-000003', 'refused creation issued no employee ID');
-- Active branch status comes from the database: a reactivated branch is usable again.
UPDATE branches SET status = 'active' WHERE id = :br3;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.move(:a5, '2026-09-01', :br3) AS n \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_positions WHERE employee_id = :a5 AND branch_id = :br3 AND effective_to IS NULL), 1::bigint, 'position in an active branch');

-- Identity stays immutable for every role below the superuser's trigger bypass.
SET ROLE acube_owner;
SELECT pg_temp.assert_fails(format($$UPDATE employees SET employee_code = 'ATS-000099' WHERE id = %L$$, :e2), 'ACB05', 'owner changes an employee ID');
SELECT pg_temp.assert_fails(format($$UPDATE employees SET tenant_id = %L WHERE id = %L$$, :B, :e2), 'ACB05', 'owner moves an employee to another company');
RESET ROLE;

-- G1R-F5: database-written event names are reserved.
-- (Database writers use the contract names since the final branch correction: db/tests/16.)
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action COLLATE "C") FROM app.database_audit_actions),
  -- 00177 (Z-32e): attendance_flag.reraised.
  'account_action.approved,account_action.cancelled,account_action.invalidated,account_action.rejected,account_action.requested,attendance.device_punches_received,attendance.relocked,attendance.unlocked,attendance_flag.reopened,attendance_flag.reraised,'
  'auth.identity_linked,auth.identity_unlinked,auth.invitation_accepted,auth.oidc_sign_in_failed,auth.password_changed,auth.password_rehashed,auth.password_reset_completed,'
  'auth.password_reset_requested,auth.reauth_failed,auth.reauth_locked,auth.recovery_code_used,auth.recovery_codes_regenerated,auth.session_ended_exited,auth.sign_in_failed,auth.sign_in_network_refused,auth.sign_in_refused_exited,auth.totp_enabled,'
  'auth.totp_removed,auth.two_step_failed,branch.created,branch.updated,clearance.cancelled,clearance.completed,clearance.email_requested,clearance.expired,clearance.invalidated,clearance.started,clearance.superseded,company_suspension.actioned,company_suspension.cancelled,company_suspension.dismissed,company_suspension.requested,email.test_requested,employee.aadhaar_purged,employee.about_updated,employee.contact_updated,employee.created,'
  -- 00009 D2 (r5 D.2, D.3 #22): user.role_revoked, user.disabled and user.enabled moved here;
  -- user.action_refused is database-only.
  -- 00009 D3: user.role_granted moved here; role_grant.* are database-only. D4: role_change.*. D5: user.invitation_revoked, user.invited.
  -- D6b: first_admin.invitation_reissued (r5 D.3 #30). D6c: second_admin.* (r5 D.3 #24-#29).
  -- D7b: account_action.* and user.recovery_restricted (r5 D.3 #11-#15, #21).
  -- D7e: clearance.started, .invalidated, .expired, .cancelled (r5 D.3 #31, #34-#36).
  -- 00111 (Z-08, D-07 (10)): clearance.superseded, a clearance attempt replaced by a newer one.
  -- D7f: clearance.email_requested, clearance.completed, user.email_changed (r5 D.3 #16, #32, #33).
  -- D8b: company_suspension.requested, .cancelled, .actioned, .dismissed (r5 D.3 #37-#40).
  -- D9a: user.protection_cleared, user.trusted_devices_revoked (r5 D.3 #19, #20).
  -- 00070 (IMP-150): notification.template_tested.
  -- 00071 (IMP-152): policy_setting.locked, policy_setting.unlocked.
  -- 00081 (IMP-170): employee.aadhaar_purged (the purge at exit + 1 year).
  -- 00086 (IMP-180): report.schedule_sent (the scheduled report job).
  -- 00237 (Z-92a2, D-40): report.schedule_file_sent (app.queue_report_file, with the file it queues).
  -- 00089 (IMP-185): employee.personal_data_erased (an approved erasure) and retention.purged (the retention job).
  'employee.personal_data_erased,employee.position_changed,'
  'employee.updated,'
  -- 00274 (UX-B-016): employee.about_updated; 00277 (UX-D-023, D-80 (11)): attendance.unlocked and
  -- attendance.relocked (missed in their own checks; found by U25's run of this test, 2026-12-27).
  -- 00184 (Z-33b, D-22): attendance.device_punches_received, written by the device push function
  -- (missed in Z-33b's own checks, caught by checkpoint cp13).
  -- 00154 (Z-27f, D-14 (3)): exit.former_access_granted and exit.former_access_ended (HR gives and ends a
  -- former employee's access, written by the definer functions; missed in Z-27f's own checks, caught in Z-27g).
  'exit.former_access_ended,exit.former_access_granted,'
  -- 00170 (Z-30c, IMP-298): leave.recounted, written by app.recount_leave (found by checkpoint cp10).
  -- 00189 (Z-35a, D-25 (3)): holiday.confirmed and holiday.moved, written by app.settle_tentative_holiday.
  -- 00191 (Z-36, D-26 (3), (4)): project.assignment_ended_on_exit and project.billing_rates_closed, written by the triggers.
  -- 00226 (Z-52a): policy_setting.change_applied, _blocked, _cancelled and _scheduled (missed in its own checks; found by cp22).
  'first_admin.invitation_reissued,holiday.confirmed,holiday.moved,leave.recounted,notification.template_tested,organization.ip_allowlist_approved,organization.ip_allowlist_cancelled,organization.ip_allowlist_disabled_by_platform,organization.ip_allowlist_rejected,organization.ip_allowlist_requested,organization.ip_allowlist_updated,policy_setting.change_applied,policy_setting.change_blocked,policy_setting.change_cancelled,policy_setting.change_scheduled,policy_setting.locked,policy_setting.unlocked,project.assignment_ended_on_exit,project.billing_rates_closed,report.schedule_file_sent,report.schedule_sent,retention.purged,'
  -- 00145 (Z-42, D-19): retention_terms.confirmed and retention_terms.updated (the adviser's lock and the
  -- terms' edits, written by the definer setters; missed in Z-42's own checks, caught by checkpoint cp3).
  'retention_terms.confirmed,retention_terms.updated,'
  'role.created,role.retired,role.updated,role_change.applied,role_change.cancelled,role_change.invalidated,role_change.rejected,role_change.requested,'
  'role_grant.approved,role_grant.cancelled,role_grant.invalidated,role_grant.rejected,role_grant.requested,'
  'second_admin.cancelled,second_admin.completed,second_admin.expired,second_admin.fulfilled,second_admin.requested,second_admin.voided,'
  -- 00122 (Z-20, D-10): statutory_format.confirmed, statutory_rule.confirmed and statutory_rule.versioned.
  'statutory_format.confirmed,statutory_rule.confirmed,statutory_rule.versioned,'
  'user.action_refused,user.all_sessions_revoked,user.authenticator_reset,user.disabled,user.email_changed,user.enabled,user.google_unlinked,user.invitation_revoked,user.invited,user.protection_cleared,user.recovery_restricted,user.role_granted,user.role_revoked,user.sessions_revoked,user.trusted_devices_revoked', 'reserved event names');
-- Every event name a database function writes is reserved (no function writes an unlisted one).
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT m[1], ',') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'app',
    regexp_matches(p.prosrc, 'app\.write_audit\([^;]*?''([a-z_]+(\.[a-z_]+)+)''', 'g') AS m
   WHERE NOT EXISTS (SELECT 1 FROM app.database_audit_actions r WHERE r.action = m[1])), NULL::text, 'database-written event names missing from the reserved list');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'app.database_audit_actions', 'INSERT, UPDATE, DELETE, TRUNCATE')
  AND NOT has_table_privilege('acube_auth', 'app.database_audit_actions', 'INSERT, UPDATE, DELETE, TRUNCATE')
  AND NOT has_table_privilege('acube_platform', 'app.database_audit_actions', 'INSERT, UPDATE, DELETE, TRUNCATE'), 'no runtime role can change the reserved names');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.imp('employee.created');
SELECT pg_temp.imp('employee.updated');
SELECT pg_temp.imp('employee.position_changed');
SELECT pg_temp.imp('auth.password_changed');
SELECT pg_temp.imp('user.sessions_revoked');
-- Case and spacing variants are not contract names, so the application allowlist refuses
-- them (db/tests/16 also checks the 00007 action format constraint on its own).
SELECT pg_temp.assert_fails(format($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type) VALUES (%L, 'user', %L, 'EMPLOYEE.CREATED', 'employee')$$, :A, :a1),
  '42501', 'upper-case variant of a reserved name');
-- A legitimate application event is accepted and keeps the bound actor.
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, request_id)
  VALUES (:A, 'user', :a1, 'employee.bank_accounts_viewed', 'employee', :e2, 'req-f5');
COMMIT;
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || actor_user_id FROM audit_events WHERE request_id = 'req-f5'), 'user ' || :a1, 'legitimate application event, bound actor');

-- occurred_at is the transaction start time (owner accepted; not the moment of the event
-- inside a long transaction).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_sleep(0.3);
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, request_id)
  VALUES (:A, 'user', :a1, 'employee.bank_accounts_viewed', 'employee', 'req-ts');
-- 00023: the audit log is read only with an all-branch audit.view grant, so read back as the owner.
RESET ROLE;
SELECT pg_temp.assert_true((SELECT occurred_at = now() AND occurred_at <= clock_timestamp() - interval '250 milliseconds' FROM audit_events WHERE request_id = 'req-ts'),
  'occurred_at is the transaction start, not the insert moment');
COMMIT;

-- Third review round (independent reviewer F-2): an employee without a current position is
-- covered only by an all-branches grant.
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  ('00000000-0000-7000-8000-000000000e04', :A, 'ATS-000099', 'Nopos', 'Four', '2026-01-05', 'active');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.assert_fails($$SELECT pg_temp.rename('00000000-0000-7000-8000-000000000e04', pg_temp.ver('00000000-0000-7000-8000-000000000e04'), 'X')$$,
  'ACB04', 'branch-limited HR edits an employee without a position');
SELECT pg_temp.assert_fails(format($$SELECT pg_temp.move('00000000-0000-7000-8000-000000000e04', '2026-07-01', %L)$$, :br2),
  'ACB04', 'branch-limited HR places an employee without a position');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.rename('00000000-0000-7000-8000-000000000e04', pg_temp.ver('00000000-0000-7000-8000-000000000e04'), 'Placed') AS n \gset
SELECT pg_temp.move('00000000-0000-7000-8000-000000000e04', '2026-07-01', :br2) AS n \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT e.first_name || ' ' || count(p.*) FROM employees e JOIN employee_positions p ON p.employee_id = e.id
    WHERE e.id = '00000000-0000-7000-8000-000000000e04' GROUP BY e.first_name), 'Placed 1', 'all-branches HR edits and places an employee without a position');

-- Third review round (F-3, F-4): contract dates are calendar dates; infinity is refused.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT pg_temp.move(%L, %L, %L)', :e2, 'infinity', :hq), '22023', 'position starting at infinity');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_update_employee(%L, pg_temp.ver(%L), 'Esha', NULL, 'Two', NULL, NULL, NULL, NULL, 'infinity')$$, :e2, :e2), '22023', 'joining date infinity');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_update_employee(%L, pg_temp.ver(%L), 'Esha', NULL, 'Two', NULL, NULL, NULL, '-infinity', '2026-01-05')$$, :e2, :e2), '22023', 'birth date minus infinity');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_create_employee('New', NULL, 'Joiner', NULL, NULL, NULL, NULL, 'infinity', 'active', %L, %L, %L, NULL)$$, :hq, :dep, :des),
  '22023', 'new employee joining at infinity');
COMMIT;

-- Final branch correction, decision 2: edit scope follows the position in effect on the
-- company's business date (the organization's time zone, docs/api/README.md), not a
-- scheduled one. Pacific/Kiritimati (UTC+14) is always one or two calendar days ahead of
-- Pacific/Pago_Pago (UTC-11), so a transfer dated "today in Kiritimati" is still scheduled
-- for a company in Pago Pago and already effective for a company in Kiritimati.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000a26', :A, 'hqhr@tenant-a.example', 'HQ HR A', 'active');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000a36', :A, '00000000-0000-7000-8000-000000000a26', '00000000-0000-7000-8000-000000000a27', false, '00000000-0000-7000-8000-000000000a26');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000a36', :hq);
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000000a46', :A, '00000000-0000-7000-8000-000000000a26', sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  ('00000000-0000-7000-8000-000000000e06', :A, 'ATS-000098', 'Tara', 'Six', '2026-01-05', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, '00000000-0000-7000-8000-000000000e06', '2026-01-05', :br2, :dep, :des);
SELECT (now() AT TIME ZONE 'Pacific/Kiritimati')::date AS d_transfer \gset
UPDATE tenants SET timezone = 'Pacific/Pago_Pago' WHERE id = :A;
-- All-branches HR schedules the transfer from BR2 to head office.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.move('00000000-0000-7000-8000-000000000e06', :'d_transfer', :hq) AS n \gset
COMMIT;
-- Before the effective date: head-office HR has no edit scope; BR2 HR keeps it.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('9', 64)) \gset
SELECT pg_temp.assert_fails($$SELECT pg_temp.rename('00000000-0000-7000-8000-000000000e06', pg_temp.ver('00000000-0000-7000-8000-000000000e06'), 'Early')$$,
  'ACB04', 'destination-branch HR edits before a scheduled transfer takes effect');
-- Nor may it change the position: the branch in effect today (BR2) is outside its scope.
SELECT pg_temp.assert_fails(format($$SELECT pg_temp.move('00000000-0000-7000-8000-000000000e06', %L::date + 1, %L)$$, :'d_transfer', :hq),
  'ACB04', 'destination-branch HR changes the position before the transfer takes effect');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.rename('00000000-0000-7000-8000-000000000e06', pg_temp.ver('00000000-0000-7000-8000-000000000e06'), 'Tarini') AS n \gset
-- A further position change needs scope over every branch it touches, the scheduled one
-- included: BR2 HR cannot change the scheduled head-office position.
SELECT pg_temp.assert_fails(format($$SELECT pg_temp.move('00000000-0000-7000-8000-000000000e06', %L::date + 1, %L)$$, :'d_transfer', :br2),
  'ACB04', 'current-branch HR changes a position scheduled into another branch');
COMMIT;
SELECT pg_temp.assert_eq((SELECT first_name FROM employees WHERE id = '00000000-0000-7000-8000-000000000e06'), 'Tarini', 'current-branch HR edits before the transfer');
-- From the effective date (the company's date has reached it): scope follows the new position.
UPDATE tenants SET timezone = 'Pacific/Kiritimati' WHERE id = :A;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.assert_fails($$SELECT pg_temp.rename('00000000-0000-7000-8000-000000000e06', pg_temp.ver('00000000-0000-7000-8000-000000000e06'), 'Late')$$,
  'ACB04', 'previous-branch HR edits after the transfer took effect');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('9', 64)) \gset
SELECT pg_temp.rename('00000000-0000-7000-8000-000000000e06', pg_temp.ver('00000000-0000-7000-8000-000000000e06'), 'Tara') AS n \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT first_name FROM employees WHERE id = '00000000-0000-7000-8000-000000000e06'), 'Tara', 'destination-branch HR edits once the transfer is effective');
UPDATE tenants SET timezone = 'Asia/Kolkata' WHERE id = :A;
