-- Migration 00036 (IMP-093): arrears from back-dated salary revisions. A monthly run stores
-- what it pays each person for each earlier month; the database fills the revision's dates,
-- keeps arrears out of off-cycle runs and later months, and refuses approving arrears that
-- another run has paid since. Red first: before 00036 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ravi '''00000000-0000-7000-8000-000000000e05'''
\set uMgr '''00000000-0000-7000-8000-000000000e11'''
\set uChk '''00000000-0000-7000-8000-000000000e12'''
\set st '''00000000-0000-7000-8000-000000000e20'''
\set salOld '''00000000-0000-7000-8000-000000000e21'''
\set salNew '''00000000-0000-7000-8000-000000000e22'''
\set salRavi '''00000000-0000-7000-8000-000000000e23'''
\set sep '''00000000-0000-7000-8000-000000000e31'''
\set oct '''00000000-0000-7000-8000-000000000e32'''
\set nov '''00000000-0000-7000-8000-000000000e33'''
\set oc '''00000000-0000-7000-8000-000000000e34'''

INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  (:ravi, :A, 'ATS-000902', 'Ravi', 'R', 'ravi-arrears@tenant-a.example', '2026-01-05', 'active');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'arr-mgr@tenant-a.example', 'Payroll', 'active'),
  (:uChk, :A, 'arr-chk@tenant-a.example', 'Checker', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000e13', :A, 'arr_mgr_test', 'Arrears manager test', false, false),
  ('00000000-0000-7000-8000-000000000e14', :A, 'arr_chk_test', 'Arrears checker test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000e13', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000e14', 'payroll.runs.approve', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000e15', :A, :uMgr, '00000000-0000-7000-8000-000000000e13', true, :uMgr),
  ('00000000-0000-7000-8000-000000000e16', :A, :uChk, '00000000-0000-7000-8000-000000000e14', true, :uChk);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uChk, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

INSERT INTO salary_structures (id, tenant_id, name) VALUES (:st, :A, 'Standard');
INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, created_at) VALUES
  (:salOld, :A, :asha, '2026-04-01', 1200000, :st, 'Annual revision', '2026-03-20 10:00+05:30'),
  (:salNew, :A, :asha, '2026-09-01', 1320000, :st, 'Back-dated increment', '2026-11-28 11:00+05:30'),
  (:salRavi, :A, :ravi, '2026-04-01', 900000, :st, 'Annual revision', '2026-03-20 10:00+05:30');

-- September and October were approved before the increment was recorded; October's run
-- already paid ₹400 of September's arrears (a fixture written with triggers off).
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  (:sep, :A, '2026-09-01', '2026-09-30', 'approved', now(), :uMgr, now(), :uChk, 'PR-2026-09-01'),
  (:oct, :A, '2026-10-01', '2026-10-31', 'approved', now(), :uMgr, now(), :uChk, 'PR-2026-10-01');
INSERT INTO payroll_run_arrears (tenant_id, run_id, employee_id, for_period, salary_id, paid_salary_id, effective_from, recorded_at,
  amount, taxable, wages, excluded) VALUES
  (:A, :oct, :asha, '2026-09-01', :salNew, :salOld, '2026-09-01', now(), 400, 400, 200, 200);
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

