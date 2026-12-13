-- Migration 00033 (IMP-090): releasing a held salary after approval, and paying it in a later
-- batch of the run's bank advice. Only a payroll.runs.approve holder releases, never their own
-- salary, only a held line with pay due in an approved or paid run, and only when the employee
-- has a primary bank account; a release is never changed or removed. A bank payment is the
-- net pay of the employee's line, a held salary is paid only once released, and nobody is
-- paid twice in one run. Red first: before 00033 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uMgr '''00000000-0000-7000-8000-000000000fa1'''
\set uChk '''00000000-0000-7000-8000-000000000fa2'''
\set uFin '''00000000-0000-7000-8000-000000000fa3'''
\set run '''00000000-0000-7000-8000-000000000fa4'''
\set draft '''00000000-0000-7000-8000-000000000fa5'''
\set nila '''00000000-0000-7000-8000-000000000fa6'''
\set ravi '''00000000-0000-7000-8000-000000000fa7'''
\set kiran '''00000000-0000-7000-8000-000000000fa8'''
\set aAsha '''00000000-0000-7000-8000-000000000fa9'''
\set aNila '''00000000-0000-7000-8000-000000000faa'''
\set aKiran '''00000000-0000-7000-8000-000000000fab'''
\set sal '''00000000-0000-7000-8000-000000000fac'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'hr-mgr@tenant-a.example', 'Payroll', 'active'),
  (:uChk, :A, 'hr-chk@tenant-a.example', 'Checker', 'active'),
  (:uFin, :A, 'hr-fin@tenant-a.example', 'Finance', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000fb1', :A, 'release_mgr_test', 'Release manager test', false, false),
  ('00000000-0000-7000-8000-000000000fb2', :A, 'release_chk_test', 'Release checker test', false, false),
  ('00000000-0000-7000-8000-000000000fb3', :A, 'release_fin_test', 'Release finance test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000fb1', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000fb2', 'payroll.runs.approve', 'use'),
  (:A, '00000000-0000-7000-8000-000000000fb3', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000fb4', :A, :uMgr, '00000000-0000-7000-8000-000000000fb1', true, :uMgr),
  ('00000000-0000-7000-8000-000000000fb5', :A, :uChk, '00000000-0000-7000-8000-000000000fb2', true, :uMgr),
  ('00000000-0000-7000-8000-000000000fb6', :A, :uFin, '00000000-0000-7000-8000-000000000fb3', true, :uMgr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uChk, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uFin, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:nila, :A, 'ATS-000091', 'Nila', 'Held', '2025-01-06', 'active'),
  (:ravi, :A, 'ATS-000092', 'Ravi', 'Unbanked', '2025-01-06', 'active'),
  (:kiran, :A, 'ATS-000093', 'Kiran', 'Held', '2025-01-06', 'active');
INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary) VALUES
  (:aAsha, :A, :asha, 'Asha A', '\x00', '1234', 'HDFC0001234', true),
  (:aNila, :A, :nila, 'Nila Held', '\x00', '2222', 'HDFC0001234', true),
  (:aKiran, :A, :kiran, 'Kiran Held', '\x00', '3333', 'HDFC0001234', true);
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  (:run, :A, '2026-11-01', '2026-11-30', 'approved', now(), :uMgr, now(), :uChk);
INSERT INTO payroll_runs (id, tenant_id, period, pay_date) VALUES (:draft, :A, '2026-12-01', '2026-12-31');
-- Computed lines of the approved run, written past its lock and the salary key (a fixture).
SET session_replication_role = replica;
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net, held) VALUES
  (:A, :run, :asha, :sal, 30, 30, 100000, 100000, 3200, 96800, false),
  (:A, :run, :nila, :sal, 30, 30, 30000, 30000, 1800, 28200, true),
  (:A, :run, :ravi, :sal, 30, 30, 20000, 20000, 1200, 18800, true),
  (:A, :run, :kiran, :sal, 30, 30, 25000, 25000, 1500, 23500, true),
  (:A, :draft, :nila, :sal, 31, 31, 30000, 30000, 1800, 28200, true);
SET session_replication_role = origin;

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
CREATE FUNCTION pg_temp.as_owner(query text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE query;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN 'error ' || SQLSTATE;
END
$$;
CREATE FUNCTION pg_temp.release(tok text, run uuid, employee uuid, reason text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_app(tok, format($q$INSERT INTO payroll_hold_releases (tenant_id, run_id, employee_id, reason)
    VALUES ('00000000-0000-7000-8000-00000000000a', %L, %L, %L) RETURNING 'ok'$q$, run, employee, reason))
$$;
-- A batch as the application writes it: the advice, then one payment, in one transaction.
CREATE FUNCTION pg_temp.batch(tok text, advice uuid, seq int, ref text, employee uuid, account uuid, amount numeric) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  INSERT INTO payroll_bank_advices (tenant_id, id, run_id, reference, sequence)
    VALUES ('00000000-0000-7000-8000-00000000000a', advice, '00000000-0000-7000-8000-000000000fa4', ref, seq);
  INSERT INTO payroll_bank_advice_payments (tenant_id, advice_id, employee_id, bank_account_id, amount)
    VALUES ('00000000-0000-7000-8000-00000000000a', advice, employee, account, amount);
  RESET ROLE;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

-- Who releases, and what.
SELECT pg_temp.assert_eq(pg_temp.release(repeat('9', 64), :run, :nila, 'Documents received'), 'error 42501', 'finance releases nothing');
SELECT pg_temp.assert_eq(pg_temp.release(repeat('7', 64), :run, :nila, 'Documents received'), 'error 42501', 'nor does a run manager without approval');
SELECT pg_temp.assert_eq(pg_temp.release(repeat('8', 64), :run, :asha, 'Documents received'), 'error 42501', 'only a held salary is released');
SELECT pg_temp.assert_eq(pg_temp.release(repeat('8', 64), :run, :ravi, 'Documents received'), 'error 42501', 'nor one with no bank account to pay');
SELECT pg_temp.assert_eq(pg_temp.release(repeat('8', 64), :draft, :nila, 'Documents received'), 'error 42501', 'an open run''s hold is removed, not released');
SELECT pg_temp.assert_eq(pg_temp.release(repeat('8', 64), :run, :nila, 'ok'), 'error 23514', 'a release says why');
-- Who computed the run is changed past its lock (a fixture).
SET session_replication_role = replica;
UPDATE payroll_runs SET computed_by = :uChk, approved_by = :uMgr WHERE id = :run;
SET session_replication_role = origin;
SELECT pg_temp.assert_eq(pg_temp.release(repeat('8', 64), :run, :nila, 'Documents received'), 'error 42501', 'not by whoever computed the run');
SET session_replication_role = replica;
UPDATE payroll_runs SET computed_by = :uMgr, approved_by = :uChk WHERE id = :run;
SET session_replication_role = origin;
SELECT pg_temp.assert_eq(pg_temp.release(repeat('8', 64), :run, :nila, 'Documents received'), 'ok', 'the approver releases a held salary');
SELECT pg_temp.assert_eq(pg_temp.release(repeat('8', 64), :run, :nila, 'Documents received again'), 'error 23505', 'once');
SELECT pg_temp.assert_eq((SELECT released_by::text FROM payroll_hold_releases WHERE employee_id = :nila), '00000000-0000-7000-8000-000000000fa2', 'the release records who released it');
UPDATE employees SET user_id = :uChk WHERE id = :kiran;
SELECT pg_temp.assert_eq(pg_temp.release(repeat('8', 64), :run, :kiran, 'My own salary'), 'error 42501', 'never one''s own salary');
UPDATE employees SET user_id = NULL WHERE id = :kiran;

-- Reading, and never changed or removed.
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('9', 64), 'SELECT count(*)::text FROM payroll_hold_releases'), '1', 'run viewers see releases');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), 'SELECT count(*)::text FROM payroll_hold_releases'), '0', 'another company sees none');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('8', 64), $q$UPDATE payroll_hold_releases SET reason = 'Changed' RETURNING 'ok'$q$), 'error 42501', 'the approver changes no release');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('8', 64), $q$DELETE FROM payroll_hold_releases RETURNING 'ok'$q$), 'error 42501', 'nor removes one');
SELECT pg_temp.assert_eq(pg_temp.as_owner($q$UPDATE payroll_hold_releases SET reason = 'Changed'$q$), 'error P0001', 'the owner changes no release');
SELECT pg_temp.assert_eq(pg_temp.as_owner('DELETE FROM payroll_hold_releases'), 'error P0001', 'nor removes one');
SELECT pg_temp.assert_eq(pg_temp.as_owner('TRUNCATE payroll_hold_releases'), 'error P0001', 'nor empties them');

-- Payments: the line's net pay, a held salary only once released, nobody twice in one run.
SELECT pg_temp.assert_eq(pg_temp.batch(repeat('7', 64), '00000000-0000-7000-8000-000000000fc1', 1, 'SAL-202611-00000FC1', :kiran, :aKiran, 23500), 'error 23514', 'a salary still held is not paid');
SELECT pg_temp.assert_eq(pg_temp.batch(repeat('7', 64), '00000000-0000-7000-8000-000000000fc1', 1, 'SAL-202611-00000FC1', :asha, :aAsha, 96801), 'error 23514', 'a payment is the line''s net pay');
SELECT pg_temp.assert_eq(pg_temp.batch(repeat('7', 64), '00000000-0000-7000-8000-000000000fc1', 1, 'SAL-202611-00000FC1', :asha, :aAsha, 96800), 'ok', 'the first batch pays Asha');
SELECT pg_temp.assert_eq(pg_temp.batch(repeat('7', 64), '00000000-0000-7000-8000-000000000fc3', 3, 'SAL-202611-00000FC3', :nila, :aNila, 28200), 'error 23514', 'batches follow one another');
SELECT pg_temp.assert_eq(pg_temp.batch(repeat('7', 64), '00000000-0000-7000-8000-000000000fc2', 2, 'SAL-202611-00000FC2', :asha, :aAsha, 96800), 'error 23505', 'nobody is paid twice in one run');
SELECT pg_temp.assert_eq(pg_temp.batch(repeat('7', 64), '00000000-0000-7000-8000-000000000fc2', 1, 'SAL-202611-00000FC2', :nila, :aNila, 28200), 'error 23505', 'one batch per place in the order');
SELECT pg_temp.assert_eq(pg_temp.batch(repeat('7', 64), '00000000-0000-7000-8000-000000000fc2', 2, 'SAL-202611-00000FC2', :nila, :aNila, 28200), 'ok', 'a released salary is paid in a later batch');
SELECT pg_temp.assert_eq((SELECT string_agg(a.sequence || ':' || p.amount, ',' ORDER BY a.sequence) FROM payroll_bank_advice_payments p
  JOIN payroll_bank_advices a ON a.tenant_id = p.tenant_id AND a.id = p.advice_id WHERE a.run_id = :run), '1:96800.00,2:28200.00', 'two batches, each paid once');
