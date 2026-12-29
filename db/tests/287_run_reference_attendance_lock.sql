-- Migration 00277 (UX-D-023; owner decision D-80 (11)): payroll run references and the attendance
-- lock. Red first: before 00277 runs have no reference and nothing locks attendance. HR's unlock and
-- lock again, who may do them and their audit are tested through the API (Go TestAttendanceLock).
-- Synthetic.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set u '''00000000-0000-7000-8000-0000000000a1'''
\set v '''00000000-0000-7000-8000-0000002870f1'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:v, :A, 'checker-287@tenant-a.example', 'Checker', 'active');

-- 1. The reference: the period and the run's number within it, in the order opened; never the app's to change.
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by) VALUES
  ('00000000-0000-7000-8000-0000002870a1', :A, '2026-09-01', '2026-09-30', 'computed', now(), :u);
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, kind, label) VALUES
  ('00000000-0000-7000-8000-0000002870a2', :A, '2026-09-01', '2026-09-20', 'draft', 'off_cycle', 'Bonus');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status) VALUES
  ('00000000-0000-7000-8000-0000002870a3', :A, '2026-10-01', '2026-10-31', 'draft');
SELECT pg_temp.assert_eq((SELECT string_agg(reference, ',' ORDER BY reference) FROM payroll_runs WHERE id::text LIKE '%2870a%'),
  'PR-2026-09-01,PR-2026-09-02,PR-2026-10-01', 'numbered within the month, in the order opened');
DELETE FROM payroll_runs WHERE id = '00000000-0000-7000-8000-0000002870a1';
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.payroll_runs', 'reference', 'UPDATE'), false, 'never changed by the app');
SELECT pg_temp.assert_fails($$UPDATE payroll_runs SET reference = 'PR-2026-09-02' WHERE id = '00000000-0000-7000-8000-0000002870a3'$$, '23505', 'unique in the company');

-- 2. Approving a regular run locks its month's attendance: no correction is asked for in it.
SELECT pg_temp.assert_eq(app.attendance_locked(:A, '2026-09-15'), false, 'not locked before approval');
-- (An approved run as it is stored; the approval itself needs computed pay, tested through the API.)
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  ('00000000-0000-7000-8000-0000002870a4', :A, '2026-09-01', '2026-09-30', 'approved', now() - interval '1 day', :u, now(), :v);
SELECT pg_temp.assert_eq(concat_ws(' ', app.attendance_locked(:A, '2026-09-15'), app.attendance_locked(:A, '2026-09-30'), app.attendance_locked(:A, '2026-10-01')),
  't t f', 'the month approved is locked, the next is not');
SELECT pg_temp.assert_fails($$INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '2026-09-10', '09:30', '18:30', 'Forgot to check in')$$,
  'ACB17', 'no correction in a locked month');

-- 3. Unlocked by HR: corrections again; locked again: none.
INSERT INTO attendance_unlocks (tenant_id, period, reason, unlocked_by) VALUES (:A, '2026-09-01', 'Late device data', :u);
SELECT pg_temp.assert_eq(app.attendance_locked(:A, '2026-09-15'), false, 'unlocked');
INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason)
  VALUES (:A, :asha, '2026-09-10', '09:30', '18:30', 'Forgot to check in');
SELECT pg_temp.assert_fails($$INSERT INTO attendance_unlocks (tenant_id, period, reason, unlocked_by)
  VALUES ('00000000-0000-7000-8000-00000000000a', '2026-09-01', 'Again', '00000000-0000-7000-8000-0000000000a1')$$, '23505', 'one open unlock a month');
UPDATE attendance_unlocks SET relocked_at = now(), relocked_by = :u WHERE tenant_id = :A AND period = '2026-09-01';
SELECT pg_temp.assert_eq(app.attendance_locked(:A, '2026-09-15'), true, 'locked again');
SELECT pg_temp.assert_fails($$UPDATE attendance_corrections SET status = 'approved' WHERE work_date = '2026-09-10'$$, 'ACB17', 'nor approved while locked');
UPDATE attendance_corrections SET status = 'cancelled' WHERE work_date = '2026-09-10';
SELECT pg_temp.assert_eq((SELECT status FROM attendance_corrections WHERE work_date = '2026-09-10'), 'cancelled', 'withdrawing is not a change of attendance');

-- 4. Kept and written by the database.
SELECT pg_temp.assert_eq(concat_ws(' ', has_table_privilege('acube_app', 'public.attendance_unlocks', 'INSERT'), has_table_privilege('acube_app', 'public.attendance_unlocks', 'UPDATE'),
  has_table_privilege('acube_app', 'public.attendance_unlocks', 'SELECT')), 'f f t', 'written by the unlock functions only');
SELECT pg_temp.assert_eq((SELECT string_agg(polname, ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'public.attendance_unlocks'::regclass),
  'attendance_unlocks_select,tenant_isolation', 'read by attendance and payroll viewers of the whole company');
SELECT pg_temp.assert_eq((SELECT string_agg(proname || ':' || prosecdef::text, ',' ORDER BY proname) FROM pg_proc WHERE proname IN ('unlock_attendance', 'relock_attendance')),
  'relock_attendance:true,unlock_attendance:true', 'definer functions');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.database_audit_actions WHERE action IN ('attendance.unlocked', 'attendance.relocked')), 2::bigint, 'both audited by the database');
