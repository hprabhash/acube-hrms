-- Gate 1 correction G1-1 (owner decision, 2026-12-07): the employee-record boundary.
-- acube_app never inserts or deletes employee rows. app.app_create_employee is the only
-- creation path: it checks the binding, employees.records.manage within the branch
-- scope, and the contract's initial statuses; the database issues the employee ID in
-- the company's own prefix; no sign-in account can be linked (00009 only); the ID, row
-- ID and company of an employee never change. Covers the three reviewer-reproduced
-- attacks and the legitimate path. Fixtures are committed by db/scripts/test.sh.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set a5 '''00000000-0000-7000-8000-0000000000a5'''
\set a8 '''00000000-0000-7000-8000-0000000000a8'''
\set h1 '''00000000-0000-7000-8000-000000000a21'''
\set m1 '''00000000-0000-7000-8000-000000000a22'''
\set br2 '''00000000-0000-7000-8000-000000000a12'''

-- Company A: administrator a8 (active, no employee record), HR user h1 (all branches),
-- branch-limited manager m1 (branch BR2 only). Company B: HR user b9 (all branches).
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:a8, :A, 'admin@tenant-a.example', 'Admin A', 'active'),
  (:h1, :A, 'hr@tenant-a.example', 'HR A', 'active'),
  (:m1, :A, 'manager@tenant-a.example', 'Manager A', 'active'),
  ('00000000-0000-7000-8000-0000000000b9', :B, 'hr@tenant-b.example', 'HR B', 'active');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:br2, :A, 'BR2', 'Branch two A');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES
  ('00000000-0000-7000-8000-000000000a27', :A, 'hr', 'HR', false),
  ('00000000-0000-7000-8000-0000000000b7', :B, 'hr', 'HR', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000a27', 'employees.records.manage', 'use'),
  (:B, '00000000-0000-7000-8000-0000000000b7', 'employees.records.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000a31', :A, :h1, '00000000-0000-7000-8000-000000000a27', true, :h1),
  ('00000000-0000-7000-8000-000000000a32', :A, :m1, '00000000-0000-7000-8000-000000000a27', false, :m1),
  ('00000000-0000-7000-8000-000000000b31', :B, '00000000-0000-7000-8000-0000000000b9', '00000000-0000-7000-8000-0000000000b7', true, '00000000-0000-7000-8000-0000000000b9');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000a32', :br2);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :h1, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :m1, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:B, '00000000-0000-7000-8000-0000000000b9', sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
-- The fixtures created ATS-000001 and TBX-000001 directly.
UPDATE employee_id_sequences SET next_value = 2 WHERE tenant_id IN (:A, :B);

-- Privileges: no direct insert or delete of employees, no write on the ID sequences, no
-- direct issuance of IDs. The creation function takes no account, code, row ID or company.
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'employees', 'INSERT, DELETE, TRUNCATE')
  AND NOT has_any_column_privilege('acube_app', 'employees', 'INSERT'), 'acube_app cannot insert or delete employees');
SELECT pg_temp.assert_true(NOT has_column_privilege('acube_app', 'employees', 'employee_code', 'UPDATE')
  AND NOT has_column_privilege('acube_app', 'employees', 'user_id', 'UPDATE')
  AND NOT has_column_privilege('acube_app', 'employees', 'id', 'UPDATE')
  AND NOT has_column_privilege('acube_app', 'employees', 'tenant_id', 'UPDATE'), 'acube_app cannot update employee identity columns');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'employee_id_sequences', 'INSERT, UPDATE, DELETE, TRUNCATE')
  AND NOT has_any_column_privilege('acube_app', 'employee_id_sequences', 'INSERT, UPDATE'), 'acube_app cannot write ID sequences');
