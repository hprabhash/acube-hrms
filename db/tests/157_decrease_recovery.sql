-- Migration 00135 (Z-23c, KL-101 part; owner decision D-16 (3)): a back-dated decrease is recovered
-- from later runs, at most half the net pay a month, the rest carried forward, shown on the payslip.
-- An arrears row may now be below zero (what a month was paid too much), with parts of its sign;
-- its prior may be below zero; the line keeps what it recovered (decrease_recovered); SAL_REC, the
-- payslip line, may be below zero like LOP_ADJ. Approval still refuses a row whose prior another run
-- has changed since. Red first: before 00135 negative arrears are refused. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uMgr '''00000000-0000-7000-8000-000000157e11'''
\set uChk '''00000000-0000-7000-8000-000000157e12'''
\set st '''00000000-0000-7000-8000-000000157e20'''
\set salOld '''00000000-0000-7000-8000-000000157e21'''
\set salNew '''00000000-0000-7000-8000-000000157e22'''
\set sep '''00000000-0000-7000-8000-000000157e31'''
\set oct '''00000000-0000-7000-8000-000000157e32'''
\set nov '''00000000-0000-7000-8000-000000157e33'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'rec-mgr@tenant-a.example', 'Payroll', 'active'),
  (:uChk, :A, 'rec-chk@tenant-a.example', 'Checker', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000157e13', :A, 'rec_mgr_test', 'Recovery manager test', false, false),
  ('00000000-0000-7000-8000-000000157e14', :A, 'rec_chk_test', 'Recovery checker test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000157e13', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000157e14', 'payroll.runs.approve', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000157e15', :A, :uMgr, '00000000-0000-7000-8000-000000157e13', true, :uMgr),
  ('00000000-0000-7000-8000-000000157e16', :A, :uChk, '00000000-0000-7000-8000-000000157e14', true, :uChk);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uChk, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO salary_structures (id, tenant_id, name) VALUES (:st, :A, 'Standard');
INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, created_at) VALUES
  (:salOld, :A, :asha, '2026-04-01', 1320000, :st, 'Annual revision', '2026-03-20 10:00+05:30'),
  (:salNew, :A, :asha, '2026-09-01', 1200000, :st, 'Back-dated decrease', '2026-10-28 11:00+05:30');

-- September and October were approved; October's run already recovered ₹400 of September's excess.
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  (:sep, :A, '2026-09-01', '2026-09-30', 'approved', now(), :uMgr, now(), :uChk, 'PR-2026-09-01'),
  (:oct, :A, '2026-10-01', '2026-10-30', 'approved', now(), :uMgr, now(), :uChk, 'PR-2026-10-01');
INSERT INTO payroll_run_arrears (tenant_id, run_id, employee_id, for_period, salary_id, paid_salary_id, effective_from, recorded_at,
  amount, taxable, wages, excluded) VALUES
  (:A, :oct, :asha, '2026-09-01', :salNew, :salOld, '2026-09-01', now(), -400, -400, -200, -200);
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

\set row '$q$INSERT INTO payroll_run_arrears (tenant_id, run_id, employee_id, for_period, salary_id, paid_salary_id, amount, taxable, wages, excluded, prior) VALUES (%L, %L, %L, %L, %L, %L, %s, %s, %s, %s, %s) RETURNING amount::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-09-01', :salNew, :salOld, -1000, -1000, -500, -500, 0)),
  '-1000.00', 'a back-dated decrease is recovered as a negative arrear');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-10-01', :salNew, :salOld, 0, 0, 0, 0, 0)),
  'error 23514', 'never nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-10-01', :salNew, :salOld, -100, 100, 0, 0, 0)),
  'error 23514', 'its taxable part has its sign');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-10-01', :salNew, :salOld, -100, -101, 0, 0, 0)),
  'error 23514', 'and is within it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-10-01', :salNew, :salOld, -100, -100, -60, -41, 0)),
  'error 23514', 'so are the wage parts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-10-01', :salNew, :salOld, 100, 100, 60, 40, 0)),
  '100.00', 'arrears owed are still paid');

-- Lines and payslip lines.
\set line '$q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net, arrears_earnings, decrease_recovered) VALUES (%L, %L, %L, %L, 30, 30, %s, %s, 0, %s, %s, %s) RETURNING decrease_recovered::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:line, :A, :nov, :asha, :salNew, 99000, 99000, 99000, 0, 1000)),
  'error 23514', 'what a line recovers is below zero');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:line, :A, :nov, :asha, :salNew, 500, 500, 500, 600, -100)),
  'error 23514', 'and never takes more than the month''s regular pay');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:line, :A, :nov, :asha, :salNew, 99100, 99100, 99100, 100, -1000)),
  '-1000.00', 'a line keeps what it recovered');
\set item '$q$INSERT INTO payroll_run_line_items (tenant_id, line_id, code, name, kind, amount, position) SELECT %L, id, %L, %L, %L, %s, %s FROM payroll_run_lines WHERE run_id = %L RETURNING amount::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:item, :A, 'SAL_REC', 'Excess salary recovered for Sep 2026', 'earning', -1000, 1, :nov)),
  '-1000.00', 'the recovery line may be below zero');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:item, :A, 'LOP_ADJ', 'Unpaid leave charged for Sep 2026', 'earning', -10, 2, :nov)),
  '-10.00', 'as may late unpaid leave');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:item, :A, 'SAL_REC', 'Excess salary recovered', 'deduction', -1, 3, :nov)),
  'error 23514', 'not as a deduction');

-- Approving: September's recovery assumed nothing recovered before, but October recovered ₹400.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, :nov)),
  'computed', 'November is computed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :nov)),
  'error 23514', 'a recovery another run has made since is not approved');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$WITH d AS (DELETE FROM payroll_run_arrears WHERE run_id = %L RETURNING 1)
  SELECT count(*)::text FROM d$q$, :nov)), '2', 'computing again replaces the rows');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-09-01', :salNew, :salOld, -600, -600, -300, -300, -400)),
  '-600.00', 'the rest of September''s excess, knowing ₹400 was recovered (a prior below zero)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, :nov)),
  'computed', 'computed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :nov)),
  'approved', 'and approved');
