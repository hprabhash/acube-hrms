-- Migration 00170 (Z-30c; KL-91 part; owner decision D-20 (4)): a weekly-off or holiday change
-- recounts pending and not-yet-started approved leave, in the database. The count may reach 0;
-- a new request still needs half a day; the application role gains no right over the count;
-- the recount runs from triggers on the weekly offs and on publishing a calendar; the payroll
-- lock covers a recount of approved leave; the notice and the audit name. Red first: before
-- 00170 none of it exists. The recount's behaviour is tested in the API (TestLeaveRecount). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_requests', 'days', 'UPDATE'), false, 'the application never sets a count');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%days >= %' FROM pg_constraint WHERE conrelid = 'leave_requests'::regclass AND conname = 'leave_requests_days_check'), true, 'a recount may reach 0');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'leave_requests'::regclass AND tgname = 'leave_requests_needs_days')::int, 1, 'a new request needs half a day');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'leave_settings'::regclass AND tgname = 'leave_settings_recount')::int, 1, 'a weekly-off change recounts');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'holiday_calendars'::regclass AND tgname = 'holiday_calendars_recount')::int, 1, 'publishing holidays recounts');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.recount_leave(uuid, date, date)', 'EXECUTE'), false, 'only the triggers recount');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE oid = 'app.recount_leave(uuid, date, date)'::regprocedure), true, 'the recount sees every request of the company');
SELECT pg_temp.assert_eq((SELECT pg_get_triggerdef(oid) LIKE '%OF status, days%' FROM pg_trigger WHERE tgname = 'leave_requests_payroll_lock'), true, 'payroll waits for a recount of approved leave');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.notification_types WHERE notification_type = 'leave.recounted' AND link_path = '/leave')::int, 1, 'the employee is told');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.database_audit_actions WHERE action = 'leave.recounted')::int, 1, 'audited');