SELECT pg_temp.assert_true(NOT has_function_privilege('acube_app', 'app.next_employee_code()', 'EXECUTE'), 'acube_app cannot issue IDs directly');
SELECT pg_temp.assert_eq((SELECT string_agg(a, ',' ORDER BY a) FROM pg_proc p, unnest(p.proargnames, p.proargmodes) AS x(a, m)
    WHERE p.oid = 'app.app_create_employee(text,text,text,text,text,text,date,date,text,uuid,uuid,uuid,uuid)'::regprocedure
      AND m = 'i' AND (a ~ 'user|code|tenant|account' OR a = 'p_id')), NULL::text, 'creation inputs naming an account, code, row ID or company');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_proc p, unnest(p.proargmodes) m
    WHERE p.oid = 'app.app_create_employee(text,text,text,text,text,text,date,date,text,uuid,uuid,uuid,uuid)'::regprocedure AND m = 'i'), 13::bigint, 'creation input count');

-- Attack 1: an ordinary employee (a1) creates an employee linked to the administrator's
-- sign-in account. Attack 2: deletes and re-creates an employee to change its ID.
-- Attack 3: takes company B's next ID with B's prefix. All refused with 42501.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.assert_blocked($$INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', 'ATS-999999', 'Fake', 'Admin', '2026-01-01')$$,
  'attack 1: employee linked to the administrator account');
SELECT pg_temp.assert_blocked($$DELETE FROM employees WHERE id = '00000000-0000-7000-8000-0000000000a5'$$, 'attack 2: delete an employee');
SELECT pg_temp.assert_blocked($$INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date)
  VALUES ('00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-00000000000a', 'ATS-000777', 'Asha', 'A', '2026-01-05')$$,
  'attack 2: re-create an employee with a new ID');
SELECT pg_temp.assert_blocked($$INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'TBX-000002', 'Squat', 'A', '2026-01-01')$$, 'attack 3: insert with company B''s prefix');
SELECT pg_temp.assert_blocked($$UPDATE employee_id_sequences SET next_value = 999999$$, 'move the company''s own ID sequence');
SELECT pg_temp.assert_fails($$SELECT app.next_employee_code()$$, '42501', 'issue an ID directly');
-- Without employees.records.manage the creation function refuses.
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$,
  'ACB04', 'create an employee without the permission');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM employees WHERE tenant_id = :A), 1::bigint, 'company A still has only its fixture employee');
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_sign_in_account('ats-999999')), 0::bigint, 'no sign-in through an attacker-chosen employee ID');
RESET ROLE;

-- Holding employees.records.manage does not grant direct writes either.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.assert_blocked($$DELETE FROM employees WHERE id = '00000000-0000-7000-8000-0000000000a5'$$, 'HR deletes an employee directly');
SELECT pg_temp.assert_blocked($$INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'ATS-000050', 'Direct', 'A', '2026-01-01')$$, 'HR inserts an employee directly');
COMMIT;

-- Legitimate creation by HR (all branches): the record, its first position from the
-- joining date, a database-issued ID in the company's prefix, no account, and the audit event.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT employee_id AS e1, employee_code AS c1 FROM app.app_create_employee('Neha', NULL, 'N', NULL, 'neha@tenant-a.example', NULL, NULL,
  '2026-04-01', 'probation', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3',
  '00000000-0000-7000-8000-0000000000a4', :a5) \gset
COMMIT;
SELECT pg_temp.assert_eq(:'c1'::text, 'ATS-000002', 'first issued ID in company A');
SELECT pg_temp.assert_eq((SELECT tenant_id::text || ' ' || coalesce(user_id::text, 'no-account') || ' ' || employee_code || ' ' || first_name || ' ' || status
  FROM employees WHERE id = :'e1'), '00000000-0000-7000-8000-00000000000a no-account ATS-000002 Neha probation', 'created employee row');
