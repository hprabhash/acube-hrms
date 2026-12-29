-- Migration 00278 (UX-D-032; owner decision D-81 (2)): a payroll report's "Schedule email". Red
-- first: before 00278 there is no schedule. A schedule tells its owner alone, weekly or monthly, with a
-- sign-in link and never the figures, only while they still read that report for every branch; then
-- it moves on. Setting one through the API (who may, the audit) is tested in Go
-- (TestPayrollReportSchedules). Synthetic.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set p '''00000000-0000-7000-8000-0000002880f1'''
\set q '''00000000-0000-7000-8000-0000002880f2'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:p, :A, 'payroll-288@tenant-a.example', 'Pavithra Payroll', 'active'),
  (:q, :A, 'staff-288@tenant-a.example', 'Sam Staff', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000002880a1', :A, 'runs_reader', 'Runs reader', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000002880a1', 'payroll.runs.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :p, '00000000-0000-7000-8000-0000002880a1', true, :p);

-- 1. The next day: the next given weekday, or the month day not yet passed (28 December 2026 is a Monday).
SELECT pg_temp.assert_eq(concat_ws(' ',
  app.payroll_report_next_run('weekly', 1::smallint, NULL, '2026-12-28'),
  app.payroll_report_next_run('weekly', 3::smallint, NULL, '2026-12-28'),
  app.payroll_report_next_run('monthly', NULL, 5::smallint, '2026-12-28'),
  app.payroll_report_next_run('monthly', NULL, 28::smallint, '2026-12-27'),
  app.payroll_report_next_run('monthly', NULL, 28::smallint, '2026-12-28')),
  '2027-01-04 2026-12-30 2027-01-05 2026-12-28 2027-01-28', 'weekly and monthly');

-- 2. The shape: a weekday for weekly, a month day for monthly, one schedule a report a person.
INSERT INTO payroll_report_schedules (tenant_id, user_id, report, frequency, weekday, next_run_on) VALUES
  (:A, :p, 'register', 'weekly', 1, '2026-12-28');
INSERT INTO payroll_report_schedules (tenant_id, user_id, report, frequency, month_day, next_run_on) VALUES
  (:A, :p, 'structure', 'monthly', 28, '2026-12-28'),
  (:A, :q, 'register', 'monthly', 1, '2026-12-28');
SELECT pg_temp.assert_fails($$INSERT INTO payroll_report_schedules (tenant_id, user_id, report, frequency, month_day, next_run_on)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000002880f1', 'ytd', 'weekly', 5, '2026-12-28')$$, '23514', 'weekly needs a weekday');
SELECT pg_temp.assert_fails($$INSERT INTO payroll_report_schedules (tenant_id, user_id, report, frequency, weekday, next_run_on)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000002880f1', 'register', 'weekly', 2, '2026-12-28')$$, '23505', 'one a report a person');

-- 3. The run: the owner who reads the report is told once, with the link and the date only; the
-- others are not; every due schedule moves on; a second run sends nothing.
SET ROLE acube_worker;
SELECT pg_temp.assert_eq(app.payroll_report_schedules_run('2026-12-28 04:00+00'), 1, 'one sent');
SELECT pg_temp.assert_eq(app.payroll_report_schedules_run('2026-12-28 05:00+00'), 0, 'nothing twice');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' | ', recipient_user_id, title, link_path), ',') FROM notifications WHERE notification_type = 'payroll.report_reminder'),
  '00000000-0000-7000-8000-0000002880f1 | Your scheduled payroll report for 28 Dec 2026: sign in to open it | /payroll/reports', 'the owner who reads it, a link');
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', report, user_id = :p, next_run_on, last_sent_on), ',' ORDER BY report, user_id) FROM payroll_report_schedules),
  'register t 2027-01-04 2026-12-28,register f 2027-01-01,structure t 2027-01-28', 'each moved on; sent only where readable');
SELECT pg_temp.assert_eq((SELECT default_intro ~ '[0-9]|₹|net|gross' FROM app.notification_types WHERE notification_type = 'payroll.report_reminder'), false, 'no figures');
SELECT pg_temp.assert_eq((SELECT mandatory FROM app.notification_types WHERE notification_type = 'payroll.report_reminder'), false, 'the person may switch it off');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.payroll_report_schedules_run(timestamptz)', 'EXECUTE'), false, 'the worker''s only');

-- 4. Each person sees and changes only their own (a restrictive policy; through the API in Go).
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', permissive, cmd, qual) FROM pg_policies WHERE tablename = 'payroll_report_schedules' AND policyname = 'payroll_report_schedules_own'),
  'RESTRICTIVE ALL (user_id = ( SELECT app.current_user_id() AS current_user_id))', 'own rows only (checked once a statement since 00280)');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.payroll_report_schedules', 'user_id', 'INSERT'), false, 'never someone else''s');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.payroll_report_schedules', 'last_sent_on', 'UPDATE'), false, 'the worker marks a sending');
