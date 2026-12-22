-- Migration 00182 (Z-32h; owner decision D-22b (6)): weekly rotating rosters per employee, deciding
-- each day's shift before the assignment and the branch default; a rest day has none. Red first.
-- Behaviour through the API is tested in TestRosters. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_class WHERE relname = 'employee_rosters' AND relrowsecurity), 1, 'a tenant table under policy');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'employee_rosters'::regclass AND contype = 'x'), 1, 'rosters never overlap');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'employee_rosters'::regclass
  AND pg_get_constraintdef(oid) LIKE '%isodow%'), 1, 'a roster starts on a Monday');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_proc WHERE proname = 'employee_shift_days' AND prosrc LIKE '%employee_rosters%'), 1, 'the day''s shift reads the roster');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_trigger WHERE tgname IN ('employee_rosters_no_delete', 'employee_rosters_guard')), 2, 'never deleted; checked and stamped');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action LIKE 'attendance.roster\_%'), 2, 'audited');
