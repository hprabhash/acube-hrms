-- Migration 00087 (IMP-191; research 2026-12-17, E1 to F6): the EPS membership per employee (in EPS unless
-- payroll records a reason; written in scope with employees.bank.manage; payroll reads only who is outside
-- EPS, through a function), the EPS and professional tax statement settings (versioned, lockable,
-- provisional defaults with their source), the run line's EPS and EDLI wages, and the membership and age
-- limit as run inputs. Red first: before 00087 none of this exists. Synthetic data only; every identifier
-- below is made up.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uPay '''00000000-0000-7000-8000-0000001114c1'''
\set uSet '''00000000-0000-7000-8000-0000001114c2'''
\set uBank '''00000000-0000-7000-8000-0000001114c3'''
\set uView '''00000000-0000-7000-8000-0000001114c4'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'sc-payroll@tenant-a.example', 'Padma Payroll', 'active'),
  (:uSet, :A, 'sc-settings@tenant-a.example', 'Sunil Settings', 'active'),
  (:uBank, :A, 'sc-bank@tenant-a.example', 'Bina Bank', 'active'),
  (:uView, :A, 'sc-view@tenant-a.example', 'Vikram Viewer', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000001114d1', :A, 'sc_payroll_test', 'Corrections payroll test', false, false),
  ('00000000-0000-7000-8000-0000001114d2', :A, 'sc_settings_test', 'Corrections settings test', false, false),
  ('00000000-0000-7000-8000-0000001114d3', :A, 'sc_bank_test', 'Corrections bank test', false, false),
  ('00000000-0000-7000-8000-0000001114d4', :A, 'sc_view_test', 'Corrections viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000001114d1', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001114d2', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001114d3', 'employees.bank.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001114d3', 'employees.bank.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000001114d4', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000001114e1', :A, :uPay, '00000000-0000-7000-8000-0000001114d1', true, :uPay),
  ('00000000-0000-7000-8000-0000001114e2', :A, :uSet, '00000000-0000-7000-8000-0000001114d2', true, :uPay),
  ('00000000-0000-7000-8000-0000001114e3', :A, :uBank, '00000000-0000-7000-8000-0000001114d3', true, :uPay),
  ('00000000-0000-7000-8000-0000001114e4', :A, :uView, '00000000-0000-7000-8000-0000001114d4', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uSet, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBank, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set pay '''1111111111111111111111111111111111111111111111111111111111111111'''
\set set '''2222222222222222222222222222222222222222222222222222222222222222'''
\set bank '''3333333333333333333333333333333333333333333333333333333333333333'''
\set view '''4444444444444444444444444444444444444444444444444444444444444444'''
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
-- Records Asha's membership (%3 UAN, %4 in EPS, %5 reason, %6 date of first joining EPF): the rows written.
\set putEps '$q$WITH u AS (INSERT INTO employee_statutory_numbers (tenant_id, employee_id, uan, eps_member, eps_exclusion, epf_first_joined_on) VALUES (%1$L, %2$L, %3$L, %4$L, %5$L, %6$L) ON CONFLICT (tenant_id, employee_id) DO UPDATE SET uan = EXCLUDED.uan, eps_member = EXCLUDED.eps_member, eps_exclusion = EXCLUDED.eps_exclusion, epf_first_joined_on = EXCLUDED.epf_first_joined_on RETURNING 1) SELECT count(*)::text FROM u$q$'

-- 1. The provisional defaults with their source; the audit names.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', eps_age_limit, eps_new_member_cutoff, pt_statement_frequency, pt_quarterly_threshold)
  FROM statutory_output_settings WHERE tenant_id = :A), '58 2014-09-01 by_amount 5000.00', 'EPS to 58, the 1 Sep 2014 cutoff, the PT statement by amount at Rs 5,000');
SELECT pg_temp.assert_eq((SELECT title || ' | ' || (default_source LIKE '%G.S.R. 609(E)%' AND default_source LIKE '%s.6A(1)%' AND default_source LIKE '%Provisional%')::text
  FROM app.policy_setting_areas WHERE key = 'statutory_outputs'), 'Statutory outputs and EPS rules | true', 'the area names its new values'' sources, provisional');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action IN ('employee.eps_membership_set', 'payroll_run.esi_upload_exported')),
  2::bigint, 'the membership changes and the ESI upload are audited by the API');
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone) VALUES ('00000000-0000-7000-8000-0000001114f1', 'New Co', 'new-co-111', 'NCO', 'active', 'Asia/Kolkata');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = '00000000-0000-7000-8000-0000001114f1' AND area = 'statutory_outputs'
  AND (value->>'eps_age_limit')::int = 58 AND value->>'pt_statement_frequency' = 'by_amount'), 1::bigint, 'a new company''s baseline holds them');

-- 2. The settings holder changes them; a value out of range is refused; each change is a version.
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$WITH u AS (UPDATE statutory_output_settings SET eps_age_limit = 49 RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 23514', 'an age limit below 50 is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$WITH u AS (UPDATE statutory_output_settings SET pt_statement_frequency = 'yearly' RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 23514', 'an unknown statement period is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$WITH u AS (UPDATE statutory_output_settings SET pt_quarterly_threshold = -1 RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 23514', 'a negative threshold is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$WITH u AS (UPDATE statutory_output_settings SET eps_age_limit = 60 RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'a run viewer changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$WITH u AS (UPDATE statutory_output_settings SET eps_age_limit = 60, eps_new_member_cutoff = '2014-09-01', pt_statement_frequency = 'quarterly', pt_quarterly_threshold = 2500 RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'the settings holder changes them');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', source, value->>'eps_age_limit', value->>'pt_statement_frequency') FROM policy_setting_versions
  WHERE tenant_id = :A AND area = 'statutory_outputs' ORDER BY version DESC LIMIT 1), 'Company setting 60 quarterly', 'a new version');

-- 3. The membership: in EPS unless a reason is recorded; joined_above_ceiling needs its date; a row may
--    hold only the membership; written by the bank-detail manager in scope.
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putEps, :A, :asha, NULL, false, 'joined_above_ceiling', '2024-07-01')), '1', 'Asha recorded outside EPS, no number needed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putEps, :A, :asha, NULL, false, 'joined_above_ceiling', NULL)), 'error 23514', 'joined_above_ceiling needs the date of first joining');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putEps, :A, :asha, NULL, false, NULL, NULL)), 'error 23514', 'outside EPS needs a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putEps, :A, :asha, '100200300411', true, 'other', NULL)), 'error 23514', 'a member has no reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putEps, :A, :asha, NULL, false, 'retired', NULL)), 'error 23514', 'an unknown reason is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putEps, :A, :asha, NULL, true, NULL, NULL)), 'error 23514', 'a member with no number keeps no row');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:putEps, :A, :asha, NULL, false, 'other', NULL)), 'error 42501', 'a run viewer writes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format(:putEps, :A, :asha, NULL, false, 'other', NULL)), 'error 42501', 'nor another company');

-- 4. Payroll reads only who is outside EPS, through the function; the cutoff through its own.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT string_agg(employee_id::text, ',') FROM app.payroll_employee_eps_non_members(ARRAY[%L]::uuid[])$q$, :asha)),
  '00000000-0000-7000-8000-0000000000a5', 'a run manager sees Asha is outside EPS');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$SELECT count(*)::text FROM app.payroll_employee_eps_non_members(ARRAY[%L]::uuid[])$q$, :asha)),
  '1', 'so does a run viewer (the run''s figures depend on it)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT count(*)::text FROM app.payroll_employee_eps_non_members(ARRAY[%L]::uuid[])$q$, :asha)),
  '0', 'Asha herself reads nothing through it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format($q$SELECT count(*)::text FROM app.payroll_employee_eps_non_members(ARRAY[%L]::uuid[])$q$, :asha)),
  '0', 'nor another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, $q$SELECT app.eps_new_member_cutoff()::text$q$), '2014-09-01', 'the bank-detail manager reads the cutoff');
SELECT pg_temp.assert_eq((SELECT coalesce(app.eps_new_member_cutoff()::text, 'none')), 'none', 'nobody bound reads none');

-- 5. The run line's EPS and EDLI wages: the app writes them; never above the PF wages.
SELECT pg_temp.assert_eq((SELECT has_column_privilege('acube_app', 'payroll_run_lines', 'pf_eps_wages', 'INSERT')::text || ' '
  || has_column_privilege('acube_app', 'payroll_run_lines', 'pf_edli_wages', 'INSERT')::text || ' '
  || has_column_privilege('acube_app', 'payroll_run_lines', 'pf_eps_wages', 'UPDATE')::text), 'true true false', 'written with the line, never changed');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_constraint WHERE conname IN ('payroll_run_lines_eps_wages', 'payroll_run_lines_edli_wages')
  AND pg_get_constraintdef(oid) LIKE '%<= pf_wages%'), 2::bigint, 'never above the PF wages');

-- 6. The membership and the age limit are inputs of a run: a change shows on its fingerprint.
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status) VALUES
  ('00000000-0000-7000-8000-0000001114a1', :A, '2027-02-01', '2027-02-26', 'draft');
-- Not CREATE TABLE AS: that is a security-restricted operation, where as_app cannot SET ROLE.
CREATE TEMP TABLE marks (m jsonb);
INSERT INTO marks SELECT pg_temp.as_app(:pay, $q$SELECT app.payroll_input_marks('00000000-0000-7000-8000-0000001114a1')::text$q$)::jsonb;
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putEps, :A, :asha, NULL, false, 'other', NULL)), '1', 'Asha''s reason changes');
SELECT pg_temp.assert_eq((SELECT (pg_temp.as_app(:pay, $q$SELECT app.payroll_input_marks('00000000-0000-7000-8000-0000001114a1')::text$q$)::jsonb->>'tax_ids')
  <> (SELECT m->>'tax_ids' FROM marks)), true, 'the membership is an input');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$WITH u AS (UPDATE statutory_output_settings SET eps_age_limit = 58 RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'the age limit changes');
SELECT pg_temp.assert_eq((SELECT (pg_temp.as_app(:pay, $q$SELECT app.payroll_input_marks('00000000-0000-7000-8000-0000001114a1')::text$q$)::jsonb->>'settings')
  <> (SELECT m->>'settings' FROM marks)), true, 'the age limit is an input');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, $q$WITH d AS (DELETE FROM employee_statutory_numbers RETURNING 1) SELECT count(*)::text FROM d$q$), '1', 'the manager clears the record');
