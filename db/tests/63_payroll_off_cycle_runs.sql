-- Migration 00035 (IMP-092): off-cycle payroll runs. A month has one regular run and any
-- number of off-cycle runs, each with a label; the kind and label never change. An off-cycle
-- run takes no loss of pay, and its lines carry no salary; a regular line still needs a
-- salary unless it is left out for want of one. Red first: before 00035 none of this exists.
-- Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uMgr '''00000000-0000-7000-8000-000000000fd1'''
\set reg '''00000000-0000-7000-8000-000000000fd4'''
\set oc '''00000000-0000-7000-8000-000000000fd5'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:uMgr, :A, 'oc-mgr@tenant-a.example', 'Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000fd6', :A, 'oc_mgr_test', 'Off-cycle manager test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000fd6', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000fd7', :A, :uMgr, '00000000-0000-7000-8000-000000000fd6', true, :uMgr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat('6', 64));
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

-- Opening runs.
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_runs (id, tenant_id, period, pay_date)
  VALUES (%L, %L, '2026-11-01', '2026-11-30') RETURNING kind$q$, :reg, :A)), 'regular', 'a run is regular unless it says otherwise');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date)
  VALUES (%L, '2026-11-01', '2026-11-30') RETURNING 'ok'$q$, :A)), 'error 23505', 'one regular run a month');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label)
  VALUES (%L, %L, '2026-11-01', '2026-11-20', 'off_cycle', 'Diwali bonus') RETURNING 'ok'$q$, :oc, :A)), 'ok', 'an off-cycle run in the same month');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date, kind, label)
  VALUES (%L, '2026-11-01', '2026-11-25', 'off_cycle', 'Correction') RETURNING 'ok'$q$, :A)), 'ok', 'and another');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date, kind)
  VALUES (%L, '2026-11-01', '2026-11-25', 'off_cycle') RETURNING 'ok'$q$, :A)), 'error 23514', 'an off-cycle run has a label');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date, label)
  VALUES (%L, '2026-12-01', '2026-12-31', 'Monthly') RETURNING 'ok'$q$, :A)), 'error 23514', 'a regular run has none');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date, kind, label)
  VALUES (%L, '2026-12-01', '2026-12-31', 'bonus', 'Bonus') RETURNING 'ok'$q$, :A)), 'error 23514', 'only the two kinds');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$UPDATE payroll_runs SET kind = 'regular' WHERE id = %L RETURNING 'ok'$q$, :oc)),
  'error 42501', 'the kind never changes');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$UPDATE payroll_runs SET label = 'Other' WHERE id = %L RETURNING 'ok'$q$, :oc)),
  'error 42501', 'nor the label');

-- Inputs and lines.
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_run_lop (tenant_id, run_id, employee_id, days)
  VALUES (%L, %L, %L, 1) RETURNING 'ok'$q$, :A, :oc, :asha)), 'error 23514', 'no loss of pay in an off-cycle run');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_run_lop (tenant_id, run_id, employee_id, days)
  VALUES (%L, %L, %L, 1) RETURNING 'ok'$q$, :A, :reg, :asha)), 'ok', 'as before in the monthly run');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days,
  gross, taxable, deductions, net, variable_earnings) VALUES (%L, %L, %L, 30, 30, 5000, 5000, 0, 5000, 5000) RETURNING 'ok'$q$, :A, :oc, :asha)),
  'ok', 'an off-cycle line carries no salary');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days,
  gross, taxable, deductions, net) VALUES (%L, %L, %L, 30, 30, 5000, 5000, 0, 5000) RETURNING 'ok'$q$, :A, :reg, :asha)),
  'error 23514', 'a monthly line paid without a salary is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(format($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days,
  gross, taxable, deductions, net, error) VALUES (%L, %L, %L, 30, 30, 0, 0, 0, 0, 'no_salary') RETURNING 'ok'$q$, :A, :reg, :asha)),
  'ok', 'a monthly line left out for want of a salary, as before');
