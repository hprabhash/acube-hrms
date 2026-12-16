-- Migration 00078 (IMP-189; owner decision 2026-12-16 item 7; BR-PAY-002; the Codex High finding on
-- IMP-162): a CTC that holds the employer's costs. A structure records its basis (gross, as every
-- structure before; or with_employer_costs), fixed once it exists. A salary records its structure's
-- basis (a composite foreign key) and, with employer costs, the employer's PF, ESI, gratuity
-- provision and rounding the CTC reserves; its monthly gross is generated from the CTC less those.
-- Salaries recorded the old way stay on the gross basis with their gross unchanged. The company's
-- ctc_includes_employer_esi is a payroll value, versioned and locked with the area. Red first:
-- before 00078 none of these columns exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uPay '''00000000-0000-7000-8000-0000000102a1'''
\set uAdm '''00000000-0000-7000-8000-0000000102a2'''
\set basic '''00000000-0000-7000-8000-0000000102c1'''
\set hra '''00000000-0000-7000-8000-0000000102c2'''
\set spec '''00000000-0000-7000-8000-0000000102c3'''
\set stG '''00000000-0000-7000-8000-0000000102b1'''
\set stC '''00000000-0000-7000-8000-0000000102b2'''
\set salG '''00000000-0000-7000-8000-0000000102e1'''
\set salC '''00000000-0000-7000-8000-0000000102e2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'ctc-pay@tenant-a.example', 'Chitra Payroll', 'active'),
  (:uAdm, :A, 'ctc-admin@tenant-a.example', 'Arun Admin', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000102d1', :A, 'ctc_pay_test', 'CTC payroll test', false, false),
  ('00000000-0000-7000-8000-0000000102d2', :A, 'ctc_admin_test', 'CTC admin test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000102d1', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000102d1', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000102d2', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000102f1', :A, :uPay, '00000000-0000-7000-8000-0000000102d1', true, :uPay),
  ('00000000-0000-7000-8000-0000000102f2', :A, :uAdm, '00000000-0000-7000-8000-0000000102d2', true, :uAdm);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('c', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
-- The owner's statement, its error code when it fails.
CREATE FUNCTION pg_temp.as_owner(query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  EXECUTE query INTO v;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RETURN 'error ' || SQLSTATE;
END
$$;
-- As as_app for statements run one after another (the first one's result is returned), and the
-- salary line checks (deferred to the end of the transaction) made at once, so that a failure is
-- the call's error code (the Codex High finding on IMP-189).
CREATE FUNCTION pg_temp.as_app_checked(tok text, VARIADIC queries text[]) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text; q text; i int := 0;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  FOREACH q IN ARRAY queries LOOP
    i := i + 1;
    IF i = 1 THEN EXECUTE q INTO v; ELSE EXECUTE q; END IF;
  END LOOP;
  SET CONSTRAINTS employee_salaries_lines_sum, employee_salary_lines_sum IMMEDIATE;
  SET CONSTRAINTS employee_salaries_lines_sum, employee_salary_lines_sum DEFERRED;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set pay '''cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc'''
\set adm '''dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd'''

INSERT INTO payroll_settings (tenant_id, pf_enabled, esi_enabled) VALUES (:A, true, true);
INSERT INTO salary_components (id, tenant_id, code, name, kind, wage_class) VALUES
  (:basic, :A, 'BASIC', 'Basic', 'earning', 'wages'),
  (:hra, :A, 'HRA', 'House rent allowance', 'earning', 'excluded'),
  (:spec, :A, 'SPECIAL', 'Special allowance', 'earning', 'excluded');

-- 1. A structure's basis: gross unless built with employer costs; fixed once it exists.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO salary_structures (id, tenant_id, name) VALUES (%L, %L, 'Gross structure') RETURNING ctc_basis$q$, :stG, :A)),
  'gross', 'a structure is on the gross basis unless told otherwise, as every structure before');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO salary_structures (id, tenant_id, name, ctc_basis) VALUES (%L, %L, 'Template (CTC)', 'with_employer_costs') RETURNING ctc_basis$q$, :stC, :A)),
  'with_employer_costs', 'payroll builds a structure whose CTC holds the employer''s costs');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO salary_structures (tenant_id, name, ctc_basis) VALUES (%L, 'Net', 'net') RETURNING 'x'$q$, :A)),
  'error 23514', 'two bases only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$UPDATE salary_structures SET ctc_basis = 'gross' WHERE id = %L RETURNING 'x'$q$, :stC)),
  'error 42501', 'the basis is fixed once the structure exists');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$UPDATE salary_structures SET description = 'Basic 50%% of gross' WHERE id = %L RETURNING ctc_basis$q$, :stC)),
  'with_employer_costs', 'its other fields still change');

-- 2. A salary on the gross basis: recorded as before; its gross is the monthly CTC; no costs.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES (%L, %L, %L, '2026-04-01', 600000.50, %L, 'Annual revision') RETURNING ctc_basis || ' ' || monthly_gross || ' ' || (employer_pf + employer_esi + gratuity_provision + ctc_rounding)$q$, :salG, :A, :asha, :stG)),
  'gross 50000.04 0.00', 'recorded the old way: gross, the monthly CTC half up to the paisa, no employer costs');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, employer_pf) VALUES (%L, %L, '2026-05-01', 600000, %L, 'Gross with PF', 1800) RETURNING 'x'$q$, :A, :asha, :stG)),
  'error 23514', 'a gross-basis salary reserves no employer costs');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, ctc_basis) VALUES (%L, %L, '2026-05-01', 600000, %L, 'Wrong basis', 'with_employer_costs') RETURNING 'x'$q$, :A, :asha, :stG)),
  'error 23503', 'a salary''s basis is its structure''s');

-- 3. A salary whose CTC holds the employer's costs: Rs 6,00,000 a year from November 2026 on the
--    template (Basic 50% of gross): employer PF 2,767, gratuity 1,109, no ESI: gross 46,124.
--    Its lines are recorded with it and add up to the gross.
SELECT pg_temp.assert_eq(pg_temp.as_app_checked(:pay,
  format($q$INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, ctc_basis, employer_pf, employer_esi, gratuity_provision, ctc_rounding) VALUES (%L, %L, %L, '2026-11-01', 600000, %L, 'Revision on the template', 'with_employer_costs', 2767, 0, 1109, 0) RETURNING monthly_gross::text$q$, :salC, :A, :asha, :stC),
  format($q$INSERT INTO employee_salary_lines (tenant_id, salary_id, component_id, monthly_amount) VALUES (%L, %L, %L, 23062), (%L, %L, %L, 11531), (%L, %L, %L, 11531)$q$, :A, :salC, :basic, :A, :salC, :hra, :A, :salC, :spec)),
  '46124.00', 'the gross is the monthly CTC less the employer''s PF, ESI, gratuity and rounding');
-- The Codex High finding on IMP-189: what is paid (the lines) is the gross recorded, on this basis.
SELECT pg_temp.assert_eq(pg_temp.as_app_checked(:pay,
  format($q$INSERT INTO employee_salaries (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, ctc_basis, employer_pf, gratuity_provision) VALUES ('00000000-0000-7000-8000-0000000102e3', %L, %L, '2027-01-01', 600000, %L, 'Lines short of the gross', 'with_employer_costs', 2767, 1109) RETURNING 'x'$q$, :A, :asha, :stC),
  format($q$INSERT INTO employee_salary_lines (tenant_id, salary_id, component_id, monthly_amount) VALUES (%L, '00000000-0000-7000-8000-0000000102e3', %L, 23062), (%L, '00000000-0000-7000-8000-0000000102e3', %L, 11531), (%L, '00000000-0000-7000-8000-0000000102e3', %L, 11000)$q$, :A, :basic, :A, :hra, :A, :spec)),
  'error 23514', 'lines that do not add up to the gross are refused');
SELECT pg_temp.assert_eq(pg_temp.as_app_checked(:pay, format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, ctc_basis, employer_pf, gratuity_provision) VALUES (%L, %L, '2027-01-01', 600000, %L, 'Salary without lines', 'with_employer_costs', 2767, 1109) RETURNING 'x'$q$, :A, :asha, :stC)),
  'error 23514', 'a salary on this basis without lines is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app_checked(:pay, format($q$INSERT INTO employee_salary_lines (tenant_id, salary_id, component_id, monthly_amount) VALUES (%L, %L, (SELECT id FROM salary_components WHERE code = 'BASIC'), 0) RETURNING 'x'$q$, :A, :salC)),
  'error 23505', 'a component is on a salary once');
SELECT pg_temp.assert_eq(pg_temp.as_owner(format($q$INSERT INTO salary_components (id, tenant_id, code, name, kind, wage_class) VALUES ('00000000-0000-7000-8000-0000000102c4', %L, 'BONUS', 'Bonus', 'earning', 'excluded') RETURNING 'x'$q$, :A)),
  'x', 'another component');
SELECT pg_temp.assert_eq(pg_temp.as_app_checked(:pay, format($q$INSERT INTO employee_salary_lines (tenant_id, salary_id, component_id, monthly_amount) VALUES (%L, %L, '00000000-0000-7000-8000-0000000102c4', 500) RETURNING 'x'$q$, :A, :salC)),
  'error 23514', 'nor is a line added later that moves the total off the gross');
SELECT pg_temp.assert_eq(pg_temp.as_app_checked(:pay, format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES (%L, %L, '2027-02-01', 600000, %L, 'Gross basis, lines later') RETURNING monthly_gross::text$q$, :A, :asha, :stG)),
  '50000.00', 'a gross-basis salary is checked as before (IMP-078), not by this rule');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) VALUES (%L, %L, '2026-12-01', 600000, %L, 'Basis left out') RETURNING 'x'$q$, :A, :asha, :stC)),
  'error 23503', 'a salary on a with-costs structure says so');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, ctc_basis, employer_pf, gratuity_provision) VALUES (%L, %L, '2026-12-01', 12000, %L, 'Costs over the CTC', 'with_employer_costs', 900, 200) RETURNING 'x'$q$, :A, :asha, :stC)),
  'error 23514', 'the employer''s costs never take the whole CTC');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, ctc_basis, ctc_rounding) VALUES (%L, %L, '2026-12-01', 600000, %L, 'Big rounding', 'with_employer_costs', 100) RETURNING 'x'$q$, :A, :asha, :stC)),
  'error 23514', 'rounding is a few rupees, never a hundred');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, ctc_basis, employer_esi) VALUES (%L, %L, '2026-12-01', 600000, %L, 'Negative ESI', 'with_employer_costs', -1) RETURNING 'x'$q$, :A, :asha, :stC)),
  'error 23514', 'no cost is negative');
SELECT pg_temp.assert_eq(pg_temp.as_owner(format($q$INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason, monthly_gross) VALUES (%L, %L, '2026-12-01', 600000, %L, 'Gross given', 50000) RETURNING 'x'$q$, :A, :asha, :stG)),
  'error 428C9', 'the gross is never written, only worked out');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$UPDATE employee_salaries SET employer_pf = 0 WHERE id = %L RETURNING 'x'$q$, :salC)),
  'error 42501', 'a recorded salary''s costs never change');
SELECT pg_temp.assert_eq(pg_temp.as_owner(format($q$UPDATE salary_structures SET ctc_basis = 'gross' WHERE id = %L RETURNING 'x'$q$, :stC)),
  'error 23503', 'nor can the structure''s basis move from under its salaries');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), 'SELECT string_agg(ctc_basis || '' '' || monthly_gross, '','' ORDER BY effective_from) FROM employee_salaries'),
  'gross 50000.04,with_employer_costs 46124.00,gross 50000.00', 'Asha reads her own salaries'' basis and gross');

-- 4. The company's ESI-in-CTC value: on by default; a payroll value, versioned and locked with the area.
SELECT pg_temp.assert_eq((SELECT ctc_includes_employer_esi::text FROM payroll_settings WHERE tenant_id = :A), 'true', 'employer ESI is reserved by default');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET ctc_includes_employer_esi = false RETURNING ctc_includes_employer_esi::text$q$), 'false', 'the payroll settings holder turns it off');
SELECT pg_temp.assert_eq((SELECT (value ->> 'ctc_includes_employer_esi') || ' ' || (changed_by = :uPay)::text
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'payroll' ORDER BY version DESC LIMIT 1), 'false true', 'recorded as a version of the payroll area');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('payroll', 'Payroll month-end review')$q$), 'locked', 'the admin locks payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET ctc_includes_employer_esi = true RETURNING 'x'$q$), 'error ACB11', 'locked: refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('payroll', 'Review finished')$q$), 'unlocked', 'the admin unlocks');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET ctc_includes_employer_esi = true RETURNING ctc_includes_employer_esi::text$q$), 'true', 'unlocked: it changes again');

-- 5. Column comments give each value's source (the data dictionary).
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM pg_catalog.pg_description d JOIN pg_catalog.pg_attribute a ON a.attrelid = d.objoid AND a.attnum = d.objsubid
  WHERE (d.objoid, a.attname) IN (('public.salary_structures'::regclass, 'ctc_basis'), ('public.employee_salaries'::regclass, 'ctc_basis'),
    ('public.employee_salaries'::regclass, 'employer_pf'), ('public.employee_salaries'::regclass, 'employer_esi'), ('public.employee_salaries'::regclass, 'gratuity_provision'),
    ('public.employee_salaries'::regclass, 'ctc_rounding'), ('public.employee_salaries'::regclass, 'monthly_gross'), ('public.payroll_settings'::regclass, 'ctc_includes_employer_esi'))),
  '8', 'every new column is described');
