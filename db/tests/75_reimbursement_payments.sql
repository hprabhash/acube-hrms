-- Migration 00050 (IMP-112, CLM-001; BR-CLM-001 open): verified reimbursement claims paid with
-- salary. A run's line pays a verified claim of its employee, in a regular run of a month on or
-- after the expense date, for the claim's own amount, once; rows are written while computing and
-- never changed. The line keeps its reimbursed total within gross. Red first: before 00050 none
-- of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uRun '''00000000-0000-7000-8000-0000000015a1'''
\set uView '''00000000-0000-7000-8000-0000000015a2'''
\set runEmp '''00000000-0000-7000-8000-0000000015b1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uRun, :A, 'claimpay-run@tenant-a.example', 'Runs', 'active'),
  (:uView, :A, 'claimpay-view@tenant-a.example', 'Viewer', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:runEmp, :A, :uRun, 'ATS-000160', 'Run', 'Person', '2025-01-06', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000015d1', :A, 'claimpay_run_test', 'Claim pay runs test', false, false),
  ('00000000-0000-7000-8000-0000000015d2', :A, 'claimpay_view_test', 'Claim pay viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000015d1', 'payroll.runs.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000015d2', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000015e1', :A, :uRun, '00000000-0000-7000-8000-0000000015d1', true, :uRun),
  ('00000000-0000-7000-8000-0000000015e2', :A, :uView, '00000000-0000-7000-8000-0000000015d2', true, :uRun);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uRun, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set asha_tok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set run '''3333333333333333333333333333333333333333333333333333333333333333'''
\set view '''4444444444444444444444444444444444444444444444444444444444444444'''

-- Claims, as the owner writes them (seeds): v1 verified for November, v2 approved only, v3
-- verified for December, v4 the run person's own.
INSERT INTO claim_types (id, tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment, active, sort_order, source)
VALUES ('00000000-0000-7000-8000-0000000015f0', :A, 'FUEL', 'Fuel & vehicle upkeep', 'benefit', 1600, 'month', true, false, 'exempt', true, 1, 'test');
INSERT INTO reimbursement_claims (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, status, verified_by, verified_at, submitted_by) VALUES
  ('00000000-0000-7000-8000-0000000015c1', :A, :asha, '00000000-0000-7000-8000-0000000015f0', '2026-11-10', 1600, 'Fuel', true, 'verified', :uRun, now(), '00000000-0000-7000-8000-0000000000a1'),
  ('00000000-0000-7000-8000-0000000015c3', :A, :asha, '00000000-0000-7000-8000-0000000015f0', '2026-12-05', 1200, 'Fuel', true, 'verified', :uRun, now(), '00000000-0000-7000-8000-0000000000a1'),
  ('00000000-0000-7000-8000-0000000015c4', :A, :runEmp, '00000000-0000-7000-8000-0000000015f0', '2026-11-12', 900, 'Fuel', true, 'verified', :uRun, now(), :uRun);
INSERT INTO reimbursement_claims (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, status, submitted_by) VALUES
  ('00000000-0000-7000-8000-0000000015c2', :A, :asha, '00000000-0000-7000-8000-0000000015f0', '2026-11-11', 800, 'Fuel', true, 'approved', '00000000-0000-7000-8000-0000000000a1');

INSERT INTO payroll_runs (id, tenant_id, period, pay_date) VALUES ('00000000-0000-7000-8000-0000000015a9', :A, '2026-11-01', '2026-11-28');
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label) VALUES
  ('00000000-0000-7000-8000-0000000015aa', :A, '2026-11-01', '2026-11-20', 'off_cycle', 'Festival bonus');
INSERT INTO payroll_run_lines (id, tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, error) VALUES
  ('00000000-0000-7000-8000-0000000015b9', :A, '00000000-0000-7000-8000-0000000015a9', :asha, 30, 30, 0, 0, 0, 0, 'no_salary'),
  ('00000000-0000-7000-8000-0000000015ba', :A, '00000000-0000-7000-8000-0000000015aa', :asha, 30, 30, 0, 0, 0, 0, 'no_salary'),
  ('00000000-0000-7000-8000-0000000015bb', :A, '00000000-0000-7000-8000-0000000015a9', :runEmp, 30, 30, 0, 0, 0, 0, 'no_salary');

\set pay 'INSERT INTO payroll_run_claim_payments (tenant_id, run_id, line_id, claim_id, employee_id, amount, taxed) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, %L, %L, %s, false)'
\set nov '''00000000-0000-7000-8000-0000000015a9'''
\set novLine '''00000000-0000-7000-8000-0000000015b9'''
SELECT pg_temp.assert_fails(format(:'pay', '00000000-0000-7000-8000-0000000015aa', '00000000-0000-7000-8000-0000000015ba', '00000000-0000-7000-8000-0000000015c1', :asha, 1600), '23514', 'not in an off-cycle run');
SELECT pg_temp.assert_fails(format(:'pay', :nov, :novLine, '00000000-0000-7000-8000-0000000015c2', :asha, 800), '23514', 'only a verified claim');
SELECT pg_temp.assert_fails(format(:'pay', :nov, :novLine, '00000000-0000-7000-8000-0000000015c3', :asha, 1200), '23514', 'not before the month of the expense');
SELECT pg_temp.assert_fails(format(:'pay', :nov, :novLine, '00000000-0000-7000-8000-0000000015c4', :asha, 900), '23514', 'only the line''s employee''s claim');
SELECT pg_temp.assert_fails(format(:'pay', :nov, '00000000-0000-7000-8000-0000000015ba', '00000000-0000-7000-8000-0000000015c1', :asha, 1600), '23514', 'the line is the run''s');
SELECT pg_temp.assert_fails(format(:'pay', :nov, :novLine, '00000000-0000-7000-8000-0000000015c1', :asha, 1500), '23514', 'the claim''s own amount');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:'pay' || ' RETURNING ''x''', :nov, :novLine, '00000000-0000-7000-8000-0000000015c1', :asha, 1600)), 'error 42501', 'a run viewer does not compute');
SELECT pg_temp.assert_eq(pg_temp.as_app(:run, format(:'pay' || ' RETURNING employee_id::text', :nov, :novLine, '00000000-0000-7000-8000-0000000015c1', :runEmp, 1600)),
  '00000000-0000-7000-8000-0000000000a5', 'computing pays it, for the line''s employee');
