-- Migration 00190 (Z-35b; owner decision D-25 (2)): optional holidays, kept apart from holidays so
-- that no holiday reader counts them; chosen as leave of the optional_holiday kind within a yearly
-- limit (2 by default). Red first. Behaviour is tested in TestOptionalHolidays. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT relrowsecurity FROM pg_class WHERE relname = 'optional_holidays'), true, 'under row security');
SELECT pg_temp.assert_eq((SELECT string_agg(polname, ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'optional_holidays'::regclass),
  'tenant_isolation,write_permission_delete,write_permission_draft_delete,write_permission_draft_insert,write_permission_draft_update,write_permission_insert,write_permission_update',
  'written like holidays: draft calendars, calendar managers');
SELECT pg_temp.assert_eq(has_table_privilege('acube_platform', 'optional_holidays', 'SELECT'), false, 'not the platform');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_trigger WHERE tgname IN ('holidays_date_once', 'optional_holidays_date_once')), 2, 'a date is one or the other');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'leave_policy_settings' AND column_name = 'optional_holiday_limit'), '2', 'two a year by default');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_policy_settings', 'optional_holiday_limit', 'UPDATE'), true, 'HR sets the limit');
SELECT pg_temp.assert_eq(position('optional_holiday' IN (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'leave_types_kind_check')) > 0, true, 'a leave kind');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_indexes WHERE indexname = 'leave_types_one_optional_holiday'), 1, 'one such type a company');
-- No reader of holidays reads optional days: the functions that count holidays never name the table.
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname, ',') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'app' AND p.prosrc ~ '\moptional_holidays\M' AND p.proname <> 'holiday_date_once'), NULL::text, 'optional days are working days to every reader');
