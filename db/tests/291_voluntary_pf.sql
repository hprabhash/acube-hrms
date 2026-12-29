-- Migration 00282 (UX-D-021; owner decision D-78 (4)): voluntary PF. Red first: before 00282 there is
-- no election. An employee asks for 0 to 100% of basic plus DA, one pending at a time; payroll for all
-- branches approves (from the company's month) or rejects with a reason, never their own; one approval
-- a tax year; nothing changes after the decision; the run line carries the month's VPF; an approval in
-- force changes the run's input fingerprint, and none leaves it as it was. Who may act through the API
-- is tested in Go (TestVoluntaryPF). Synthetic.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''

SELECT pg_temp.assert_eq(to_regclass('public.employee_vpf_elections') IS NOT NULL, true, 'the table');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'employee_vpf_elections', 'percent', 'INSERT'), true, 'the employee asks for a percentage');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'employee_vpf_elections', 'percent', 'UPDATE'), false, 'which never changes');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'employee_vpf_elections', 'start_period', 'UPDATE'), false, 'the start is the database''s');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'employee_vpf_elections', 'decided_by', 'INSERT'), false, 'and who decided');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'employee_vpf_elections', 'DELETE'), false, 'never removed');
SELECT pg_temp.assert_eq((SELECT string_agg(policyname || ' ' || permissive, ', ' ORDER BY policyname) FROM pg_policies
  WHERE tablename = 'employee_vpf_elections' AND policyname <> 'tenant_isolation'),
  'employee_vpf_elections_insert RESTRICTIVE, employee_vpf_elections_select RESTRICTIVE, employee_vpf_elections_update RESTRICTIVE', 'policies');
SELECT pg_temp.assert_eq((SELECT with_check ~ 'payroll.salary.manage' FROM pg_policies WHERE policyname = 'employee_vpf_elections_update'), true, 'payroll decides');
SELECT pg_temp.assert_eq((SELECT with_check ~ 'payroll' FROM pg_policies WHERE policyname = 'employee_vpf_elections_insert'), false, 'only the employee asks');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'payroll_run_lines', 'pf_voluntary', 'INSERT'), true, 'the run line carries VPF');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.my_pf_option()', 'EXECUTE'), true, 'the employee reads their PF option');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'vpf.%'),
  'vpf.approved,vpf.cancelled,vpf.rejected,vpf.requested', 'audited');
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type || ' ' || link_path, ', ' ORDER BY notification_type) FROM app.notification_types WHERE notification_type LIKE 'vpf.%'),
  'vpf.approved /me/payroll, vpf.rejected /me/payroll', 'the employee is told');

-- The shape (as the owner: the decision's rules for bound users are the trigger's, tested in Go).
SELECT pg_temp.assert_fails($$INSERT INTO employee_vpf_elections (tenant_id, employee_id, percent, requested_by)
  SELECT '00000000-0000-7000-8000-00000000000a', e.id, 100.5, u.id FROM employees e JOIN users u ON u.tenant_id = e.tenant_id
   WHERE e.tenant_id = '00000000-0000-7000-8000-00000000000a' ORDER BY e.id, u.id LIMIT 1$$,
  '23514', 'at most 100%');
INSERT INTO employee_vpf_elections (tenant_id, employee_id, percent, requested_by)
  SELECT :A, e.id, 10, u.id FROM employees e JOIN users u ON u.tenant_id = e.tenant_id WHERE e.tenant_id = :A ORDER BY e.id, u.id LIMIT 1;
SELECT pg_temp.assert_fails($$INSERT INTO employee_vpf_elections (tenant_id, employee_id, percent, requested_by)
  SELECT '00000000-0000-7000-8000-00000000000a', e.id, 12, u.id FROM employees e JOIN users u ON u.tenant_id = e.tenant_id
   WHERE e.tenant_id = '00000000-0000-7000-8000-00000000000a' ORDER BY e.id, u.id LIMIT 1$$, '23505', 'one pending at a time');
SELECT pg_temp.assert_fails($$UPDATE employee_vpf_elections SET status = 'rejected', decided_at = now(),
  decided_by = requested_by$$, '23514', 'a rejection has its reason');
SELECT pg_temp.assert_fails($$DELETE FROM employee_vpf_elections$$, 'P0001', 'never removed');

-- An approval in force changes the run's inputs; with none they are as before.
SELECT pg_temp.assert_eq(position('''vpf''' IN pg_get_functiondef('app.payroll_input_marks(uuid)'::regprocedure)) > 0, true, 'the marks read VPF');
SELECT pg_temp.assert_eq(position('employee_vpf_elections' IN pg_get_functiondef('app.payroll_input_marks(uuid)'::regprocedure)) > 0, true, 'from the elections');
