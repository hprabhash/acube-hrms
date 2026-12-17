-- Migration 00090 (IMP-187; owner decision 2026-12-16 F4, verified; BR-PAY-001): the EPF, EPS and EDLI
-- wage ceiling and the day it applies from as a statutory output setting (versioned, lockable, provisional
-- with its source), readable by any bound user of the company; the run line's government EPS base and
-- the parts of a split month, written with the line; the eps_enrol and loan_short flags; the ceiling as a
-- run input. Red first: before 00090 none of this exists. Synthetic data only; every identifier below is
-- made up.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uPay '''00000000-0000-7000-8000-0000001144c1'''
\set uSet '''00000000-0000-7000-8000-0000001144c2'''
\set uView '''00000000-0000-7000-8000-0000001144c3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'wc-payroll@tenant-a.example', 'Pallavi Payroll', 'active'),
  (:uSet, :A, 'wc-settings@tenant-a.example', 'Sameer Settings', 'active'),
  (:uView, :A, 'wc-view@tenant-a.example', 'Vani Viewer', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000001144d1', :A, 'wc_payroll_test', 'Ceiling payroll test', false, false),
  ('00000000-0000-7000-8000-0000001144d2', :A, 'wc_settings_test', 'Ceiling settings test', false, false),
  ('00000000-0000-7000-8000-0000001144d3', :A, 'wc_view_test', 'Ceiling viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000001144d1', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001144d2', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001144d3', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000001144e1', :A, :uPay, '00000000-0000-7000-8000-0000001144d1', true, :uPay),
  ('00000000-0000-7000-8000-0000001144e2', :A, :uSet, '00000000-0000-7000-8000-0000001144d2', true, :uPay),
  ('00000000-0000-7000-8000-0000001144e3', :A, :uView, '00000000-0000-7000-8000-0000001144d3', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uSet, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set pay '''5555555555555555555555555555555555555555555555555555555555555555'''
\set set '''6666666666666666666666666666666666666666666666666666666666666666'''
\set view '''7777777777777777777777777777777777777777777777777777777777777777'''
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
\set setCeiling '$q$WITH u AS (UPDATE statutory_output_settings SET pf_wage_ceiling = %1$L, pf_wage_ceiling_from = %2$L RETURNING 1) SELECT count(*)::text FROM u$q$'

-- 1. The verified defaults with their source; a version per company records them.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', pf_wage_ceiling, pf_wage_ceiling_from) FROM statutory_output_settings WHERE tenant_id = :A),
  '25000.00 2026-09-17', 'Rs 25,000 from 17 Sep 2026 (S.O. 5109(E))');
SELECT pg_temp.assert_eq((SELECT (default_source LIKE '%S.O. 5109(E)%' AND default_source LIKE '%Provisional%' AND length(default_source) <= 300)::text
  FROM app.policy_setting_areas WHERE key = 'statutory_outputs'), 'true', 'the area names the ceiling''s source, provisional');
SELECT pg_temp.assert_eq((SELECT value->>'pf_wage_ceiling' || ' ' || (value->>'pf_wage_ceiling_from') FROM policy_setting_versions
  WHERE tenant_id = :A AND area = 'statutory_outputs' ORDER BY version DESC LIMIT 1), '25000.00 2026-09-17', 'a new version records them');
SELECT pg_temp.assert_eq((SELECT col_description('statutory_output_settings'::regclass, attnum) LIKE '%Provisional%'
  FROM pg_attribute WHERE attrelid = 'statutory_output_settings'::regclass AND attname = 'pf_wage_ceiling'), true, 'the column says provisional');

-- 2. Whole rupees from Rs 1,000 to Rs 5,00,000, from 21 Nov 2025; the settings holder changes them, a run viewer does not.
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:setCeiling, 999, '2027-04-01')), 'error 23514', 'below Rs 1,000 is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:setCeiling, 500001, '2027-04-01')), 'error 23514', 'above Rs 5,00,000 is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:setCeiling, 25000.5, '2027-04-01')), 'error 23514', 'paise are refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:setCeiling, 25000, '2025-11-20')), 'error 23514', 'a day before the Code is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:setCeiling, 30000, '2027-04-01')), '0', 'a run viewer changes nothing');

-- 3. The run input: a change of the ceiling or its date shows on the settings fingerprint.
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status) VALUES
  ('00000000-0000-7000-8000-0000001144a1', :A, '2027-04-01', '2027-04-30', 'draft');
-- Not CREATE TABLE AS: that is a security-restricted operation, where as_app cannot SET ROLE.
CREATE TEMP TABLE marks (m jsonb);
INSERT INTO marks SELECT pg_temp.as_app(:pay, $q$SELECT app.payroll_input_marks('00000000-0000-7000-8000-0000001144a1')::text$q$)::jsonb;
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:setCeiling, 30000, '2027-04-11')), '1', 'the settings holder sets Rs 30,000 from 11 Apr 2027');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', source, value->>'pf_wage_ceiling', value->>'pf_wage_ceiling_from') FROM policy_setting_versions
  WHERE tenant_id = :A AND area = 'statutory_outputs' ORDER BY version DESC LIMIT 1), 'Company setting 30000.00 2027-04-11', 'a new version');
SELECT pg_temp.assert_eq((SELECT (pg_temp.as_app(:pay, $q$SELECT app.payroll_input_marks('00000000-0000-7000-8000-0000001144a1')::text$q$)::jsonb->>'settings')
  <> (SELECT m->>'settings' FROM marks)), true, 'the ceiling is an input');
SELECT pg_temp.assert_eq((SELECT (pg_temp.as_app(:pay, $q$SELECT app.payroll_input_marks('00000000-0000-7000-8000-0000001144a1')::text$q$)::jsonb->>'people')
  = (SELECT m->>'people' FROM marks)), true, 'and nothing else changed');

-- 4. Any bound user of the company reads the ceiling (the run, the settlement and the CTC preview compute with it); nobody else.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', ceiling, effective_from) FROM app.pf_wage_ceiling()$q$),
  '30000.00 2027-04-11', 'an employee''s session reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT concat_ws(' ', ceiling, effective_from) FROM app.pf_wage_ceiling()$q$),
  '30000.00 2027-04-11', 'a run manager reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT concat_ws(' ', ceiling, effective_from) FROM app.pf_wage_ceiling()$q$),
  '25000.00 2026-09-17', 'another company reads its own');
SELECT pg_temp.assert_eq((SELECT coalesce((SELECT ceiling::text FROM app.pf_wage_ceiling()), 'none')), 'none', 'nobody bound reads none');
SELECT pg_temp.assert_eq((SELECT has_function_privilege('acube_platform', 'app.pf_wage_ceiling()', 'EXECUTE')), false, 'not the platform role');

-- 5. The line's government EPS base and parts: written with the line, never changed; the base never above
--    the EPS wages; parts an array of both sides; the new flags allowed.
SELECT pg_temp.assert_eq((SELECT has_column_privilege('acube_app', 'payroll_run_lines', 'pf_eps_govt_wages', 'INSERT')::text || ' '
  || has_column_privilege('acube_app', 'payroll_run_lines', 'pf_ceiling_parts', 'INSERT')::text || ' '
  || has_column_privilege('acube_app', 'payroll_run_lines', 'pf_eps_govt_wages', 'UPDATE')::text || ' '
  || has_column_privilege('acube_app', 'payroll_run_lines', 'pf_ceiling_parts', 'UPDATE')::text), 'true true false false', 'written with the line, never changed');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%<= pf_eps_wages%' FROM pg_constraint WHERE conname = 'payroll_run_lines_eps_govt_wages'),
  true, 'the government base never above the EPS wages');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%jsonb_array_length(pf_ceiling_parts) >= 2%' FROM pg_constraint
  WHERE conname = 'payroll_run_lines_ceiling_parts'), true, 'parts are both sides of a change');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%eps_enrol%' AND pg_get_constraintdef(oid) LIKE '%loan_short%'
  FROM pg_constraint WHERE conname = 'payroll_run_lines_flags_check'), true, 'eps_enrol and loan_short are line flags');
