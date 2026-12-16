-- Migration 00079 (IMP-166; owner decision 2026-12-16 item 13, BR-CLM-001): the reimbursement
-- policy as company settings, and bills uploaded with a claim. claim_settings (area claims: a bill
-- upload above Rs 500, every claim to the manager first, tax-free benefit types off) is versioned
-- and lockable with the claim types, read by the payroll settings holder and salary readers, changed
-- by the settings holder only; an approved payroll run dates a change forward. A claim records the
-- version it was submitted under; above the threshold it needs a ready claim_bill file the claimant
-- uploaded, added in the claim's own transaction (at most five, append-only); a benefit type is
-- refused while benefit types are off (ACB13); with manager_first on, a claim does not skip the
-- claimant's approver. Bills are read by whoever reads the claim. Red first: before 00079 none of
-- this exists. Synthetic data only.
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
-- An update of the claim settings by a session: how many rows it changed.
\set upd '$q$WITH u AS (UPDATE claim_settings SET %s RETURNING 1) SELECT count(*)::text FROM u$q$'
-- Asha's claim (%1 id, %2 type code, %3 amount, %4 approval request or NULL): status, bill kept, version.
\set claim '$q$INSERT INTO reimbursement_claims (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, approval_request_id) VALUES (%1$L, ''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', (SELECT id FROM claim_types WHERE code = %2$L), ''2026-11-20'', %3$s, ''Client visit'', false, %4$s) RETURNING concat_ws('' '', status, bill_kept::text, settings_version)$q$'
-- Asha's bills (%1 claim id, %2 file ids) for a claim submitted in the same transaction.
\set bills '$q$INSERT INTO reimbursement_claim_files (tenant_id, claim_id, employee_id, file_id) SELECT ''00000000-0000-7000-8000-00000000000a'', %1$L, ''00000000-0000-7000-8000-0000000000a5'', f FROM unnest(%2$L::uuid[]) f RETURNING ''attached''$q$'
\set reg '$q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256) VALUES (%1$L, ''00000000-0000-7000-8000-00000000000a'', ''tenants/00000000-0000-7000-8000-00000000000a/'' || %2$L || ''/'' || %1$L, %2$L, ''bill.pdf'', ''application/pdf'', 1024, sha256(''x'')) RETURNING status$q$'
\set ready '$q$UPDATE files SET status = ''ready'' WHERE id = %L RETURNING status$q$'

-- 1. The owner's answer (item 13), per company, in the claims area with a baseline version.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', bill_threshold, manager_first::text, benefit_types_enabled::text) FROM claim_settings WHERE tenant_id = :A),
  '500.00 true false', 'the defaults: a bill upload above Rs 500, every claim to the manager first, benefit types off');
SELECT pg_temp.assert_eq((SELECT benefit_types_enabled::text FROM claim_settings WHERE tenant_id = :B), 'false', 'Tenant B has its own');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', owner_permission, period_kind, statutory::text, screen_path, array_to_string(lock_tables, ',')) FROM app.policy_setting_areas WHERE key = 'claims'),
  'payroll.settings.manage payroll_month false /payroll/settings/reimbursements claim_settings,claim_types',
  'the claims area: payroll settings with the claim types, dated forward by an approved payroll run');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'claims' AND version = 1 AND effective_from IS NULL
                            AND value->>'bill_threshold' = '500.00' AND value->'claim_types' = '[]'::jsonb), 1::bigint, 'a baseline version from the start');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action = 'claim.settings_updated'), 1::bigint, 'the change is audited by the API');

-- 2. The values in force, for any bound user of the company; the owner-only function is not the app's.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', r->>'bill_threshold', r->>'manager_first', r->>'benefit_types_enabled', r->>'version', (r->>'source' LIKE '%item 13%')::text)
  FROM app.claim_rules() r$q$), '500.00 true false 1 true', 'Asha reads the values in force, version 1 and its source');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT (app.claim_rules() ?| ARRAY['tenant_id', 'claim_types'])::text$q$), 'false', 'without the company''s id or the types');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT app.claim_rules_of(%L, current_date)::text$q$, :B)), 'error 42501', 'never another company''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT app.claim_rules()->>'bill_threshold'$q$), '500.00', 'Tenant B reads its own');

