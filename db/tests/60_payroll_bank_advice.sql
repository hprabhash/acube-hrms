-- Migration 00032 (IMP-088): the bank advice of an approved payroll run. One advice a run,
-- made by a run manager only once the run is approved; its payments are written in the same
-- transaction as the advice and never later; neither is ever changed or removed; finance
-- sees that an advice exists but not its payments; another company sees nothing.
-- Red first: before 00032 neither table exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uPay '''00000000-0000-7000-8000-000000000f81'''
\set uFin '''00000000-0000-7000-8000-000000000f82'''
\set rPay '''00000000-0000-7000-8000-000000000f83'''
\set rFin '''00000000-0000-7000-8000-000000000f84'''
\set run '''00000000-0000-7000-8000-000000000f85'''
\set draft '''00000000-0000-7000-8000-000000000f86'''
\set acct '''00000000-0000-7000-8000-000000000f87'''
\set adv '''00000000-0000-7000-8000-000000000f88'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'ba-pay@tenant-a.example', 'Payroll', 'active'),
  (:uFin, :A, 'ba-fin@tenant-a.example', 'Finance', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  (:rPay, :A, 'bank_advice_test', 'Bank advice test', false, false),
  (:rFin, :A, 'bank_advice_view_test', 'Bank advice view test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :rPay, 'payroll.runs.manage', 'use'), (:A, :rFin, 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000f89', :A, :uPay, :rPay, true, :uPay),
  ('00000000-0000-7000-8000-000000000f8a', :A, :uFin, :rFin, true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uFin, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  (:run, :A, '2026-11-01', '2026-11-30', 'approved', now(), :uPay, now(), :uFin);
INSERT INTO payroll_runs (id, tenant_id, period, pay_date) VALUES (:draft, :A, '2026-12-01', '2026-12-31');
INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
  VALUES (:acct, :A, :asha, 'Asha A', '\x00', '1234', 'HDFC0001234', true);
-- Asha's computed line in the approved run, written past its lock and the salary key (a
-- fixture): since 00033 a payment must be the net pay of the employee's line.
SET session_replication_role = replica;
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net)
  VALUES (:A, :run, :asha, '00000000-0000-7000-8000-000000000f8f', 30, 30, 100000, 100000, 3200, 96800);
SET session_replication_role = origin;

-- Runs query as a bound acube_app session and returns its result or 'error <SQLSTATE>'.
CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
-- An export as the application makes it: the advice, then its payment, in one transaction.
CREATE FUNCTION pg_temp.export_as(tok text, advice uuid, run uuid, ref text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  INSERT INTO payroll_bank_advices (tenant_id, id, run_id, reference)
    VALUES ('00000000-0000-7000-8000-00000000000a', advice, run, ref);
  INSERT INTO payroll_bank_advice_payments (tenant_id, advice_id, employee_id, bank_account_id, amount)
    VALUES ('00000000-0000-7000-8000-00000000000a', advice, '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-000000000f87', 96800);
  RESET ROLE;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
-- The owner's attempt, past grants and policies: only the triggers stand in the way.
CREATE FUNCTION pg_temp.as_owner(query text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE query;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN 'error ' || SQLSTATE;
END
$$;

-- Making it: a run manager, an approved run, a well-formed reference.
SELECT pg_temp.assert_eq(pg_temp.export_as(repeat('9', 64), :adv, :run, 'SAL-202611-0000F888'), 'error 42501', 'finance makes no advice');
SELECT pg_temp.assert_eq(pg_temp.export_as(repeat('7', 64), :adv, :draft, 'SAL-202612-0000F888'), 'error 42501', 'a draft run has no advice');
SELECT pg_temp.assert_eq(pg_temp.export_as(repeat('7', 64), :adv, :run, 'November salaries'), 'error 23514', 'a reference has the batch form');
SELECT pg_temp.assert_eq(pg_temp.export_as(repeat('7', 64), :adv, :run, 'SAL-202611-0000F888'), 'ok', 'payroll exports the approved run');
SELECT pg_temp.assert_eq(pg_temp.export_as(repeat('7', 64), '00000000-0000-7000-8000-000000000f8b', :run, 'SAL-202611-0000F88B'), 'error 23505', 'one advice a run');
SELECT pg_temp.assert_eq((SELECT created_by::text FROM payroll_bank_advices WHERE id = :adv), '00000000-0000-7000-8000-000000000f81', 'the advice records who exported it');

-- Its payments: written with the advice only, never added later.
CREATE FUNCTION pg_temp.export_other(tok text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  INSERT INTO payroll_bank_advices (tenant_id, id, run_id, reference)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000f8c', '00000000-0000-7000-8000-000000000f8d', 'SAL-202610-0000F88C');
  -- Asha's account, paid to someone else.
  INSERT INTO payroll_bank_advice_payments (tenant_id, advice_id, employee_id, bank_account_id, amount)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000f8c', '00000000-0000-7000-8000-000000000f8e', '00000000-0000-7000-8000-000000000f87', 1);
  RESET ROLE;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
  VALUES ('00000000-0000-7000-8000-000000000f8e', :A, 'ATS-000097', 'Other', 'Payee', '2025-01-06', 'active');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  ('00000000-0000-7000-8000-000000000f8d', :A, '2026-10-01', '2026-10-31', 'approved', now(), :uPay, now(), :uFin);
SELECT pg_temp.assert_eq(pg_temp.export_other(repeat('7', 64)), 'error 23503', 'a payment goes only to the paid employee''s own account');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('7', 64), format($q$INSERT INTO payroll_bank_advice_payments (tenant_id, advice_id, employee_id, bank_account_id, amount) VALUES (%L, %L, '00000000-0000-7000-8000-0000000000a6', %L, 1) RETURNING 'ok'$q$, :A, :adv, :acct)), 'error 42501', 'no payment is added to an earlier advice');

-- Reading: finance sees the advice, not its payments; another company sees neither.
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('9', 64), 'SELECT count(*)::text FROM payroll_bank_advices'), '1', 'finance sees that the run was exported');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('9', 64), 'SELECT count(*)::text FROM payroll_bank_advice_payments'), '0', 'but not its payments');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('7', 64), 'SELECT amount::text FROM payroll_bank_advice_payments'), '96800.00', 'payroll reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), 'SELECT (SELECT count(*) FROM payroll_bank_advices) + (SELECT count(*) FROM payroll_bank_advice_payments)'), '0', 'another company reads nothing');

-- Never changed or removed: not by the application, not even by the owner.
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('7', 64), format($q$UPDATE payroll_bank_advice_payments SET amount = 1 WHERE advice_id = %L RETURNING 'ok'$q$, :adv)), 'error 42501', 'payroll changes no amount');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('7', 64), format($q$DELETE FROM payroll_bank_advices WHERE id = %L RETURNING 'ok'$q$, :adv)), 'error 42501', 'nor removes an advice');
SELECT pg_temp.assert_eq(pg_temp.as_owner(format($q$UPDATE payroll_bank_advice_payments SET bank_account_id = bank_account_id WHERE advice_id = %L$q$, :adv)), 'error P0001', 'the owner changes no payment');
SELECT pg_temp.assert_eq(pg_temp.as_owner(format($q$DELETE FROM payroll_bank_advices WHERE id = %L$q$, :adv)), 'error P0001', 'nor removes an advice');
SELECT pg_temp.assert_eq(pg_temp.as_owner('TRUNCATE payroll_bank_advice_payments'), 'error P0001', 'nor empties the payments');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM payroll_bank_advice_payments), '1', 'the payment is still there');
