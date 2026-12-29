-- Migration 00077 (IMP-164; owner decision 2026-12-16 item 12, BR-LOAN-001): the loan and advance
-- policy as company settings. loan_settings (area loans: advances on, up to 100% of a month's net
-- pay, 2 to 6 months; personal loans off, with the IMP-108 values kept) is versioned and lockable,
-- read by the payroll settings holder and salary readers, changed by the settings holder only; a
-- request records the version it was made under; a bound user's request for a product that is off
-- is refused (ACB13), and its tenure, limit and rate follow the version in force; a switch never
-- touches loans already requested. An advance needs a paid payslip and is within the version's share
-- of its net pay (Codex review: the API's check, again in the database). Red first: before 00077 none
-- of this exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uSet '''00000000-0000-7000-8000-0000000016a1'''
\set uSal '''00000000-0000-7000-8000-0000000016a2'''
\set uAdm '''00000000-0000-7000-8000-0000000016a3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uSet, :A, 'ls-settings@tenant-a.example', 'Sita Settings', 'active'),
  (:uSal, :A, 'ls-salary@tenant-a.example', 'Sunil Salary', 'active'),
  (:uAdm, :A, 'ls-admin@tenant-a.example', 'Arun Admin', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000016d1', :A, 'ls_settings_test', 'Loan settings test', false, false),
  ('00000000-0000-7000-8000-0000000016d2', :A, 'ls_salary_test', 'Loan salary test', false, false),
  ('00000000-0000-7000-8000-0000000016d3', :A, 'ls_admin_test', 'Loan admin test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000016d1', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000016d2', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000016d3', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000016f1', :A, :uSet, '00000000-0000-7000-8000-0000000016d1', true, :uSet),
  ('00000000-0000-7000-8000-0000000016f2', :A, :uSal, '00000000-0000-7000-8000-0000000016d2', true, :uSet),
  ('00000000-0000-7000-8000-0000000016f3', :A, :uAdm, '00000000-0000-7000-8000-0000000016d3', true, :uSet);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uSet, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uSal, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set set '''5555555555555555555555555555555555555555555555555555555555555555'''
\set sal '''6666666666666666666666666666666666666666666666666666666666666666'''
\set adm '''7777777777777777777777777777777777777777777777777777777777777777'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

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
-- Asha's request (kind, principal, months, rate, instalment, total): the settings version it was
-- made under.
\set req '$q$INSERT INTO employee_loans (tenant_id, employee_id, kind, principal, months, annual_rate_bp, instalment, total_repayable, purpose, rule_from) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', %L, %s, %s, %s, %s, %s, ''School fees'', ''2026-12-16'') RETURNING settings_version::text$q$'
-- An update of the loan settings by a session: how many rows it changed.
\set upd '$q$WITH u AS (UPDATE loan_settings SET %s RETURNING 1) SELECT count(*)::text FROM u$q$'
CREATE FUNCTION pg_temp.latest() RETURNS text LANGUAGE sql AS $$
  SELECT max(version)::text FROM policy_setting_versions WHERE tenant_id = '00000000-0000-7000-8000-00000000000a' AND area = 'loans'
$$;

-- 1. The owner's answer (item 12), per company, in the loans area with a baseline version.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', advances_enabled::text, advance_net_percent, advance_min_months, advance_max_months, personal_loans_enabled::text,
                                           loan_limit, loan_min_service_years, loan_min_months, loan_max_months, loan_interest_free_up_to,
                                           loan_annual_rate_bp, share_guideline_percent)
                            FROM loan_settings WHERE tenant_id = :A),
  'true 100 1 3 false 300000.00 1 2 24 20000.00 600 40', 'the defaults: advances on (one month''s net, 1 to 3 months since D-81 (3), 00281), personal loans off with the IMP-108 values');
