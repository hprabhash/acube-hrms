-- Migration 00285 (UX-A-034; owner decision D-82): on duty. The requests (whole days or part of one
-- day, with the place and reason), decided through approvals; the approved days for the day view
-- and today's count; a flag's loss of pay never on an approved on-duty day; the decision notices
-- and the audit names. Red first: before 00285 none of it exists. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq(to_regclass('public.on_duty_requests') IS NOT NULL, true, 'the requests');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'on_duty_requests', 'place', 'INSERT'), true, 'the employee gives the place');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'on_duty_requests', 'from_time', 'INSERT'), true, 'and the hours of a part day');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'on_duty_requests', 'start_date', 'UPDATE'), false, 'the days never change');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'on_duty_requests', 'place', 'UPDATE'), false, 'nor the place');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'on_duty_requests', 'status', 'UPDATE'), true, 'decided and cancelled');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'on_duty_requests', 'DELETE'), false, 'never deleted by the application');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_policies WHERE tablename = 'on_duty_requests')::int >= 4, true, 'tenant, read, insert and update policies');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%start_date = end_date%' FROM pg_constraint WHERE conrelid = 'on_duty_requests'::regclass AND conname = 'on_duty_requests_part'), true, 'a part day is one day with its hours');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%30%' FROM pg_constraint WHERE conrelid = 'on_duty_requests'::regclass AND conname = 'on_duty_requests_dates'), true, 'at most 31 days a request');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'on_duty_requests'::regclass AND tgname IN ('on_duty_requests_status', 'on_duty_requests_payroll_lock', 'on_duty_requests_updated_at'))::int, 3, 'the status guard and the payroll lock');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.attendance_on_duty_days(uuid, date, date)', 'EXECUTE'), true, 'the day view reads the approved days');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.attendance_today_on_duty(date, uuid)', 'EXECUTE'), true, 'the overview counts who is on duty');
SELECT pg_temp.assert_eq(has_function_privilege('public', 'app.attendance_today_on_duty(date, uuid)', 'EXECUTE'), false, 'nobody else');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE oid = 'app.attendance_on_duty_days(uuid, date, date)'::regprocedure), true, 'a definer, checking who may see');
SELECT pg_temp.assert_eq((SELECT prosrc LIKE '%on_duty_requests%' FROM pg_proc WHERE oid = 'app.payroll_unpaid_leave(uuid[], date, date)'::regprocedure), true, 'no loss of pay on an approved on-duty day');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.notification_types WHERE notification_type IN ('on_duty.approved', 'on_duty.rejected') AND link_path = '/attendance' AND category = 'approvals')::int, 2, 'the employee is told the decision');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action IN ('on_duty.requested', 'on_duty.cancelled'))::int, 2, 'audited');
