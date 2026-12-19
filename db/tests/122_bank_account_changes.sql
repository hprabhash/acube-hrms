-- IMP-220 (KL-83): bank accounts after they are added. HR verifies (once, never undone) and
-- closes (with a reason, never the primary, final) accounts; the recorded actor is the current
-- user; nobody bound writes their own record's accounts; unbound writers are not checked.
-- Red first: before 00099 the columns do not exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set dept '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set asha '''00000000-0000-7000-8000-0000000000a1'''
\set eAsha '''00000000-0000-7000-8000-0000000000a5'''
\set hr '''00000000-0000-7000-8000-000000122a01'''
\set eHr '''00000000-0000-7000-8000-000000122a02'''
\set pri '''00000000-0000-7000-8000-000000122b01'''
\set sec '''00000000-0000-7000-8000-000000122b02'''
\set third '''00000000-0000-7000-8000-000000122b03'''
\set own '''00000000-0000-7000-8000-000000122b04'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:hr, :A, 'hr-122@tenant-a.example', 'Hema HR', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:eHr, :A, :hr, 'ATS-000122', 'Hema', 'HR', '2026-01-01', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :eAsha, '2026-01-05', :hq, :dept, :desig),
  (:A, :eHr, '2026-01-01', :hq, :dept, :desig);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000122c01', :A, 'bank_manager_xii', 'Bank manager', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000122c01', 'employees.bank.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :hr, '00000000-0000-7000-8000-000000122c01', true, :hr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :hr, sha256(convert_to(repeat('12', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary) VALUES
  (:pri, :A, :eAsha, 'Asha A', '\x00', '1111', 'HDFC0001234', true),
  (:sec, :A, :eAsha, 'Asha A', '\x00', '2222', 'HDFC0001234', false),
  (:third, :A, :eAsha, 'Asha A', '\x00', '3333', 'HDFC0001234', false),
  (:own, :A, :eHr, 'Hema HR', '\x00', '4444', 'HDFC0001234', true);

-- Runs one statement as acube_app bound to a session; 'ok', or 'error ' and the SQLSTATE.
-- Unlike test 50's helper it keeps the change, so a later step sees it.
CREATE FUNCTION pg_temp.run_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text := 'ok';
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query;
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
\set H 'repeat(''12'', 32)'

-- Verify: once, by the current user only.
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$UPDATE employee_bank_accounts SET verified_at = now(), verified_by = %L WHERE id = %L$q$, :hr, :sec)),
  'ok', 'HR verifies another person''s account');
SELECT pg_temp.assert_eq((SELECT verified_by::text FROM employee_bank_accounts WHERE id = :sec), :hr, 'the verification is recorded with its actor');
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$UPDATE employee_bank_accounts SET verified_at = NULL, verified_by = NULL WHERE id = %L$q$, :sec)),
  'error ACB04', 'verification is not undone');
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$UPDATE employee_bank_accounts SET verified_at = now(), verified_by = %L WHERE id = %L$q$, :asha, :pri)),
  'error ACB04', 'verified_by names only the current user');

-- Close: never the primary; a reason; final.
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$UPDATE employee_bank_accounts SET closed_at = now(), closed_by = %L, close_reason = 'Wrong number' WHERE id = %L$q$, :hr, :pri)),
  'error 23514', 'the primary account is not closed');
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$UPDATE employee_bank_accounts SET closed_at = now(), closed_by = %L WHERE id = %L$q$, :hr, :sec)),
  'error 23514', 'closing needs a reason');
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$UPDATE employee_bank_accounts SET closed_at = now(), closed_by = %L, close_reason = 'Account closed at the bank' WHERE id = %L$q$, :hr, :sec)),
  'ok', 'HR closes a non-primary account with a reason');
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$UPDATE employee_bank_accounts SET is_primary = true WHERE id = %L$q$, :sec)),
  'error ACB04', 'a closed account does not change again (not made primary)');
SELECT pg_temp.assert_eq((SELECT closed_by::text || ' ' || close_reason FROM employee_bank_accounts WHERE id = :sec),
  :hr || ' Account closed at the bank', 'the closing is recorded');
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$UPDATE employee_bank_accounts SET closed_at = now(), closed_by = %L, close_reason = 'x' WHERE id = %L$q$, :asha, :third)),
  'error ACB04', 'closed_by names only the current user');
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, closed_at, close_reason)
  VALUES (%L, %L, 'Asha A', '\x00', '5555', 'HDFC0001234', now(), 'x')$q$, :A, :eAsha)),
  'error ACB04', 'a new account is open');

-- Making another account primary is still the plain is_primary move.
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$UPDATE employee_bank_accounts SET is_primary = (id = %L) WHERE employee_id = %L AND closed_at IS NULL$q$, :third, :eAsha)),
  'ok', 'HR moves the primary to another open account');
SELECT pg_temp.assert_eq((SELECT string_agg(account_number_last4, ',') FROM employee_bank_accounts WHERE employee_id = :eAsha AND is_primary),
  '3333', 'one primary, the new one');

-- Nobody bound writes their own record's accounts.
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$UPDATE employee_bank_accounts SET verified_at = now(), verified_by = %L WHERE id = %L$q$, :hr, :own)),
  'error 42501', 'HR does not verify their own account');
SELECT pg_temp.assert_eq(pg_temp.run_as(:H, format($q$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc)
  VALUES (%L, %L, 'Hema HR', '\x00', '6666', 'HDFC0001234')$q$, :A, :eHr)),
  'error 42501', 'HR does not add an account to their own record');

-- Unbound writers (seeding, migrations) are not checked.
UPDATE employee_bank_accounts SET verified_at = now() WHERE id = :own;
SELECT pg_temp.assert_true((SELECT verified_at IS NOT NULL FROM employee_bank_accounts WHERE id = :own), 'an unbound writer is not checked');

\echo PASS 122_bank_account_changes
