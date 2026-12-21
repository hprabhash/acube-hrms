-- Migration 00174 (Z-32a; owner decision D-22b (1), (2); KL-93, KL-119 part): the early-leave
-- minutes and the missed check-out flag days, company settings with their defaults; the flag kind
-- missed_check_out; payroll counts a confirmed one as a full day. Red first: before 00174 none of it
-- exists. The marks and the flag are tested in the API (TestAttendanceEarlyAndMissed). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'attendance_settings' AND column_name = 'early_leave_minutes'), '15', '15 minutes by default');
SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns WHERE table_name = 'attendance_settings' AND column_name = 'missed_checkout_flag_days'), '3', '3 working days by default');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'attendance_settings', 'early_leave_minutes', 'UPDATE'), true, 'HR sets it');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'attendance_settings', 'missed_checkout_flag_days', 'UPDATE'), true, 'HR sets it');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%missed_check_out%' FROM pg_constraint WHERE conname = 'attendance_flags_kind_check'), true, 'a missed check-out flag');
SELECT pg_temp.assert_eq((SELECT prosrc LIKE '%WHEN ''half_day'' THEN 5 ELSE 10 END%' FROM pg_proc WHERE proname = 'payroll_unpaid_leave'), true, 'confirmed, it is a full day');
