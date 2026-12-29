-- Migration 00266 (UX-A-033; the design's "Active": working people, excluding notice period and
-- long leave; D-78 (8)): app.report_unavailable_employees(day) names the bound company's people on
-- notice or on long leave that day, for the headcount report's Active count, to a holder of
-- reports.view only; the behaviour is tested through the API (TestHeadcountActive). Red first.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT concat_ws(' ', p.prosecdef::text, p.provolatile, pg_get_function_result(p.oid))
                            FROM pg_proc p WHERE p.oid = to_regprocedure('app.report_unavailable_employees(date)')),
  'true s TABLE(employee_id uuid, reason text)', 'a stable definer function giving each person once with the reason');
SELECT pg_temp.assert_eq(concat_ws(' ', has_function_privilege('acube_app', 'app.report_unavailable_employees(date)', 'EXECUTE'),
                                        has_function_privilege('acube_auth', 'app.report_unavailable_employees(date)', 'EXECUTE')),
  't f', 'the application only');
-- Unbound, it names nobody.
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.report_unavailable_employees(current_date)), '0', 'nobody without a bound reader');
