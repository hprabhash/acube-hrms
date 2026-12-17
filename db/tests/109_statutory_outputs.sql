-- Migration 00085 (IMP-178; owner decision 2026-12-16 item 25 and F5; PAY-009): what the statutory outputs
-- need besides the approved runs' lines. The UAN and ESI IP number per employee (formats only, unique in
-- the company, in scope with the financial-identifier permissions, never another company's; payroll reads
-- them through a function that needs all-branch payroll.runs.manage); the statutory output settings (NCP
-- rounding up by default, one format version each, versioned and lockable, changed by the payroll settings
-- holder only); and the settings an approved run's outputs use, as recorded at its approval. Red first:
-- before 00085 none of this exists. Synthetic data only; every identifier below is made up.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uPay '''00000000-0000-7000-8000-0000001094c1'''
\set uSet '''00000000-0000-7000-8000-0000001094c2'''
\set uBank '''00000000-0000-7000-8000-0000001094c3'''
\set uView '''00000000-0000-7000-8000-0000001094c4'''
\set uOrg '''00000000-0000-7000-8000-0000001094c5'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'so-payroll@tenant-a.example', 'Padma Payroll', 'active'),
  (:uSet, :A, 'so-settings@tenant-a.example', 'Sunil Settings', 'active'),
  (:uBank, :A, 'so-bank@tenant-a.example', 'Bina Bank', 'active'),
  (:uView, :A, 'so-view@tenant-a.example', 'Vikram Viewer', 'active'),
  (:uOrg, :A, 'so-org@tenant-a.example', 'Omkar Org', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000001094d1', :A, 'so_payroll_test', 'Statutory payroll test', false, false),
  ('00000000-0000-7000-8000-0000001094d2', :A, 'so_settings_test', 'Statutory settings test', false, false),
  ('00000000-0000-7000-8000-0000001094d3', :A, 'so_bank_test', 'Statutory bank test', false, false),
  ('00000000-0000-7000-8000-0000001094d4', :A, 'so_view_test', 'Statutory viewer test', false, false),
  ('00000000-0000-7000-8000-0000001094d5', :A, 'so_org_test', 'Statutory org test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000001094d1', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001094d2', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001094d3', 'employees.bank.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001094d3', 'employees.bank.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000001094d4', 'payroll.runs.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000001094d4', 'employees.bank.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000001094d5', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000001094e1', :A, :uPay, '00000000-0000-7000-8000-0000001094d1', true, :uPay),
  ('00000000-0000-7000-8000-0000001094e2', :A, :uSet, '00000000-0000-7000-8000-0000001094d2', true, :uPay),
  ('00000000-0000-7000-8000-0000001094e3', :A, :uBank, '00000000-0000-7000-8000-0000001094d3', true, :uPay),
  ('00000000-0000-7000-8000-0000001094e4', :A, :uView, '00000000-0000-7000-8000-0000001094d4', true, :uPay),
  ('00000000-0000-7000-8000-0000001094e5', :A, :uOrg, '00000000-0000-7000-8000-0000001094d5', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uSet, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBank, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOrg, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set pay '''1111111111111111111111111111111111111111111111111111111111111111'''
\set set '''2222222222222222222222222222222222222222222222222222222222222222'''
\set bank '''3333333333333333333333333333333333333333333333333333333333333333'''
\set view '''4444444444444444444444444444444444444444444444444444444444444444'''
\set org '''5555555555555555555555555555555555555555555555555555555555555555'''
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
-- Records Asha's numbers (%1 UAN, %2 IP number): the rows written.
\set putNumbers '$q$WITH u AS (INSERT INTO employee_statutory_numbers (tenant_id, employee_id, uan, esi_ip_number) VALUES (%1$L, %2$L, %3$L, %4$L) ON CONFLICT (tenant_id, employee_id) DO UPDATE SET uan = EXCLUDED.uan, esi_ip_number = EXCLUDED.esi_ip_number RETURNING 1) SELECT count(*)::text FROM u$q$'

-- 1. The settings row per company and the statutory_outputs area with its baseline; the audit names.
SELECT pg_temp.assert_eq((SELECT count(*) FROM statutory_output_settings WHERE tenant_id IN (:A, :B) AND ecr_ncp_rounding = 'up'
  AND ecr_format_version = 'epfo_ecr_2_0' AND esi_format_version = 'esic_monthly_v1' AND pt_format_version = 'ka_pt_monthly_v1'
  AND form130_format_version = 'form130_bc_draft_v1'), 2::bigint, 'each company has its settings: NCP half days rounded up (F5), one format version each');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', owner_permission, period_kind, statutory::text, screen_path, array_to_string(lock_tables, ',')) FROM app.policy_setting_areas WHERE key = 'statutory_outputs'),
  'payroll.settings.manage payroll_month true /payroll/settings/statutory-outputs statutory_output_settings', 'the area: payroll settings, by payroll month, statutory');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'statutory_outputs' AND version = 1 AND value->>'ecr_ncp_rounding' = 'up'),
  1::bigint, 'a baseline version');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action IN ('employee.statutory_numbers_set', 'payroll_run.ecr_exported',
  'payroll_run.esi_register_exported', 'payroll_run.pt_register_exported', 'payroll.tax_certificate_draft_exported', 'payroll.statutory_output_settings_updated')),
  6::bigint, 'the exports and changes are audited by the API');
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone) VALUES ('00000000-0000-7000-8000-0000001094f1', 'New Co', 'new-co-109', 'NCO', 'active', 'Asia/Kolkata');
SELECT pg_temp.assert_eq((SELECT count(*) FROM statutory_output_settings WHERE tenant_id = '00000000-0000-7000-8000-0000001094f1'), 1::bigint, 'a new company gets its settings');

-- 2. The settings: the payroll settings holder changes the rounding; run readers read it; nobody else
--    does; the format versions are not the app's to change; an unknown rounding is refused.
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT ecr_ncp_rounding FROM statutory_output_settings$q$), 'up', 'a run viewer reads the settings');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$WITH u AS (UPDATE statutory_output_settings SET ecr_ncp_rounding = 'down' RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'but changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM statutory_output_settings$q$), '0', 'an employee reads nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$WITH u AS (UPDATE statutory_output_settings SET ecr_ncp_rounding = 'nearest' RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 23514', 'an unknown rounding is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$WITH u AS (UPDATE statutory_output_settings SET ecr_format_version = 'epfo_ecr_2_0' RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 42501', 'the format versions are not the app''s to change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$WITH u AS (UPDATE statutory_output_settings SET ecr_ncp_rounding = 'down' RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'another company changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$WITH d AS (DELETE FROM statutory_output_settings RETURNING 1) SELECT count(*)::text FROM d$q$), 'error 42501', 'the app deletes nothing');

-- 3. A run records the version its approval saw (set by the database only); its outputs keep it, and a
--    run approved before 00085 uses the version recorded by its approval time, else the baseline.
ALTER TABLE payroll_runs DISABLE TRIGGER payroll_runs_zz_statutory_outputs;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  ('00000000-0000-7000-8000-0000001094a1', :A, '2026-09-01', '2026-09-30', 'approved', now() - interval '3 days', :uPay,
   (SELECT changed_at FROM policy_setting_versions WHERE tenant_id = :A AND area = 'statutory_outputs' AND version = 1) - interval '1 day', :uSet);
ALTER TABLE payroll_runs ENABLE TRIGGER payroll_runs_zz_statutory_outputs;
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  ('00000000-0000-7000-8000-0000001094a2', :A, '2026-11-01', '2026-11-30', 'approved', now() - interval '2 days', :uPay, now(), :uSet);
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', coalesce(statutory_outputs_version::text, 'none'), (SELECT statutory_outputs_version::text FROM payroll_runs WHERE id = '00000000-0000-7000-8000-0000001094a2'))
  FROM payroll_runs WHERE id = '00000000-0000-7000-8000-0000001094a1'), 'none 1', 'the approval records the version in force; a run from before 00085 has none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$WITH u AS (UPDATE statutory_output_settings SET ecr_ncp_rounding = 'down' RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'the settings holder rounds down');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', version::text, (changed_by = :uSet)::text, source, value->>'ecr_ncp_rounding') FROM policy_setting_versions
  WHERE tenant_id = :A AND area = 'statutory_outputs' ORDER BY version DESC LIMIT 1), '2 true Company setting down', 'a new version by the holder');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by) VALUES
  ('00000000-0000-7000-8000-0000001094a4', :A, '2027-01-01', '2027-01-29', 'computed', now(), :uPay);
SELECT pg_temp.assert_eq((SELECT coalesce(statutory_outputs_version::text, 'none') FROM payroll_runs WHERE id = '00000000-0000-7000-8000-0000001094a4'), 'none', 'not before approval');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  ('00000000-0000-7000-8000-0000001094a3', :A, '2026-12-01', '2026-12-31', 'approved', now(), :uPay, now(), :uSet);
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT concat_ws(' ', r->>'version', r->>'ecr_ncp_rounding') FROM app.statutory_output_settings_for_run('00000000-0000-7000-8000-0000001094a1') r$q$),
  '1 up', 'a run approved before 00085 and before any version uses the baseline');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT concat_ws(' ', r->>'version', r->>'ecr_ncp_rounding') FROM app.statutory_output_settings_for_run('00000000-0000-7000-8000-0000001094a2') r$q$),
  '1 up', 'a run approved before the change keeps rounding up');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT concat_ws(' ', r->>'version', r->>'ecr_ncp_rounding') FROM app.statutory_output_settings_for_run('00000000-0000-7000-8000-0000001094a3') r$q$),
  '2 down', 'a run approved after it rounds down');
SELECT pg_temp.assert_eq((SELECT has_column_privilege('acube_app', 'payroll_runs', 'statutory_outputs_version', 'UPDATE')::text
  || ' ' || has_column_privilege('acube_app', 'payroll_runs', 'statutory_outputs_version', 'INSERT')::text), 'false false', 'the app cannot set the recorded version');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT coalesce(app.statutory_output_settings_for_run('00000000-0000-7000-8000-0000001094a3')::text, 'none')$q$), 'none', 'an employee reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT coalesce(app.statutory_output_settings_for_run('00000000-0000-7000-8000-0000001094a3')::text, 'none')$q$), 'none', 'nor another company');

-- 4. An org admin's lock stops a change.
SELECT pg_temp.assert_eq(pg_temp.as_app(:org, $q$SELECT app.lock_policy_setting('statutory_outputs', 'CA reviewing the ECR rounding')$q$), 'locked', 'an org admin locks them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$WITH u AS (UPDATE statutory_output_settings SET ecr_ncp_rounding = 'up' RETURNING 1) SELECT count(*)::text FROM u$q$), 'error ACB11', 'a locked area is not changed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:org, $q$SELECT app.unlock_policy_setting('statutory_outputs', 'Review done')$q$), 'unlocked', 'and unlocks them');

-- 5. Statutory numbers: formats only, unique in the company; written in scope with employees.bank.manage,
--    read with the bank view; payroll reads them through the function, with all-branch payroll.runs.manage.
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putNumbers, :A, :asha, '100200300400', '3100123456')), '1', 'the bank-detail manager records Asha''s UAN and IP number');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putNumbers, :A, :asha, '10020030040', '3100123456')), 'error 23514', 'a UAN of 11 digits is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putNumbers, :A, :asha, '1002003004OO', '3100123456')), 'error 23514', 'letters in a UAN are refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putNumbers, :A, :asha, '100200300400', '31001234567')), 'error 23514', 'an IP number of 11 digits is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putNumbers, :A, :asha, NULL, NULL)), 'error 23514', 'a row holds at least one number (clearing deletes it)');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  ('00000000-0000-7000-8000-0000001094b1', :A, 'ATS-109001', 'Ravi', 'Fictional', 'ravi-109@tenant-a.example', '2026-01-05', 'active');
SELECT pg_temp.assert_fails($q$INSERT INTO employee_statutory_numbers (tenant_id, employee_id, uan) VALUES ('00000000-0000-7000-8000-00000000000a',
  '00000000-0000-7000-8000-0000001094b1', '100200300400')$q$, '23505', 'a UAN is unique in the company');
SELECT pg_temp.assert_fails($q$INSERT INTO employee_statutory_numbers (tenant_id, employee_id, esi_ip_number) VALUES ('00000000-0000-7000-8000-00000000000a',
  '00000000-0000-7000-8000-0000001094b1', '3100123456')$q$, '23505', 'an IP number is unique in the company');
INSERT INTO employee_statutory_numbers (tenant_id, employee_id, uan) VALUES (:B, '00000000-0000-7000-8000-0000000000b5', '100200300400');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_statutory_numbers WHERE uan = '100200300400'), 2::bigint, 'another company may hold the same number (a fictional coincidence; unique per company)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT concat_ws(' ', uan, esi_ip_number) FROM employee_statutory_numbers$q$), '100200300400 3100123456', 'the bank-detail viewer reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:putNumbers, :A, :asha, '100200300401', '3100123456')), 'error 42501', 'but writes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT count(*)::text FROM employee_statutory_numbers$q$), '0', 'payroll alone reads no row directly');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT concat_ws(' ', uan, esi_ip_number) FROM app.payroll_employee_statutory_numbers(ARRAY[%L]::uuid[])$q$, :asha)),
  '100200300400 3100123456', 'payroll reads them through the function');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$SELECT count(*)::text FROM app.payroll_employee_statutory_numbers(ARRAY[%L]::uuid[])$q$, :asha)),
  '0', 'a run viewer does not (the exports need payroll.runs.manage)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM employee_statutory_numbers$q$), '0', 'Asha reads no row (HR keeps them)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM employee_statutory_numbers$q$), '0', 'another company reads nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format($q$SELECT count(*)::text FROM app.payroll_employee_statutory_numbers(ARRAY[%L]::uuid[])$q$, :asha)), '0', 'nor through the function');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format(:putNumbers, :A, :asha, '900200300400', NULL)), 'error 42501', 'nor writes A''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, $q$WITH d AS (DELETE FROM employee_statutory_numbers RETURNING 1) SELECT count(*)::text FROM d$q$), '1', 'the manager clears them');
