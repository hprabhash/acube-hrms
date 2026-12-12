-- Migration 00030 (IMP-079): payroll runs. Payroll creates a month's run, records inputs
-- (never for themselves), computes lines; a second person approves, which locks the run;
-- payroll marks it disbursed, and only then does an employee read their own line. Finance
-- reads. Red first: before 00030 none of these tables exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uPay '''00000000-0000-7000-8000-000000000f01'''
\set uChk '''00000000-0000-7000-8000-000000000f02'''
\set uFin '''00000000-0000-7000-8000-000000000f03'''
\set uOther '''00000000-0000-7000-8000-000000000f04'''
\set ePay '''00000000-0000-7000-8000-000000000f05'''
\set eOth '''00000000-0000-7000-8000-000000000f06'''
\set rPay '''00000000-0000-7000-8000-000000000f10'''
\set rChk '''00000000-0000-7000-8000-000000000f11'''
\set rFin '''00000000-0000-7000-8000-000000000f12'''
\set basic '''00000000-0000-7000-8000-000000000f20'''
\set st '''00000000-0000-7000-8000-000000000f30'''
\set sal '''00000000-0000-7000-8000-000000000f40'''
\set run '''00000000-0000-7000-8000-000000000f50'''
\set line '''00000000-0000-7000-8000-000000000f60'''
\set line2 '''00000000-0000-7000-8000-000000000f61'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'pr-pay@tenant-a.example', 'Payroll', 'active'),
  (:uChk, :A, 'pr-chk@tenant-a.example', 'Checker', 'active'),
  (:uFin, :A, 'pr-fin@tenant-a.example', 'Finance', 'active'),
  (:uOther, :A, 'pr-other@tenant-a.example', 'Other', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  (:rPay, :A, 'payroll_run_test', 'Payroll run test', false, false),
  (:rChk, :A, 'payroll_check_test', 'Payroll check test', false, false),
  (:rFin, :A, 'finance_run_test', 'Finance run test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :rPay, 'payroll.runs.view', 'use'), (:A, :rPay, 'payroll.runs.manage', 'use'), (:A, :rPay, 'payroll.runs.approve', 'use'),
  (:A, :rChk, 'payroll.runs.approve', 'use'), (:A, :rFin, 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000f13', :A, :uPay, :rPay, true, :uPay),
  ('00000000-0000-7000-8000-000000000f14', :A, :uChk, :rChk, true, :uPay),
  ('00000000-0000-7000-8000-000000000f15', :A, :uFin, :rFin, true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uChk, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uFin, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOther, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:ePay, :A, :uPay, 'ATS-000099', 'Pavithra', 'Payroll', '2025-01-06', 'active'),
  (:eOth, :A, NULL, 'ATS-000098', 'Oviya', 'Other', '2025-02-03', 'active');
INSERT INTO salary_components (id, tenant_id, code, name, kind, wage_class) VALUES (:basic, :A, 'BASIC', 'Basic', 'earning', 'wages');
INSERT INTO salary_structures (id, tenant_id, name) VALUES (:st, :A, 'Standard');
INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason)
  VALUES (:sal, :A, :asha, '2026-04-01', 1200000, :st, 'Annual revision');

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
CREATE FUNCTION pg_temp.do_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE || ' ' || SQLERRM;
END
$$;
CREATE FUNCTION pg_temp.status() RETURNS text LANGUAGE sql AS $$
  SELECT status FROM payroll_runs WHERE id = '00000000-0000-7000-8000-000000000f50'
$$;

-- Creating a run: payroll only; one per month; a month starts on the 1st; the pay date is
-- within the month or the next.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$INSERT INTO payroll_runs (id, tenant_id, period, pay_date) VALUES (%L, %L, '2026-11-01', '2026-11-30') RETURNING status$q$, :run, :A)), 'draft', 'payroll opens November');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('9', 64), format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date) VALUES (%L, '2026-12-01', '2026-12-31') RETURNING 'ok'$q$, :A)), 'error 42501', 'finance opens no run');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date) VALUES (%L, '2026-11-01', '2026-11-30') RETURNING 'ok'$q$, :A)), 'error 23505', 'one run a month');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date) VALUES (%L, '2026-12-02', '2026-12-31') RETURNING 'ok'$q$, :A)), 'error 23514', 'a month starts on the 1st');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date) VALUES (%L, '2026-12-01', '2027-03-01') RETURNING 'ok'$q$, :A)), 'error 23514', 'the pay date is this month or next');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_runs (tenant_id, period, pay_date, status) VALUES (%L, '2026-12-01', '2026-12-31', 'approved') RETURNING 'ok'$q$, :A)), 'error 42501', 'a run starts as a draft');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('9', 64), 'SELECT count(*)::text FROM payroll_runs'), '1', 'finance reads runs');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('6', 64), 'SELECT count(*)::text FROM payroll_runs'), '0', 'others read none');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), 'SELECT count(*)::text FROM payroll_runs'), '0', 'another company reads none');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), 'SELECT (SELECT count(*) FROM employee_salaries) || '' '' || (SELECT count(*) FROM salary_components)'), '1 1', 'a run manager reads the salaries and components a run needs');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES (%L, %L, '2026-10-01', 1, %L, 'Run manager') RETURNING 'ok'$q$, :A, :asha, :st)), 'error 42501', 'and records none');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('8', 64), 'SELECT count(*)::text FROM employee_salaries'), '0', 'an approver alone reads no salary revisions');

-- Inputs: payroll records them for others, never for themselves.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$INSERT INTO payroll_run_variable (tenant_id, run_id, employee_id, component_id, amount, note) VALUES (%L, %L, %L, %L, 5000, 'Spot award') RETURNING 'ok'$q$, :A, :run, :asha, :basic)), 'ok', 'payroll adds one-time pay for Asha');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_run_variable (tenant_id, run_id, employee_id, component_id, amount) VALUES (%L, %L, %L, %L, 5000) RETURNING 'ok'$q$, :A, :run, :ePay, :basic)), 'error 42501', 'but not for themselves');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('9', 64), format($q$INSERT INTO payroll_run_variable (tenant_id, run_id, employee_id, component_id, amount) VALUES (%L, %L, %L, %L, 5000) RETURNING 'ok'$q$, :A, :run, :asha, :basic)), 'error 42501', 'finance adds none');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_run_variable (tenant_id, run_id, employee_id, component_id, amount) VALUES (%L, %L, %L, %L, 0) RETURNING 'ok'$q$, :A, :run, :asha, :basic)), 'error 23514', 'an amount is above zero');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$INSERT INTO payroll_run_lop (tenant_id, run_id, employee_id, days) VALUES (%L, %L, %L, 1.5) RETURNING days::text$q$, :A, :run, :asha)), '1.5', 'payroll records loss of pay in half days');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$UPDATE payroll_run_lop SET days = 1.3 WHERE employee_id = %L RETURNING 'ok'$q$, :asha)), 'error 23514', 'only whole or half days');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_run_lop (tenant_id, run_id, employee_id, days) VALUES (%L, %L, %L, 2) RETURNING 'ok'$q$, :A, :run, :ePay)), 'error 42501', 'nor their own loss of pay');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$INSERT INTO payroll_run_holds (tenant_id, run_id, employee_id, reason) VALUES (%L, %L, %L, 'Bank details pending') RETURNING 'ok'$q$, :A, :run, :asha)), 'ok', 'payroll holds Asha''s salary');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_run_holds (tenant_id, run_id, employee_id, reason) VALUES (%L, %L, %L, 'x') RETURNING 'ok'$q$, :A, :run, :eOth)), 'error 23514', 'a hold gives a reason');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('9', 64), 'SELECT count(*)::text FROM payroll_run_variable'), '1', 'finance reads inputs');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM payroll_run_variable'), '0', 'Asha reads no inputs');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM payroll_run_holds'), '0', 'nor holds');

-- Lines: net is gross less deductions; a line without a salary has no salary reference.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$INSERT INTO payroll_run_lines (id, tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net, error) VALUES (%L, %L, %L, %L, %L, 30, 30, 100000, 100000, 12000, 88000, 'no_bank') RETURNING 'ok'$q$, :line, :A, :run, :asha, :sal)), 'ok', 'payroll writes a computed line');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$INSERT INTO payroll_run_line_items (tenant_id, line_id, component_id, code, name, kind, amount, position) VALUES (%L, %L, %L, 'BASIC', 'Basic', 'earning', 100000, 1), (%L, %L, NULL, 'TDS', 'Income tax (TDS)', 'deduction', 12000, 2) RETURNING 'ok'$q$, :A, :line, :basic, :A, :line)), 'ok', 'with its items');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net) VALUES (%L, %L, %L, %L, 30, 30, 100, 100, 10, 80) RETURNING 'ok'$q$, :A, :run, :ePay, :sal)), 'error 23514', 'net is gross less deductions');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, error) VALUES (%L, %L, %L, 30, 31, 0, 0, 0, 0, 'no_salary') RETURNING 'ok'$q$, :A, :run, :ePay)), 'error 23514', 'paid days are at most the period''s');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net) VALUES (%L, %L, %L, 30, 30, 0, 0, 0, 0) RETURNING 'ok'$q$, :A, :run, :ePay)), 'error 23514', 'a line without a salary says so');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('9', 64), format($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, error) VALUES (%L, %L, %L, 30, 30, 0, 0, 0, 0, 'no_salary') RETURNING 'ok'$q$, :A, :run, :ePay)), 'error 42501', 'finance writes no line');

-- Computing, and back to draft on any change.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, :run)), 'computed', 'payroll computes');
SELECT pg_temp.assert_eq((SELECT computed_by::text FROM payroll_runs WHERE id = :run), '00000000-0000-7000-8000-000000000f01', 'the run records who computed it');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$UPDATE payroll_run_lop SET days = 2 WHERE employee_id = %L RETURNING days::text$q$, :asha)), '2.0', 'payroll changes an input');
SELECT pg_temp.assert_eq(pg_temp.status(), 'draft', 'which sends the run back to draft');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('8', 64), format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :run)), 'error 55000', 'a draft is not approved');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, :run)), 'computed', 'payroll computes again');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('8', 64), format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :run)), 'error 55000', 'a line without a bank account blocks approval');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$WITH d AS (DELETE FROM payroll_run_lines WHERE id = %L RETURNING 1) SELECT count(*)::text FROM d$q$, :line)), '1', 'payroll clears the line (its items go with it)');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM payroll_run_line_items WHERE line_id = :line), '0', 'the items went with it');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$INSERT INTO payroll_run_lines (id, tenant_id, run_id, employee_id, salary_id, period_days, paid_days, lop_days, gross, taxable, deductions, net, held, flags) VALUES (%L, %L, %L, %L, %L, 30, 28, 2, 93333, 93333, 11000, 82333, true, '{lop,held}') RETURNING 'ok'$q$, :line2, :A, :run, :asha, :sal)), 'ok', 'and writes it again, held');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$INSERT INTO payroll_run_line_items (tenant_id, line_id, component_id, code, name, kind, amount, position) VALUES (%L, %L, %L, 'BASIC', 'Basic', 'earning', 93333, 1) RETURNING 'ok'$q$, :A, :line2, :basic)), 'ok', 'with its item');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$UPDATE payroll_runs SET status = 'computed' WHERE id = %L RETURNING status$q$, :run)), 'computed', 'payroll computes');

-- Approval: by someone other than who computed; not by a viewer; it locks the run.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :run)), 'error 23514', 'whoever computed does not approve');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('9', 64), format($q$WITH u AS (UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :run)), '0', 'finance does not approve');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('8', 64), format($q$UPDATE payroll_runs SET status = 'disbursed' WHERE id = %L RETURNING status$q$, :run)), 'error 55000', 'nothing is paid before approval');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('8', 64), format($q$UPDATE payroll_runs SET status = 'draft' WHERE id = %L RETURNING status$q$, :run)), 'error 42501', 'an approver does not reopen a run');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('8', 64), format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :run)), 'approved', 'a second person approves');
SELECT pg_temp.assert_eq((SELECT approved_by::text FROM payroll_runs WHERE id = :run), '00000000-0000-7000-8000-000000000f02', 'the run records who approved it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$DELETE FROM payroll_run_holds WHERE run_id = %L RETURNING 'ok'$q$, :run)), 'error 55000', 'an approved run''s holds stay');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$INSERT INTO payroll_run_variable (tenant_id, run_id, employee_id, component_id, amount) VALUES (%L, %L, %L, %L, 1) RETURNING 'ok'$q$, :A, :run, :asha, :basic)), 'error 55000', 'an approved run takes no input');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$DELETE FROM payroll_run_lines WHERE id = %L RETURNING 'ok'$q$, :line2)), 'error 55000', 'its lines stay');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$DELETE FROM payroll_run_line_items WHERE line_id = %L RETURNING 'ok'$q$, :line2)), 'error 55000', 'and their items');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$UPDATE payroll_runs SET status = 'draft' WHERE id = %L RETURNING status$q$, :run)), 'error 55000', 'it is not reopened');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$UPDATE payroll_runs SET pay_date = '2026-11-29' WHERE id = %L RETURNING status$q$, :run)), 'error 55000', 'nor its pay date changed');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$UPDATE payroll_runs SET period = '2026-10-01' WHERE id = %L RETURNING status$q$, :run)), 'error 42501', 'a run keeps its month');

-- Payslips: an employee reads their own line only once the run is disbursed.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM payroll_run_lines'), '0', 'Asha reads no line before disbursal');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('7', 64), format($q$UPDATE payroll_runs SET status = 'disbursed' WHERE id = %L RETURNING status$q$, :run)), 'disbursed', 'payroll marks it disbursed');
SELECT pg_temp.assert_eq((SELECT disbursed_by::text FROM payroll_runs WHERE id = :run), '00000000-0000-7000-8000-000000000f01', 'the run records who disbursed it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$UPDATE payroll_runs SET status = 'approved' WHERE id = %L RETURNING status$q$, :run)), 'error 55000', 'a disbursed run stays disbursed');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT net::text FROM payroll_run_lines'), '82333.00', 'Asha reads her line');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM payroll_run_line_items'), '1', 'and its items');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT to_char(period, ''YYYY-MM'') FROM payroll_runs'), '2026-11', 'and the run');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('6', 64), 'SELECT count(*)::text FROM payroll_run_lines'), '0', 'others read no lines');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), 'SELECT count(*)::text FROM payroll_run_lines'), '0', 'nor does another company');

-- Bank check: which employees have a primary account, only to payroll.runs.manage.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$SELECT count(*)::text FROM app.payroll_employees_with_bank(ARRAY[%L::uuid])$q$, :asha)), '0', 'Asha has no bank account');
INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
  VALUES (:A, :asha, 'Asha A', '\x00', '1234', 'HDFC0001234', true);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), format($q$SELECT count(*)::text FROM app.payroll_employees_with_bank(ARRAY[%L::uuid, %L::uuid])$q$, :asha, :ePay)), '1', 'now she has');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('9', 64), format($q$SELECT count(*)::text FROM app.payroll_employees_with_bank(ARRAY[%L::uuid])$q$, :asha)), '0', 'finance learns nothing from it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), format($q$SELECT count(*)::text FROM app.payroll_employees_with_bank(ARRAY[%L::uuid])$q$, :asha)), '0', 'nor does another company');

-- Permissions: the matrix's "Payroll runs" row.
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || permission_code || ':' || grant_kind, ',' ORDER BY role_key, permission_code, grant_kind) FROM app.default_role_permissions WHERE permission_code LIKE 'payroll.runs.%'),
  'finance_viewer:payroll.runs.view:use,org_admin:payroll.runs.approve:may_assign,org_admin:payroll.runs.manage:may_assign,org_admin:payroll.runs.view:may_assign,payroll:payroll.runs.approve:use,payroll:payroll.runs.manage:use,payroll:payroll.runs.view:use', 'the matrix''s payroll run roles');
SELECT pg_temp.assert_eq((SELECT string_agg(code || ':' || sensitive, ',' ORDER BY code) FROM app.permission_codes WHERE code LIKE 'payroll.runs.%'),
  'payroll.runs.approve:true,payroll.runs.manage:true,payroll.runs.view:true', 'payroll run codes are sensitive');

SELECT 'PASS 59_payroll_runs' AS result;
