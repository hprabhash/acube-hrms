-- Migration 00173 (Z-31c; KL-133, KL-129): a delegation may be ended early while it runs, never once
-- it has ended; HR (all-branch leave.manage) owns the approvals area on Policy settings. Red first: before 00173 the guard refuses any cancel after the start. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT prosrc NOT LIKE '%cancelled only before it starts%' FROM pg_proc WHERE proname = 'approval_delegation_guard'), true, 'a running delegation may be ended');
SELECT pg_temp.assert_eq((SELECT prosrc LIKE '%> OLD.end_date%' FROM pg_proc WHERE proname = 'approval_delegation_guard'), true, 'never one that has ended');
SELECT pg_temp.assert_eq((SELECT owner_permission FROM app.policy_setting_areas WHERE key = 'approvals'), 'leave.manage', 'HR sees the approvals area and its lock');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.approval_working_days(uuid, uuid, date, date)', 'EXECUTE'), false, 'working days by the approver are the database''s');
SELECT pg_temp.assert_eq((SELECT bool_and(prosrc LIKE '%approval_working_days(%approver_user_id%') FROM pg_proc WHERE proname IN ('approval_reminders_run', 'approval_step_overdue')), true, 'reminders and the Overdue mark count the approver''s branch holidays');