-- 3. Reading and changing the row: the settings holder changes; salary readers read; nobody else.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM claim_settings$q$), '0', 'an employee does not read the row');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT count(*)::text FROM claim_settings$q$), '1', 'a salary manager reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$SELECT count(*)::text FROM claim_settings$q$), '1', 'the settings holder reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM claim_settings$q$), '0', 'another company does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:upd, 'benefit_types_enabled = true')), '0', 'an employee changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:upd, 'benefit_types_enabled = true')), '0', 'nor a salary manager');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:upd, 'benefit_types_enabled = true')), '0', 'nor an org admin (they lock)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'bill_threshold = -1')), 'error 23514', 'a threshold of zero or more');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'bill_threshold = 1000000.01')), 'error 23514', 'and at most the largest claim');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$UPDATE claim_settings SET tenant_id = '00000000-0000-7000-8000-00000000000b' RETURNING 'x'$q$), 'error 42501', 'the company is not the app''s to change');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.reimbursement_claims', 'settings_version', 'INSERT')::text, 'false', 'the claim''s version is the database''s to set');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.reimbursement_claims', 'settings_version', 'UPDATE')::text, 'false', 'and never changed');

-- 4. The claim types are part of the area: each change is a version.
\set addType '$q$INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, %L, %s, %L, false, false, ''exempt'') RETURNING code$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'TRAVEL', 'Travel', 'business', 'NULL', 'none')), 'TRAVEL', 'the settings holder adds a business type');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'FUEL', 'Fuel', 'benefit', 1600, 'month')), 'FUEL', 'and a tax-free benefit type');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', version, jsonb_array_length(value->'claim_types')) FROM policy_setting_versions
                           WHERE tenant_id = :A AND area = 'claims' ORDER BY version DESC LIMIT 1), '3 2', 'a version per change, with the types');

-- 5. Bills. Asha's claim_bill uploads 1701..1707 (ready), 1708 (pending), 1709 (a tax_proof); the
--    payroll person's 1710.
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001701', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001701')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001702', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001702')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001703', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001703')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001704', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001704')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001705', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001705')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001706', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001706')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001707', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001707')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001708', 'claim_bill')) AS ignored \gset
SELECT pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-000000001709', 'tax_proof'), format(:ready, '00000000-0000-7000-8000-000000001709')) AS ignored \gset
SELECT pg_temp.as_app(:pay, format(:reg, '00000000-0000-7000-8000-000000001710', 'claim_bill'), format(:ready, '00000000-0000-7000-8000-000000001710')) AS ignored \gset
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM files WHERE id::text LIKE '00000000-0000-7000-8000-0000000017%' AND status = 'ready'), 9, 'nine ready files');

-- At Rs 500 no bill is needed; a paisa more needs one (Asha has no approver yet: straight to payroll).
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, '00000000-0000-7000-8000-0000000017f1', 'TRAVEL', '500.00', 'NULL')),
  'approved false ' || pg_temp.latest(), 'Rs 500 exactly needs no bill, under the version in force');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, '00000000-0000-7000-8000-0000000017f2', 'TRAVEL', '500.01', 'NULL')), 'error 23514', 'Rs 500.01 without an uploaded bill is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f2', '{00000000-0000-7000-8000-000000001701}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f2', 'TRAVEL', '500.01', 'NULL')), 'approved true ' || pg_temp.latest(), 'with a bill uploaded in the same transaction, accepted and the bill kept');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f2', '{00000000-0000-7000-8000-000000001702}')), 'error 23514', 'bills are added only as the claim is submitted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f3', '{00000000-0000-7000-8000-000000001708}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f3', 'TRAVEL', '900', 'NULL')), 'error 23514', 'not a file still waiting for its scan');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f3', '{00000000-0000-7000-8000-000000001709}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f3', 'TRAVEL', '900', 'NULL')), 'error 23514', 'not a file of another purpose');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f3', '{00000000-0000-7000-8000-000000001710}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f3', 'TRAVEL', '900', 'NULL')), 'error 23514', 'not a file someone else uploaded');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f3', '{00000000-0000-7000-8000-000000001701}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f3', 'TRAVEL', '900', 'NULL')), 'error 23505', 'a bill belongs to one claim');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f3',
  '{00000000-0000-7000-8000-000000001702,00000000-0000-7000-8000-000000001703,00000000-0000-7000-8000-000000001704,00000000-0000-7000-8000-000000001705,00000000-0000-7000-8000-000000001706,00000000-0000-7000-8000-000000001707}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f3', 'TRAVEL', '900', 'NULL')), 'error 23514', 'at most five bills');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$INSERT INTO reimbursement_claim_files (tenant_id, claim_id, employee_id, file_id) VALUES ('00000000-0000-7000-8000-00000000000a',
  '00000000-0000-7000-8000-0000000017f4', '00000000-0000-7000-8000-0000000017b1', '00000000-0000-7000-8000-000000001702') RETURNING 'x'$q$), 'error 42501', 'never on a colleague''s claim');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f4', '{00000000-0000-7000-8000-000000001702}'), 'SELECT pg_temp.check_now()'),
  'error 23503', 'a bill without its claim is refused at commit');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f4', '{00000000-0000-7000-8000-000000001702,00000000-0000-7000-8000-000000001703}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f4', 'TRAVEL', '2400', 'NULL')), 'approved true ' || pg_temp.latest(), 'two bills for one claim');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM reimbursement_claim_files), 3, 'every refused claim left no bill behind');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE reimbursement_claim_files SET file_id = '00000000-0000-7000-8000-000000001704' RETURNING 'x'$q$), 'error 42501', 'a bill is never swapped');