SELECT pg_temp.assert_eq((SELECT personal_loans_enabled::text FROM loan_settings WHERE tenant_id = :B), 'false', 'Tenant B has its own');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', owner_permission, period_kind, statutory::text, screen_path) FROM app.policy_setting_areas WHERE key = 'loans'),
  'payroll.settings.manage none false /payroll/settings/loans', 'the loans area: payroll settings, a change applies from today');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'loans' AND version = 1 AND effective_from IS NULL
                            AND value->>'personal_loans_enabled' = 'false'), 1::bigint, 'a baseline version from the start');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action = 'loan.settings_updated'), 1::bigint, 'the change is audited by the API');

-- 2. The values in force, for any bound user of the company; the owner-only function is not the app's.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', r->>'personal_loans_enabled', r->>'advance_net_percent', r->>'version', (r->>'source' LIKE '%item 12%')::text)
  FROM app.loan_rules() r$q$), 'false 100 1 true', 'Asha reads the values in force, version 1 and its source');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT (app.loan_rules() ? 'tenant_id')::text$q$), 'false', 'without the company''s id');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT app.loan_rules_of(%L)::text$q$, :B)), 'error 42501', 'never another company''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT app.loan_rules()->>'personal_loans_enabled'$q$), 'false', 'Tenant B reads its own');

-- 3. Reading and changing the row: the settings holder changes; salary readers read; nobody else.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM loan_settings$q$), '0', 'an employee does not read the row');
SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, $q$SELECT count(*)::text FROM loan_settings$q$), '1', 'a salary manager reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$SELECT count(*)::text FROM loan_settings$q$), '1', 'the settings holder reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM loan_settings$q$), '0', 'another company does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:upd, 'personal_loans_enabled = true')), '0', 'an employee changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, format(:upd, 'personal_loans_enabled = true')), '0', 'nor a salary manager');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:upd, 'personal_loans_enabled = true')), '0', 'nor an org admin (they lock)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'advance_min_months = 7')), 'error 23514', 'the shortest tenure is not above the longest');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'loan_limit = 1000.50')), 'error 23514', 'limits in whole rupees');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'loan_annual_rate_bp = 4000')), 'error 23514', 'a rate of 36% at most');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'advance_net_percent = 0')), 'error 23514', 'an advance limit of 1% or more');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'advance_net_percent = 101')), 'error 23514', 'and never above one month''s net pay (the owner''s answer)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$UPDATE loan_settings SET tenant_id = '00000000-0000-7000-8000-00000000000b' RETURNING 'x'$q$), 'error 42501', 'the company is not the app''s to change');

-- 4. Off refuses: a personal loan while personal loans are off; an advance within the values, once
--    Asha has a paid payslip (net Rs 96,800 in a paid regular run; the run itself is fixture data).
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'loan', 100000, 12, 600, 8607, 103280)), 'error ACB13', 'no personal loan while they are off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'advance', 30000, 3, 0, 10000, 30000)), 'error 23514', 'no advance without a paid payslip');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, disbursed_at, disbursed_by) VALUES
  ('00000000-0000-7000-8000-0000000016e1', :A, '2026-07-01', '2026-07-31', 'disbursed', now(), :uSal, now(), :uSet, now(), :uSal);
SET session_replication_role = replica;
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net) VALUES
  (:A, '00000000-0000-7000-8000-0000000016e1', :asha, '00000000-0000-7000-8000-0000000016e2', 31, 31, 100000, 100000, 3200, 96800);
SET session_replication_role = origin;
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'advance', 96801, 3, 0, 32267, 96801)), 'error 23514', 'not above one month''s net pay');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'advance', 30000, 3, 0, 10000, 30000)), '1', 'an advance, under version 1');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'advance', 30000, 4, 0, 7500, 30000)), 'error 23514', 'an advance over 1 to 3 months only (D-81 (3))');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'advance', 30000, 0, 0, 30000, 30000)), 'error 23514', 'recovered over one month at least');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'advance', 30000, 3, 100, 10000, 30000)), 'error 23514', 'an advance is interest-free');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.employee_loans', 'settings_version', 'INSERT')::text, 'false', 'the version is the database''s to set');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.employee_loans', 'settings_version', 'UPDATE')::text, 'false', 'and never changed');

