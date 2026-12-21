-- Migration 00162 (Z-28c2; KL-154, KL-162; EPFO arrear ECR, STATUTORY_RESEARCH_2026-12-21_ECR.md
-- section 1): a run line keeps the PF its arrears charged apart (pf_arrears), and the statutory output
-- settings say whether the ECR carries arrears in the month's return (in_month, the default, as before)
-- or in a separate arrear return (separate). Red first: before 00162 neither column exists. Synthetic.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''

SELECT pg_temp.assert_eq((SELECT column_default FROM information_schema.columns
  WHERE table_name = 'statutory_output_settings' AND column_name = 'ecr_arrears'), '''in_month''::text', 'arrears in the month''s return by default');
SELECT pg_temp.assert_eq(app.pf_arrears_ok('{"wages": "3000.00", "eps_wages": "3000.00", "edli_wages": "3000.00", "employee": "360.00", "eps": "250.00", "employer_epf": "110.00"}'),
  true, 'a well-formed split');
SELECT pg_temp.assert_eq(app.pf_arrears_ok('{"wages": "3000.00"}'), false, 'every part is given');
SELECT pg_temp.assert_eq(app.pf_arrears_ok('{"wages": "-1.00", "eps_wages": "0", "edli_wages": "0", "employee": "0", "eps": "0", "employer_epf": "0"}'), false, 'never below zero');
SELECT pg_temp.assert_eq(app.pf_arrears_ok('{"wages": "x", "eps_wages": "0", "edli_wages": "0", "employee": "0", "eps": "0", "employer_epf": "0"}'), false, 'amounts only');
SELECT pg_temp.assert_eq(app.pf_arrears_ok('{"wages": "1", "eps_wages": "0", "edli_wages": "0", "employee": "0", "eps": "0", "employer_epf": "0", "other": "0"}'), false, 'no other key');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'payroll_run_lines', 'pf_arrears', 'INSERT'), true, 'the app writes it with the line');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'statutory_output_settings', 'ecr_arrears', 'UPDATE'), true, 'the setting is the company''s');
DO $$
BEGIN
  UPDATE statutory_output_settings SET ecr_arrears = 'later' WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
  RAISE EXCEPTION 'ASSERTION FAILED: an unknown arrears choice was accepted';
EXCEPTION WHEN check_violation THEN NULL;
END
$$;
