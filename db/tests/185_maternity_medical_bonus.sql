-- Migration 00166 (Z-29a; KL-141; s.64): the leave policy records whether the company provides free
-- pre-natal and post-natal care (then no maternity medical bonus), off by default, and the application
-- may change it. Red first: before 00166 the column does not exist. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns
  WHERE table_name = 'leave_policy_settings' AND column_name = 'medical_bonus_free_care'), 'false', 'the bonus is paid by default');
SELECT pg_temp.assert_eq((SELECT is_nullable FROM information_schema.columns
  WHERE table_name = 'leave_policy_settings' AND column_name = 'medical_bonus_free_care'), 'NO', 'always set');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_policy_settings', 'medical_bonus_free_care', 'UPDATE'), true, 'the company changes it');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.payroll_maternity_births(uuid[], date)', 'EXECUTE'), true, 'payroll reads births through the function');
SELECT pg_temp.assert_eq(has_function_privilege('public', 'app.payroll_maternity_births(uuid[], date)', 'EXECUTE'), false, 'nobody else');
