-- Migration 00156 (Z-26d; owner decision D-18 (5), 2026-12-20; KL-144): a bill may be removed from
-- a submitted claim until the approver acts; after that, the claimant withdraws and claims again.
-- Only the claimant removes, only while no one has acted (submitted, or gone straight to payroll and
-- not yet verified), never the last bill; a removed bill stays on record and is never deleted. Red
-- first: before 00156 there is no removed_at. Synthetic data only; the fixtures follow test 102.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set uSet '''00000000-0000-7000-8000-0000000017a1'''
\set uPay '''00000000-0000-7000-8000-0000000017a2'''
\set uMgr '''00000000-0000-7000-8000-0000000017a3'''
\set uAdm '''00000000-0000-7000-8000-0000000017a4'''
\set uRuns '''00000000-0000-7000-8000-0000000017a5'''
\set payEmp '''00000000-0000-7000-8000-0000000017b1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uSet, :A, 'cs-settings@tenant-a.example', 'Sita Settings', 'active'),
  (:uPay, :A, 'cs-payroll@tenant-a.example', 'Sunil Payroll', 'active'),
  (:uMgr, :A, 'cs-manager@tenant-a.example', 'Meera Manager', 'active'),
  (:uAdm, :A, 'cs-admin@tenant-a.example', 'Arun Admin', 'active'),
  (:uRuns, :A, 'cs-runs@tenant-a.example', 'Ravi Runs', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:payEmp, :A, :uPay, 'ATS-000170', 'Sunil', 'Payroll', '2025-01-06', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000017d1', :A, 'cs_settings_test', 'Claim settings test', false, false),
  ('00000000-0000-7000-8000-0000000017d2', :A, 'cs_payroll_test', 'Claim payroll test', false, false),
  ('00000000-0000-7000-8000-0000000017d3', :A, 'cs_admin_test', 'Claim admin test', false, false),
  ('00000000-0000-7000-8000-0000000017d4', :A, 'cs_manager_test', 'Claim approver test', false, false),
  ('00000000-0000-7000-8000-0000000017d5', :A, 'cs_runs_test', 'Claim runs test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000017d1', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d2', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d3', 'organization.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d4', 'leave.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d5', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000017e1', :A, :uSet, '00000000-0000-7000-8000-0000000017d1', true, :uSet),
  ('00000000-0000-7000-8000-0000000017e2', :A, :uPay, '00000000-0000-7000-8000-0000000017d2', true, :uSet),
  ('00000000-0000-7000-8000-0000000017e3', :A, :uAdm, '00000000-0000-7000-8000-0000000017d3', true, :uSet),
  ('00000000-0000-7000-8000-0000000017e5', :A, :uRuns, '00000000-0000-7000-8000-0000000017d5', true, :uSet);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uSet, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMgr, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRuns, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set runs '''9999999999999999999999999999999999999999999999999999999999999999'''
\set set '''5555555555555555555555555555555555555555555555555555555555555555'''
\set pay '''6666666666666666666666666666666666666666666666666666666666666666'''
\set mgr '''7777777777777777777777777777777777777777777777777777777777777777'''
\set adm '''8888888888888888888888888888888888888888888888888888888888888888'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
-- query2 runs in the same transaction (a claim's bills, then the claim).
CREATE FUNCTION pg_temp.as_app(tok text, query text, query2 text DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  IF query2 IS NOT NULL THEN
    EXECUTE query2 INTO v;
  END IF;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
-- Checks the transaction's deferred constraints now (a bill's claim reference).
CREATE FUNCTION pg_temp.check_now() RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  SET CONSTRAINTS ALL IMMEDIATE;
  RETURN 'checked';
END
$$;
CREATE FUNCTION pg_temp.latest() RETURNS text LANGUAGE sql AS $$
  SELECT max(version)::text FROM policy_setting_versions WHERE tenant_id = '00000000-0000-7000-8000-00000000000a' AND area = 'claims'
$$;
-- Asha's claim (%1 id, %2 type code, %3 amount, %4 approval request or NULL): status, bill kept, version.
\set claim '$q$INSERT INTO reimbursement_claims (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, approval_request_id) VALUES (%1$L, ''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', (SELECT id FROM claim_types WHERE code = %2$L), ''2026-11-20'', %3$s, ''Client visit'', false, %4$s) RETURNING concat_ws('' '', status, bill_kept::text, settings_version)$q$'
-- Asha's bills (%1 claim id, %2 file ids) for a claim submitted in the same transaction.
\set bills '$q$INSERT INTO reimbursement_claim_files (tenant_id, claim_id, employee_id, file_id) SELECT ''00000000-0000-7000-8000-00000000000a'', %1$L, ''00000000-0000-7000-8000-0000000000a5'', f FROM unnest(%2$L::uuid[]) f RETURNING ''attached''$q$'
\set reg '$q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256) VALUES (%1$L, ''00000000-0000-7000-8000-00000000000a'', ''tenants/00000000-0000-7000-8000-00000000000a/'' || %2$L || ''/'' || %1$L, %2$L, ''bill.pdf'', ''application/pdf'', 1024, sha256(''x'')) RETURNING status$q$'
\set ready '$q$UPDATE files SET status = ''ready'' WHERE id = %L RETURNING status$q$'
-- Asha's bills (%1 claim id, %2 file ids) for a claim submitted in the same transaction.
-- Removing a bill (%1 file id) as a session: 'removed' and by whom, or the error.
\set rm '$q$UPDATE reimbursement_claim_files SET removed_at = now() WHERE file_id = %L RETURNING concat_ws('' '', ''removed'', removed_by)$q$'
-- A claim's bills on it, and removed.
CREATE FUNCTION pg_temp.bills(claim uuid) RETURNS text LANGUAGE sql AS $$
  SELECT concat_ws(' ', count(*) FILTER (WHERE removed_at IS NULL), count(*) FILTER (WHERE removed_at IS NOT NULL))
    FROM reimbursement_claim_files WHERE claim_id = claim
