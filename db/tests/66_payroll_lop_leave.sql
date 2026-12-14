-- Migration 00038 (IMP-095): a line keeps the unpaid-leave days it charged, within its loss of
-- pay, and payroll counts approved unpaid leave by date as the leave module does. Red first:
-- before 00038 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uMgr '''00000000-0000-7000-8000-000000000e11'''
\set st '''00000000-0000-7000-8000-000000000e20'''
\set sal '''00000000-0000-7000-8000-000000000e21'''
\set nov '''00000000-0000-7000-8000-000000000e33'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:uMgr, :A, 'lop-mgr@tenant-a.example', 'Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000e13', :A, 'lop_mgr_test', 'LOP manager test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000e13', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000e15', :A, :uMgr, '00000000-0000-7000-8000-000000000e13', true, :uMgr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO salary_structures (id, tenant_id, name) VALUES (:st, :A, 'Standard');
INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES
  (:sal, :A, :asha, '2026-04-01', 1200000, :st, 'Annual revision');

CREATE FUNCTION pg_temp.as_app(token text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  SET CONSTRAINTS ALL IMMEDIATE;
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

SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_runs (id, tenant_id, period, pay_date)
  VALUES (%L, %L, '2026-11-01', '2026-11-30') RETURNING 'ok'$q$, :nov, :A)), 'ok', 'November opens');
\set line '$q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, lop_days, lop_leave_days, gross, taxable, deductions, net, flags) VALUES (%L, %L, %L, %L, 30, %s, %s, %s, 90000, 90000, 0, 90000, ''{lop}'') RETURNING lop_leave_days::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:line, :A, :nov, :asha, :sal, 27, 3, 3.5)),
  'error 23514', 'unpaid leave is within the loss of pay');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:line, :A, :nov, :asha, :sal, 27, 3, -0.5)),
  'error 23514', 'and not negative');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:line, :A, :nov, :asha, :sal, 27, 3, 2.5)),
  '2.5', 'a line keeps its unpaid-leave days');

-- Counting unpaid leave (app.payroll_unpaid_leave).
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000e17', :A, 'lop-view@tenant-a.example', 'Viewer', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000e18', :A, 'lop_view_test', 'LOP viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000e18', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000e19', :A, '00000000-0000-7000-8000-000000000e17', '00000000-0000-7000-8000-000000000e18', true, :uMgr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, '00000000-0000-7000-8000-000000000e17', sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES
  ('00000000-0000-7000-8000-00000000c101', :A, 'LWP', 'Leave without pay', false, NULL),
  ('00000000-0000-7000-8000-00000000c102', :A, 'EL', 'Earned leave', true, 15);
SET session_replication_role = replica;
INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days, status) VALUES
  -- Thursday 12 to Monday 16 November, ending at noon; Friday 13 is a holiday: 12 and half of 16.
  (:A, :asha, '00000000-0000-7000-8000-00000000c101', '2026-11-12', '2026-11-16', 'full', 'first_half', 1.5, 'approved'),
  -- From the afternoon of 30 November into December: only the half day in November counts.
  (:A, :asha, '00000000-0000-7000-8000-00000000c101', '2026-11-30', '2026-12-01', 'second_half', 'full', 1.5, 'approved'),
  (:A, :asha, '00000000-0000-7000-8000-00000000c101', '2026-11-18', '2026-11-18', 'full', 'full', 1, 'pending'),
  (:A, :asha, '00000000-0000-7000-8000-00000000c101', '2026-11-19', '2026-11-19', 'full', 'full', 1, 'cancelled'),
  (:A, :asha, '00000000-0000-7000-8000-00000000c102', '2026-11-23', '2026-11-23', 'full', 'full', 1, 'approved');
WITH c AS (INSERT INTO holiday_calendars (tenant_id, year, status, published_at) VALUES (:A, 2026, 'published', now()) RETURNING id)
INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) SELECT :A, id, '2026-11-13', 'Founders Day' FROM c;
SET session_replication_role = origin;

\set count '$q$SELECT coalesce(string_agg(day::text || '':'' || tenths, '','' ORDER BY day), ''-'') FROM app.payroll_unpaid_leave(ARRAY[%L]::uuid[], %L, %L)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:count, :asha, '2026-11-01', '2026-11-30')),
  '2026-11-12:10,2026-11-16:5,2026-11-30:5', 'approved unpaid leave on working days, half days counted half');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('8', 64), format(:count, :asha, '2026-11-01', '2026-11-30')),
  '2026-11-12:10,2026-11-16:5,2026-11-30:5', 'a payroll viewer sees the same');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:count, :asha, '2026-11-14', '2026-11-30')),
  '2026-11-16:5,2026-11-30:5', 'only within the dates asked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:count, :asha, '2026-10-01', '2026-12-31')),
  '-', 'never more than two months at a time');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), format(:count, :asha, '2026-11-01', '2026-11-30')),
  '-', 'an employee without payroll permissions counts nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), format(:count, :asha, '2026-11-01', '2026-11-30')),
  '-', 'another company counts nothing');
UPDATE leave_settings SET weekly_off_days = '{1,6,7}' WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:count, :asha, '2026-11-01', '2026-11-30')),
  '2026-11-12:10', 'with Monday a weekly off day, the 16th and the 30th are not counted');
UPDATE leave_settings SET weekly_off_days = '{6,7}' WHERE tenant_id = :A;
UPDATE employees SET exit_date = '2026-11-15', status = 'exited' WHERE id = :asha;
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:count, :asha, '2026-11-01', '2026-11-30')),
  '2026-11-12:10', 'nothing after the last day employed');
UPDATE employees SET exit_date = NULL, status = 'active' WHERE id = :asha;

-- A salary part keeps its unpaid-leave days, never more than its days.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO payroll_run_line_salaries (tenant_id, line_id, position, salary_id, from_date, to_date, paid_days, lop_leave_days)
  SELECT %L, id, 1, %L, '2026-11-01', '2026-11-30', 27, 31 FROM payroll_run_lines WHERE run_id = %L RETURNING 'ok'$q$, :A, :sal, :nov)),
  'error 23514', 'a part''s unpaid leave is within its days');

-- A decision into or out of approved holds the company's payroll-leave lock until it commits.
BEGIN;
UPDATE leave_requests SET status = 'approved' WHERE employee_id = :asha AND start_date = '2026-11-18';
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted), '1', 'approving leave takes the lock');
ROLLBACK;
BEGIN;
UPDATE leave_requests SET reason = 'Family' WHERE employee_id = :asha AND start_date = '2026-11-18';
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted), '0', 'other changes do not');
ROLLBACK;
