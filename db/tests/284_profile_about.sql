-- Migration 00274 (UX-B-019, D-79): a person's About paragraph, written by themself through a
-- definer function, audited, and personal: erasure clears and counts it. Red first: before 00274
-- none of it exists. Writing it is tested through the API (Go TestProfileAbout). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT data_type FROM information_schema.columns WHERE table_name = 'employees' AND column_name = 'about'), 'text', 'the paragraph');
SELECT pg_temp.assert_fails($$UPDATE employees SET about = repeat('x', 501) WHERE id = (SELECT id FROM employees LIMIT 1)$$, '23514', 'at most 500 characters');
SELECT pg_temp.assert_fails($$UPDATE employees SET about = ' padded ' WHERE id = (SELECT id FROM employees LIMIT 1)$$, '23514', 'trimmed');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE proname = 'app_set_own_about'), true, 'the person writes their own row only, through the function');
SELECT pg_temp.assert_eq(concat_ws(' ', has_function_privilege('acube_app', 'app.app_set_own_about(timestamptz, text)', 'EXECUTE'),
  has_function_privilege('acube_platform', 'app.app_set_own_about(timestamptz, text)', 'EXECUTE')), 't f', 'the app runs it, the platform does not');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.database_audit_actions WHERE action = 'employee.about_updated'), 1, 'audited by the database');
SELECT pg_temp.assert_eq((SELECT bool_and(prosrc LIKE '%e.about%') FROM pg_proc WHERE proname IN ('clear_employee_contact', 'erasure_counts')), true, 'erasure counts it');
SELECT pg_temp.assert_eq((SELECT prosrc LIKE '%about = NULL%' FROM pg_proc WHERE proname = 'clear_employee_contact'), true, 'and clears it');