SELECT pg_temp.assert_eq((SELECT effective_from::text || ' ' || branch_id::text || ' ' || reporting_manager_id::text || ' ' || coalesce(effective_to::text, 'open')
  FROM employee_positions WHERE employee_id = :'e1'),
  '2026-04-01 00000000-0000-7000-8000-0000000000a2 00000000-0000-7000-8000-0000000000a5 open', 'first position from the joining date');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'employee.created' AND actor_user_id = :h1 AND entity_id = :'e1'), 1::bigint, 'creation audited');

-- Company B is unaffected: its next issued ID is TBX-000002.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT employee_code AS cb FROM app.app_create_employee('Ravi', NULL, 'R', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000b2', '00000000-0000-7000-8000-0000000000b3', '00000000-0000-7000-8000-0000000000b4', NULL) \gset
COMMIT;
SELECT pg_temp.assert_eq(:'cb'::text, 'TBX-000002', 'company B issues its own next ID');

-- Refusals inside the function. A refused call consumes no number.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'exited',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$, '22023', 'initial status exited');
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'on_notice',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$, '22023', 'initial status on_notice');
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', NULL,
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$, '22023', 'no initial status');
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  NULL, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$, 'ACB04', 'no branch');
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000b2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$, '23503', 'company B branch');
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000b3', '00000000-0000-7000-8000-0000000000a4', NULL)$$, '23503', 'company B department');
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4',
  '00000000-0000-7000-8000-0000000000b5')$$, '23503', 'company B reporting manager');
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$, '23514', 'empty first name');
COMMIT;
-- Without a binding.
SET ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$, 'ACB04', 'create without a binding');
RESET ROLE;
-- Branch scope: m1 may create only in BR2.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$, 'ACB04', 'branch-limited manager outside the branch');
SELECT employee_code AS c2 FROM app.app_create_employee('Mira', NULL, 'M', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  :br2, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL) \gset
COMMIT;
SELECT pg_temp.assert_eq(:'c2'::text, 'ATS-000003', 'branch-limited manager inside the branch; refused calls consumed no number');

-- Immutability, for every role including the owner and the superuser: the employee ID,
-- row ID and company never change. Other columns stay editable by acube_app.
SELECT pg_temp.assert_fails(format($$UPDATE employees SET employee_code = 'ATS-000099' WHERE id = %L$$, :'e1'), 'ACB05', 'superuser changes an employee ID');
SELECT pg_temp.assert_fails(format($$UPDATE employees SET tenant_id = '00000000-0000-7000-8000-00000000000b' WHERE id = %L$$, :'e1'), 'ACB05', 'superuser moves an employee to company B');
SELECT pg_temp.assert_fails(format($$UPDATE employees SET id = '00000000-0000-7000-8000-000000000a99' WHERE id = %L$$, :'e1'), 'ACB05', 'superuser changes an employee row ID');
SET ROLE acube_owner;
SELECT pg_temp.assert_fails(format($$UPDATE employees SET employee_code = 'ATS-000099' WHERE id = %L$$, :'e1'), 'ACB05', 'owner changes an employee ID');
-- The prefix rule holds for every insert, the owner's included.
SELECT pg_temp.assert_fails($$INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'TBX-000777', 'Owner', 'Squat', '2026-01-01')$$, 'ACB05', 'owner inserts with another company''s prefix');
SELECT pg_temp.assert_fails($$INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'AT-000777', 'Owner', 'Short', '2026-01-01')$$, 'ACB05', 'owner inserts with a prefix of the prefix');
RESET ROLE;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
-- G1R-F1: HR edits through app_update_employee only (db/tests/14).
SELECT pg_temp.assert_blocked(format($$UPDATE employees SET preferred_name = 'Nee' WHERE id = %L$$, :'e1'), 'HR edits an employee directly');
SELECT count(*) AS n FROM (SELECT * FROM employees WHERE id = :'e1') x,
  LATERAL app.app_update_employee(x.id, x.updated_at, x.first_name, x.middle_name, x.last_name, 'Nee', x.work_email, x.mobile_phone, x.birth_date, x.joining_date) \gset
