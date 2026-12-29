-- Migration 00029 (IMP-078): payroll setup access. Payroll settings and salary components are
-- kept by payroll.settings.manage holders; salary structures and employees' salary revisions by
-- payroll.salary.manage holders (HR and payroll); payroll.salary.view holders (finance) read
-- them; an employee reads only their own salary; nobody records their own salary; a revision is
-- never edited, only superseded by a later one. Red first: before 00029 none of these tables
-- exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uPay '''00000000-0000-7000-8000-000000000e01'''
\set uFin '''00000000-0000-7000-8000-000000000e02'''
\set uOther '''00000000-0000-7000-8000-000000000e03'''
\set rPay '''00000000-0000-7000-8000-000000000e10'''
\set rFin '''00000000-0000-7000-8000-000000000e11'''
\set basic '''00000000-0000-7000-8000-000000000e20'''
\set hra '''00000000-0000-7000-8000-000000000e21'''
\set spec '''00000000-0000-7000-8000-000000000e22'''
\set st '''00000000-0000-7000-8000-000000000e30'''
\set sal '''00000000-0000-7000-8000-000000000e40'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'py-pay@tenant-a.example', 'Payroll', 'active'),
  (:uFin, :A, 'py-fin@tenant-a.example', 'Finance', 'active'),
  (:uOther, :A, 'py-other@tenant-a.example', 'Other', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  (:rPay, :A, 'payroll_test', 'Payroll test', false, false), (:rFin, :A, 'finance_test', 'Finance test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :rPay, 'payroll.settings.manage', 'use'), (:A, :rPay, 'payroll.salary.manage', 'use'), (:A, :rFin, 'payroll.salary.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000e12', :A, :uPay, :rPay, true, :uPay),
  ('00000000-0000-7000-8000-000000000e13', :A, :uFin, :rFin, true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uFin, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOther, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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

-- Settings: one row per company; only payroll.settings.manage writes it.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('4', 64), format($q$INSERT INTO payroll_settings (tenant_id, pay_day, pt_code, lwf_state, pf_enabled, esi_enabled) VALUES (%L, 1, 'KA', 'KA', true, true) RETURNING payable_days_basis$q$, :A)), 'calendar', 'payroll sets the pay day; payable days default to the calendar');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('5', 64), format($q$WITH u AS (UPDATE payroll_settings SET pay_day = 7 WHERE tenant_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :A)), '0', 'finance changes no settings');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$WITH u AS (UPDATE payroll_settings SET pay_day = 32 WHERE tenant_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :A)), 'error 23514', 'a pay day is 1 to 31');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$WITH u AS (UPDATE payroll_settings SET pt_code = 'XX' WHERE tenant_id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :A)), 'error 23514', 'only a configured professional-tax scheme');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('6', 64), 'SELECT count(*)::text FROM payroll_settings'), '0', 'others read no settings');

-- Components: payroll defines them; finance reads them; others read none.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('4', 64), format($q$INSERT INTO salary_components (id, tenant_id, code, name, kind, wage_class, taxable) VALUES (%L, %L, 'BASIC', 'Basic', 'earning', 'wages', true), (%L, %L, 'HRA', 'House rent allowance', 'earning', 'excluded', true), (%L, %L, 'SPECIAL', 'Special allowance', 'earning', 'excluded', true) RETURNING 'ok'$q$, :basic, :A, :hra, :A, :spec, :A)), 'ok', 'payroll defines components');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$INSERT INTO salary_components (tenant_id, code, name, kind, wage_class) VALUES (%L, 'basic pay', 'X', 'earning', 'wages') RETURNING 'ok'$q$, :A)), 'error 23514', 'a code is capitals, digits and underscores');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$INSERT INTO salary_components (tenant_id, code, name, kind, wage_class) VALUES (%L, 'TDS_X', 'X', 'deduction', 'wages') RETURNING 'ok'$q$, :A)), 'error 23514', 'a deduction is not wages');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('5', 64), format($q$INSERT INTO salary_components (tenant_id, code, name, kind, wage_class) VALUES (%L, 'BONUS', 'X', 'earning', 'excluded') RETURNING 'ok'$q$, :A)), 'error 42501', 'finance defines none');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('5', 64), 'SELECT count(*)::text FROM salary_components'), '3', 'finance reads them');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('6', 64), 'SELECT count(*)::text FROM salary_components'), '0', 'others read none');

-- Structures: one balancing line at most; a percentage is 0 to 100.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('4', 64), format($q$WITH s AS (INSERT INTO salary_structures (id, tenant_id, name) VALUES (%L, %L, 'Standard') RETURNING id)
  INSERT INTO salary_structure_lines (tenant_id, structure_id, component_id, calc, value, position) SELECT %L, s.id, c.id, x.calc, x.value, x.pos FROM s, (VALUES (%L::uuid, 'percent_ctc', 40.00, 1), (%L::uuid, 'percent_basic', 50.00, 2), (%L::uuid, 'balance', NULL, 3)) x(cid, calc, value, pos) JOIN salary_components c ON c.id = x.cid RETURNING 'ok'$q$, :st, :A, :A, :basic, :hra, :spec)), 'ok', 'payroll builds a structure');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$INSERT INTO salary_structure_lines (tenant_id, structure_id, component_id, calc, value, position) VALUES (%L, %L, %L, 'balance', NULL, 4) RETURNING 'ok'$q$, :A, :st, :basic)), 'error 23505', 'one balancing line per structure');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$UPDATE salary_structure_lines SET value = 120 WHERE component_id = %L RETURNING 'ok'$q$, :basic)), 'error 23514', 'a percentage is at most 100');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$UPDATE salary_structure_lines SET value = 5 WHERE component_id = %L RETURNING 'ok'$q$, :spec)), 'error 23514', 'a balancing line has no value');

-- Salaries: payroll records a revision for Asha; she reads only her own; she records none.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('4', 64), format($q$INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES (%L, %L, %L, '2026-04-01', 1200000, %L, 'Annual revision') RETURNING 'ok'$q$, :sal, :A, :asha, :st)), 'ok', 'payroll records Asha''s salary');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('4', 64), format($q$WITH i AS (INSERT INTO employee_salary_lines (tenant_id, salary_id, component_id, monthly_amount) VALUES (%L, %L, %L, 40000.00), (%L, %L, %L, 20000.00), (%L, %L, %L, 40000.00) RETURNING 1) SELECT count(*)::text FROM i$q$, :A, :sal, :basic, :A, :sal, :hra, :A, :sal, :spec)), '3', 'with its monthly lines');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES (%L, %L, '2026-10-01', 1300000, %L, '') RETURNING 'ok'$q$, :A, :asha, :st)), 'error 23514', 'a revision gives a reason');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES (%L, %L, '2026-04-01', 1300000, %L, 'Again') RETURNING 'ok'$q$, :A, :asha, :st)), 'error 23505', 'one revision per effective date');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$UPDATE employee_salaries SET annual_ctc = 2000000 WHERE id = %L RETURNING 'ok'$q$, :sal)), 'error 42501', 'a revision is never edited');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$UPDATE employee_salary_lines SET monthly_amount = 1 WHERE salary_id = %L RETURNING 'ok'$q$, :sal)), 'error 42501', 'nor are its lines');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('4', 64), format($q$DELETE FROM employee_salaries WHERE id = %L RETURNING 'ok'$q$, :sal)), 'error 42501', 'nor deleted');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT annual_ctc::text FROM employee_salaries'), '1200000.00', 'Asha reads her own salary');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT sum(monthly_amount)::text FROM employee_salary_lines'), '100000.00', 'and its lines');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT string_agg(name, '','') FROM salary_structures'), 'Standard', 'and the name of its structure');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM salary_structure_lines'), '0', 'but not the structure''s lines');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES (%L, %L, '2026-11-01', 9900000, %L, 'Self') RETURNING 'ok'$q$, :A, :asha, :st)), 'error 42501', 'Asha records no salary');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('5', 64), 'SELECT count(*)::text FROM employee_salaries'), '1', 'finance reads salaries');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('6', 64), 'SELECT count(*)::text FROM employee_salaries'), '0', 'others read none');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('6', 64), 'SELECT count(*)::text FROM employee_salary_lines'), '0', 'nor their lines');

-- Permissions: the matrix's payroll setup rows (the payroll export codes, 00114 and 00116, are pinned
-- by tests 25, 136 and 138; the adviser's payroll.statutory.confirm, 00122, by test 144).
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || permission_code || ':' || grant_kind, ',' ORDER BY role_key, permission_code, grant_kind) FROM app.default_role_permissions WHERE permission_code LIKE 'payroll.%' AND permission_code NOT LIKE 'payroll.runs.%'
  AND permission_code NOT IN ('payroll.bank_advice.export', 'payroll.filings.export', 'payroll.reports.export', 'payroll.statutory.confirm')),
  -- 00258 (D-75, D-08): the organisation administrator may assign the list export codes; no role uses them by default.
  'finance_viewer:payroll.salary.view:use,hr:payroll.salary.manage:use,org_admin:payroll.declarations.export:may_assign,org_admin:payroll.loans.export:may_assign,org_admin:payroll.reimbursements.export:may_assign,org_admin:payroll.salary.manage:may_assign,org_admin:payroll.salary.view:may_assign,org_admin:payroll.settings.manage:may_assign,payroll:payroll.salary.manage:use,payroll:payroll.settings.manage:use', 'the matrix''s payroll setup roles');
SELECT pg_temp.assert_eq((SELECT string_agg(code || ':' || sensitive, ',' ORDER BY code) FROM app.permission_codes WHERE code LIKE 'payroll.%' AND code NOT LIKE 'payroll.runs.%'),
  'payroll.bank_advice.export:true,payroll.declarations.export:true,payroll.filings.export:true,payroll.loans.export:true,payroll.reimbursements.export:true,payroll.reports.export:true,payroll.salary.manage:true,payroll.salary.view:true,payroll.settings.manage:true,payroll.statutory.confirm:true', 'payroll codes are sensitive');

SELECT 'PASS 58_payroll_setup' AS result;
