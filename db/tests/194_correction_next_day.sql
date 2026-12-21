-- Migration 00175 (Z-32b; owner decision D-22b (7)): a correction may end the next day, and then
-- only before its check-in time (under 24 hours). Red first: before 00175 the column does not exist.
-- The API refusals (60 days, an approved payroll month) are tested in TestCorrectionNightAndClosed.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'attendance_corrections' AND column_name = 'check_out_next_day'), 'false', 'same day by default');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%check_out_next_day%' FROM pg_constraint WHERE conname = 'attendance_corrections_check'), true, 'the next day only before the check-in time');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'attendance_corrections', 'check_out_next_day', 'INSERT'), true, 'the employee asks for it');
