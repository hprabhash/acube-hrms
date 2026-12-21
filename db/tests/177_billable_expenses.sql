-- Migration 00157 (Z-26e; owner decision D-18 (6); KL-106): the billable-expenses report. The
-- project-linked claims of a period, verified or still waiting, are read by all-branch
-- projects.billing.view holders only, through app.billable_expense_claims; a saved report may be the
-- billable-expenses report. Red first: before 00157 the function does not exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set uBill '''00000000-0000-7000-8000-0000000017a1'''
\set uBranch '''00000000-0000-7000-8000-0000000017a2'''
\set uPay '''00000000-0000-7000-8000-0000000017a3'''
\set project '''00000000-0000-7000-8000-0000000000a8'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uBill, :A, 'be-billing@tenant-a.example', 'Bina Billing', 'active'),
  (:uBranch, :A, 'be-branch@tenant-a.example', 'Bala Branch', 'active'),
  (:uPay, :A, 'be-payroll@tenant-a.example', 'Sunil Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000017d1', :A, 'be_billing_test', 'Billing test', false, false),
  ('00000000-0000-7000-8000-0000000017d2', :A, 'be_payroll_test', 'Payroll test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000017d1', 'projects.billing.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d2', 'payroll.salary.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000017e1', :A, :uBill, '00000000-0000-7000-8000-0000000017d1', true, :uBill),
  ('00000000-0000-7000-8000-0000000017e2', :A, :uBranch, '00000000-0000-7000-8000-0000000017d1', false, :uBill),
  ('00000000-0000-7000-8000-0000000017e3', :A, :uPay, '00000000-0000-7000-8000-0000000017d2', true, :uBill);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000017e2', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uBill, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBranch, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set bill '''5555555555555555555555555555555555555555555555555555555555555555'''
\set branch '''6666666666666666666666666666666666666666666666666666666666666666'''
\set pay '''7777777777777777777777777777777777777777777777777777777777777777'''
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

-- Asha's claims, as the owner records them: on the project or not, in the period or not, in each status.
INSERT INTO clients (id, tenant_id, code, name) VALUES ('00000000-0000-7000-8000-0000000000a7', :A, 'CL1', 'Client one');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable)
  VALUES (:project, :A, '00000000-0000-7000-8000-0000000000a7', 'P1', 'Project one', '2026-05-01', true);
INSERT INTO claim_types (id, tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment)
  VALUES ('00000000-0000-7000-8000-0000000017c0', :A, 'TRAVEL', 'Travel', 'business', NULL, 'none', false, false, 'exempt');
INSERT INTO reimbursement_claims (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, project_id, bill_kept, status,
                                  verified_at, verified_by, rejected_at, rejected_by, reject_reason, withdrawn_at, submitted_by) VALUES
  ('00000000-0000-7000-8000-0000000017f1', :A, :asha, '00000000-0000-7000-8000-0000000017c0', '2026-11-10', 1200, 'Client visit', :project, true, 'verified', now(), :uPay, NULL, NULL, NULL, NULL, :ashaUser),
  ('00000000-0000-7000-8000-0000000017f2', :A, :asha, '00000000-0000-7000-8000-0000000017c0', '2026-11-12', 300, 'Client visit', :project, true, 'submitted', NULL, NULL, NULL, NULL, NULL, NULL, :ashaUser),
  ('00000000-0000-7000-8000-0000000017f3', :A, :asha, '00000000-0000-7000-8000-0000000017c0', '2026-11-13', 450, 'Client visit', :project, true, 'approved', NULL, NULL, NULL, NULL, NULL, NULL, :ashaUser),
  ('00000000-0000-7000-8000-0000000017f4', :A, :asha, '00000000-0000-7000-8000-0000000017c0', '2026-11-14', 900, 'Client visit', :project, true, 'rejected', NULL, NULL, now(), :uPay, 'No', NULL, :ashaUser),
  ('00000000-0000-7000-8000-0000000017f5', :A, :asha, '00000000-0000-7000-8000-0000000017c0', '2026-11-15', 800, 'Client visit', :project, true, 'withdrawn', NULL, NULL, NULL, NULL, NULL, now(), :ashaUser),
  ('00000000-0000-7000-8000-0000000017f6', :A, :asha, '00000000-0000-7000-8000-0000000017c0', '2026-11-16', 700, 'Office supplies', NULL, true, 'verified', now(), :uPay, NULL, NULL, NULL, NULL, :ashaUser),
  ('00000000-0000-7000-8000-0000000017f7', :A, :asha, '00000000-0000-7000-8000-0000000017c0', '2026-12-01', 650, 'Client visit', :project, true, 'verified', now(), :uPay, NULL, NULL, NULL, NULL, :ashaUser);

\set q '$q$SELECT string_agg(concat_ws('' '', status, amount), '','' ORDER BY amount) FROM app.billable_expense_claims(''2026-11-01'', ''2026-11-30'')$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:bill, :q), 'submitted 300.00,approved 450.00,verified 1200.00',
  'an all-branch billing viewer reads November''s project claims, verified or waiting; not rejected, withdrawn, unbilled or December''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bill, $q$SELECT count(DISTINCT employee_id)::text || ' ' || count(DISTINCT project_id)::text FROM app.billable_expense_claims('2026-11-01', '2026-12-31')$q$), '1 1',
  'with the employee and project of each');
SELECT pg_temp.assert_eq(pg_temp.as_app(:branch, :q), 'null', 'a billing viewer of one branch reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, :q), 'null', 'nor payroll, who reads claims on their own page');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, :q), 'null', 'nor the claimant');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, :q), 'null', 'nor another company');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.billable_expense_claims('2026-11-01', '2026-11-30')), 0, 'nor the owner, bound to no one');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.billable_expense_claims(date, date)', 'EXECUTE')::text, 'false', 'nor the platform role');
SELECT pg_temp.assert_eq((SELECT prosecdef::text FROM pg_proc WHERE oid = 'app.billable_expense_claims(date, date)'::regprocedure), 'true', 'a definer function');

-- A saved report may be the billable-expenses report.
INSERT INTO saved_reports (tenant_id, owner_user_id, report_key, name, period) VALUES (:A, :uBill, 'billable_expenses', 'Client expenses', 'this_month');
SELECT pg_temp.assert_fails($q$INSERT INTO saved_reports (tenant_id, owner_user_id, report_key, name, period) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000017a1', 'invoices', 'No', 'this_month')$q$,
  '23514', 'but no other new kind');
