-- Migration 00179 (Z-32g1; owner decision D-22b (5)): the weekly overtime limit, a company setting,
-- 48 hours by default, 10 to 72 hours. Red first: before 00179 the column does not exist. The count
-- is tested in the API (TestOvertimeCounted). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'attendance_settings' AND column_name = 'overtime_weekly_minutes'), '2880', '48 hours by default');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_constraint c
                            WHERE c.conrelid = 'attendance_settings'::regclass AND pg_get_constraintdef(c.oid) LIKE '%overtime_weekly_minutes%600%4320%'), 1, '10 to 72 hours');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM information_schema.column_privileges WHERE table_name = 'attendance_settings'
                            AND column_name = 'overtime_weekly_minutes' AND grantee = 'acube_app' AND privilege_type = 'UPDATE'), 1, 'HR may change it');
