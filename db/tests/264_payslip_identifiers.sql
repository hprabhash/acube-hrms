-- Migrations 00251 and 00253 (UX-D-003, UX-D-005; review of 2026-12-25): app.payslip_own_identifiers(line),
-- the last four digits of the UAN and of the credited bank account for the bound user's own payslip line
-- in a paid run. The account is the one the run's latest bank advice batch paid them into; when no advice
-- paid the line there is none (00253: the primary account on file today is not where a past month was
-- credited). No row for someone else's line, a run not yet paid, or another company's session.
-- app.payslip_own_hold_released(line) (00253): whether the hold on the bound user's own held line was
-- released; false for anyone else's line. Red first: before 00253 the account falls back to the primary
-- one and there is no release function. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ravi '''00000000-0000-7000-8000-000000026401'''
\set uRavi '''00000000-0000-7000-8000-000000026402'''
\set uPay '''00000000-0000-7000-8000-000000026403'''
\set uChk '''00000000-0000-7000-8000-000000026404'''
\set paid '''00000000-0000-7000-8000-000000026410'''
\set open '''00000000-0000-7000-8000-000000026411'''
\set lAsha '''00000000-0000-7000-8000-000000026420'''
\set lRavi '''00000000-0000-7000-8000-000000026421'''
\set lOpen '''00000000-0000-7000-8000-000000026422'''
\set accPrimary '''00000000-0000-7000-8000-000000026430'''
\set accOld '''00000000-0000-7000-8000-000000026431'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
\set raviT '''3333333333333333333333333333333333333333333333333333333333333333'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uRavi, :A, 'ravi-264@tenant-a.example', 'Ravi R', 'active'),
  (:uPay, :A, 'pay-264@tenant-a.example', 'Pay P', 'active'),
  (:uChk, :A, 'chk-264@tenant-a.example', 'Chk C', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  (:ravi, :A, :uRavi, 'ATS-026401', 'Ravi', 'R', 'ravi-264@tenant-a.example', '2026-01-05', 'active');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uRavi, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO employee_statutory_numbers (tenant_id, employee_id, uan) VALUES (:A, :asha, '100100100777');
INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary) VALUES
  (:accPrimary, :A, :asha, 'Asha A', '\x00', '4417', 'HDFC0001234', true),
  (:accOld, :A, :asha, 'Asha A', '\x00', '9012', 'HDFC0001234', false);

-- November is paid (with Asha's and Ravi's lines); December is computed only (fixtures with triggers off).
SET session_replication_role = replica;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, disbursed_at, disbursed_by, reference) VALUES
  (:paid, :A, '2026-11-01', '2026-11-30', 'disbursed', now(), :uPay, now(), :uChk, now(), :uPay, 'PR-2026-11-01');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, reference) VALUES
  (:open, :A, '2026-12-01', '2026-12-31', 'computed', now(), :uPay, 'PR-2026-12-01');
INSERT INTO payroll_run_lines (id, tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net) VALUES
  (:lAsha, :A, :paid, :asha, 30, 30, 100000, 100000, 3200, 96800),
  (:lRavi, :A, :paid, :ravi, 30, 30, 50000, 50000, 200, 49800),
  (:lOpen, :A, :open, :asha, 31, 31, 100000, 100000, 3200, 96800);
SET session_replication_role = origin;

CREATE FUNCTION pg_temp.ids(tok text, line uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  SELECT coalesce(string_agg(coalesce(x.uan_last4, '-') || ' ' || coalesce(x.account_last4, '-'), '; '), 'none') INTO v
    FROM app.payslip_own_identifiers(line) x;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

-- Without a bank advice: no account. The primary account on file is not said to have been credited.
BEGIN; SELECT pg_temp.assert_eq(pg_temp.ids(:ashaT, :lAsha), '0777 -', 'own paid line no advice paid: the UAN, and no account'); COMMIT;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.ids(:ashaT, :lRavi), 'none', 'not someone else''s line'); COMMIT;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.ids(:ashaT, :lOpen), 'none', 'not a run before it is paid'); COMMIT;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.ids(:raviT, :lRavi), '- -', 'own line without a UAN or an account: nulls'); COMMIT;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.ids(:raviT, :lAsha), 'none', 'Ravi does not read Asha''s'); COMMIT;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.ids(:bT, :lAsha), 'none', 'nor another company''s session'); COMMIT;

