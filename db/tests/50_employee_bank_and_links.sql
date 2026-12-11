-- S6b migration 00020 (IMP-062): bank accounts within the caller's branch scope, and
-- employee account links. Red first: before 00020 any user of the company reads and writes
-- every account, and app.admin_link_employee_user does not exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set pune '''00000000-0000-7000-8000-000000000c76'''
\set dept '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set vall '''00000000-0000-7000-8000-000000000c71'''
\set mbr '''00000000-0000-7000-8000-000000000c72'''
\set none '''00000000-0000-7000-8000-000000000c73'''
\set eHere '''00000000-0000-7000-8000-0000000000a5'''
\set ePune '''00000000-0000-7000-8000-000000000c77'''
\set eNew '''00000000-0000-7000-8000-000000000c78'''
\set invited '''00000000-0000-7000-8000-000000000c79'''
\set invited2 '''00000000-0000-7000-8000-000000000c7a'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:vall, :A, 'bank-all@tenant-a.example', 'Bank all', 'active'),
  (:mbr, :A, 'bank-branch@tenant-a.example', 'Bank branch', 'active'),
  (:none, :A, 'bank-none@tenant-a.example', 'Bank none', 'active'),
  (:invited, :A, 'new-joiner@tenant-a.example', 'New Joiner', 'invited'),
  (:invited2, :A, 'other-joiner@tenant-a.example', 'Other Joiner', 'invited');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:pune, :A, 'PUN', 'Pune');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date) VALUES
  (:ePune, :A, 'ATS-000091', 'In', 'Pune', '2026-01-01'),
  (:eNew, :A, 'ATS-000092', 'New', 'Joiner', '2026-01-01');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :eHere, '2026-01-05', :hq, :dept, :desig),
  (:A, :ePune, '2026-01-01', :pune, :dept, :desig),
  (:A, :eNew, '2026-01-01', :hq, :dept, :desig);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000c80', :A, 'bank_viewer', 'Bank viewer', false, false),
  ('00000000-0000-7000-8000-000000000c81', :A, 'bank_manager', 'Bank manager', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000c80', 'employees.bank.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000000c81', 'employees.bank.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000c81', 'employees.invitations.create', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000c82', :A, :vall, '00000000-0000-7000-8000-000000000c80', true, :vall),
  ('00000000-0000-7000-8000-000000000c83', :A, :mbr, '00000000-0000-7000-8000-000000000c81', false, :vall);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000c83', :hq);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :vall, sha256(convert_to(repeat('c', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :mbr, sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :none, sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary) VALUES
  (:A, :eHere, 'Asha A', '\x00', '1111', 'HDFC0001234', true),
  (:A, :ePune, 'In Pune', '\x00', '2222', 'HDFC0001234', true);

-- Runs a statement as acube_app bound to a session, then rolls it back; returns its single
-- text value, or 'error ' and the SQLSTATE.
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

CREATE FUNCTION pg_temp.seen(tok text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.value_as(tok, $q$SELECT coalesce(string_agg(account_number_last4, ',' ORDER BY account_number_last4), '') FROM employee_bank_accounts$q$)
$$;

-- Reads.
SELECT pg_temp.assert_eq(pg_temp.seen(repeat('c', 64)), '1111,2222', 'an all-branch viewer sees every account');
SELECT pg_temp.assert_eq(pg_temp.seen(repeat('d', 64)), '1111', 'a branch manager sees their branch''s accounts only');
SELECT pg_temp.assert_eq(pg_temp.seen(repeat('e', 64)), '', 'without the permission nothing is seen');
SELECT pg_temp.assert_eq(pg_temp.seen('unbound'), '', 'an unbound caller sees nothing, without an error');

-- Writes.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('d', 64), format(
  $q$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc)
     VALUES (%L, %L, 'New Joiner', '\x00', '3333', 'ICIC0000001') RETURNING account_number_last4$q$, :A, :eNew)), '3333', 'a manager adds an account in scope');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('d', 64), format(
  $q$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc)
     VALUES (%L, %L, 'In Pune', '\x00', '4444', 'ICIC0000001') RETURNING account_number_last4$q$, :A, :ePune)), 'error 42501', 'not outside their branches');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('c', 64), format(
  $q$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc)
     VALUES (%L, %L, 'Asha A', '\x00', '5555', 'ICIC0000001') RETURNING account_number_last4$q$, :A, :eHere)), 'error 42501', 'a viewer cannot add');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('d', 64), format(
  $q$WITH u AS (UPDATE employee_bank_accounts SET is_primary = false WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :eHere)),
  '1', 'a manager moves the primary flag in scope');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('d', 64), format(
  $q$WITH u AS (UPDATE employee_bank_accounts SET is_primary = false WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :ePune)),
  '0', 'not outside their branches');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('d', 64), format(
  $q$WITH u AS (UPDATE employee_bank_accounts SET account_holder_name = 'X' WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :eHere)),
  'error 42501', 'nothing but the primary flag changes');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('d', 64), format(
  $q$WITH u AS (DELETE FROM employee_bank_accounts WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :eHere)),
  'error 42501', 'accounts are never deleted by the application');

-- Links.
CREATE FUNCTION pg_temp.link(tok text, emp text, usr text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.value_as(tok, format($q$SELECT app.admin_link_employee_user(%L, %L)::text || 'linked'$q$, emp, usr))
$$;
SELECT pg_temp.assert_eq(pg_temp.link(repeat('d', 64), :eNew, :invited), 'linked', 'an invited user is linked to an employee without an account');
SELECT pg_temp.assert_eq(pg_temp.link(repeat('d', 64), :ePune, :invited), 'error ACB04', 'not outside the caller''s branches');
SELECT pg_temp.assert_eq(pg_temp.link(repeat('c', 64), :eNew, :invited), 'error ACB04', 'not without employees.invitations.create');
SELECT pg_temp.assert_eq(pg_temp.link(repeat('d', 64), :eHere, :invited), 'error ACB04', 'not an employee who already has an account');
SELECT pg_temp.assert_eq(pg_temp.link(repeat('d', 64), :eNew, :mbr), 'error ACB04', 'never to an active account');
SELECT pg_temp.assert_eq(pg_temp.link(repeat('d', 64), :eNew, '00000000-0000-7000-8000-0000000000b1'), 'error ACB04', 'not another company''s user');
UPDATE employees SET user_id = :invited2 WHERE id = :ePune;
SELECT pg_temp.assert_eq(pg_temp.link(repeat('d', 64), :eNew, :invited2), 'error ACB04', 'not a user linked to another employee');
SELECT pg_temp.assert_eq(pg_temp.link('unbound', :eNew, :invited), 'error ACB04', 'not unbound');
