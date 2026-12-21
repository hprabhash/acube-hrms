-- Migration 00169 (Z-30b; KL-91 part; owner decision D-20 (1)): compensatory off. A company setting,
-- on by default, with its hours and expiry; the requests, decided through approvals; a leave kind to
-- take the credit; the decision notices and the audit names. Red first: before 00169 none of it
-- exists. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq(to_regclass('public.comp_off_requests') IS NOT NULL, true, 'the requests');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'leave_policy_settings' AND column_name = 'comp_off_enabled'), 'true', 'on by default');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'leave_policy_settings' AND column_name = 'comp_off_full_minutes'), '480', 'a full day at 8 hours');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'leave_policy_settings' AND column_name = 'comp_off_half_minutes'), '240', 'half a day at 4 hours');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'leave_policy_settings' AND column_name = 'comp_off_expiry_days'), '90', 'expires after 90 days');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_policy_settings', 'comp_off_expiry_days', 'UPDATE'), true, 'HR sets the expiry');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'comp_off_requests', 'work_date', 'INSERT'), true, 'the employee asks for a day');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'comp_off_requests', 'days', 'INSERT'), false, 'the credit is the decision''s, not the request''s');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'comp_off_requests', 'days', 'UPDATE'), true, 'the decision credits it');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'comp_off_requests', 'work_date', 'UPDATE'), false, 'the day never changes');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'comp_off_requests', 'DELETE'), false, 'never deleted by the application');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_policies WHERE tablename = 'comp_off_requests')::int >= 4, true, 'tenant, read, insert and update policies');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_indexes WHERE tablename = 'comp_off_requests' AND indexdef LIKE '%UNIQUE%work_date%pending%')::int, 1, 'one open request a day');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%comp_off%' FROM pg_constraint WHERE conrelid = 'leave_types'::regclass AND conname = 'leave_types_kind_check'), true, 'a leave kind takes the credit');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_indexes WHERE tablename = 'leave_types' AND indexdef LIKE '%UNIQUE%comp_off%')::int, 1, 'one compensatory off type a company');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.notification_types WHERE notification_type IN ('comp_off.approved', 'comp_off.rejected') AND link_path = '/leave' AND category = 'approvals')::int, 2, 'the employee is told the decision');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action IN ('comp_off.requested', 'comp_off.cancelled'))::int, 2, 'audited');
