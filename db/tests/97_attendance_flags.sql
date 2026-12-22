-- Migration 00073 (IMP-156; owner decisions 2026-12-16 items 2 and 3, BR-ATT-001): half-day and
-- "Absent?" flags for HR. attendance_settings gains the half-day threshold (270 minutes) and the
-- "Absent?" switch (on), versioned and lockable as part of the attendance area. attendance_flags
-- holds each flagged day: open until HR confirms it as loss of pay or dismisses it, with a reason;
-- never automatic. Only a confirmed flag reaches payroll, through app.payroll_unpaid_leave, as
-- unpaid leave does (IMP-095). A flag in an approved payroll month is frozen (ACB12). Red first:
-- before 00073 none of these exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uAsha '''00000000-0000-7000-8000-0000000000a1'''
\set uHr '''00000000-0000-7000-8000-0000000097a1'''
\set uAdm '''00000000-0000-7000-8000-0000000097a2'''
\set uPay '''00000000-0000-7000-8000-0000000097a3'''
\set uView '''00000000-0000-7000-8000-0000000097a4'''
\set uBHr '''00000000-0000-7000-8000-0000000097b1'''
\set eHr '''00000000-0000-7000-8000-0000000097e9'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'af-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uAdm, :A, 'af-admin@tenant-a.example', 'Arun Admin', 'active'),
  (:uPay, :A, 'af-pay@tenant-a.example', 'Padma Payroll', 'active'),
  (:uView, :A, 'af-view@tenant-a.example', 'Vinod Viewer', 'active'),
  (:uBHr, :B, 'af-hr@tenant-b.example', 'Bhavna HR', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000097d1', :A, 'af_hr_test', 'Attendance flags HR test', false, false),
  ('00000000-0000-7000-8000-0000000097d2', :A, 'af_admin_test', 'Attendance flags admin test', false, false),
  ('00000000-0000-7000-8000-0000000097d3', :A, 'af_pay_test', 'Attendance flags payroll test', false, false),
  ('00000000-0000-7000-8000-0000000097d4', :A, 'af_view_test', 'Attendance flags viewer test', false, false),
  ('00000000-0000-7000-8000-0000000097d5', :B, 'af_hr_test', 'Attendance flags HR test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000097d1', 'attendance.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000097d1', 'attendance.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000097d2', 'organization.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000097d3', 'payroll.runs.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000097d4', 'attendance.view', 'use'),
  (:B, '00000000-0000-7000-8000-0000000097d5', 'attendance.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000097f1', :A, :uHr, '00000000-0000-7000-8000-0000000097d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000097f2', :A, :uAdm, '00000000-0000-7000-8000-0000000097d2', true, :uAdm),
  ('00000000-0000-7000-8000-0000000097f3', :A, :uPay, '00000000-0000-7000-8000-0000000097d3', true, :uPay),
  ('00000000-0000-7000-8000-0000000097f4', :A, :uView, '00000000-0000-7000-8000-0000000097d4', true, :uView),
  ('00000000-0000-7000-8000-0000000097f5', :B, :uBHr, '00000000-0000-7000-8000-0000000097d5', true, :uBHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:B, :uBHr, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
-- HR is an employee too: their own flags are never theirs to decide.
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:eHr, :A, :uHr, 'ATS-000097', 'Hema', 'HR', '2026-01-05', 'active');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set adm '''2222222222222222222222222222222222222222222222222222222222222222'''
\set pay '''3333333333333333333333333333333333333333333333333333333333333333'''
\set view '''4444444444444444444444444444444444444444444444444444444444444444'''
\set bhr '''5555555555555555555555555555555555555555555555555555555555555555'''
\set emp '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''

-- 1. The owner's defaults (items 3): a half day under 4 h 30 m, "Absent?" flagged; both in the
--    attendance area, so they are versioned and lockable with the grace.
SELECT pg_temp.assert_eq((SELECT half_day_minutes || ' ' || absent_flag_enabled::text FROM attendance_settings WHERE tenant_id = :A), '270 true', 'the defaults');
SELECT pg_temp.assert_eq((SELECT half_day_minutes || ' ' || absent_flag_enabled::text FROM attendance_settings WHERE tenant_id = :B), '270 true', 'Tenant B has its own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, $q$WITH u AS (UPDATE attendance_settings SET half_day_minutes = 240 RETURNING 1) SELECT count(*)::text FROM u$q$),
  '0', 'an employee cannot change the threshold');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE attendance_settings SET half_day_minutes = 300, absent_flag_enabled = false RETURNING half_day_minutes || ' ' || absent_flag_enabled$q$),
  '300 false', 'HR (attendance.manage) changes both');
SELECT pg_temp.assert_eq((SELECT changed_by::text || ' ' || (value->>'half_day_minutes') || ' ' || (value->>'absent_flag_enabled')
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'attendance' ORDER BY version DESC LIMIT 1), :uHr || ' 300 false', 'the change is a version with who');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE attendance_settings SET half_day_minutes = 721 RETURNING 'ok'$q$), 'error 23514', 'more than 12 hours is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE attendance_settings SET half_day_minutes = -1 RETURNING 'ok'$q$), 'error 23514', 'below zero is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('attendance', 'Agreed with the managers')$q$), 'locked', 'the org admin locks attendance');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE attendance_settings SET half_day_minutes = 270 RETURNING 'ok'$q$), 'error ACB11', 'locked: HR cannot change the threshold');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('attendance', 'Review finished')$q$), 'unlocked', 'unlocked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE attendance_settings SET half_day_minutes = 270, absent_flag_enabled = true RETURNING half_day_minutes::text$q$), '270', 'HR changes it back');

-- 2. Flags: written by attendance managers covering the employee, open first; read by the
--    employee, attendance readers and the manager; never by another company.
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'attendance_flags', 'SELECT'), true, 'acube_app reads flags');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format($q$INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind) VALUES (app.current_tenant_id(), %L, '2026-11-02', 'absent') RETURNING 'ok'$q$, :asha)),
  'error 42501', 'an employee cannot flag a day');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind) VALUES (app.current_tenant_id(), %L, '2026-11-02', 'absent') RETURNING 'ok'$q$, :asha)),
  'error 42501', 'a reader without attendance.manage cannot flag a day');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind) VALUES
  (app.current_tenant_id(), %1$L, '2026-11-02', 'absent'), (app.current_tenant_id(), %1$L, '2026-11-03', 'half_day'),
  (app.current_tenant_id(), %1$L, '2026-11-04', 'absent'), (app.current_tenant_id(), %1$L, '2026-10-05', 'absent'),
  (app.current_tenant_id(), %2$L, '2026-11-02', 'absent') RETURNING 'ok'$q$, :asha, :eHr)),
  'ok', 'HR flags Asha''s and their own days, open');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind, status, decided_by, decided_at, reason)
  VALUES (app.current_tenant_id(), %L, '2026-11-05', 'absent', 'confirmed_lop', app.current_user_id(), now(), 'Straight to pay') RETURNING 'ok'$q$, :asha)),
  'error 42501', 'a flag is never created decided');
SELECT pg_temp.assert_fails(format($q$INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind) VALUES (%L, %L, '2026-11-02', 'half_day')$q$, :A, :asha),
  '23505', 'one flag a day');
SELECT pg_temp.assert_fails(format($q$INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind) VALUES (%L, %L, '2026-11-09', 'late')$q$, :A, :asha),
  '23514', 'only half_day and absent');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, 'SELECT count(*)::text FROM attendance_flags'), '4', 'Asha sees her own four');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, 'SELECT count(*)::text FROM attendance_flags'), '5', 'an attendance reader sees all five');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bhr, 'SELECT count(*)::text FROM attendance_flags'), '0', 'Tenant B sees none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, 'SELECT count(*)::text FROM attendance_flags'), '0', 'payroll reads them only through the loss-of-pay reader');

-- 3. HR decides: a confirmation or a dismissal, with who, when and a reason; never their own.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'confirmed_lop' WHERE employee_id = %L AND work_date = '2026-11-02' RETURNING 'ok'$q$, :asha)),
  'error 23514', 'a decision needs who, when and a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'confirmed_lop', decided_by = app.current_user_id(), decided_at = now(), reason = 'No'
  WHERE employee_id = %L AND work_date = '2026-11-02' RETURNING 'ok'$q$, :asha)), 'error 23514', 'a reason of at least 3 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'confirmed_lop', decided_by = %L, decided_at = now(), reason = 'Not informed'
  WHERE employee_id = %L AND work_date = '2026-11-02' RETURNING 'ok'$q$, :uAdm, :asha)), 'error 42501', 'the decider is the caller');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'confirmed_lop', decided_by = app.current_user_id(), decided_at = now(), reason = 'No call, no leave applied'
  WHERE employee_id = %L AND work_date = '2026-11-02' RETURNING status$q$, :asha)), 'confirmed_lop', 'HR confirms the absence as loss of pay');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'confirmed_lop', decided_by = app.current_user_id(), decided_at = now(), reason = 'Half day only'
  WHERE employee_id = %L AND work_date = '2026-11-03' RETURNING status$q$, :asha)), 'confirmed_lop', 'and the half day');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'dismissed', decided_by = app.current_user_id(), decided_at = now(), reason = 'Client visit, agreed'
  WHERE employee_id = %L AND work_date = '2026-11-04' RETURNING status$q$, :asha)), 'dismissed', 'HR dismisses another');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH u AS (UPDATE attendance_flags SET status = 'dismissed', decided_by = app.current_user_id(), decided_at = now(), reason = 'My own day'
  WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :eHr)), '0', 'HR never decides their own flag');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$WITH u AS (UPDATE attendance_flags SET status = 'dismissed', decided_by = app.current_user_id(), decided_at = now(), reason = 'Reader decides'
  WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :asha)), '0', 'a reader cannot decide');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH d AS (DELETE FROM attendance_flags WHERE employee_id = %L AND work_date IN ('2026-11-02', '2026-11-04') RETURNING 1) SELECT count(*)::text FROM d$q$, :asha)),
  '0', 'a decided flag is never deleted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'open' WHERE employee_id = %L AND work_date = '2026-11-02' RETURNING status$q$, :asha)),
  'error 23514', 'a decided flag never returns to open');

-- 4. Only a confirmed flag is loss of pay, read by payroll as unpaid leave is (IMP-095): an absence
--    a whole day, a half day half; dismissed and open flags are not.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT string_agg(day || ' ' || tenths || ' ' || leave_type, ', ' ORDER BY day) FROM app.payroll_unpaid_leave(ARRAY[%L, %L]::uuid[], '2026-11-01', '2026-11-30')$q$, :asha, :eHr)),
  '2026-11-02 10 Absent (confirmed by HR), 2026-11-03 5 Half day (confirmed by HR)','confirmed flags are loss of pay; open and dismissed are not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT count(*)::text FROM app.payroll_unpaid_leave(ARRAY[%L]::uuid[], '2026-11-01', '2026-11-30')$q$, :asha)),
  '0', 'not to someone without a payroll permission');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'dismissed', decided_by = app.current_user_id(), decided_at = now(), reason = 'Leave applied late, approved'
  WHERE employee_id = %L AND work_date = '2026-11-02' RETURNING status$q$, :asha)), 'dismissed', 'HR changes a decision while the month is open');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT string_agg(day::text, ',') FROM app.payroll_unpaid_leave(ARRAY[%L]::uuid[], '2026-11-01', '2026-11-30')$q$, :asha)),
  '2026-11-03', 'the dismissed day is no longer loss of pay');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH d AS (DELETE FROM attendance_flags WHERE employee_id = %L AND work_date = '2026-10-05' RETURNING 1) SELECT count(*)::text FROM d$q$, :asha)),
  '1', 'an open flag that no longer applies is removed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind) VALUES (app.current_tenant_id(), %L, '2026-10-05', 'absent') RETURNING 'ok'$q$, :asha)),
  'ok', 'and flagged again');
-- Codex IMP-156 (Medium): a confirmed flag on a day that approved leave (any type, a half day too)
-- or approved work from home covers is not loss of pay, so no day is counted twice and the run's
-- inputs list what it charges.
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-0000000097c1', :A, 'C97', 'Casual leave 97', true, 12);
INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, days) VALUES
  ('00000000-0000-7000-8000-0000000097c2', :A, :asha, '00000000-0000-7000-8000-0000000097c1', '2026-11-03', '2026-11-03', 'second_half', 0.5);
UPDATE leave_requests SET status = 'approved' WHERE id = '00000000-0000-7000-8000-0000000097c2';
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT count(*)::text FROM app.payroll_unpaid_leave(ARRAY[%L]::uuid[], '2026-11-01', '2026-11-30')$q$, :asha)),
  '0', 'a confirmed half day under approved (paid) half-day leave is not loss of pay');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'confirmed_lop', decided_by = app.current_user_id(), decided_at = now(), reason = 'No word after all'
  WHERE employee_id = %L AND work_date = '2026-11-04' RETURNING status$q$, :asha)), 'confirmed_lop', 'HR confirms the dismissed day after all');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT string_agg(day::text, ',') FROM app.payroll_unpaid_leave(ARRAY[%L]::uuid[], '2026-11-01', '2026-11-30')$q$, :asha)),
  '2026-11-04', 'which is loss of pay');
INSERT INTO work_from_home_requests (id, tenant_id, employee_id, start_date, end_date, days, reason) VALUES
  ('00000000-0000-7000-8000-0000000097c3', :A, :asha, '2026-11-04', '2026-11-04', 1, 'Worked from home, approved late');
UPDATE work_from_home_requests SET status = 'approved' WHERE id = '00000000-0000-7000-8000-0000000097c3';
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT count(*)::text FROM app.payroll_unpaid_leave(ARRAY[%L]::uuid[], '2026-11-01', '2026-11-30')$q$, :asha)),
  '0', 'until work from home is approved for it');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'work_from_home_requests'::regclass AND tgname = 'work_from_home_requests_payroll_lock'), 1::bigint,
  'a work-from-home decision takes the payroll-leave lock, as a leave decision does');

-- 5. An approved payroll month: 00178 (Z-32f, owner decision D-22b (4)) changed this rule. Before, every
-- flag there was frozen; now an open flag is still decided once, raised or removed, and a decided one
-- is final (ACB12).
INSERT INTO payroll_runs (tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  (:A, '2026-10-01', '2026-10-30', 'approved', now(), :uPay, now(), :uAdm);
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'confirmed_lop', decided_by = app.current_user_id(), decided_at = now(), reason = 'Decided late'
  WHERE employee_id = %L AND work_date = '2026-10-05' RETURNING status$q$, :asha)), 'confirmed_lop', 'October is approved: its open flag is still decided');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'dismissed', decided_by = app.current_user_id(), decided_at = now(), reason = 'Changed my mind'
  WHERE employee_id = %L AND work_date = '2026-10-05' RETURNING status$q$, :asha)), 'error ACB12', 'once: the decision is final');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$DELETE FROM attendance_flags WHERE employee_id = %L AND work_date = '2026-10-05' RETURNING 'ok'$q$, :asha)), 'null', 'nor is a decided flag removed (the policy deletes open flags only)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind) VALUES (app.current_tenant_id(), %L, '2026-10-06', 'absent') RETURNING 'ok'$q$, :asha)),
  'ok', 'a late flag is raised, open');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$DELETE FROM attendance_flags WHERE employee_id = %L AND work_date = '2026-10-06' RETURNING 'ok'$q$, :asha)), 'ok', 'and an open one removed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE attendance_flags SET status = 'dismissed', decided_by = app.current_user_id(), decided_at = now(), reason = 'Still open month'
  WHERE employee_id = %L AND work_date = '2026-11-03' RETURNING status$q$, :asha)), 'dismissed', 'November stays open');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'attendance_flags'::regclass AND tgname = 'attendance_flags_period'), 1::bigint,
  'the freeze and the payroll-leave lock are one trigger');
