-- S6a migration 00019 (IMP-061): app.current_user_covers_employee(code, employee) is the
-- read scope of an employee record (contract scopes branch and all): the bound user may use
-- the code now (the 11.5 two-step rule included) through a grant for all branches or for
-- the branch of the employee's position in effect on the company's business date. An
-- employee of another company, or one without a position in effect, is covered only by an
-- all-branch grant or not at all. Red first: before 00019 the function does not exist.
-- Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set vall '''00000000-0000-7000-8000-000000000b71'''
\set vbr '''00000000-0000-7000-8000-000000000b72'''
\set none '''00000000-0000-7000-8000-000000000b73'''
\set priv '''00000000-0000-7000-8000-000000000b74'''
\set pune '''00000000-0000-7000-8000-000000000b76'''
\set eHere '''00000000-0000-7000-8000-0000000000a5'''
\set ePune '''00000000-0000-7000-8000-000000000b77'''
\set eLater '''00000000-0000-7000-8000-000000000b78'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:vall, :A, 'records-all@tenant-a.example', 'Records all', 'active'),
  (:vbr, :A, 'records-branch@tenant-a.example', 'Records branch', 'active'),
  (:none, :A, 'records-none@tenant-a.example', 'Records none', 'active'),
  (:priv, :A, 'records-priv@tenant-a.example', 'Records privileged', 'active');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:pune, :A, 'PUN', 'Pune');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date) VALUES
  (:ePune, :A, 'ATS-000081', 'In', 'Pune', '2026-01-01'),
  (:eLater, :A, 'ATS-000082', 'Starts', 'Later', '2026-01-01');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :eHere, '2026-01-05', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'),
  (:A, :ePune, '2026-01-01', :pune, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'),
  -- Only a position that starts in the future: nothing is in effect today.
  (:A, :eLater, current_date + 400, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000b79', :A, 'records_viewer', 'Records viewer', false, false),
  ('00000000-0000-7000-8000-000000000b7c', :A, 'records_priv', 'Records privileged', false, true);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000b79', 'employees.records.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000000b7c', 'employees.records.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000b7a', :A, :vall, '00000000-0000-7000-8000-000000000b79', true, :vall),
  ('00000000-0000-7000-8000-000000000b7b', :A, :vbr, '00000000-0000-7000-8000-000000000b79', false, :vall),
  ('00000000-0000-7000-8000-000000000b7d', :A, :priv, '00000000-0000-7000-8000-000000000b7c', true, :vall);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-000000000b7b', '00000000-0000-7000-8000-0000000000a2');
-- Sessions; the privileged user's is not two-step verified.
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :vall, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :vbr, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :none, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :priv, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- Runs a query as acube_app bound to a session; returns its single text value, or the SQLSTATE.
CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;

CREATE FUNCTION pg_temp.covers(tok text, emp text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.value_as(tok, format($q$SELECT app.current_user_covers_employee('employees.records.view', %L)::text$q$, emp))
$$;

SELECT pg_temp.assert_eq(pg_temp.covers(repeat('5', 64), :eHere), 'true', 'all-branch grant covers the head office');
SELECT pg_temp.assert_eq(pg_temp.covers(repeat('5', 64), :ePune), 'true', 'all-branch grant covers another branch');
SELECT pg_temp.assert_eq(pg_temp.covers(repeat('5', 64), :eLater), 'true', 'all-branch grant covers someone without a position today');
SELECT pg_temp.assert_eq(pg_temp.covers(repeat('6', 64), :eHere), 'true', 'branch grant covers its branch');
SELECT pg_temp.assert_eq(pg_temp.covers(repeat('6', 64), :ePune), 'false', 'branch grant does not cover another branch');
SELECT pg_temp.assert_eq(pg_temp.covers(repeat('6', 64), :eLater), 'false', 'branch grant does not follow a future position');
SELECT pg_temp.assert_eq(pg_temp.covers(repeat('7', 64), :eHere), 'false', 'no grant covers nobody');
SELECT pg_temp.assert_eq(pg_temp.covers(repeat('8', 64), :eHere), 'false', 'a privileged user without two-step holds nothing (11.5)');
SELECT pg_temp.assert_eq(pg_temp.covers(repeat('5', 64), '00000000-0000-7000-8000-0000000000b5'), 'false', 'another company''s employee is never covered');
SELECT pg_temp.assert_eq((SELECT pg_temp.value_as('unbound', $$SELECT app.current_user_covers_employee('employees.records.view', '00000000-0000-7000-8000-0000000000a5')::text$$)) LIKE 'error %', true, 'an unbound caller gets an error');
