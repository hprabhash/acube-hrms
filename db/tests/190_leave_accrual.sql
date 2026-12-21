-- Migration 00171 (Z-30d; KL-125; owner decision D-20 (5), (6)): the leave policy's advance accrual and
-- joiner proration settings, both on by default and set by HR; proration in the entitlement. Red
-- first: before 00171 neither setting exists. The entitlement's behaviour is tested in the API
-- (TestLeaveAccrualAndProration). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'leave_policy_settings' AND column_name = 'advance_accrual'), 'true', 'advance accrual on by default');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'leave_policy_settings' AND column_name = 'prorate_joiners'), 'true', 'proration on by default');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_policy_settings', 'advance_accrual', 'UPDATE'), true, 'HR sets advance accrual');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_policy_settings', 'prorate_joiners', 'UPDATE'), true, 'HR sets proration');
SELECT pg_temp.assert_eq((SELECT prosrc LIKE '%prorate_joiners%' FROM pg_proc WHERE oid = 'app.leave_entitlement_of(uuid, uuid, uuid, integer, date)'::regprocedure), true, 'the entitlement prorates');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.leave_entitlement_of(uuid, uuid, uuid, integer, date)', 'EXECUTE'), false, 'still not the application''s to call');
