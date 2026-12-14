-- Migration 00042 (IMP-099): the professional-tax exemption class, read and written in scope with
-- the financial-identifier permissions (as the PAN), the class read by payroll through a
-- function, and the Gujarat and West Bengal codes. Red first: before 00042 none of this exists.
-- Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-000000000f31'''
\set uPay '''00000000-0000-7000-8000-000000000f32'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'ptx-hr@tenant-a.example', 'HR', 'active'),
  (:uPay, :A, 'ptx-pay@tenant-a.example', 'Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000f33', :A, 'ptx_hr_test', 'PT exemption HR test', false, false),
  ('00000000-0000-7000-8000-000000000f34', :A, 'ptx_pay_test', 'PT exemption payroll test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000f33', 'employees.bank.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000f34', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000f35', :A, :uHr, '00000000-0000-7000-8000-000000000f33', true, :uHr),
  ('00000000-0000-7000-8000-000000000f36', :A, :uPay, '00000000-0000-7000-8000-000000000f34', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
\set hr '''6666666666666666666666666666666666666666666666666666666666666666'''
\set pay '''7777777777777777777777777777777777777777777777777777777777777777'''
\set put '$q$INSERT INTO employee_pt_exemptions (tenant_id, employee_id, class) VALUES (%L, %L, %L) RETURNING class$q$'

SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:put, :A, :asha, 'disability')), 'error 42501', 'payroll does not set the class');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :A, :asha, 'pilot')), 'error 23514', 'only the known classes');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :A, :asha, 'disability')), 'disability', 'HR sets the class');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :A, :asha, 'armed_forces')), 'error 23505', 'one per employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE employee_pt_exemptions SET class = 'armed_forces' WHERE employee_id = %L RETURNING class$q$, :asha)),
  'armed_forces', 'and changes it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH d AS (DELETE FROM employee_pt_exemptions WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM d$q$, :asha)),
  '1', 'and clears it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :A, :asha, 'disability')), 'disability', 'and sets it again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, 'SELECT count(*)::text FROM employee_pt_exemptions'), '1', 'HR reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, 'SELECT count(*)::text FROM employee_pt_exemptions'), '0', 'payroll does not read the table');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), 'SELECT count(*)::text FROM employee_pt_exemptions'), '0', 'nor does an employee without the permission');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), 'SELECT count(*)::text FROM employee_pt_exemptions'), '0', 'nor another company');

\set classes '$q$SELECT coalesce(string_agg(class, '',''), ''-'') FROM app.payroll_employee_pt_classes(ARRAY[%L]::uuid[])$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:classes, :asha)), 'disability', 'payroll sees the class through the function');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:classes, :asha)), '-', 'HR without payroll permissions sees nothing through it');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), format(:classes, :asha)), '-', 'another company sees nothing');

SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action = 'employee.pt_exemption_set'),
  '1', 'the audit action is registered');

-- Gujarat and West Bengal are accepted as a company's professional-tax code; Odisha is not.
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%''GJ''%''WB''%' AND pg_get_constraintdef(oid) NOT LIKE '%''OD''%'
  FROM pg_constraint WHERE conname = 'payroll_settings_pt_code_check')::text, 'true', 'GJ and WB are professional-tax codes');
