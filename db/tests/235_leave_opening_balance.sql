-- Migration 00220 (Z-43d, IMP-355; D-37): an opening leave balance is a positive credit, at most one
-- per employee, leave type and year; ordinary adjustments may repeat. Red first: before 00220 the
-- opening column does not exist.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set u1 '''00000000-0000-7000-8000-0000000000a1'''
\set cl '''00000000-0000-7000-8000-0000002350f1'''

INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:cl, :A, 'CL235', 'Casual leave', true, 12);

CREATE FUNCTION pg_temp.add(days numeric, opening boolean, yr int) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id, opening)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-0000002350f1', yr, days, 'Opening', '00000000-0000-7000-8000-0000000000a1', opening);
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN 'error ' || SQLSTATE;
END
$$;
SELECT pg_temp.assert_eq(pg_temp.add(4.5, true, 2026), 'ok', 'an opening balance is recorded');
SELECT pg_temp.assert_eq(pg_temp.add(2, true, 2026), 'error 23505', 'a second opening balance for the same year is refused');
SELECT pg_temp.assert_eq(pg_temp.add(2, true, 2027), 'ok', 'another year has its own');
SELECT pg_temp.assert_eq(pg_temp.add(-1, true, 2028), 'error 23514', 'an opening balance is positive');
SELECT pg_temp.assert_eq(pg_temp.add(-1, false, 2026), 'ok', 'ordinary adjustments are unchanged');
SELECT pg_temp.assert_eq(pg_temp.add(1, false, 2026), 'ok', 'and may repeat');
SELECT pg_temp.assert_eq((SELECT opening FROM leave_adjustments WHERE days = 1 AND year = 2026 AND leave_type_id = :cl), false, 'adjustments are not opening by default');