-- 5. On offers it: the settings holder switches personal loans on (a new version, from today).
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'personal_loans_enabled = true')), '1', 'the settings holder turns personal loans on');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', version, (effective_from = app.company_today(:A))::text, value->>'personal_loans_enabled')
                            FROM policy_setting_versions WHERE tenant_id = :A AND area = 'loans' ORDER BY version DESC LIMIT 1),
  '2 true true', 'version 2, in force from the company''s today');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', app.loan_rules()->>'personal_loans_enabled', app.loan_rules()->>'version')$q$), 'true 2', 'Asha sees it offered');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'loan', 100000, 12, 600, 8607, 103280)), '2', 'a personal loan, under version 2');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'loan', 100000, 12, 0, 8334, 100000)), 'error 23514', 'at the settings'' rate, not the client''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'loan', 20000, 6, 0, 3334, 20000)), '2', 'interest-free up to Rs 20,000');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'loan', 300001, 12, 600, 25900, 310000)), 'error 23514', 'within the limit');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'loan', 50000, 25, 600, 2200, 53000)), 'error 23514', 'within 2 to 24 months');
SELECT pg_temp.assert_eq((SELECT pg_temp.latest()), '2', 'requests record no version');
SELECT pg_temp.assert_eq((SELECT personal_loans_enabled::text FROM loan_settings WHERE tenant_id = :B), 'false', 'Tenant B is untouched');

-- 6. Existing loans are unaffected by a switch: turned off again, the pending loan keeps its terms
--    and version, payroll still decides it, and only new requests are refused.
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'personal_loans_enabled = false')), '1', 'turned off again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:sal, $q$UPDATE employee_loans SET status = 'approved' WHERE kind = 'loan' AND principal = 100000 RETURNING concat_ws(' ', status, settings_version, annual_rate_bp)$q$),
  'approved 2 600', 'payroll approves the loan requested while they were on, with its terms and version');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'loan', 100000, 12, 600, 8607, 103280)), 'error ACB13', 'a new personal loan is refused again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE employee_loans SET status = 'cancelled' WHERE kind = 'loan' AND principal = 20000 RETURNING status$q$),
  'cancelled', 'Asha still cancels her pending request');

-- 7. Changed limits are used for new requests: advances over at most 4 months, then off.
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'advance_max_months = 4, advance_net_percent = 50')), '1', 'the settings holder shortens advances');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'advance', 10000, 5, 0, 2000, 10000)), 'error 23514', 'five months is now too long');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'advance', 48401, 4, 0, 12101, 48401)), 'error 23514', 'half of the net pay (Rs 48,400) at most');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'advance', 10000, 4, 0, 2500, 10000)), pg_temp.latest(), 'four months, under the new version');
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', months, settings_version), ', ' ORDER BY requested_at) FROM employee_loans WHERE employee_id = :asha AND kind = 'advance' AND settings_version IS NOT NULL),
  '3 1, 4 4', 'the first advance keeps version 1 and its tenure');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'advances_enabled = false')), '1', 'advances switched off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:req, 'advance', 10000, 3, 0, 3334, 10000)), 'error ACB13', 'no advance while they are off');

-- 8. The lock: an org admin locks the area and the settings holder's change is refused.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('loans', 'Agreed with Finance until April')$q$), 'locked', 'locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'advances_enabled = true')), 'error ACB11', 'refused while locked');
SELECT pg_temp.assert_eq((SELECT advances_enabled::text FROM loan_settings WHERE tenant_id = :A), 'false', 'unchanged');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('loans', 'Change agreed')$q$), 'unlocked', 'unlocked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'advances_enabled = true')), '1', 'changed once unlocked');

-- 9. A new company gets its own defaults.
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone)
  VALUES ('00000000-0000-7000-8000-0000000016c1', 'Loan Test Co', 'loan-test-co', 'LTC', 'active', 'Asia/Kolkata');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', advances_enabled::text, personal_loans_enabled::text) FROM loan_settings WHERE tenant_id = '00000000-0000-7000-8000-0000000016c1'),
  'true false', 'a new company starts with the defaults');
SELECT pg_temp.assert_fails($q$DELETE FROM loan_settings WHERE tenant_id = '00000000-0000-7000-8000-0000000016c1'$q$, 'P0001', 'never deleted');