SELECT pg_temp.assert_eq((SELECT preferred_name FROM employees WHERE id = :'e1'), 'Nee', 'HR edits an ordinary column');
COMMIT;
SELECT pg_temp.assert_eq((SELECT employee_code FROM employees WHERE id = :'e1'), 'ATS-000002', 'employee ID unchanged');

-- Review round 2 (Gate 1 corrections).
-- F3: no other BEFORE trigger can change an employee's identity after the guard has run,
-- because the guard fires on every update and runs last.
BEGIN;
CREATE FUNCTION pg_temp.rekey() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.employee_code := 'ATS-000999'; RETURN NEW; END $$;
CREATE TRIGGER b_rekey BEFORE UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION pg_temp.rekey();
SELECT pg_temp.assert_fails(format($$UPDATE employees SET preferred_name = 'x' WHERE id = %L$$, :'e1'), 'ACB05', 'an earlier trigger re-keys an employee');
ROLLBACK;

-- F4: the permission must be employees.records.manage itself, and the branch row must
-- belong to the grant that carries that permission.
\set d1 '''00000000-0000-7000-8000-000000000a23'''
\set m2 '''00000000-0000-7000-8000-000000000a24'''
\set p3 '''00000000-0000-7000-8000-000000000a25'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:d1, :A, 'directory@tenant-a.example', 'Directory A', 'active'),
  (:m2, :A, 'manager2@tenant-a.example', 'Manager two A', 'active'),
  (:p3, :A, 'privileged@tenant-a.example', 'Privileged A', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000a28', :A, 'directory', 'Directory', false, false),
  ('00000000-0000-7000-8000-000000000a29', :A, 'hr_admin', 'HR admin', false, true);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000a28', 'employees.directory.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000000a29', 'employees.records.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000a33', :A, :d1, '00000000-0000-7000-8000-000000000a28', true, :d1),
  ('00000000-0000-7000-8000-000000000a34', :A, :m2, '00000000-0000-7000-8000-000000000a27', false, :m2),
  ('00000000-0000-7000-8000-000000000a35', :A, :m2, '00000000-0000-7000-8000-000000000a28', false, :m2),
  ('00000000-0000-7000-8000-000000000a36', :A, :p3, '00000000-0000-7000-8000-000000000a29', true, :p3);
-- m2: records.manage only in BR2; directory.view (not records.manage) in HQ.
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-000000000a34', :br2),
  (:A, '00000000-0000-7000-8000-000000000a35', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000000a43', :A, :d1, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000a44', :A, :m2, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000a45', :A, :p3, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('3', 64)) \gset
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$,
  'ACB04', 'all-branch user holding a different permission');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('4', 64)) \gset
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$,
  'ACB04', 'branch row from a grant without records.manage');
COMMIT;

-- F2 (design 11.5): a privileged user (role with requires_two_step) holds no permission
-- until the session is two-step verified; creation follows the shared check.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
SELECT pg_temp.assert_eq(app.current_user_has_permission('employees.records.manage'), false, 'privileged user, unverified session: no permission');
SELECT pg_temp.assert_fails($$SELECT * FROM app.app_create_employee('X', NULL, 'Y', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$$,
  'ACB04', 'privileged user creates without two-step');
COMMIT;
UPDATE sessions SET mfa_verified_at = now() WHERE id = '00000000-0000-7000-8000-000000000a45';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
SELECT pg_temp.assert_eq(app.current_user_has_permission('employees.records.manage'), true, 'privileged user, verified session: permission');
SELECT employee_code AS c3 FROM app.app_create_employee('Priya', NULL, 'P', NULL, NULL, NULL, NULL, '2026-04-01', 'active',
  '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL) \gset
COMMIT;
SELECT pg_temp.assert_eq(:'c3'::text, 'ATS-000004', 'privileged user with a verified session creates');
