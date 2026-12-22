-- Migration 00181 (Z-32g3; owner decision D-22b (5)): the overtime rate settings, provisional defaults
-- from the research (twice the rate; wages / 26 / 8 hours), editable within bounds. Red first.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT string_agg(column_name || '=' || column_default, ',' ORDER BY column_name) FROM information_schema.columns
  WHERE table_name = 'attendance_settings' AND column_name IN ('overtime_rate_percent', 'overtime_day_divisor', 'overtime_daily_minutes')),
  'overtime_daily_minutes=480,overtime_day_divisor=26,overtime_rate_percent=200', 'provisional defaults');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM information_schema.column_privileges WHERE table_name = 'attendance_settings' AND grantee = 'acube_app'
  AND privilege_type = 'UPDATE' AND column_name IN ('overtime_rate_percent', 'overtime_day_divisor', 'overtime_daily_minutes')), 3, 'editable');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'attendance_settings'::regclass
  AND pg_get_constraintdef(oid) LIKE '%overtime_rate_percent >= 100%'), 1, 'bounded');
