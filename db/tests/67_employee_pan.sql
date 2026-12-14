-- Migration 00039 (IMP-096): the employee's PAN, sealed, read and written in scope with the
-- financial-identifier permissions, and its last five characters for payroll. Red first:
-- before 00039 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-000000000f11'''
\set uPay '''00000000-0000-7000-8000-000000000f12'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'pan-hr@tenant-a.example', 'HR', 'active'),
  (:uPay, :A, 'pan-pay@tenant-a.example', 'Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000f13', :A, 'pan_hr_test', 'PAN HR test', false, false),
  ('00000000-0000-7000-8000-000000000f14', :A, 'pan_pay_test', 'PAN payroll test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000f13', 'employees.bank.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000f14', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000f15', :A, :uHr, '00000000-0000-7000-8000-000000000f13', true, :uHr),
  ('00000000-0000-7000-8000-000000000f16', :A, :uPay, '00000000-0000-7000-8000-000000000f14', true, :uHr);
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
\set put '$q$INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5) VALUES (%L, %L, %L::bytea, %L) RETURNING pan_status$q$'
\set sealed '''\\x000102030405060708090a0b0c0d0e0f10111213'''

SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:put, :A, :asha, :sealed, '3412K')), 'error 42501', 'payroll does not set a PAN');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :A, :asha, :sealed, '3412')), 'error 23514', 'the last five are four digits and a letter');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :A, :asha, '\x0001', '3412K')), 'error 23514', 'the ciphertext is never a stub');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :A, :asha, :sealed, '3412K')), 'operative', 'HR sets a PAN, operative by default');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :A, :asha, :sealed, '3412K')), 'error 23505', 'one per employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE employee_tax_ids SET pan_status = 'inoperative' WHERE employee_id = %L RETURNING pan_status$q$, :asha)),
  'inoperative', 'and marks it inoperative');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH d AS (DELETE FROM employee_tax_ids WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM d$q$, :asha)),
  'error 42501', 'never deleted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, 'SELECT count(*)::text FROM employee_tax_ids'), '1', 'HR reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, 'SELECT count(*)::text FROM employee_tax_ids'), '0', 'payroll does not read the table');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), 'SELECT count(*)::text FROM employee_tax_ids'), '0', 'nor does an employee without the permission');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), 'SELECT count(*)::text FROM employee_tax_ids'), '0', 'nor another company');

\set pans '$q$SELECT coalesce(string_agg(pan_last5 || '':'' || operative, '',''), ''-'') FROM app.payroll_employee_pans(ARRAY[%L]::uuid[])$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:pans, :asha)), '3412K:false', 'payroll sees the last five and the status');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:pans, :asha)), '-', 'HR without payroll permissions sees nothing through it');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), format(:pans, :asha)), '-', 'another company sees nothing');

SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action IN ('employee.pan_set', 'employee.pan_revealed')),
  '2', 'the PAN audit actions are registered');
-- With triggers off (replica), so only the column's check answers.
SET session_replication_role = replica;
SELECT pg_temp.assert_fails($$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, pan_last5)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-00000000f0f0', '00000000-0000-7000-8000-0000000000a5', 30, 30, 0, 0, 0, 0, 'ABCDE')$$,
  '23514', 'a line keeps only a masked PAN');
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, flags, pan_last5)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-00000000f0f0', '00000000-0000-7000-8000-0000000000a5', 30, 30, 0, 0, 0, 0, '{no_pan}', '3412K');
SELECT pg_temp.assert_eq((SELECT flags::text || pan_last5 FROM payroll_run_lines WHERE run_id = '00000000-0000-7000-8000-00000000f0f0'), '{no_pan}3412K', 'a line may be flagged no_pan and keep the masked PAN');
SET session_replication_role = origin;
