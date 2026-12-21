-- Migration 00167 (Z-30a1; D-20 (2), (3)): a leave type's notice and document rule, and the request's
-- flags as made; the application may set them; neither is ever negative. Red first: before 00167 the
-- columns do not exist. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_types', 'notice_days', 'UPDATE'), true, 'HR sets the notice');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_types', 'document_after_days', 'INSERT'), true, 'HR sets the document rule');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_requests', 'short_notice', 'INSERT'), true, 'the request records short notice');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_requests', 'short_notice', 'UPDATE'), false, 'as made, never changed');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_requests', 'document_required', 'UPDATE'), false, 'as made, never changed');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'leave_types' AND column_name = 'notice_days'), '0', 'no notice by default');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_constraint WHERE conrelid = 'leave_types'::regclass AND pg_get_constraintdef(oid) LIKE '%notice_days%90%')::int, 1, 'notice is 0 to 90 days');
