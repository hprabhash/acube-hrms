-- Migration 00049 (IMP-111, CLM-001; BR-CLM-001 and BR-APR-001 open): reimbursement claims.
-- Claim types are the company's, edited by payroll settings managers and read by everyone, never
-- deleted. An employee claims their own; a claim with an approval request waits for that
-- approver, one without goes straight to payroll; payroll verifies or rejects an approved
-- claim, never their own; the owner withdraws it before payroll verifies; the terms never
-- change; nothing is deleted. Red first: before 00049 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set uPay '''00000000-0000-7000-8000-0000000014a1'''
\set uSet '''00000000-0000-7000-8000-0000000014a2'''
\set uMgr '''00000000-0000-7000-8000-0000000014a3'''
\set payEmp '''00000000-0000-7000-8000-0000000014b1'''
\set req1 '''00000000-0000-7000-8000-0000000014c1'''
\set req2 '''00000000-0000-7000-8000-0000000014c2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uPay, :A, 'claim-pay@tenant-a.example', 'Payroll', 'active'),
  (:uSet, :A, 'claim-set@tenant-a.example', 'Settings', 'active'),
  (:uMgr, :A, 'claim-mgr@tenant-a.example', 'Manager', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:payEmp, :A, :uPay, 'ATS-000140', 'Pay', 'Person', '2025-01-06', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000014d1', :A, 'claim_pay_test', 'Claim payroll test', false, false),
  ('00000000-0000-7000-8000-0000000014d2', :A, 'claim_set_test', 'Claim settings test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000014d1', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000014d2', 'payroll.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000014e1', :A, :uPay, '00000000-0000-7000-8000-0000000014d1', true, :uPay),
  ('00000000-0000-7000-8000-0000000014e2', :A, :uSet, '00000000-0000-7000-8000-0000000014d2', true, :uPay);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uPay, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uSet, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMgr, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
\set pay '''5555555555555555555555555555555555555555555555555555555555555555'''
\set set '''6666666666666666666666666666666666666666666666666666666666666666'''
\set mgr '''7777777777777777777777777777777777777777777777777777777777777777'''
\set other '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

-- Claim types.
\set addType '$q$INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, %L, %s, %L, %L, %L, %L) RETURNING code$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'FUEL', 'Fuel & vehicle upkeep', 'benefit', 1600, 'month', true, false, 'exempt')), 'FUEL', 'settings managers add a type');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'HOTEL', 'Hotel stay', 'business', 'NULL', 'none', false, true, 'exempt')), 'HOTEL', 'a business type without a checked limit');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:addType, 'BOOKS', 'Books', 'benefit', 6000, 'year', true, false, 'taxable')), 'error 42501', 'salary managers do not edit types');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'FUEL', 'Again', 'benefit', 1600, 'month', true, false, 'exempt')), 'error 23505', 'one code per company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'LTA', 'Leave travel', 'benefit', 'NULL', 'year', true, false, 'old_regime')), 'error 23514', 'a period needs a limit');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'X', 'Bad', 'benefit', 100, 'year', true, false, 'exempt')), 'error 23514', 'a code of two or more');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'GIFT', 'Gift', 'benefit', 100, 'year', true, false, 'maybe')), 'error 23514', 'a known tax treatment');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$SELECT string_agg(code, ',' ORDER BY code) FROM claim_types$q$), 'FUEL,HOTEL', 'everyone in the company reads the types');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, $q$SELECT count(*)::text FROM claim_types$q$), '0', 'another company does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$UPDATE claim_types SET code = 'PETROL' WHERE code = 'FUEL' RETURNING 'x'$q$), 'error 42501', 'the code never changes');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$UPDATE claim_types SET limit_amount = 2000, active = false WHERE code = 'FUEL' RETURNING limit_amount::text$q$), '2000.00', 'settings managers edit a type');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE claim_types SET active = true RETURNING 'x'$q$), 'ok', 'an employee changes nothing (no row is theirs to change)');
SELECT pg_temp.assert_fails($q$DELETE FROM claim_types$q$, 'P0001', 'types are never deleted');
UPDATE claim_types SET active = true;
-- 00079 (IMP-166): this file tests the IMP-111 rules, so the company's claim settings are set out of
-- their way (no bill upload threshold in reach, benefit types on, the type decides the manager step);
-- db/tests/102_claim_settings.sql tests the settings.
UPDATE claim_settings SET bill_threshold = 1000000, benefit_types_enabled = true, manager_first = false;
-- 00079 also holds a claim's approval request to the claimant's approver, so uMgr is Asha's (the
-- HR fallback: leave.manage for all branches) while the requests below are filed by hand.
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-0000000014d3', :A, 'claim_mgr_test', 'Claim approver test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000014d3', 'leave.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES ('00000000-0000-7000-8000-0000000014e3', :A, :uMgr, '00000000-0000-7000-8000-0000000014d3', true, :uPay);

-- Claims. HOTEL goes to the manager (an approval request with one step for uMgr); FUEL to payroll.
INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id) VALUES
  (:req1, :A, 'reimbursement.claim', '00000000-0000-7000-8000-0000000014f1', :ashaUser),
  (:req2, :A, 'reimbursement.claim', '00000000-0000-7000-8000-0000000014f2', :ashaUser);
INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES (:A, :req1, 1, :uMgr), (:A, :req2, 1, :uMgr);
\set claim '$q$INSERT INTO reimbursement_claims (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, approval_request_id) VALUES (%L, ''00000000-0000-7000-8000-00000000000a'', %L, (SELECT id FROM claim_types WHERE code = %L), ''2026-11-20'', %s, ''Workshop travel'', true, %s) RETURNING number || '' '' || status$q$'
\set year '''RC-'' || extract(year FROM (SELECT now() AT TIME ZONE timezone FROM tenants WHERE id = ''00000000-0000-7000-8000-00000000000a''))::text'
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014f1', :asha, 'HOTEL', 8900, quote_literal(:req1))),
  :year || '-001 submitted', 'a claim with an approval request waits for the approver');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014f3', :asha, 'FUEL', 1600, 'NULL')),
  :year || '-002 approved', 'one without goes straight to payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014f4', :payEmp, 'FUEL', 1600, 'NULL')), 'error 42501', 'not for a colleague');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014f5', :asha, 'FUEL', 0, 'NULL')), 'error 23514', 'more than zero');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014f5', :asha, 'FUEL', 1000001, 'NULL')), 'error 23514', 'at most ten lakh');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE reimbursement_claims SET amount = 99999 RETURNING 'x'$q$), 'error 42501', 'the terms are not the app''s to change');
