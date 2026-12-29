-- Migration 00037 (IMP-094): the salary revisions a monthly line paid, each for its part of
-- the month. The database fills the run, keeps the parts within the run's month, from the
-- employee's own revisions in force by the end of each part, out of off-cycle runs, and
-- locked with the run. Red first: before 00037 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ravi '''00000000-0000-7000-8000-000000000e05'''
\set uMgr '''00000000-0000-7000-8000-000000000e11'''
\set uChk '''00000000-0000-7000-8000-000000000e12'''
\set st '''00000000-0000-7000-8000-000000000e20'''
\set salOld '''00000000-0000-7000-8000-000000000e21'''
\set salMid '''00000000-0000-7000-8000-000000000e22'''
\set salRavi '''00000000-0000-7000-8000-000000000e23'''
\set aug '''00000000-0000-7000-8000-000000000e30'''
\set sep '''00000000-0000-7000-8000-000000000e31'''
\set oc '''00000000-0000-7000-8000-000000000e34'''
\set augLine '''00000000-0000-7000-8000-000000000e40'''
\set sepLine '''00000000-0000-7000-8000-000000000e41'''
\set ocLine '''00000000-0000-7000-8000-000000000e42'''

INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  (:ravi, :A, 'ATS-000903', 'Ravi', 'R', 'ravi-parts@tenant-a.example', '2026-01-05', 'active');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'parts-mgr@tenant-a.example', 'Payroll', 'active'),
  (:uChk, :A, 'parts-chk@tenant-a.example', 'Checker', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000e13', :A, 'parts_mgr_test', 'Parts manager test', false, false),
  ('00000000-0000-7000-8000-000000000e14', :A, 'parts_chk_test', 'Parts checker test', false, false);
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
INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES
  (:salOld, :A, :asha, '2026-04-01', 1200000, :st, 'Annual revision'),
  (:salMid, :A, :asha, '2026-09-16', 1320000, :st, 'Mid-month increment'),
  (:salRavi, :A, :ravi, '2026-04-01', 900000, :st, 'Annual revision');

-- August is approved with a line; an off-cycle run has a line (fixtures written with triggers off).
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, reference) VALUES
  (:aug, :A, '2026-08-01', '2026-08-31', 'approved', now(), :uMgr, now(), :uChk, 'PR-2026-08-01');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label, reference) VALUES
  (:oc, :A, '2026-09-01', '2026-09-20', 'off_cycle', 'Bonus', 'PR-2026-09-01');
INSERT INTO payroll_run_lines (id, tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net) VALUES
  (:augLine, :A, :aug, :asha, :salOld, 31, 31, 100000, 100000, 0, 100000),
  (:ocLine, :A, :oc, :asha, NULL, 30, 0, 1000, 1000, 0, 1000);
SET session_replication_role = origin;

CREATE FUNCTION pg_temp.as_app(token text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  -- The wholeness check fires at commit; here at the end of each statement, so it is seen.
  SET CONSTRAINTS payroll_run_line_salaries_whole IMMEDIATE;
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
  VALUES (%L, %L, '2026-09-01', '2026-09-30') RETURNING 'ok'$q$, :sep, :A)), 'ok', 'September opens');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_run_lines (id, tenant_id, run_id, employee_id, salary_id, period_days, paid_days,
  gross, taxable, deductions, net) VALUES (%L, %L, %L, %L, %L, 30, 30, 105000, 105000, 0, 105000) RETURNING 'ok'$q$,
  :sepLine, :A, :sep, :asha, :salMid)), 'ok', 'Asha''s September line');

-- A line's parts are whole: in order, back to back, adding up to its paid days, ending on its salary.
\set parts '$q$INSERT INTO payroll_run_line_salaries (tenant_id, line_id, position, salary_id, from_date, to_date, paid_days) VALUES (%L, %L, 1, %L, %L, %L, %s), (%L, %L, 2, %L, %L, %L, %s) RETURNING run_id::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:parts, :A, :sepLine, :salOld, '2026-09-01', '2026-09-14', 15, :A, :sepLine, :salMid, '2026-09-16', '2026-09-30', 15)),
  'error 23514', 'not with a day between the parts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:parts, :A, :sepLine, :salOld, '2026-09-01', '2026-09-16', 15, :A, :sepLine, :salMid, '2026-09-16', '2026-09-30', 15)),
  'error 23514', 'nor overlapping');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:parts, :A, :sepLine, :salOld, '2026-09-01', '2026-09-15', 15, :A, :sepLine, :salMid, '2026-09-16', '2026-09-30', 14)),
  'error 23514', 'nor adding up to other than the line''s paid days');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_run_line_salaries (tenant_id, line_id, position, salary_id, from_date, to_date, paid_days)
  VALUES (%L, %L, 1, %L, '2026-09-01', '2026-09-30', 30) RETURNING 'ok'$q$, :A, :sepLine, :salOld)), 'error 23514', 'nor ending on another salary than the line''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_run_line_salaries (tenant_id, line_id, position, salary_id, from_date, to_date, paid_days)
  VALUES (%L, %L, 2, %L, '2026-09-01', '2026-09-30', 30) RETURNING 'ok'$q$, :A, :sepLine, :salMid)), 'error 23514', 'nor starting at position 2');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:parts, :A, :sepLine, :salOld, '2026-09-01', '2026-09-15', 15, :A, :sepLine, :salMid, '2026-09-16', '2026-09-30', 15)),
  '00000000-0000-7000-8000-000000000e31', 'the old salary pays the first half, the increment the second; the run is filled in');

