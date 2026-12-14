-- Migration 00043 (IMP-101): payroll_runs.input_marks keeps a computation's input fingerprints,
-- written by the app and only as a JSON object; app.payroll_input_marks answers them to payroll
-- people only. Red first: before 00043 neither exists. Behaviour through the API:
-- TestInputsChangedSinceCompute.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT data_type FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'payroll_runs' AND column_name = 'input_marks'), 'jsonb', 'input_marks is jsonb');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.payroll_runs', 'input_marks', 'UPDATE')::text, 'true',
  'the app records the fingerprints');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.payroll_runs', 'input_marks', 'INSERT')::text, 'false',
  'a new run has none');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'payroll_runs_input_marks_check'),
  'CHECK (((input_marks IS NULL) OR (jsonb_typeof(input_marks) = ''object''::text)))', 'only a JSON object');
SELECT pg_temp.assert_eq((SELECT prosecdef::text FROM pg_proc WHERE oid = 'app.payroll_input_marks(uuid)'::regprocedure), 'true',
  'the fingerprints do not depend on who asks');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.payroll_input_marks(uuid)', 'EXECUTE')::text, 'true', 'the app asks');
SELECT pg_temp.assert_eq((SELECT count(*) FROM aclexplode((SELECT proacl FROM pg_proc WHERE oid = 'app.payroll_input_marks(uuid)'::regprocedure))
  WHERE grantee = 0)::text, '0', 'not PUBLIC');
SELECT pg_temp.assert_eq(coalesce(app.payroll_input_marks((SELECT id FROM payroll_runs LIMIT 1))::text, 'null'), 'null',
  'no payroll permission, no answer');