-- Writing arrears.
\set row '$q$INSERT INTO payroll_run_arrears (tenant_id, run_id, employee_id, for_period, salary_id, paid_salary_id, amount, taxable, wages, excluded, prior) VALUES (%L, %L, %L, %L, %L, %L, %s, %s, %s, %s, %s) RETURNING effective_from::text || '' '' || to_char(recorded_at AT TIME ZONE ''Asia/Kolkata'', ''YYYY-MM-DD'')$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-09-01', :salNew, :salOld, 1000, 1000, 500, 500, 0)),
  '2026-09-01 2026-11-28', 'a manager records September''s arrears; the revision''s dates are filled in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-11-01', :salNew, :salOld, 1000, 1000, 0, 0, 0)),
  'error 23514', 'not for the run''s own month');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :oc, :asha, '2026-09-01', :salNew, :salOld, 1000, 1000, 0, 0, 0)),
  'error 23514', 'not in an off-cycle run');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-08-01', :salNew, :salOld, 1000, 1000, 0, 0, 0)),
  'error 23514', 'not from a revision that takes effect after the month');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :ravi, '2026-09-01', :salNew, NULL, 1000, 1000, 0, 0, 0)),
  'error 23514', 'not from someone else''s revision');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :ravi, '2026-09-01', :salRavi, :salOld, 1000, 1000, 0, 0, 0)),
  'error 23514', 'nor against someone else''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :ravi, '2026-10-01', :salRavi, :salRavi, 1000, 1000, 0, 0, 0)),
  'error 23514', 'paid and due are different revisions');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :ravi, '2026-10-01', :salRavi, NULL, 0, 0, 0, 0, 0)),
  'error 23514', 'arrears are above zero');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :ravi, '2026-10-01', :salRavi, NULL, 100, 101, 0, 0, 0)),
  'error 23514', 'the taxable part is within them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :ravi, '2026-10-01', :salRavi, NULL, 100, 100, 60, 41, 0)),
  'error 23514', 'and so are the wage parts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_run_arrears (tenant_id, run_id, employee_id, for_period, salary_id,
  effective_from, recorded_at, amount, taxable, wages, excluded) VALUES (%L, %L, %L, '2026-10-01', %L, '2026-01-01', now(), 100, 100, 0, 0)
  RETURNING 'ok'$q$, :A, :nov, :ravi, :salRavi)), 'error 42501', 'the application never writes the revision''s dates');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :sep, :ravi, '2026-08-01', :salRavi, NULL, 100, 100, 0, 0, 0)),
  'error 55000', 'an approved run is locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_run_arrears SET amount = 1 WHERE run_id = %L RETURNING 'ok'$q$, :nov)),
  'error 42501', 'arrears are never edited, only computed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format(:row, :A, :nov, :ravi, '2026-10-01', :salRavi, NULL, 100, 100, 0, 0, 0)),
  'error 42501', 'an approver writes none');

-- Reading.
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, 'SELECT count(*)::text FROM payroll_run_arrears'), '2', 'an approver reads the arrears');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), 'SELECT count(*)::text FROM payroll_run_arrears'), '0', 'an employee reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), 'SELECT count(*)::text FROM payroll_run_arrears'), '0', 'another company reads none');

-- Lines keep their arrears within gross.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days,
  gross, taxable, deductions, net, variable_earnings, arrears_earnings) VALUES (%L, %L, %L, %L, 30, 30, 1000, 1000, 0, 1000, 500, 501) RETURNING 'ok'$q$,
  :A, :nov, :asha, :salNew)), 'error 23514', 'arrears and one-time pay are within gross');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days,
  gross, taxable, deductions, net, arrears_earnings) VALUES (%L, %L, %L, %L, 30, 30, 111000, 111000, 0, 111000, 1000) RETURNING arrears_earnings::text$q$,
  :A, :nov, :asha, :salNew)), '1000.00', 'a line keeps its arrears');

-- Approving: September's arrears assumed nothing paid before, but October paid ₹400.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, :nov)),
  'computed', 'November is computed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :nov)),
  'error 23514', 'arrears that another run has paid since are not approved');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$WITH d AS (DELETE FROM payroll_run_arrears WHERE run_id = %L RETURNING 1)
  SELECT count(*)::text FROM d$q$, :nov)), '1', 'computing again replaces them');
SELECT pg_temp.assert_eq((SELECT status FROM payroll_runs WHERE id = :nov), 'draft', 'which sends the run back to draft');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:row, :A, :nov, :asha, '2026-09-01', :salNew, :salOld, 600, 600, 300, 300, 400)),
  '2026-09-01 2026-11-28', 'the rest of September''s arrears, knowing ₹400 was paid');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, :nov)),
  'computed', 'computed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :nov)),
  'approved', 'and approved');
