-- Migration 00034 (IMP-091): a run line keeps the salary's full-month earnings and the
-- month's one-time earnings, so the change in gross between months splits exactly. Both are
-- written with the line by the application, never negative, and one-time earnings never
-- exceed gross. Reading the comparison is audited under its own action. Red first: before
-- 00034 neither column nor the action exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set run '''00000000-0000-7000-8000-000000000fc1'''
\set sal '''00000000-0000-7000-8000-000000000fc2'''

CREATE FUNCTION pg_temp.line(monthly numeric, variable numeric, gross numeric) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL session_replication_role = replica;
  INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable,
    deductions, net, monthly_earnings, variable_earnings)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000fc1',
    '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-000000000fc2', 30, 30, gross, gross, 0, gross,
    monthly, variable);
  DELETE FROM payroll_run_lines WHERE run_id = '00000000-0000-7000-8000-000000000fc1';
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN 'error ' || SQLSTATE;
END
$$;

INSERT INTO payroll_runs (id, tenant_id, period, pay_date) VALUES (:run, :A, '2027-01-01', '2027-01-31');

SELECT pg_temp.assert_eq(pg_temp.line(50000, 4000, 49000), 'ok', 'a line keeps its monthly and one-time earnings');
SELECT pg_temp.assert_eq(pg_temp.line(50000, 0, 50000), 'ok', 'a month without one-time pay');
SELECT pg_temp.assert_eq(pg_temp.line(-1, 0, 50000), 'error 23514', 'monthly earnings are never negative');
SELECT pg_temp.assert_eq(pg_temp.line(50000, -1, 50000), 'error 23514', 'nor are one-time earnings');
SELECT pg_temp.assert_eq(pg_temp.line(50000, 50001, 50000), 'error 23514', 'one-time earnings are part of gross, never more');

SELECT pg_temp.assert_eq(
  (SELECT column_default FROM information_schema.columns WHERE table_name = 'payroll_run_lines' AND column_name = 'variable_earnings'),
  '0', 'lines written before the column default to no one-time pay');
SELECT pg_temp.assert_true(has_column_privilege('acube_app', 'payroll_run_lines', 'monthly_earnings', 'INSERT')
  AND has_column_privilege('acube_app', 'payroll_run_lines', 'variable_earnings', 'INSERT'), 'the application writes both with the line');
SELECT pg_temp.assert_true(NOT has_column_privilege('acube_app', 'payroll_run_lines', 'variable_earnings', 'UPDATE'),
  'and never changes them afterwards');
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM app.application_audit_actions WHERE action = 'payroll_run.variance_viewed'),
  'reading the comparison has its own audit action');
