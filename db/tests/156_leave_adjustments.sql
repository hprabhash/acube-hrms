-- Migration 00134 (Z-23b, KL-101 part; owner decision D-16 (1)): unpaid leave approved, or cancelled,
-- after a month's run is approved is charged, or refunded, in a later monthly run as its own payslip
-- line. The run stores each person's adjustment for each earlier month (payroll_run_leave_adjustments),
-- kept to monthly runs and earlier months, with parts of the amount's sign; its line keeps the total
-- (leave_adjustment) and the payslip line LOP_ADJ, the only earning that may be below zero; approval
-- refuses an adjustment another run has made since. Red first: before 00134 none of this exists.
-- Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uMgr '''00000000-0000-7000-8000-000000156e11'''
\set uChk '''00000000-0000-7000-8000-000000156e12'''
\set st '''00000000-0000-7000-8000-000000156e20'''
\set sal '''00000000-0000-7000-8000-000000156e21'''
\set sep '''00000000-0000-7000-8000-000000156e31'''
\set oct '''00000000-0000-7000-8000-000000156e32'''
\set nov '''00000000-0000-7000-8000-000000156e33'''
\set oc '''00000000-0000-7000-8000-000000156e34'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'lop-mgr@tenant-a.example', 'Payroll', 'active'),
  (:uChk, :A, 'lop-chk@tenant-a.example', 'Checker', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000156e13', :A, 'lop_mgr_test', 'Late leave manager test', false, false),
  ('00000000-0000-7000-8000-000000156e14', :A, 'lop_chk_test', 'Late leave checker test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000156e13', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000156e14', 'payroll.runs.approve', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000156e15', :A, :uMgr, '00000000-0000-7000-8000-000000156e13', true, :uMgr),
  ('00000000-0000-7000-8000-000000156e16', :A, :uChk, '00000000-0000-7000-8000-000000156e14', true, :uChk);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uChk, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO salary_structures (id, tenant_id, name) VALUES (:st, :A, 'Standard');
INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, created_at) VALUES
  (:sal, :A, :asha, '2026-04-01', 1200000, :st, 'Annual revision', '2026-03-20 10:00+05:30');

-- September and October were approved; October's run already charged ₹400 of September's late leave
-- (a fixture written with triggers off).
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  (:sep, :A, '2026-09-01', '2026-09-30', 'approved', now(), :uMgr, now(), :uChk, 'PR-2026-09-01'),
  (:oct, :A, '2026-10-01', '2026-10-30', 'approved', now(), :uMgr, now(), :uChk, 'PR-2026-10-01');
INSERT INTO payroll_run_leave_adjustments (tenant_id, run_id, employee_id, for_period, tenths, amount, taxable, wages, excluded) VALUES
  (:A, :oct, :asha, '2026-09-01', 10, -400, -400, -200, -200);
SET session_replication_role = origin;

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
\set mgr '''6666666666666666666666666666666666666666666666666666666666666666'''
\set chk '''7777777777777777777777777777777777777777777777777777777777777777'''

SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_runs (id, tenant_id, period, pay_date)
  VALUES (%L, %L, '2026-11-01', '2026-11-30') RETURNING 'ok'$q$, :nov, :A)), 'ok', 'November opens');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label)
  VALUES (%L, %L, '2026-11-01', '2026-11-20', 'off_cycle', 'Bonus') RETURNING 'ok'$q$, :oc, :A)), 'ok', 'and an off-cycle run');

-- Writing adjustments.
\set row '$q$INSERT INTO payroll_run_leave_adjustments (tenant_id, run_id, employee_id, for_period, tenths, amount, taxable, wages, excluded, prior) VALUES (%L, %L, %L, %L, %s, %s, %s, %s, %s, %s) RETURNING amount::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-09-01', 10, -1000, -1000, -500, -500, 0)),
  '-1000.00', 'a manager records a charge for September');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-10-01', -5, 250, 250, 125, 125, 0)),
  '250.00', 'and a refund for October');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-11-01', 10, -100, -100, 0, 0, 0)),
  'error 23514', 'not for the run''s own month');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :oc, :asha, '2026-08-01', 10, -100, -100, 0, 0, 0)),
  'error 23514', 'not in an off-cycle run');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-08-01', 10, 0, 0, 0, 0, 0)),
  'error 23514', 'an adjustment is not zero');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-08-01', 10, -100, 100, 0, 0, 0)),
  'error 23514', 'its taxable part has its sign');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-08-01', 10, -100, -101, 0, 0, 0)),
  'error 23514', 'and is within it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-08-01', 10, 100, 100, 60, 41, 0)),
  'error 23514', 'so are the wage parts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :sep, :asha, '2026-08-01', 10, -100, -100, 0, 0, 0)),
  'error 55000', 'an approved run is locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_run_leave_adjustments SET amount = -1 WHERE run_id = %L RETURNING 'ok'$q$, :nov)),
  'error 42501', 'adjustments are never edited, only computed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format(:row, :A, :nov, :asha, '2026-07-01', 10, -100, -100, 0, 0, 0)),
  'error 42501', 'an approver writes none');

-- Reading.
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, 'SELECT count(*)::text FROM payroll_run_leave_adjustments'), '3', 'an approver reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), 'SELECT count(*)::text FROM payroll_run_leave_adjustments'), '0', 'an employee reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), 'SELECT count(*)::text FROM payroll_run_leave_adjustments'), '0', 'another company reads none');

-- Lines: the total is in gross; the regular pay left is never below zero; LOP_ADJ alone may be negative.
\set line '$q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net, variable_earnings, arrears_earnings, leave_adjustment) VALUES (%L, %L, %L, %L, 30, 30, %s, %s, 0, %s, %s, 0, %s) RETURNING id::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:line, :A, :nov, :asha, :sal, 500, 500, 500, 600, -100)),
  'error 23514', 'one-time pay stays within gross after a charge (with 00036''s checks, the regular pay left is never below zero)');
SELECT pg_temp.assert_eq(length(pg_temp.as_app(:mgr, format(:line, :A, :nov, :asha, :sal, 99000, 99000, 99000, 0, -1000))), 36,
  'a line keeps its charge');
\set item '$q$INSERT INTO payroll_run_line_items (tenant_id, line_id, code, name, kind, amount, position) SELECT %L, id, %L, %L, %L, %s, %s FROM payroll_run_lines WHERE run_id = %L RETURNING amount::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:item, :A, 'LOP_ADJ', 'Unpaid leave charged for Sep 2026', 'earning', -1000, 1, :nov)),
  '-1000.00', 'the late leave line may be below zero');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:item, :A, 'BASIC', 'Basic', 'earning', -1, 2, :nov)),
  'error 23514', 'no other line may');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:item, :A, 'LOP_ADJ', 'Unpaid leave charged for Sep 2026', 'deduction', -1, 3, :nov)),
  'error 23514', 'nor a deduction');

-- Approving: September's charge assumed nothing charged before, but October charged ₹400.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, :nov)),
  'computed', 'November is computed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :nov)),
  'error 23514', 'an adjustment another run has made since is not approved');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$WITH d AS (DELETE FROM payroll_run_leave_adjustments WHERE run_id = %L RETURNING 1)
  SELECT count(*)::text FROM d$q$, :nov)), '2', 'computing again replaces them');
SELECT pg_temp.assert_eq((SELECT status FROM payroll_runs WHERE id = :nov), 'draft', 'which sends the run back to draft');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-09-01', 10, -600, -600, -300, -300, -400)),
  '-600.00', 'the rest of September''s charge, knowing ₹400 was charged');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, :nov)),
  'computed', 'computed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :nov)),
  'approved', 'and approved');
