-- S11 migration 00022 (IMP-064): client, project and assignment writes within the caller's
-- scope (all branches = all; branch-limited = projects the caller manages), billing rates
-- for all-scope billing holders only, no deletes, fixed fields unchanged. Red first: before
-- 00022 any user of the company reads every rate and writes every row. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set dept '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uAll '''00000000-0000-7000-8000-000000000e01'''
\set uPm '''00000000-0000-7000-8000-000000000e02'''
\set uBill '''00000000-0000-7000-8000-000000000e03'''
\set uBillBr '''00000000-0000-7000-8000-000000000e04'''
\set ePm '''00000000-0000-7000-8000-000000000e05'''
\set cl '''00000000-0000-7000-8000-000000000e06'''
\set pMine '''00000000-0000-7000-8000-000000000e07'''
\set pOther '''00000000-0000-7000-8000-000000000e08'''
\set aMine '''00000000-0000-7000-8000-000000000e09'''
\set aOther '''00000000-0000-7000-8000-000000000e0a'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'pm-all@tenant-a.example', 'Projects all', 'active'),
  (:uPm, :A, 'pm-own@tenant-a.example', 'Project manager', 'active'),
  (:uBill, :A, 'bill@tenant-a.example', 'Billing all', 'active'),
  (:uBillBr, :A, 'bill-branch@tenant-a.example', 'Billing branch', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, user_id) VALUES
  (:ePm, :A, 'ATS-000095', 'Project', 'Manager', '2026-01-01', :uPm);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000e10', :A, 'pm_test', 'PM test', false, false),
  ('00000000-0000-7000-8000-000000000e11', :A, 'bill_test', 'Billing test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000e10', 'projects.master.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000e10', 'projects.assignments.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000e11', 'projects.billing.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000e12', :A, :uAll, '00000000-0000-7000-8000-000000000e10', true, :uAll),
  ('00000000-0000-7000-8000-000000000e13', :A, :uPm, '00000000-0000-7000-8000-000000000e10', false, :uAll),
  ('00000000-0000-7000-8000-000000000e14', :A, :uBill, '00000000-0000-7000-8000-000000000e11', true, :uAll),
  ('00000000-0000-7000-8000-000000000e15', :A, :uBillBr, '00000000-0000-7000-8000-000000000e11', false, :uAll);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-000000000e13', :hq), (:A, '00000000-0000-7000-8000-000000000e15', :hq);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAll, sha256(convert_to(repeat('f', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPm, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBill, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBillBr, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO clients (id, tenant_id, code, name) VALUES (:cl, :A, 'CLX', 'Client X');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable, manager_employee_id) VALUES
  (:pMine, :A, :cl, 'PMINE', 'Mine', '2026-01-01', true, :ePm),
  (:pOther, :A, :cl, 'POTHER', 'Other', '2026-01-01', true, NULL);
INSERT INTO project_assignments (id, tenant_id, project_id, employee_id, start_date, allocation_percent, billable) VALUES
  (:aMine, :A, :pMine, :asha, '2026-01-01', 50, true),
  (:aOther, :A, :pOther, :asha, '2026-01-01', 50, true);
INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, hourly_rate, currency) VALUES
  (:A, :aMine, '2026-01-01', 1500, 'INR');

CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    IF tok <> 'unbound' THEN
      PERFORM app.bind_session(tok);
    END IF;
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
CREATE FUNCTION pg_temp.updated(tok text, stmt text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.value_as(tok, 'WITH u AS (' || stmt || ' RETURNING 1) SELECT count(*)::text FROM u')
$$;

-- Clients: all scope only.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('f', 64), format($q$INSERT INTO clients (tenant_id, code, name) VALUES (%L, 'CLY', 'Y') RETURNING code$q$, :A)), 'CLY', 'all scope creates a client');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO clients (tenant_id, code, name) VALUES (%L, 'CLZ', 'Z') RETURNING code$q$, :A)), 'error 42501', 'project scope cannot create a client');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('7', 64), $q$UPDATE clients SET name = 'X2'$q$), '0', 'nor change one');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('f', 64), $q$UPDATE clients SET code = 'CLW'$q$), 'error 42501', 'a client code never changes');

