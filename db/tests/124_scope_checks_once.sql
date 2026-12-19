-- IMP-225 (NFR-004): the select policies' once-per-statement all-branch checks (00102) and
-- app.bound_user_reports() grant nothing new. Who sees which request is the same as before:
-- an all-branch HR holder sees every request; a branch-scoped one only their branch's; a manager
-- their own and their current reports' (not a past or future report's); an employee their own.
-- app.bound_user_reports() equals app.bound_user_manages_employee for every employee.
-- Red first: before 00102 app.bound_user_reports does not exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set dept '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set pune '''00000000-0000-7000-8000-000000124b01'''
\set uAll '''00000000-0000-7000-8000-000000124a01'''
\set uBr '''00000000-0000-7000-8000-000000124a02'''
\set uMgr '''00000000-0000-7000-8000-000000124a03'''
\set uEmp '''00000000-0000-7000-8000-000000124a04'''
\set eMgr '''00000000-0000-7000-8000-000000124e01'''
\set eNow '''00000000-0000-7000-8000-000000124e02'''
\set ePast '''00000000-0000-7000-8000-000000124e03'''
\set eNext '''00000000-0000-7000-8000-000000124e04'''
\set ePune '''00000000-0000-7000-8000-000000124e05'''
\set lt '''00000000-0000-7000-8000-000000124c01'''
\set uPriv '''00000000-0000-7000-8000-000000124a05'''
\set eNone '''00000000-0000-7000-8000-000000124e06'''

INSERT INTO branches (id, tenant_id, code, name) VALUES (:pune, :A, 'PQ', 'Pune 124');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'all-124@tenant-a.example', 'Anu All', 'active'),
  (:uBr, :A, 'br-124@tenant-a.example', 'Bhanu Branch', 'active'),
  (:uMgr, :A, 'mgr-124@tenant-a.example', 'Mani Manager', 'active'),
  (:uEmp, :A, 'emp-124@tenant-a.example', 'Pune Person', 'active'),
  (:uPriv, :A, 'priv-124@tenant-a.example', 'Prita Privileged', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:eMgr, :A, :uMgr, 'ATS-124001', 'Mani', 'Manager', '2025-01-01', 'active'),
  (:eNow, :A, NULL, 'ATS-124002', 'Now', 'Report', '2025-01-01', 'active'),
  (:ePast, :A, NULL, 'ATS-124003', 'Past', 'Report', '2025-01-01', 'active'),
  (:eNext, :A, NULL, 'ATS-124004', 'Next', 'Report', '2025-01-01', 'active'),
  (:ePune, :A, :uEmp, 'ATS-124005', 'Pune', 'Person', '2025-01-01', 'active'),
  (:eNone, :A, NULL, 'ATS-124006', 'No', 'Position', '2025-01-01', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, effective_to, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :eMgr, '2025-01-01', NULL, :hq, :dept, :desig, NULL),
  (:A, :eNow, '2025-01-01', NULL, :hq, :dept, :desig, :eMgr),
  (:A, :ePast, '2025-01-01', current_date - 10, :hq, :dept, :desig, :eMgr),
  (:A, :ePast, current_date - 10, NULL, :hq, :dept, :desig, NULL),
  (:A, :eNext, '2025-01-01', current_date + 10, :hq, :dept, :desig, NULL),
  (:A, :eNext, current_date + 10, NULL, :hq, :dept, :desig, :eMgr),
  (:A, :ePune, '2025-01-01', NULL, :pune, :dept, :desig, NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000124d01', :A, 'leave_viewer_cxxiv', 'Leave viewer', false, false),
  ('00000000-0000-7000-8000-000000124d04', :A, 'leave_viewer_priv_cxxiv', 'Privileged leave viewer', false, true);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000124d01', 'leave.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000124d04', 'leave.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000124d02', :A, :uAll, '00000000-0000-7000-8000-000000124d01', true, :uAll),
  ('00000000-0000-7000-8000-000000124d03', :A, :uBr, '00000000-0000-7000-8000-000000124d01', false, :uAll),
  ('00000000-0000-7000-8000-000000124d05', :A, :uPriv, '00000000-0000-7000-8000-000000124d04', true, :uAll);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000124d03', :pune);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAll, sha256(convert_to(repeat('a1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('b2', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMgr, sha256(convert_to(repeat('c3', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uEmp, sha256(convert_to(repeat('d4', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  -- Privileged (requires_two_step) and not two-step verified: holds no permission (11.5).
  (:A, :uPriv, sha256(convert_to(repeat('e5', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:lt, :A, 'R124', 'Casual leave 124', true, 12);
INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days) VALUES
  (:A, :eMgr, :lt, '2026-03-02', '2026-03-02', 1),
  (:A, :eNow, :lt, '2026-03-03', '2026-03-03', 1),
  (:A, :ePast, :lt, '2026-03-04', '2026-03-04', 1),
  (:A, :eNext, :lt, '2026-03-05', '2026-03-05', 1),
  (:A, :ePune, :lt, '2026-03-06', '2026-03-06', 1),
  (:A, :eNone, :lt, '2026-03-09', '2026-03-09', 1);

-- Runs a query as acube_app bound to a session; its single text result, or 'error ' and SQLSTATE.
CREATE FUNCTION pg_temp.as_user(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query INTO v;
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
\set seen '$q$SELECT string_agg(e.employee_code, '','' ORDER BY e.employee_code) FROM leave_requests r JOIN employees e ON e.id = r.employee_id WHERE r.leave_type_id = ''00000000-0000-7000-8000-000000124c01''$q$'

SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('a1', 32), :seen),
  'ATS-124001,ATS-124002,ATS-124003,ATS-124004,ATS-124005,ATS-124006', 'an all-branch leave.view holder sees every request, including one of an employee with no current position');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('b2', 32), :seen), 'ATS-124005', 'a branch-scoped holder sees only their branch''s');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('c3', 32), :seen), 'ATS-124001,ATS-124002',
  'a manager sees their own and their current report''s, not a past or future report''s');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('d4', 32), :seen), 'ATS-124005', 'an employee sees their own');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('e5', 32), :seen), NULL, 'an all-branch holder of a two-step role without a verified session sees none');

SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('c3', 32), $q$SELECT string_agg(x::text, ',') FROM app.bound_user_reports() x$q$),
  '00000000-0000-7000-8000-000000124e02', 'bound_user_reports is the current direct reports');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('c3', 32),
  $q$SELECT count(*)::text FROM employees e WHERE app.bound_user_manages_employee(e.id) IS DISTINCT FROM (e.id IN (SELECT app.bound_user_reports()))$q$),
  '0', 'bound_user_reports agrees with bound_user_manages_employee for every employee');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('d4', 32), $q$SELECT count(*)::text FROM app.bound_user_reports()$q$),
  '0', 'someone who manages nobody has no reports');

-- The premise of every once-per-statement check: each changed table's rows belong to an employee of
-- the same company, through a composite foreign key (tenant_id, employee_id) to employees.
SELECT pg_temp.assert_eq((
  SELECT string_agg(t, ',' ORDER BY t) FROM unnest(string_to_array('appraisals,attendance_corrections,attendance_flags,attendance_punches,employee_aadhaar,employee_bank_accounts,employee_change_requests,employee_pt_exemptions,employee_statutory_numbers,employee_tax_ids,exit_cases,leave_adjustments,leave_refusals,leave_requests,leave_year_closing_lines,timesheet_entries,timesheet_weeks,work_from_home_requests', ',')) t
   WHERE NOT EXISTS (
     SELECT 1 FROM pg_constraint c
      WHERE c.conrelid = ('public.' || t)::regclass AND c.contype = 'f' AND c.confrelid = 'public.employees'::regclass
        AND (SELECT array_agg(a.attname::text ORDER BY k.n) FROM unnest(c.conkey) WITH ORDINALITY k(attnum, n)
               JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) = ARRAY['tenant_id', 'employee_id']
        AND c.convalidated AND NOT c.condeferrable
        AND (SELECT a.attnotnull FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attname = 'employee_id'))),
  NULL, 'every changed table ties its employee (NOT NULL) to the same company by a validated, immediate foreign key');
SELECT pg_temp.assert_eq((
  SELECT count(*)::text FROM pg_policies WHERE schemaname = 'public' AND cmd = 'SELECT' AND permissive = 'RESTRICTIVE' AND qual LIKE '%SELECT app.bound_user_all_scope(%'
     AND tablename = ANY (string_to_array('appraisals,attendance_corrections,attendance_flags,attendance_punches,employee_aadhaar,employee_bank_accounts,employee_change_requests,employee_pt_exemptions,employee_statutory_numbers,employee_tax_ids,exit_cases,leave_adjustments,leave_refusals,leave_requests,leave_year_closing_lines,timesheet_entries,timesheet_weeks,work_from_home_requests', ','))), '18', 'each changed select policy has its once-per-statement check');

-- bound_user_covered_employees(code) is exactly bound_user_covers_employee(code, e) for every
-- employee, for an all-branch holder, a branch-scoped holder, a manager and an employee, for a
-- code they hold and one they do not.
\set agree '$q$SELECT count(*)::text FROM employees e, unnest(ARRAY[''leave.view'', ''leave.manage'', ''attendance.view'']) c WHERE app.bound_user_covers_employee(c, e.id) IS DISTINCT FROM (e.id IN (SELECT app.bound_user_covered_employees(c)))$q$'
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('a1', 32), :agree), '0', 'bound_user_covered_employees agrees with bound_user_covers_employee for an all-branch holder');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('b2', 32), :agree), '0', 'bound_user_covered_employees agrees with bound_user_covers_employee for a branch-scoped holder');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('c3', 32), :agree), '0', 'bound_user_covered_employees agrees with bound_user_covers_employee for a manager');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('d4', 32), :agree), '0', 'bound_user_covered_employees agrees with bound_user_covers_employee for an employee');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('b2', 32), $q$SELECT count(*)::text FROM app.bound_user_covered_employees('leave.view')$q$),
  '1', 'a branch-scoped holder covers only the employee in their branch');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('a1', 32),
  $q$SELECT ((SELECT count(*) FROM app.bound_user_covered_employees('leave.view')) = (SELECT count(*) FROM employees))::text$q$),
  'true', 'an all-branch holder covers every employee of the company');
\set own '$q$SELECT count(*)::text FROM employees e WHERE app.bound_user_is_employee(e.id) IS DISTINCT FROM (e.id IN (SELECT app.bound_user_employees()))$q$'
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('c3', 32), :own), '0', 'bound_user_employees agrees with bound_user_is_employee for a manager');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('a1', 32), :own), '0', 'bound_user_employees agrees with bound_user_is_employee for someone with no employee record');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('d4', 32), $q$SELECT string_agg(x::text, ',') FROM app.bound_user_employees() x$q$),
  '00000000-0000-7000-8000-000000124e05', 'bound_user_employees is the bound user''s own employee record');
SELECT pg_temp.assert_true((SELECT qual LIKE '%SELECT app.bound_user_all_scope(''exits.manage''::text)%' FROM pg_policies
  WHERE tablename = 'exit_cases' AND policyname = 'exit_cases_select'), 'exit_cases checks exits.manage once per statement');
\set covered '$q$SELECT count(*)::text FROM app.bound_user_covered_employees(''leave.view'')$q$'
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('e5', 32), :covered), '0', 'a two-step role without a verified session covers nobody');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('e5', 32), :agree), '0', 'bound_user_covered_employees agrees with bound_user_covers_employee without two-step');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('a1', 32),
  $q$SELECT ('00000000-0000-7000-8000-000000124e06'::uuid IN (SELECT app.bound_user_covered_employees('leave.view')))::text$q$),
  'true', 'an all-branch holder covers an employee with no current position');
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('b2', 32),
  $q$SELECT ('00000000-0000-7000-8000-000000124e06'::uuid IN (SELECT app.bound_user_covered_employees('leave.view')))::text$q$),
  'false', 'a branch-scoped holder does not cover an employee with no current position');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.bound_user_covered_employees('leave.view')), '0', 'with no bound session the covered set is empty');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.bound_user_employees()), '0', 'with no bound session the own-record set is empty');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.bound_user_reports()), '0', 'with no bound session the reports set is empty');
