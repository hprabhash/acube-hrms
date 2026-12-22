-- Migration 00185 (Z-34a; owner decision D-23 (1), (3)): the employee withdraws a submitted week until
-- the approver acts; a project manager sees all hours booked to their projects and queries an entry,
-- which sends a submitted week back; they approve nothing. Red first. Behaviour is tested in
-- TestTimesheetWithdrawQuery. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.withdraw_timesheet_week(uuid)', 'EXECUTE'), true, 'a session withdraws');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.query_timesheet_entry(uuid, text)', 'EXECUTE'), true, 'a session queries');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.project_timesheet_entries(uuid, date, date)', 'EXECUTE'), true, 'a session reads project hours');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.timesheet_week_send_back(uuid, uuid, uuid)', 'EXECUTE'), false, 'sending back is internal');
SELECT pg_temp.assert_eq((SELECT relrowsecurity FROM pg_class WHERE relname = 'timesheet_queries'), true, 'queries under policy');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'timesheet_queries', 'INSERT'), false, 'queries only through the function');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action IN ('timesheet.week_withdrawn', 'timesheet.entry_queried')), 2, 'audited');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.notification_types WHERE notification_type IN ('timesheet.queried', 'timesheet.withdrawn')), 2, 'notified');
-- The week guard: submitted to draft only with the request cancelled.
SELECT pg_temp.assert_eq(position('cancelled' IN pg_get_functiondef('app.guard_timesheet_week()'::regprocedure)) > 0, true, 'withdrawn or queried only with the request cancelled');
