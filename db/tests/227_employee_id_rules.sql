-- Migration 00209 (Z-41a; owner decision D-32; BR-HR-001): employee ID rules. A code in the company's
-- format must be one the counter issued (never ahead of it) in its canonical form; seven digits come
-- after 999999; a legacy code is kept exactly and moves the counter past it when it is in the
-- format; an org admin changes the prefix only before the first employee. Red first: before 00209
-- none of this exists. Synthetic data only.
\i db/tests/_assertions.sql

\set C '''00000000-0000-7000-8000-0000000227c0'''
\set adm '''00000000-0000-7000-8000-0000000227c1'''
\set view '''00000000-0000-7000-8000-0000000227c2'''
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone)
  VALUES (:C, 'Gamma', 'tenant-gamma-227', 'GAM', 'active', 'Asia/Kolkata');
INSERT INTO employee_id_sequences (tenant_id) VALUES (:C);
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:adm, :C, 'adm@gamma.example', 'Gamma admin', 'active'), (:view, :C, 'view@gamma.example', 'Gamma viewer', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000227d1', :C, 'gamma_admin', 'Gamma admins', false, false),
  ('00000000-0000-7000-8000-0000000227d2', :C, 'gamma_view', 'Gamma viewers', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:C, '00000000-0000-7000-8000-0000000227d1', 'organization.settings.manage', 'use'),
  (:C, '00000000-0000-7000-8000-0000000227d2', 'organization.settings.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:C, :adm, '00000000-0000-7000-8000-0000000227d1', true, :adm), (:C, :view, '00000000-0000-7000-8000-0000000227d2', true, :adm);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:C, :adm, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:C, :view, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set admT '''7777777777777777777777777777777777777777777777777777777777777777'''
\set viewT '''8888888888888888888888888888888888888888888888888888888888888888'''
CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
CREATE FUNCTION pg_temp.add(code text, legacy boolean DEFAULT false) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO employees (tenant_id, employee_code, code_legacy, first_name, last_name, joining_date, status)
  VALUES ('00000000-0000-7000-8000-0000000227c0', code, legacy, 'Test', 'Person', '2026-01-01', 'active');
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN 'error ' || SQLSTATE;
END
$$;

-- The same insert inside a transaction bound to the company's admin, as the product's paths run.
CREATE FUNCTION pg_temp.add_bound(code text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat('7', 64));
  SET LOCAL ROLE acube_owner;
  INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status)
  VALUES ('00000000-0000-7000-8000-0000000227c0', code, 'Test', 'Bound', '2026-01-01', 'active');
  RESET ROLE;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

-- 1. The prefix, before any employee: the viewer reads it, only the org admin changes it.
SELECT pg_temp.assert_eq(pg_temp.as_app(:viewT, $q$SELECT concat_ws(' ', prefix, next_code, locked) FROM app.employee_id_state()$q$), 'GAM GAM-000001 f', 'the next code, unlocked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:viewT, $q$SELECT app.set_employee_id_prefix('GMA')$q$), 'error ACB04', 'a viewer changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:admT, $q$SELECT app.set_employee_id_prefix('gma')$q$), 'invalid', 'upper-case letters and digits');
SELECT pg_temp.assert_eq(pg_temp.as_app(:admT, $q$SELECT app.set_employee_id_prefix('ATS')$q$), 'taken', 'another company''s prefix');
SELECT pg_temp.assert_eq(pg_temp.as_app(:admT, $q$SELECT app.set_employee_id_prefix('GAM')$q$), 'unchanged', 'the same prefix');
SELECT pg_temp.assert_eq(pg_temp.as_app(:admT, $q$SELECT app.set_employee_id_prefix('GMA')$q$), 'ok', 'changed before the first employee');
SELECT pg_temp.assert_eq((SELECT employee_id_prefix FROM tenants WHERE id = :C), 'GMA', 'the company''s prefix');

-- 2. In the product (a bound transaction) never ahead of the counter; an owner-level insert moves the
-- counter past it. The canonical form only.
SELECT pg_temp.assert_eq(pg_temp.add_bound('GMA-000001'), 'error ACB05', 'the counter has not issued 1 yet');
UPDATE employee_id_sequences SET next_value = 3 WHERE tenant_id = :C;
SELECT pg_temp.assert_eq(pg_temp.add_bound('GMA-000001'), 'ok', 'an issued number');
SELECT pg_temp.assert_eq(pg_temp.add_bound('GMA-000003'), 'error ACB05', 'ahead of the counter');
SELECT pg_temp.assert_eq(pg_temp.add('GMA-0000002'), 'error ACB05', 'seven digits for a number under a million');
SELECT pg_temp.assert_eq(pg_temp.add('GMA-000004'), 'ok', 'an operator''s insert');
SELECT pg_temp.assert_eq((SELECT next_value FROM employee_id_sequences WHERE tenant_id = :C), 5, 'moves the counter past it');
SELECT pg_temp.assert_eq(pg_temp.add('XYZ-000002'), 'error ACB05', 'another prefix');
SELECT pg_temp.assert_eq(pg_temp.as_app(:admT, $q$SELECT app.set_employee_id_prefix('GMB')$q$), 'locked', 'locked after the first employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:viewT, $q$SELECT locked::text FROM app.employee_id_state()$q$), 'true', 'and says so');

-- 3. Legacy codes: kept exactly; one in the format moves the counter past it.
SELECT pg_temp.assert_eq(pg_temp.add('EMP/0042', true), 'ok', 'an earlier system''s code');
SELECT pg_temp.assert_eq((SELECT next_value FROM employee_id_sequences WHERE tenant_id = :C), 5, 'a code out of the format leaves the counter');
SELECT pg_temp.assert_eq(pg_temp.add('emp-7', true), 'error 23514', 'upper case only (sign-in compares upper case)');
SELECT pg_temp.assert_eq(pg_temp.add('GMA-000450', true), 'ok', 'a legacy code in the format');
SELECT pg_temp.assert_eq((SELECT next_value FROM employee_id_sequences WHERE tenant_id = :C), 451, 'new codes continue from the highest in use');
SELECT pg_temp.assert_eq(pg_temp.as_app(:viewT, $q$SELECT next_code FROM app.employee_id_state()$q$), 'GMA-000451', 'the next code');
SELECT pg_temp.assert_eq(pg_temp.add('GMA-000100', true), 'ok', 'a lower legacy number');
SELECT pg_temp.assert_eq((SELECT next_value FROM employee_id_sequences WHERE tenant_id = :C), 451, 'never moves the counter back (never reused)');

-- 4. The identity and its legacy mark never change.
SELECT pg_temp.assert_fails($q$UPDATE employees SET code_legacy = false WHERE employee_code = 'EMP/0042'$q$, 'ACB05', 'the legacy mark is part of the identity');

SELECT 'employee id rules (227) passed' AS result;