SELECT pg_temp.assert_eq((SELECT submitted_by::text || ' ' || approver_user_id::text FROM reimbursement_claims WHERE number LIKE '%-001'),
  '00000000-0000-7000-8000-0000000000a1 00000000-0000-7000-8000-0000000014a3', 'the claimant is the caller; the approver comes from the request''s step');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:claim, '00000000-0000-7000-8000-0000000014f8', :payEmp, 'HOTEL', 500, quote_literal(:req2))), 'error 23514', 'not someone else''s approval request');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014f9', :asha, 'FUEL', 0.5, 'NULL')), 'error 23514', 'at least a rupee');
UPDATE claim_types SET active = false WHERE code = 'FUEL';
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014f9', :asha, 'FUEL', 500, 'NULL')), 'error 23514', 'not on a type out of use');
UPDATE claim_types SET active = true WHERE code = 'FUEL';
UPDATE claim_types SET tax_treatment = 'taxable', claim_group = 'benefit' WHERE code = 'HOTEL';
SELECT pg_temp.assert_eq((SELECT claim_group || ' ' || tax_treatment FROM reimbursement_claims WHERE number LIKE '%-001'), 'business exempt', 'a claim keeps the terms it was filed under');
UPDATE claim_types SET tax_treatment = 'exempt', claim_group = 'business' WHERE code = 'HOTEL';

-- Reading.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT string_agg(status, ',') FROM reimbursement_claims$q$), 'submitted', 'the approver reads the claims they decide');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT count(*)::text FROM reimbursement_claims$q$), '2', 'payroll reads them all');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, $q$SELECT count(*)::text FROM reimbursement_claims$q$), '0', 'a settings manager does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, $q$SELECT count(*)::text FROM reimbursement_claims$q$), '0', 'another company does not');