\set part '$q$INSERT INTO payroll_run_line_salaries (tenant_id, line_id, position, salary_id, from_date, to_date, paid_days) VALUES (%L, %L, %s, %L, %L, %L, %s) RETURNING run_id::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:part, :A, :sepLine, 3, :salMid, '2026-09-16', '2026-09-30', 1)),
  'error 23505', 'a revision pays one part of a line');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:part, :A, :sepLine, 3, :salRavi, '2026-09-01', '2026-09-30', 1)),
  'error 23514', 'not from someone else''s revision');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:part, :A, :sepLine, 3, :salMid, '2026-09-01', '2026-09-10', 10)),
  'error 23514', 'not from a revision that takes effect after its part');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:part, :A, :sepLine, 3, :salOld, '2026-08-31', '2026-09-10', 10)),
  'error 23514', 'not before the run''s month');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:part, :A, :sepLine, 3, :salOld, '2026-09-20', '2026-10-01', 10)),
  'error 23514', 'nor after it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:part, :A, :sepLine, 3, :salOld, '2026-09-20', '2026-09-19', 0)),
  'error 23514', 'a part ends after it starts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:part, :A, :sepLine, 3, :salOld, '2026-09-20', '2026-09-21', -1)),
  'error 23514', 'paid days are not negative');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:part, :A, :ocLine, 1, :salOld, '2026-09-01', '2026-09-30', 30)),
  'error 23514', 'an off-cycle line has no salary parts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:part, :A, :augLine, 2, :salOld, '2026-08-01', '2026-08-31', 31)),
  'error 55000', 'an approved run is locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_run_line_salaries (tenant_id, run_id, line_id, position, salary_id,
  from_date, to_date, paid_days) VALUES (%L, %L, %L, 4, %L, '2026-09-01', '2026-09-02', 1) RETURNING 'ok'$q$, :A, :aug, :sepLine, :salOld)),
  'error 42501', 'the application never names the run');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE payroll_run_line_salaries SET paid_days = 1 WHERE line_id = %L RETURNING 'ok'$q$, :sepLine)),
  'error 42501', 'parts are never edited, only computed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, format(:part, :A, :sepLine, 3, :salOld, '2026-09-01', '2026-09-02', 1)),
  'error 42501', 'an approver writes none');

-- Reading.
SELECT pg_temp.assert_eq(pg_temp.as_app(:chk, 'SELECT count(*)::text FROM payroll_run_line_salaries'), '2', 'an approver reads the parts');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), 'SELECT count(*)::text FROM payroll_run_line_salaries'), '0', 'an employee reads none before payment');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), 'SELECT count(*)::text FROM payroll_run_line_salaries'), '0', 'another company reads none');

-- A part goes only with its line.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$DELETE FROM payroll_run_line_salaries WHERE line_id = %L AND position = 2 RETURNING 'ok'$q$, :sepLine)),
  'error 23514', 'deleting one part leaves the line partial: refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$WITH d AS (DELETE FROM payroll_run_line_salaries WHERE line_id = %L RETURNING 1) SELECT count(*)::text FROM d$q$, :sepLine)),
  'error 23514', 'and so does deleting them all');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM payroll_run_line_salaries WHERE line_id = :sepLine), '2', 'both parts remain');

-- Computing again deletes the line and its parts with it.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$WITH d AS (DELETE FROM payroll_run_lines WHERE run_id = %L RETURNING 1)
  SELECT count(*)::text FROM d$q$, :sep)), '1', 'the line is deleted');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM payroll_run_line_salaries WHERE line_id = :sepLine), '0', 'and its parts with it');
