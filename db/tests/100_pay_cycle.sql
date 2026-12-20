-- Migration 00076 (IMP-162; owner decisions 2026-12-16 items 7, 8 and F3; BR-PAY-002, BR-PAY-003):
-- the pay cycle and the salary structure template on payroll_settings (the payroll area of the
-- IMP-152 framework: versioned, audited, lockable). Pay on the last working day of the company's
-- week less company-wide published holidays, or on a fixed day; the input cutoff on the 25th, company
-- time; each component rounded to the rupee; Basic 50% of gross, HRA 40% of Basic (50% in a metro),
-- the balance Special allowance, never negative; employer PF and gratuity (4.81% of Basic) inside
-- CTC; the maternity medical bonus Rs 3,500. Red first: before 00076 none of these exists.
-- Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uPay '''00000000-0000-7000-8000-0000000100a1'''
\set uRun '''00000000-0000-7000-8000-0000000100a2'''
\set uAdm '''00000000-0000-7000-8000-0000000100a3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'pc-pay@tenant-a.example', 'Padma Payroll', 'active'),
  (:uRun, :A, 'pc-run@tenant-a.example', 'Ravi Runs', 'active'),
  (:uAdm, :A, 'pc-admin@tenant-a.example', 'Arjun Admin', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000100d1', :A, 'pc_settings_test', 'Pay cycle settings test', false, false),
  ('00000000-0000-7000-8000-0000000100d2', :A, 'pc_runs_test', 'Pay cycle runs test', false, false),
  ('00000000-0000-7000-8000-0000000100d3', :A, 'pc_admin_test', 'Pay cycle admin test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000100d1', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000100d2', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000100d3', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000100f1', :A, :uPay, '00000000-0000-7000-8000-0000000100d1', true, :uPay),
  ('00000000-0000-7000-8000-0000000100f2', :A, :uRun, '00000000-0000-7000-8000-0000000100d2', true, :uRun),
  ('00000000-0000-7000-8000-0000000100f3', :A, :uAdm, '00000000-0000-7000-8000-0000000100d3', true, :uAdm);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRun, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
\set pay '''1111111111111111111111111111111111111111111111111111111111111111'''
\set run '''2222222222222222222222222222222222222222222222222222222222222222'''
\set adm '''3333333333333333333333333333333333333333333333333333333333333333'''
\set asha '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bala '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

-- 1. The owner's defaults (items 7, 8, F3) on a company's payroll settings.
INSERT INTO payroll_settings (tenant_id) VALUES (:A), (:B);
SELECT pg_temp.assert_eq((SELECT pay_date_rule || ' ' || input_cutoff_day || ' ' || rounding FROM payroll_settings WHERE tenant_id = :A),
  'last_working_day 25 nearest_rupee', 'pay on the last working day, cutoff the 25th, each component to the rupee');
SELECT pg_temp.assert_eq((SELECT template_basic_percent || ' ' || template_hra_percent || ' ' || template_hra_metro_percent || ' ' || hra_metro::text
  FROM payroll_settings WHERE tenant_id = :A), '50.00 40.00 50.00 true', 'Basic 50% of gross; HRA 40% of Basic, 50% in a metro; Bengaluru a metro (rule 279)');
SELECT pg_temp.assert_eq((SELECT ctc_includes_employer_costs::text || ' ' || gratuity_percent || ' ' || maternity_medical_bonus FROM payroll_settings WHERE tenant_id = :A),
  'true 4.81 3500.00', 'employer PF and gratuity (4.81% of Basic) inside CTC; medical bonus Rs 3,500');

-- 2. The template never leaves the Special allowance negative; one rounding rule.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET template_basic_percent = 80 RETURNING 'x'$q$), 'error 23514',
  'Basic 80% with HRA 50% of it is more than the gross');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET template_basic_percent = 100, template_hra_percent = 0, template_hra_metro_percent = 0 RETURNING template_basic_percent::text$q$),
  '100.00', 'all Basic and no HRA is a zero balance, allowed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET template_basic_percent = 50, template_hra_percent = 40, template_hra_metro_percent = 50 RETURNING 'x'$q$),
  'x', 'back to the defaults');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET rounding = 'none' RETURNING 'x'$q$), 'error 23514', 'only the rupee rounding the engine has');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET input_cutoff_day = 0 RETURNING 'x'$q$), 'error 23514', 'a cutoff day is 1 to 31');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET pay_date_rule = 'first_monday' RETURNING 'x'$q$), 'error 23514', 'two pay date rules');
SELECT pg_temp.assert_eq(pg_temp.as_app(:run, $q$WITH u AS (UPDATE payroll_settings SET input_cutoff_day = 20 RETURNING 1) SELECT count(*)::text FROM u$q$), '0',
  'a run manager does not change the settings');

-- 3. Changes are versions of the payroll area, by the holder, from a date.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET input_cutoff_day = 20 RETURNING input_cutoff_day::text$q$), '20', 'the holder changes the cutoff');
SELECT pg_temp.assert_eq((SELECT (value ->> 'input_cutoff_day') || ' ' || (changed_by = :uPay)::text || ' ' || (effective_from IS NOT NULL)::text
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'payroll' ORDER BY version DESC LIMIT 1), '20 true true', 'recorded as a version of the payroll area, dated');
SELECT pg_temp.assert_eq((SELECT (value ? 'template_basic_percent')::text || ' ' || (value ? 'hra_metro')::text || ' ' || (value ? 'maternity_medical_bonus')::text
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'payroll' ORDER BY version DESC LIMIT 1), 'true true true', 'the template values are in the version');

-- 4. The org admin's lock covers the new values; unlocking lets them change again.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('payroll', 'Payroll month-end review')$q$), 'locked', 'the admin locks payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET template_hra_percent = 45 RETURNING 'x'$q$), 'error ACB11', 'locked: the template is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET pay_date_rule = 'fixed_day' RETURNING 'x'$q$), 'error ACB11', 'locked: the pay date rule is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('payroll', 'Review finished')$q$), 'unlocked', 'the admin unlocks');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE payroll_settings SET input_cutoff_day = 25 RETURNING input_cutoff_day::text$q$), '25', 'unlocked: changes apply again');

-- 5. The pay date: the last working day of the company's week, less company-wide published holidays.
INSERT INTO holiday_calendars (id, tenant_id, year, status, published_at) VALUES ('00000000-0000-7000-8000-0000000100c1', :A, 2027, 'published', now());
INSERT INTO holiday_calendars (id, tenant_id, year, status) VALUES ('00000000-0000-7000-8000-0000000100c2', :A, 2028, 'draft');
-- Saturday 30 and Sunday 31 January 2027 are weekly offs.
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-01-01')::text, '2027-01-29', 'January 2027: Friday the 29th, the weekend skipped');
INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES (:A, '00000000-0000-7000-8000-0000000100c1', '2027-01-29', 'Company day');
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-01-15')::text, '2027-01-28', 'a published holiday on the 29th: Thursday the 28th');
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:B, '2027-01-01')::text, '2027-01-29', 'another company''s holiday does not count');
INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES (:A, '00000000-0000-7000-8000-0000000100c2', '2028-03-31', 'Draft day');
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2028-03-01')::text, '2028-03-31', 'a draft calendar''s day is a working day (Friday 31 March 2028)');
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-07-01')::text, '2027-07-30', 'July 2027: Saturday the 31st skipped');
-- A fixed day: that day of the month, the last day of a shorter month; since 00133 (D-16 (7)) moved
-- to the previous working day when it is a weekly off or holiday (Sunday 28 February 2027: Friday
-- the 26th; db test 155).
UPDATE payroll_settings SET pay_date_rule = 'fixed_day', pay_day = 31 WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-02-01')::text, '2027-02-26', 'fixed 31st in February: the 28th, a Sunday, so Friday the 26th');
UPDATE payroll_settings SET pay_day = 15 WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(app.payroll_pay_date_of(:A, '2027-02-01')::text, '2027-02-15', 'fixed 15th');
UPDATE payroll_settings SET pay_date_rule = 'last_working_day' WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.payroll_pay_date_of(uuid, date)', 'EXECUTE'), false, 'the company-level function is owner only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:run, $q$SELECT app.payroll_pay_date('2027-01-10')::text$q$), '2027-01-28', 'a run manager reads the bound company''s pay date');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT app.payroll_pay_date('2027-01-10')::text$q$), '2027-01-28', 'so does the settings holder');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha, $q$SELECT app.payroll_pay_date('2027-01-10')::text$q$), 'null', 'nobody else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bala, $q$SELECT app.payroll_pay_date('2027-01-10')::text$q$), 'null', 'nor another company''s user');

-- 6. The cutoff: inputs are taken up to the cutoff day; it ends at the start of the next day, company time (IST).
SELECT pg_temp.assert_eq(app.payroll_input_cutoff_day_of(:A, '2027-01-10')::text, '2027-01-25', 'the 25th');
SELECT pg_temp.assert_eq(app.payroll_input_cutoff_of(:A, '2027-01-01') AT TIME ZONE 'UTC', '2027-01-25 18:30:00'::timestamp,
  'the 25th: up to midnight IST, 18:30 UTC');
UPDATE payroll_settings SET input_cutoff_day = 31 WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(app.payroll_input_cutoff_day_of(:A, '2027-02-01')::text, '2027-02-28', 'a cutoff day past the month''s end is its last day');
SELECT pg_temp.assert_eq(app.payroll_input_cutoff_day_of(:A, '2027-03-01')::text, '2027-03-31', 'the 31st in March');
SELECT pg_temp.assert_eq(app.payroll_input_cutoff_of(:A, '2027-02-01') AT TIME ZONE 'UTC', '2027-02-28 18:30:00'::timestamp,
  'a cutoff past February''s end is its last day');
UPDATE payroll_settings SET input_cutoff_day = 25 WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.payroll_input_cutoff_of(uuid, date)', 'EXECUTE')
  OR has_function_privilege('acube_app', 'app.payroll_input_cutoff_day_of(uuid, date)', 'EXECUTE'), false, 'owner only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:run, $q$SELECT coalesce(app.payroll_run_cutoff(gen_random_uuid())::text, 'none')$q$), 'none', 'no cutoff without a run');
SELECT pg_temp.assert_eq(strpos(pg_get_functiondef('app.payroll_run_cutoff(uuid)'::regprocedure), 'payroll.runs.view') > 0, true, 'a run''s cutoff for run readers only');

-- 7. Inputs after the cutoff: for run readers only, nothing for others or for an unknown run.
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.payroll_run_after_cutoff(uuid)', 'EXECUTE'), true, 'the application reads the run''s list');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha, $q$SELECT count(*)::text FROM app.payroll_run_after_cutoff(gen_random_uuid())$q$), '0', 'nothing without a run');
SELECT pg_temp.assert_eq(strpos(pg_get_functiondef('app.payroll_run_after_cutoff(uuid)'::regprocedure), 'payroll.runs.view') > 0, true, 'run readers only');
SELECT pg_temp.assert_eq(strpos(pg_get_functiondef('app.payroll_run_after_cutoff(uuid)'::regprocedure), 'x.kind = ''regular''') > 0, true, 'regular runs only');