-- Projects: project scope covers projects the caller manages.
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('7', 64), $q$UPDATE projects SET name = 'Mine 2'$q$), '1', 'project scope changes only its own project');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('f', 64), $q$UPDATE projects SET name = 'Renamed'$q$), '2', 'all scope changes every project');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO projects (tenant_id, client_id, code, name, start_date, manager_employee_id) VALUES (%L, %L, 'PNEW', 'N', '2026-01-01', %L) RETURNING code$q$, :A, :cl, :ePm)), 'PNEW', 'project scope creates a project it manages');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO projects (tenant_id, client_id, code, name, start_date) VALUES (%L, %L, 'PNEW', 'N', '2026-01-01') RETURNING code$q$, :A, :cl)), 'error 42501', 'but not one it does not manage');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('7', 64), format($q$UPDATE projects SET manager_employee_id = NULL WHERE id = %L$q$, :pMine)), 'error 42501', 'nor hand its project out of its scope');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('f', 64), $q$UPDATE projects SET code = 'PZ'$q$), 'error 42501', 'a project code never changes');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('f', 64), $q$UPDATE projects SET client_id = client_id$q$), 'error 42501', 'nor its client');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('8', 64), $q$UPDATE projects SET name = 'X'$q$), '0', 'without the permission nothing changes');

-- Assignments.
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('7', 64), $q$UPDATE project_assignments SET allocation_percent = 40$q$), '1', 'project scope changes assignments of its project only');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable) VALUES (%L, %L, %L, '2027-01-01', 10, false) RETURNING 'ok'$q$, :A, :pOther, :asha)), 'error 42501', 'and assigns to its projects only');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('f', 64), $q$UPDATE project_assignments SET employee_id = employee_id$q$), 'error 42501', 'an assignment''s employee never changes');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('f', 64), $q$DELETE FROM project_assignments$q$), 'error 42501', 'assignments are never deleted');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('f', 64), $q$DELETE FROM projects$q$), 'error 42501', 'nor projects');

-- Billing rates.
CREATE FUNCTION pg_temp.rates(tok text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.value_as(tok, 'SELECT count(*)::text FROM project_assignment_rates')
$$;
SELECT pg_temp.assert_eq(pg_temp.rates(repeat('8', 64)), '1', 'an all-scope billing holder reads rates');
SELECT pg_temp.assert_eq(pg_temp.rates(repeat('9', 64)), '0', 'a branch-limited one does not');
SELECT pg_temp.assert_eq(pg_temp.rates(repeat('f', 64)), '0', 'nor a project manager');
SELECT pg_temp.assert_eq(pg_temp.rates(repeat('a', 64)), '0', 'nor an employee');
SELECT pg_temp.assert_eq(pg_temp.rates('unbound'), '0', 'nor an unbound caller');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('8', 64), format($q$INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, hourly_rate, currency) VALUES (%L, %L, '2026-01-01', 900, 'INR') RETURNING 'ok'$q$, :A, :aOther)), 'ok', 'the billing manager sets a rate');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('9', 64), format($q$INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, hourly_rate, currency) VALUES (%L, %L, '2026-01-01', 900, 'INR') RETURNING 'ok'$q$, :A, :aOther)), 'error 42501', 'not a branch-limited one');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('8', 64), $q$UPDATE project_assignment_rates SET effective_to = '2026-06-01'$q$), '1', 'the open rate is ended');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('8', 64), $q$UPDATE project_assignment_rates SET hourly_rate = 1$q$), 'error 42501', 'a rate amount never changes');
SELECT pg_temp.assert_eq(pg_temp.updated(repeat('8', 64), $q$DELETE FROM project_assignment_rates$q$), 'error 42501', 'nor is a rate deleted');