SELECT pg_temp.assert_fails(format(:'pay', :nov, :novLine, '00000000-0000-7000-8000-0000000015c1', :asha, 1600), '23514', 'once');

-- Reading: run readers and payroll; the claimant once the run is paid (it is not); nobody else.
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT count(*)::text FROM payroll_run_claim_payments$q$), '1', 'a run viewer reads payments');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$SELECT count(*)::text FROM payroll_run_claim_payments$q$), '0', 'the claimant not before the run is paid');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), $q$SELECT count(*)::text FROM payroll_run_claim_payments$q$), '0', 'another company does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$SELECT coalesce(app.reimbursement_paid_period('00000000-0000-7000-8000-0000000015c1')::text, 'unpaid')$q$),
  'unpaid', 'not paid until the run is');

-- Never changed; removed only with the line.
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.payroll_run_claim_payments', 'amount', 'INSERT')::text, 'true', 'computing writes payments');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'public.payroll_run_claim_payments', 'UPDATE')::text, 'false', 'never changed');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'public.payroll_run_claim_payments', 'DELETE')::text, 'false', 'removed only with their line');
SELECT pg_temp.assert_eq((SELECT confdeltype FROM pg_constraint WHERE conrelid = 'public.payroll_run_claim_payments'::regclass AND confrelid = 'public.payroll_run_lines'::regclass)::text,
  'c', 'a recomputed line takes its payments with it');
DELETE FROM payroll_run_lines WHERE id = :novLine;
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM payroll_run_claim_payments), '0', 'gone with the line');

-- The line's reimbursed total lies within gross less one-time pay and arrears.
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.payroll_run_lines', 'reimbursed', 'INSERT')::text, 'true', 'computing writes it');
SELECT pg_temp.assert_fails($q$INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, error, variable_earnings, reimbursed)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000015a9', '00000000-0000-7000-8000-0000000000a5', 30, 30, 1000, 0, 0, 1000, 'no_salary', 500, 501)$q$,
  '23514', 'within gross less one-time pay');

-- The fingerprint has a claims category.
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT (app.payroll_input_marks('00000000-0000-7000-8000-0000000015a9') ? 'claims')::text$q$), 'true', 'claims are an input');

-- Approval needs each line's payments, its reimbursed total and its RB_ items to agree, so a claim
-- is never paid on paper only (Codex review, IMP-112).
INSERT INTO payroll_run_lines (id, tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, error)
VALUES ('00000000-0000-7000-8000-0000000015bc', :A, :nov, :asha, 30, 30, 0, 0, 0, 0, 'no_salary');
INSERT INTO payroll_run_claim_payments (tenant_id, run_id, line_id, claim_id, employee_id, amount, taxed)
VALUES (:A, :nov, '00000000-0000-7000-8000-0000000015bc', '00000000-0000-7000-8000-0000000015c1', :asha, 1600, false);
SELECT pg_temp.assert_eq(pg_temp.as_app(:run, $q$UPDATE payroll_runs SET status = 'computed' WHERE id = '00000000-0000-7000-8000-0000000015a9' RETURNING status$q$), 'computed', 'computed');
DO $$
BEGIN
  UPDATE payroll_runs SET status = 'approved' WHERE id = '00000000-0000-7000-8000-0000000015a9';
  RAISE EXCEPTION 'ASSERTION FAILED: a payment the line does not pay stops approval (it was approved)';
EXCEPTION WHEN check_violation THEN
  IF SQLERRM NOT LIKE '%claim payments do not match the pay%' THEN
    RAISE EXCEPTION 'ASSERTION FAILED: a payment the line does not pay stops approval (got %)', SQLERRM;
  END IF;
END
$$;