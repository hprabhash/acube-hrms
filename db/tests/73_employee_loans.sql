-- Migration 00048 (IMP-108, LOAN-001, LOAN-002; BR-LOAN-001 open): loans and advances. An
-- employee requests their own, pending only, and may cancel it while pending; payroll (salary
-- managers) approves or rejects with a reason, or marks an approved loan to be settled, never
-- their own; the terms never change; nothing is deleted. Recoveries are written with a run's
-- lines, for an approved loan of the line's employee, and never changed. Red first: before
-- 00048 none of this exists. Synthetic data.
-- 00077 (IMP-164): personal loans are a company setting, off by default (owner decision 2026-12-16 item 12),
-- and a request's rate is the settings' (6% above Rs 20,000). This file tests 00048's rules, so it switches
-- personal loans on first, gives the two borrowers a paid payslip (an advance needs one) and requests loans
-- above Rs 20,000 at 600 basis points; 101_loan_settings.sql tests the settings.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uPay '''00000000-0000-7000-8000-0000000013a1'''
\set uView '''00000000-0000-7000-8000-0000000013a2'''
\set payEmp '''00000000-0000-7000-8000-0000000013b1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'loan-pay@tenant-a.example', 'Payroll', 'active'),
  (:uView, :A, 'loan-view@tenant-a.example', 'Viewer', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:payEmp, :A, :uPay, 'ATS-000130', 'Pay', 'Person', '2025-01-06', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000013d1', :A, 'loan_pay_test', 'Loan payroll test', false, false),
  ('00000000-0000-7000-8000-0000000013d2', :A, 'loan_view_test', 'Loan viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000013d1', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000013d2', 'payroll.runs.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000013e1', :A, :uPay, '00000000-0000-7000-8000-0000000013d1', true, :uPay),
  ('00000000-0000-7000-8000-0000000013e2', :A, :uView, '00000000-0000-7000-8000-0000000013d2', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
UPDATE loan_settings SET personal_loans_enabled = true WHERE tenant_id = :A;
-- An advance needs a paid payslip (00077): a paid July run with Asha's and Pay Person's lines (fixture data).
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, disbursed_at, disbursed_by) VALUES
  ('00000000-0000-7000-8000-0000000013c1', :A, '2026-07-01', '2026-07-31', 'disbursed', now(), :uPay, now(), :uView, now(), :uPay);
SET session_replication_role = replica;
INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, salary_id, period_days, paid_days, gross, taxable, deductions, net) VALUES
  (:A, '00000000-0000-7000-8000-0000000013c1', :asha, '00000000-0000-7000-8000-0000000013c2', 31, 31, 100000, 100000, 3200, 96800),
  (:A, '00000000-0000-7000-8000-0000000013c1', :payEmp, '00000000-0000-7000-8000-0000000013c3', 31, 31, 50000, 50000, 1800, 48200);
SET session_replication_role = origin;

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
\set pay '''8888888888888888888888888888888888888888888888888888888888888888'''
\set view '''9999999999999999999999999999999999999999999999999999999999999999'''
\set request '$q$INSERT INTO employee_loans (tenant_id, employee_id, kind, principal, months, annual_rate_bp, instalment, total_repayable, purpose, rule_from) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, %s, %s, 0, %s, %s, ''Medical expense'', ''2026-04-01'') RETURNING number$q$'
\set request_at '$q$INSERT INTO employee_loans (tenant_id, employee_id, kind, principal, months, annual_rate_bp, instalment, total_repayable, purpose, rule_from) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, %s, %s, %s, %s, %s, ''Medical expense'', ''2026-04-01'') RETURNING number$q$'

-- Requests: one's own, pending, numbered per company and year.
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:request, :asha, 'advance', 30000, 3, 10000, 30000)),
  'LN-' || extract(year FROM now())::text || '-001', 'Asha requests an advance, numbered');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:request, :payEmp, 'advance', 30000, 3, 10000, 30000)), 'error 42501', 'not for a colleague');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:request, :asha, 'advance', 30000, 3, 10000, 30000)), 'error 42501', 'payroll does not request for someone');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:request, :asha, 'advance', 0, 3, 10000, 30000)), 'error 23514', 'more than zero');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:request, :asha, 'car', 1000, 3, 334, 1000)), 'error 23514', 'a known kind');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:request_at, :asha, 'loan', 50000, 12, 600, 4200, 49000)), 'error 23514', 'never repays less than the principal');
SELECT pg_temp.assert_eq((SELECT requested_by::text || ' ' || status FROM employee_loans WHERE employee_id = :asha),
  '00000000-0000-7000-8000-0000000000a1 pending', 'the requester is the caller, pending');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE employee_loans SET principal = 90000 RETURNING 'x'$q$), 'error 42501', 'the terms are not the app''s to change');

-- Reading.
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT count(*)::text FROM employee_loans$q$), '0', 'a run viewer does not read loans');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT count(*)::text FROM employee_loans$q$), '1', 'payroll reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), $q$SELECT count(*)::text FROM employee_loans$q$), '0', 'another company does not');

-- Deciding.
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE employee_loans SET status = 'approved' RETURNING 'x'$q$), 'error 55000', 'Asha does not approve her own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE employee_loans SET status = 'rejected' RETURNING 'x'$q$), 'error 23514', 'a rejection needs a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE employee_loans SET status = 'approved' RETURNING 'approved'$q$), 'approved', 'payroll approves');
SELECT pg_temp.assert_eq((SELECT decided_by::text || ' ' || (start_period = (SELECT date_trunc('month', now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = :A))::text FROM employee_loans WHERE employee_id = :asha),
  '00000000-0000-7000-8000-0000000013a1 true', 'by whom, recovered from the month of approval');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE employee_loans SET status = 'pending' RETURNING 'x'$q$), 'error 55000', 'a decision stands');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE employee_loans SET status = 'cancelled' RETURNING 'x'$q$), 'error 55000', 'an approved loan is not cancelled');

-- Settling early.
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE employee_loans SET settle_reason = 'Paying it off' RETURNING 'x'$q$), 'error 55000', 'not by the borrower');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE employee_loans SET settle_reason = 'Asked to pay it off' RETURNING 'settling'$q$), 'settling', 'payroll marks it to be settled');
SELECT pg_temp.assert_eq((SELECT (settle_requested_by = :uPay AND settle_requested_at IS NOT NULL)::text FROM employee_loans WHERE employee_id = :asha), 'true', 'by whom and when');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE employee_loans SET settle_reason = NULL RETURNING 'x'$q$), 'error 55000', 'and it stays marked');

-- Cancelling a pending request; payroll's own.
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:request_at, :asha, 'loan', 100000, 12, 600, 8607, 103280)),
  'LN-' || extract(year FROM now())::text || '-002', 'a loan request');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE employee_loans SET status = 'cancelled' WHERE status = 'pending' RETURNING status$q$), 'cancelled', 'cancelled while pending');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:request, :payEmp, 'advance', 10000, 2, 5000, 10000)),
  'LN-' || extract(year FROM now())::text || '-003', 'payroll''s own request');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$UPDATE employee_loans SET status = 'approved' WHERE employee_id = %L RETURNING 'x'$q$, :payEmp)), 'error 55000', 'is not theirs to approve');
SELECT pg_temp.assert_fails($q$DELETE FROM employee_loans$q$, 'P0001', 'loans are never deleted');

-- Recoveries: nobody but computing writes them, and never changes them.
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.payroll_run_loan_recoveries', 'amount', 'INSERT')::text, 'true', 'computing writes recoveries');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'public.payroll_run_loan_recoveries', 'UPDATE')::text, 'false', 'never changed');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'public.payroll_run_loan_recoveries', 'DELETE')::text, 'false', 'removed only with their line');
SELECT pg_temp.assert_eq((SELECT confdeltype FROM pg_constraint WHERE conrelid = 'public.payroll_run_loan_recoveries'::regclass AND confrelid = 'public.payroll_run_lines'::regclass)::text,
  'c', 'a recomputed line takes its recoveries with it');
-- 00140 (Z-25d) adds loan.perquisite_terms_set: eight.
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action LIKE 'loan.%'), '8', 'eight audit actions (00077: loan.settings_updated; 00140: loan.perquisite_terms_set)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format($q$SELECT recoveries || ' ' || recovered || ' ' || coalesce(last_period::text, '-') FROM app.employee_loan_recovered(%L)$q$,
  (SELECT id FROM employee_loans WHERE employee_id = :asha AND status = 'approved'))), '0 0 -', 'a run viewer is told nothing of a loan');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format($q$SELECT recoveries || ' ' || recovered FROM app.employee_loan_recovered(%L)$q$,
  (SELECT id FROM employee_loans WHERE employee_id = :asha AND status = 'approved'))), '0 0', 'payroll reads a balance');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$SELECT recoveries || ' ' || recovered FROM app.employee_loan_recovered(%L)$q$,
  (SELECT id FROM employee_loans WHERE employee_id = :payEmp LIMIT 1))), '0 0', 'a colleague''s balance tells Asha nothing');

-- The recovery guard (Codex review): regular runs only, from the loan's first month, within its balance.
SELECT id AS loan, start_period AS start FROM employee_loans WHERE employee_id = :asha AND status = 'approved' \gset
INSERT INTO payroll_runs (id, tenant_id, period, pay_date) VALUES
  ('00000000-0000-7000-8000-00000000c101', :A, :'start', (:'start'::date + 27)),
  ('00000000-0000-7000-8000-00000000c102', :A, (:'start'::date - interval '1 month')::date, (:'start'::date - 3));
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label) VALUES
  ('00000000-0000-7000-8000-00000000c103', :A, :'start', (:'start'::date + 20), 'off_cycle', 'Festival bonus');
INSERT INTO payroll_run_lines (id, tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, error)
SELECT ('00000000-0000-7000-8000-00000000c2' || r)::uuid, :A, ('00000000-0000-7000-8000-00000000c1' || r)::uuid, :asha, 30, 30, 0, 0, 0, 0, 'no_salary'
  FROM unnest(ARRAY['01', '02', '03']) AS r;
\set recover 'INSERT INTO payroll_run_loan_recoveries (tenant_id, run_id, line_id, loan_id, employee_id, amount) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-00000000c1%s'', ''00000000-0000-7000-8000-00000000c2%s'', %L, %L, %s)'
SELECT pg_temp.assert_fails(format(:'recover', '03', '03', :'loan', :asha, 10000), '23514', 'not in an off-cycle run');
SELECT pg_temp.assert_fails(format(:'recover', '02', '02', :'loan', :asha, 10000), '23514', 'not before the month of approval');
SELECT pg_temp.assert_fails(format(:'recover', '01', '01', :'loan', :asha, 30000.01), '23514', 'never more than the loan');
INSERT INTO payroll_run_loan_recoveries (tenant_id, run_id, line_id, loan_id, employee_id, amount)
  VALUES (:A, '00000000-0000-7000-8000-00000000c101', '00000000-0000-7000-8000-00000000c201', :'loan', :asha, 30000);
SELECT pg_temp.assert_eq((SELECT sum(amount)::text FROM payroll_run_loan_recoveries WHERE loan_id = :'loan'), '30000.00', 'the whole balance at once');
SELECT pg_temp.assert_fails(format(:'recover', '01', '01', :'loan', :asha, 1), '23514', 'nothing after it is repaid');
