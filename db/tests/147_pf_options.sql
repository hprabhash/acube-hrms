-- Migration 00125 (Z-21c; owner decision D-10; KL-163, KL-179): a PF member's options. EPF on wages
-- above the ceiling by the employee alone (EPF Scheme 2026 para 19) or jointly (para 9(4)); the EPS-1995
-- higher pension (joint and in EPS only); deferring the pension (EPS to 60, para 12(9); in EPS only).
-- Written in scope with employees.bank.manage as the membership, audited as employee.pf_options_set; payroll
-- reads them through a function, and they are run inputs. The PF defaults gain the 1.16% and the age 60.
-- Red first: before 00125 none of this exists. Synthetic data only; every identifier below is made up.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uPay '''00000000-0000-7000-8000-0000001474c1'''
\set uSet '''00000000-0000-7000-8000-0000001474c2'''
\set uBank '''00000000-0000-7000-8000-0000001474c3'''
\set uView '''00000000-0000-7000-8000-0000001474c4'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'sc-payroll@tenant-a.example', 'Padma Payroll', 'active'),
  (:uSet, :A, 'sc-settings@tenant-a.example', 'Sunil Settings', 'active'),
  (:uBank, :A, 'sc-bank@tenant-a.example', 'Bina Bank', 'active'),
  (:uView, :A, 'sc-view@tenant-a.example', 'Vikram Viewer', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000001474d1', :A, 'sc_payroll_test', 'Corrections payroll test', false, false),
  ('00000000-0000-7000-8000-0000001474d2', :A, 'sc_settings_test', 'Corrections settings test', false, false),
  ('00000000-0000-7000-8000-0000001474d3', :A, 'sc_bank_test', 'Corrections bank test', false, false),
  ('00000000-0000-7000-8000-0000001474d4', :A, 'sc_view_test', 'Corrections viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000001474d1', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001474d2', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001474d3', 'employees.bank.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001474d3', 'employees.bank.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000001474d4', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000001474e1', :A, :uPay, '00000000-0000-7000-8000-0000001474d1', true, :uPay),
  ('00000000-0000-7000-8000-0000001474e2', :A, :uSet, '00000000-0000-7000-8000-0000001474d2', true, :uPay),
  ('00000000-0000-7000-8000-0000001474e3', :A, :uBank, '00000000-0000-7000-8000-0000001474d3', true, :uPay),
  ('00000000-0000-7000-8000-0000001474e4', :A, :uView, '00000000-0000-7000-8000-0000001474d4', true, :uPay);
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

-- Records Asha's options (%3 in EPS, %4 higher wages, %5 higher pension, %6 deferred): the rows written.
\set putOpt '$q$WITH u AS (INSERT INTO employee_statutory_numbers (tenant_id, employee_id, eps_member, eps_exclusion, pf_higher_wages, eps_higher_pension, eps_deferred) VALUES (%1$L, %2$L, %3$L, CASE WHEN %3$L THEN NULL ELSE ''other'' END, %4$L, %5$L, %6$L) ON CONFLICT (tenant_id, employee_id) DO UPDATE SET eps_member = EXCLUDED.eps_member, eps_exclusion = EXCLUDED.eps_exclusion, pf_higher_wages = EXCLUDED.pf_higher_wages, eps_higher_pension = EXCLUDED.eps_higher_pension, eps_deferred = EXCLUDED.eps_deferred RETURNING 1) SELECT count(*)::text FROM u$q$'

-- 1. The defaults, the audit name, the checks.
SELECT pg_temp.assert_eq((SELECT string_agg(rule->>'higherPensionExtraPercent' || '/' || (rule->>'deferredPensionAge'), ',' ORDER BY effective_from)
  FROM app.statutory_rule_defaults WHERE family = 'pf'), '1.16/60,1.16/60', 'the PF defaults hold the higher pension''s 1.16% and the deferred age 60');
SELECT pg_temp.assert_eq((SELECT tag FROM app.statutory_rule_defaults WHERE family = 'pf' AND effective_from = '2026-09-17'), 'C', 'the 9.49% reading is marked in conflict');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action = 'employee.pf_options_set'), 1::bigint, 'the options are audited by the API');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putOpt, :A, :asha, true, 'employee', true, false)), 'error 23514', 'the higher pension needs the joint option');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putOpt, :A, :asha, false, 'joint', true, false)), 'error 23514', 'the higher pension needs EPS');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putOpt, :A, :asha, false, 'none', false, true)), 'error 23514', 'deferring the pension needs EPS');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putOpt, :A, :asha, true, 'other', false, false)), 'error 23514', 'an unknown option is refused');

SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%eps_check%' FROM pg_constraint WHERE conname = 'payroll_run_lines_flags_check'),
  true, 'a run line may flag a joiner above the ceiling for an EPS check');

-- 2. A record of options alone (no number) is kept; payroll reads it; others do not.
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status) VALUES
  ('00000000-0000-7000-8000-0000001474a1', :A, '2027-02-01', '2027-02-26', 'draft');
CREATE TEMP TABLE marks (m jsonb);
INSERT INTO marks SELECT pg_temp.as_app(:pay, $q$SELECT app.payroll_input_marks('00000000-0000-7000-8000-0000001474a1')::text$q$)::jsonb;
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putOpt, :A, :asha, true, 'joint', true, true)), '1', 'joint, the higher pension and deferral, with no number');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT string_agg(concat_ws('/', employee_id, pf_higher_wages, eps_higher_pension, eps_deferred), ',') FROM app.payroll_employee_pf_options(ARRAY[%L]::uuid[])$q$, :asha)),
  '00000000-0000-7000-8000-0000000000a5/joint/t/t', 'payroll reads the options');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT count(*)::text FROM app.payroll_employee_pf_options(ARRAY[%L]::uuid[])$q$, :asha)), '0', 'an employee does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format($q$SELECT count(*)::text FROM app.payroll_employee_pf_options(ARRAY[%L]::uuid[])$q$, :asha)), '0', 'another company does not');
SELECT pg_temp.assert_eq((SELECT (pg_temp.as_app(:pay, $q$SELECT app.payroll_input_marks('00000000-0000-7000-8000-0000001474a1')::text$q$)::jsonb->>'tax_ids')
  <> (SELECT m->>'tax_ids' FROM marks)), true, 'the options are an input of a run');

-- 3. A membership-only record keeps the fingerprint 00090 gave it (no option is added to it).
SELECT pg_temp.assert_eq(pg_temp.as_app(:bank, format(:putOpt, :A, :asha, false, 'none', false, false)), '1', 'back to outside EPS, no option');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT app.payroll_input_marks('00000000-0000-7000-8000-0000001474a1')->>'tax_ids'$q$),
  encode(sha256(convert_to(concat_ws(';', NULL, NULL, concat_ws('|', 'eps', '00000000-0000-7000-8000-0000000000a5', 'other', NULL)), 'UTF8')), 'hex'),
  'the 00090 fingerprint of a non-member');