SELECT pg_temp.assert_fails($q$DELETE FROM reimbursement_claim_files$q$, 'P0001', 'nor removed');

-- 6. Benefit types are refused while off.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, '00000000-0000-7000-8000-0000000017f5', 'FUEL', '100', 'NULL')), 'error ACB13', 'a tax-free benefit is not claimed while benefit types are off');

-- 7. Reading bills: whoever reads the claim.
\set dl '$q$SELECT concat_ws('' '', (SELECT count(*) FROM reimbursement_claim_files), app.bound_user_downloads_file(''00000000-0000-7000-8000-000000001701'')::text)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, :dl), '3 true', 'Asha reads her bills and downloads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, :dl), '3 true', 'so does payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, :dl), '0 false', 'the settings holder does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:runs, $q$SELECT concat_ws(' ', (SELECT count(*) FROM reimbursement_claims), (SELECT count(*) FROM reimbursement_claim_files), app.bound_user_downloads_file('00000000-0000-7000-8000-000000001701')::text)$q$),
  '3 0 false', 'a run manager reads the claims to compute runs, not their bills');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, :dl), '0 false', 'nor someone who approves none of them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, :dl), '0 false', 'nor another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT app.bound_user_downloads_file('00000000-0000-7000-8000-000000001710')::text$q$), 'false', 'a bill attached to nothing is not downloaded');

-- 8. The manager first: once Asha has an approver (the HR fallback), a claim does not skip them;
--    the approver reads the claim's bills.
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000017e4', :A, :uMgr, '00000000-0000-7000-8000-0000000017d4', true, :uSet);
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format('SELECT app.leave_approver(%L)::text', :asha)), '00000000-0000-7000-8000-0000000017a3', 'Asha now has an approver');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, '00000000-0000-7000-8000-0000000017f6', 'TRAVEL', '300', 'NULL')), 'error 23514', 'a claim goes to the approver first, though its type has no manager step');
-- Codex review (Medium): the approval steps policy lets a requester name any approver but
-- themselves, so a request Asha routes to someone else (as acube_app may) does not stand in for
-- her approver.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
    VALUES ('00000000-0000-7000-8000-00000000000a', 'reimbursement.claim', '00000000-0000-7000-8000-0000000017fa', '00000000-0000-7000-8000-0000000000a1') RETURNING 'requested'$q$),
  'requested', 'Asha files an approval request of her own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id)
    SELECT '00000000-0000-7000-8000-00000000000a', r.id, 1, '00000000-0000-7000-8000-0000000017a2' FROM approval_requests r WHERE r.subject_id = '00000000-0000-7000-8000-0000000017fa' RETURNING 'routed'$q$),
  'routed', 'and may route it to another colleague');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, '00000000-0000-7000-8000-0000000017fa', 'TRAVEL', '300', '(SELECT r.id FROM approval_requests r WHERE r.subject_id = ''00000000-0000-7000-8000-0000000017fa'')')),
  'error 23514', 'but a claim on it is refused: its approver is not hers');
INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id) VALUES
  ('00000000-0000-7000-8000-0000000017c1', :A, 'reimbursement.claim', '00000000-0000-7000-8000-0000000017f6', :ashaUser);
INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES (:A, '00000000-0000-7000-8000-0000000017c1', 1, :uMgr);
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:bills, '00000000-0000-7000-8000-0000000017f6', '{00000000-0000-7000-8000-000000001705}'),
  format(:claim, '00000000-0000-7000-8000-0000000017f6', 'TRAVEL', '3000', quote_literal('00000000-0000-7000-8000-0000000017c1'))),
  'submitted true ' || pg_temp.latest(), 'with its approval request it waits for the approver, then payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT concat_ws(' ', (SELECT count(*) FROM reimbursement_claim_files), app.bound_user_downloads_file('00000000-0000-7000-8000-000000001705')::text, app.bound_user_downloads_file('00000000-0000-7000-8000-000000001701')::text)$q$),
  '1 true false', 'the approver reads that claim''s bill only');

-- 9. Changing the values: the settings holder raises the threshold, turns benefit types on and the
--    manager-first rule off; new claims follow the new version, claims already in keep theirs.
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'bill_threshold = 1000, benefit_types_enabled = true, manager_first = false')), '1', 'the settings holder changes the values');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', (effective_from = app.company_today(:A))::text, value->>'bill_threshold', source) FROM policy_setting_versions
                           WHERE tenant_id = :A AND area = 'claims' ORDER BY version DESC LIMIT 1), 'true 1000.00 Company setting', 'a new version, in force from the company''s today');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, '00000000-0000-7000-8000-0000000017f7', 'TRAVEL', '800', 'NULL')), 'approved false ' || pg_temp.latest(), 'Rs 800 needs no bill now; without a manager step on its type, straight to payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, '00000000-0000-7000-8000-0000000017f5', 'FUEL', '100', 'NULL')), 'approved false ' || pg_temp.latest(), 'a benefit type, once they are on');
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', amount, settings_version), ', ' ORDER BY submitted_at) FROM reimbursement_claims WHERE employee_id = :asha),
  '500.00 3, 500.01 3, 2400.00 3, 3000.00 3, 800.00 4, 100.00 4', 'each claim keeps the version it was submitted under');

-- 10. An approved payroll run dates a change forward: after this month's run is paid, a change
--     applies from the first of next month, and today's claims keep the values in force.
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by, disbursed_at, disbursed_by) VALUES
  ('00000000-0000-7000-8000-0000000017e9', :A, date_trunc('month', app.company_today(:A))::date,
   (date_trunc('month', app.company_today(:A)) + interval '1 month - 1 day')::date, 'disbursed', now(), :uPay, now(), :uSet, now(), :uPay);
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'bill_threshold = 200')), '1', 'the settings holder lowers the threshold');
SELECT pg_temp.assert_eq((SELECT (effective_from = (date_trunc('month', app.company_today(:A)) + interval '1 month')::date)::text FROM policy_setting_versions
                           WHERE tenant_id = :A AND area = 'claims' ORDER BY version DESC LIMIT 1), 'true', 'from the first of next month');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', app.claim_rules()->>'bill_threshold', app.claim_rules()->>'version')$q$), '1000.00 4', 'today the values in force are still version 4''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, '00000000-0000-7000-8000-0000000017f8', 'TRAVEL', '800', 'NULL')), 'approved false 4', 'so Rs 800 still needs no bill this month');

-- 11. The lock: an org admin locks the area; the settings and the claim types are refused.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('claims', 'Agreed with Finance until April')$q$), 'locked', 'locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'manager_first = true')), 'error ACB11', 'the settings are refused while locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$UPDATE claim_types SET name = 'Travel and stay' WHERE code = 'TRAVEL' RETURNING name$q$), 'error ACB11', 'and so are the claim types');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'MEALS', 'Food', 'business', 'NULL', 'none')), 'error ACB11', 'a new type too');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, '00000000-0000-7000-8000-0000000017f9', 'TRAVEL', '100', 'NULL')), 'approved false 4', 'claims go on under the lock');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('claims', 'Change agreed')$q$), 'unlocked', 'unlocked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:upd, 'manager_first = true')), '1', 'changed once unlocked');

-- 12. A new company gets its own defaults.
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone)
  VALUES ('00000000-0000-7000-8000-0000000017c9', 'Claim Test Co', 'claim-test-co', 'CTC', 'active', 'Asia/Kolkata');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', bill_threshold, manager_first::text, benefit_types_enabled::text) FROM claim_settings WHERE tenant_id = '00000000-0000-7000-8000-0000000017c9'),
  '500.00 true false', 'a new company starts with the defaults');
SELECT pg_temp.assert_fails($q$DELETE FROM claim_settings WHERE tenant_id = '00000000-0000-7000-8000-0000000017c9'$q$, 'P0001', 'never deleted');
