-- Migration 00238 (HR-016; IMP-142's HR-owned default; Profile.dc.html "Education"): the employee's
-- education and previous employment. HR managing their records keeps them (employees.records.manage
-- covering them); the employee and records viewers read them; the reporting manager and colleagues
-- see none of it. A change bumps the version. Red first: before 00238 none of this exists.
-- Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000252c1'''
\set uView '''00000000-0000-7000-8000-0000000252c2'''
\set uMgr '''00000000-0000-7000-8000-0000000252c3'''
\set uRavi '''00000000-0000-7000-8000-0000000252c4'''
\set mohan '''00000000-0000-7000-8000-0000000252f1'''
\set ravi '''00000000-0000-7000-8000-0000000252f2'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'ed-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uView, :A, 'ed-view@tenant-a.example', 'Vani Viewer', 'active'),
  (:uMgr, :A, 'ed-mohan@tenant-a.example', 'Mohan M', 'active'),
  (:uRavi, :A, 'ed-ravi@tenant-a.example', 'Ravi K', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:mohan, :A, :uMgr, 'ATS-000521', 'Mohan', 'M', '2024-01-08', 'active'),
  (:ravi, :A, :uRavi, 'ATS-000522', 'Ravi', 'K', '2025-01-06', 'active');
-- Asha reports to Mohan; Ravi reports to nobody.
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :asha, '2026-01-05', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :mohan),
  (:A, :ravi, '2025-01-06', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL),
  (:A, :mohan, '2024-01-08', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000252d1', :A, 'ed_hr_test', 'Education HR test', false, false),
  ('00000000-0000-7000-8000-0000000252d2', :A, 'ed_view_test', 'Education viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000252d1', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000252d2', 'employees.records.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000252e1', :A, :uHr, '00000000-0000-7000-8000-0000000252d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000252e2', :A, :uView, '00000000-0000-7000-8000-0000000252d2', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMgr, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRavi, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set vw '''2222222222222222222222222222222222222222222222222222222222222222'''
\set mgr '''3333333333333333333333333333333333333333333333333333333333333333'''
\set rv '''4444444444444444444444444444444444444444444444444444444444444444'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set addQual '$q$INSERT INTO employee_qualifications (tenant_id, employee_id, qualification, institution, place, year_completed, created_by, updated_by) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', %L, ''College of Engineering, Guindy'', ''Chennai'', %s, app.current_user_id(), app.current_user_id()) RETURNING id::text$q$'
\set addJob '$q$INSERT INTO employee_previous_employment (tenant_id, employee_id, designation, employer, city, started_on, ended_on, duty, reason_for_leaving, created_by, updated_by) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', ''Software Engineer'', ''Zentrix Systems'', ''Chennai'', %L, %L, ''Billing services'', ''Career growth'', app.current_user_id(), app.current_user_id()) RETURNING id::text$q$'

-- 1. Writers: HR managing the records only; not the employee, a viewer or the manager.
SELECT pg_temp.as_app(:hr, format(:addQual, 'B.E. Computer Science', '2015')) AS q \gset
SELECT pg_temp.assert_eq(length(:'q'), 36, 'HR adds a qualification');
SELECT pg_temp.as_app(:hr, format(:addJob, '2015-06-01', '2021-06-30')) AS j \gset
SELECT pg_temp.assert_eq(length(:'j'), 36, 'HR adds a previous employment');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:addQual, 'Higher secondary', '2011')), 'error 42501', 'the employee does not write her own (HR-owned)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:addJob, '2012-01-01', '2013-01-01')), 'error 42501', 'nor her history');
SELECT pg_temp.assert_eq(pg_temp.as_app(:vw, format(:addQual, 'M.Sc.', '2017')), 'error 42501', 'a viewer writes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:addQual, 'M.Sc.', '2017')), 'error 42501', 'nor the manager');

-- 2. Checks: the year, and the dates in order.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:addQual, 'Diploma', '1900')), 'error 23514', 'a year from 1950');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:addJob, '2021-06-30', '2015-06-01')), 'error 23514', 'it ends on or after it starts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:addQual, ' ', '2011')), 'error 23514', 'a qualification is named');

-- 3. Readers: the employee, a viewer and HR; not the manager or a colleague.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, 'SELECT count(*)::text FROM employee_qualifications'), '1', 'the employee reads her education');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, 'SELECT count(*)::text FROM employee_previous_employment'), '1', 'and her history');
SELECT pg_temp.assert_eq(pg_temp.as_app(:vw, 'SELECT count(*)::text FROM employee_previous_employment'), '1', 'a records viewer reads');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, 'SELECT count(*)::text FROM employee_qualifications'), '1', 'HR reads');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, 'SELECT count(*)::text FROM employee_previous_employment'), '0', 'the manager sees no history');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, 'SELECT count(*)::text FROM employee_qualifications'), '0', 'nor education');
SELECT pg_temp.assert_eq(pg_temp.as_app(:rv, 'SELECT count(*)::text FROM employee_previous_employment'), '0', 'nor a colleague');

-- 4. A change bumps the version; the employee changes and removes nothing.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format('UPDATE employee_qualifications SET institution = %L, updated_by = app.current_user_id() WHERE id = %L RETURNING version::text', 'Anna University', :'q')), '2', 'a change bumps the version');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format('UPDATE employee_qualifications SET institution = %L, updated_by = app.current_user_id() WHERE id = %L RETURNING version::text', 'Anna University', :'q')), '2', 'no change, no bump');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format('UPDATE employee_previous_employment SET employer = %L, updated_by = app.current_user_id() WHERE id = %L RETURNING id::text', 'X', :'j')), 'null', 'the employee changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format('DELETE FROM employee_previous_employment WHERE id = %L RETURNING id::text', :'j')), 'null', 'nor removes');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format('DELETE FROM employee_previous_employment WHERE id = %L RETURNING id::text', :'j')), :'j', 'HR removes');

-- 5. The audit names, and acube_app's column grants.
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action IN ('employee.qualification_added',
  'employee.qualification_updated', 'employee.qualification_removed', 'employee.previous_employment_added',
  'employee.previous_employment_updated', 'employee.previous_employment_removed')), 6, 'the six audit names');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'employee_qualifications', 'version', 'UPDATE'), false, 'the version is not written by the app');
SELECT pg_temp.assert_eq(has_table_privilege('acube_worker', 'employee_previous_employment', 'SELECT'), false, 'the worker reads none of it');
