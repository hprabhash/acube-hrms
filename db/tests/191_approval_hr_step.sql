-- Migration 00172 (Z-31a; KL-92 part; owner decision D-21): an optional HR second step, off by
-- default: the settings, the HR holder never deciding both steps, the step added only by the
-- function, the reminders counting a later step from the decision before it, and the notice.
-- Red first: before 00172 none of it exists. The flow is tested in the API (TestApprovalHRStep). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'leave_types' AND column_name = 'hr_step'), 'false', 'off by default for leave');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'approval_settings' AND column_name = 'hr_step_wfh'), 'false', 'off by default for work from home');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'approval_settings' AND column_name = 'hr_step_corrections'), 'false', 'off by default for corrections');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_types', 'hr_step_above_days', 'UPDATE'), true, 'HR sets the threshold');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'approval_settings', 'hr_step_corrections', 'UPDATE'), true, 'set with the approval settings');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_constraint WHERE conname = 'leave_types_hr_step_days')::int, 1, 'a threshold only with the step');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.approval_add_hr_step(uuid)', 'EXECUTE'), true, 'the decision adds the step');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.approval_hr_target(uuid, text, uuid, uuid)', 'EXECUTE'), false, 'the target is not the application''s to ask');
SELECT pg_temp.assert_eq((SELECT prosrc LIKE '%approval_hr_target%' AND prosrc LIKE '%r.since%' FROM pg_proc WHERE proname = 'approval_reminders_run'), true, 'reminders count a later step from the decision before it');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.notification_types WHERE notification_type = 'approval.second_step' AND link_path = '/team/approvals')::int, 1, 'HR is told');