-- The manager's decision.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE reimbursement_claims SET status = 'verified' WHERE status = 'submitted' RETURNING 'x'$q$), 'error 55000', 'payroll does not skip the manager');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE reimbursement_claims SET status = 'approved' WHERE status = 'submitted' RETURNING 'x'$q$), 'error 55000', 'nobody approves their own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$UPDATE reimbursement_claims SET status = 'approved' RETURNING status$q$), 'approved', 'the approver approves');
SELECT pg_temp.assert_eq((SELECT manager_decided_by::text FROM reimbursement_claims WHERE number LIKE '%-001'), '00000000-0000-7000-8000-0000000014a3', 'stamped with who');

-- Payroll.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$UPDATE reimbursement_claims SET status = 'verified' RETURNING 'x'$q$), 'error 55000', 'the manager does not verify');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE reimbursement_claims SET status = 'rejected' WHERE number LIKE '%-002' RETURNING 'x'$q$), 'error 23514', 'a rejection needs a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE reimbursement_claims SET status = 'verified' WHERE number LIKE '%-001' RETURNING status$q$), 'verified', 'payroll verifies an approved claim');
SELECT pg_temp.assert_eq((SELECT (verified_by = :uPay AND verified_at IS NOT NULL)::text FROM reimbursement_claims WHERE number LIKE '%-001'), 'true', 'by whom and when');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE reimbursement_claims SET status = 'rejected', reject_reason = 'Late' WHERE number LIKE '%-001' RETURNING 'x'$q$), 'error 55000', 'a verified claim stands');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE reimbursement_claims SET status = 'withdrawn' WHERE number LIKE '%-001' RETURNING 'x'$q$), 'error 55000', 'and is not withdrawn');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE reimbursement_claims SET status = 'rejected', reject_reason = 'No bill attached' WHERE number LIKE '%-002' RETURNING status$q$), 'rejected', 'payroll rejects with a reason');
SELECT pg_temp.assert_eq((SELECT rejected_by::text || ' ' || reject_reason FROM reimbursement_claims WHERE number LIKE '%-002'), '00000000-0000-7000-8000-0000000014a1 No bill attached', 'kept with who');

-- Withdrawing, the manager's rejection, payroll's own.
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014f2', :asha, 'HOTEL', 3000, quote_literal(:req2))),
  :year || '-003 submitted', 'another claim');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$UPDATE reimbursement_claims SET status = 'withdrawn' WHERE number LIKE '%-003' RETURNING 'x'$q$), 'error 55000', 'only the claimant withdraws');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$UPDATE reimbursement_claims SET status = 'rejected', reject_reason = 'Over the hotel limit' WHERE number LIKE '%-003' RETURNING status$q$), 'rejected', 'the approver rejects with a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014f6', :asha, 'FUEL', 500, 'NULL')),
  :year || '-004 approved', 'a fuel claim');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$UPDATE reimbursement_claims SET status = 'withdrawn' WHERE number LIKE '%-004' RETURNING status$q$), 'withdrawn', 'withdrawn before payroll verifies');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:claim, '00000000-0000-7000-8000-0000000014f7', :payEmp, 'FUEL', 500, 'NULL')),
  :year || '-005 approved', 'payroll''s own claim');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$UPDATE reimbursement_claims SET status = 'verified' WHERE number LIKE '%-005' RETURNING 'x'$q$), 'error 55000', 'is not theirs to verify');
SELECT pg_temp.assert_fails($q$DELETE FROM reimbursement_claims$q$, 'P0001', 'claims are never deleted');

-- Without an approver a manager-step claim goes straight to payroll; once the claimant has one, it
-- cannot skip them.
DELETE FROM user_roles WHERE id = '00000000-0000-7000-8000-0000000014e3';
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format('SELECT (app.leave_approver(%L) IS NULL)::text', :asha)), 'true', 'Asha has no approver');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014fa', :asha, 'HOTEL', 400, 'NULL')),
  :year || '-006 approved', 'no approver: straight to payroll');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES ('00000000-0000-7000-8000-0000000014e3', :A, :uMgr, '00000000-0000-7000-8000-0000000014d3', true, :uPay);
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format('SELECT (app.leave_approver(%L) IS NOT NULL)::text', :asha)), 'true', 'Asha now has an approver');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:claim, '00000000-0000-7000-8000-0000000014f9', :asha, 'HOTEL', 500, 'NULL')), 'error 23514', 'a type with a manager step does not skip the approver');