-- The run's bank advice paid the other account: that one, from the latest batch.
SET session_replication_role = replica;
INSERT INTO payroll_bank_advices (tenant_id, id, run_id, reference, sequence, created_by) VALUES
  (:A, '00000000-0000-7000-8000-000000026440', :paid, 'SAL-202611-0000AAAA', 1, :uPay);
INSERT INTO payroll_bank_advice_payments (tenant_id, advice_id, employee_id, bank_account_id, amount) VALUES
  (:A, '00000000-0000-7000-8000-000000026440', :asha, :accOld, 96800);
SET session_replication_role = origin;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.ids(:ashaT, :lAsha), '0777 9012', 'the account the bank advice paid'); COMMIT;

-- 00253: a released hold. Ravi's line is held; nobody reads a release of someone else's line.
CREATE FUNCTION pg_temp.released(tok text, line uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  SELECT coalesce(app.payslip_own_hold_released(line)::text, 'null') INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
SET session_replication_role = replica;
UPDATE payroll_run_lines SET held = true WHERE tenant_id = :A AND id = :lRavi;
SET session_replication_role = origin;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.released(:raviT, :lRavi), 'false', 'a held line not released'); COMMIT;
SET session_replication_role = replica;
INSERT INTO payroll_hold_releases (tenant_id, run_id, employee_id, reason, released_by) VALUES (:A, :paid, :ravi, 'Bank details received', :uChk);
SET session_replication_role = origin;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.released(:raviT, :lRavi), 'true', 'own held line once released'); COMMIT;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.released(:ashaT, :lRavi), 'false', 'not someone else''s release'); COMMIT;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.released(:bT, :lRavi), 'false', 'nor another company''s session'); COMMIT;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.released(:ashaT, :lAsha), 'false', 'a line never held'); COMMIT;
BEGIN; SELECT pg_temp.assert_eq(pg_temp.released(:ashaT, :lOpen), 'false', 'a run not yet paid'); COMMIT;
-- A released hold with no advice yet names no account; the advice that pays it does.
BEGIN; SELECT pg_temp.assert_eq(pg_temp.ids(:raviT, :lRavi), '- -', 'released, not yet in an advice: no account'); COMMIT;

-- Grants: acube_app only; a definer with a fixed search path.
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.payslip_own_identifiers(uuid)', 'EXECUTE')::text, 'false', 'not for the platform');
SELECT pg_temp.assert_eq(has_function_privilege('acube_auth', 'app.payslip_own_identifiers(uuid)', 'EXECUTE')::text, 'false', 'not for auth');
SELECT pg_temp.assert_eq((SELECT prosecdef::text || ' ' || array_to_string(proconfig, ';') FROM pg_proc WHERE oid = 'app.payslip_own_identifiers(uuid)'::regprocedure),
  'true search_path=pg_catalog, pg_temp', 'a definer with a fixed search path');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.payslip_own_hold_released(uuid)', 'EXECUTE')::text, 'false', 'the release read: not for the platform');
SELECT pg_temp.assert_eq(has_function_privilege('acube_auth', 'app.payslip_own_hold_released(uuid)', 'EXECUTE')::text, 'false', 'the release read: not for auth');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.payslip_own_hold_released(uuid)', 'EXECUTE')::text, 'true', 'the release read: for the app');
SELECT pg_temp.assert_eq((SELECT prosecdef::text || ' ' || array_to_string(proconfig, ';') FROM pg_proc WHERE oid = 'app.payslip_own_hold_released(uuid)'::regprocedure),
  'true search_path=pg_catalog, pg_temp', 'the release read: a definer with a fixed search path');