$$;

INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment)
  VALUES (:A, 'TRAVEL', 'Travel', 'business', NULL, 'none', false, false, 'exempt');
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001701', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001701')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001702', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001702')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001703', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001703')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001704', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001704')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001705', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001705')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001706', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001706')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001707', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001707')) AS ignored \gset
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM files WHERE id::text LIKE '00000000-0000-7000-8000-0000000017%' AND status = 'ready'), 7, 'seven ready bills');

-- 1. A claim gone straight to payroll (Asha has no approver yet), with two bills.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f1', '{00000000-0000-7000-8000-000000001701,00000000-0000-7000-8000-000000001702}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f1', 'TRAVEL', '900', 'NULL')), 'approved true ' || pg_temp.latest(), 'a claim with two bills, waiting for payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:rm, '00000000-0000-7000-8000-000000001701')), 'null', 'payroll removes no bill');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:rm, '00000000-0000-7000-8000-000000001701')), 'null', 'nor anyone else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format(:rm, '00000000-0000-7000-8000-000000001701')), 'null', 'nor another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:rm, '00000000-0000-7000-8000-000000001701')), 'removed ' || :ashaUser, 'Asha removes one before payroll acts, recorded as hers');
SELECT pg_temp.assert_eq(pg_temp.bills('00000000-0000-7000-8000-0000000017f1'), '1 1', 'one bill on the claim, one removed and kept on record');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:rm, '00000000-0000-7000-8000-000000001701')), 'error 23514', 'a bill is removed once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:rm, '00000000-0000-7000-8000-000000001702')), 'error 23514', 'the last bill stays: withdraw and claim again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE reimbursement_claim_files SET removed_at = NULL RETURNING 'x'$q$), 'error 23514', 'a removal is not undone');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE reimbursement_claim_files SET file_id = '00000000-0000-7000-8000-000000001707' RETURNING 'x'$q$), 'error 42501', 'a bill is never swapped');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$DELETE FROM reimbursement_claim_files RETURNING 'x'$q$), 'error 42501', 'nor deleted by the app');
SELECT pg_temp.assert_fails($q$DELETE FROM reimbursement_claim_files$q$, 'P0001', 'nor by the owner');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action = 'reimbursement.bill_removed'), 1, 'the API audits a removal');

-- 2. Once someone has acted, nothing is removed: a withdrawn claim, and one payroll verified.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f2', '{00000000-0000-7000-8000-000000001703,00000000-0000-7000-8000-000000001704}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f2', 'TRAVEL', '900', 'NULL')), 'approved true ' || pg_temp.latest(), 'a second claim with two bills');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE reimbursement_claims SET status = 'verified' WHERE id = '00000000-0000-7000-8000-0000000017f2' RETURNING status$q$), 'verified', 'payroll verifies it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:rm, '00000000-0000-7000-8000-000000001703')), 'error 55000', 'then no bill of it is removed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE reimbursement_claims SET status = 'withdrawn' WHERE id = '00000000-0000-7000-8000-0000000017f1' RETURNING status$q$), 'withdrawn', 'Asha withdraws the first claim');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:rm, '00000000-0000-7000-8000-000000001702')), 'error 55000', 'nor from a withdrawn claim');

-- 3. With an approver: removed while the claim waits for them; not once they have decided.
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000017e4', :A, :uMgr, '00000000-0000-7000-8000-0000000017d4', true, :uSet);
INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id) VALUES
  ('00000000-0000-7000-8000-0000000017c1', :A, 'reimbursement.claim', '00000000-0000-7000-8000-0000000017f3', :ashaUser);
INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES (:A, '00000000-0000-7000-8000-0000000017c1', 1, :uMgr);
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f3', '{00000000-0000-7000-8000-000000001705,00000000-0000-7000-8000-000000001706,00000000-0000-7000-8000-000000001707}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f3', 'TRAVEL', '3000', quote_literal('00000000-0000-7000-8000-0000000017c1'))), 'submitted true ' || pg_temp.latest(), 'a claim waiting for the approver, with three bills');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:rm, '00000000-0000-7000-8000-000000001705')), 'null', 'the approver removes none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:rm, '00000000-0000-7000-8000-000000001705')), 'removed ' || :ashaUser, 'Asha removes one while it waits');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$UPDATE reimbursement_claims SET status = 'approved' WHERE id = '00000000-0000-7000-8000-0000000017f3' RETURNING status$q$), 'approved', 'the approver approves it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:rm, '00000000-0000-7000-8000-000000001706')), 'error 55000', 'then no bill is removed, though payroll has not acted');
SELECT pg_temp.assert_eq(pg_temp.bills('00000000-0000-7000-8000-0000000017f3'), '2 1', 'two bills on it, one removed');

-- 4. A removed bill is still read and downloaded by whoever reads the claim (the record).
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT app.bound_user_downloads_file('00000000-0000-7000-8000-000000001701')::text$q$), 'true', 'payroll still reads a removed bill');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.reimbursement_claim_files', 'removed_by', 'UPDATE')::text, 'false', 'who removed it is the database''s to set');
