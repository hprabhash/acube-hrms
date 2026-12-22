-- Migration 00177 (Z-32e; owner decision D-22b (2); KL-126, KL-127): a dismissed flag raised again as
-- the other kind, guarded and audited by the database; the monthly reminder for HR to decide last
-- month's flags, a company setting, run by the worker alone. Red first: before 00177 none of it
-- exists. The behaviour is tested in the API (TestFlagReraised, TestFlagReviewReminder). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'attendance_settings' AND column_name = 'flag_review_day'), '1', 'the review day, the 1st by default');
SELECT pg_temp.assert_eq((SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.column_privileges
                            WHERE table_name = 'attendance_flags' AND grantee = 'acube_app' AND privilege_type = 'UPDATE'),
  'decided_at,decided_by,kind,reason,status,worked_minutes', 'the app may change a flag''s kind');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_trigger WHERE tgname = 'attendance_flags_kind_guard'), 1, 'only as the guard allows');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.database_audit_actions WHERE action = 'attendance_flag.reraised'), 1, 'audited');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', category, link_path, email::text, mandatory::text) FROM app.notification_types WHERE notification_type = 'attendance.flags_review_due'),
  'approvals /hr/attendance/flags true false', 'the reminder notice');
SELECT pg_temp.assert_eq((SELECT regexp_replace(title, '\{month\}', '', 'g') ~ '[{}0-9]' FROM app.notification_types WHERE notification_type = 'attendance.flags_review_due'), false, 'only the month as a parameter');
SELECT pg_temp.assert_eq((SELECT has_function_privilege('acube_worker', 'app.attendance_flag_reviews_run(timestamptz)', 'EXECUTE')::text || ' '
                               || has_function_privilege('acube_app', 'app.attendance_flag_reviews_run(timestamptz)', 'EXECUTE')::text), 'true false', 'the worker''s alone');
SELECT pg_temp.assert_eq((SELECT has_table_privilege('acube_app', 'attendance_flag_reviews', 'SELECT')), false, 'no runtime grant');
