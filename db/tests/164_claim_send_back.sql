-- Migration 00142 (Z-26b, KL-106; owner decision D-18 (2)): payroll sends a claim back with a note.
-- Only a claim waiting for payroll, only by payroll (salaries managed in every branch), never one's
-- own; the note is required and fixed; a sent-back claim is final. The employee claims again once,
-- naming the claim sent back. Red first: before 00142 none of this exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uSet '''00000000-0000-7000-8000-000000164a01'''
\set uPay '''00000000-0000-7000-8000-000000164a02'''
\set c1 '''00000000-0000-7000-8000-000000164c01'''
\set c2 '''00000000-0000-7000-8000-000000164c02'''
\set c3 '''00000000-0000-7000-8000-000000164c03'''
\set c4 '''00000000-0000-7000-8000-000000164c04'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uSet, :A, 'sb-settings@tenant-a.example', 'Send Settings', 'active'),
  (:uPay, :A, 'sb-payroll@tenant-a.example', 'Send Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000164d01', :A, 'sb_settings_test', 'Send back settings test', false, false),
  ('00000000-0000-7000-8000-000000164d02', :A, 'sb_payroll_test', 'Send back payroll test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000164d01', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000164d02', 'payroll.salary.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000164e01', :A, :uSet, '00000000-0000-7000-8000-000000164d01', true, :uSet),
  ('00000000-0000-7000-8000-000000164e02', :A, :uPay, '00000000-0000-7000-8000-000000164d02', true, :uSet);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uSet, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set set '''5555555555555555555555555555555555555555555555555555555555555555'''
\set pay '''6666666666666666666666666666666666666666666666666666666666666666'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''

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

-- Claims go straight to payroll (no manager step) and need no bill upload here.
UPDATE claim_settings SET manager_first = false, bill_threshold = 1000000 WHERE tenant_id = :A;
INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment)
  VALUES (:A, 'TAXI_SB', 'Taxi', 'business', NULL, 'none', false, false, 'exempt');

\set claim '$q$INSERT INTO reimbursement_claims (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, resubmits_claim_id) VALUES (%1$L, ''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', (SELECT id FROM claim_types WHERE code = ''TAXI_SB''), ''2026-11-20'', %2$s, ''Client visit'', true, %3$s) RETURNING status$q$'
\set sendBack '$q$WITH u AS (UPDATE reimbursement_claims SET status = ''sent_back'', sent_back_note = %2$L WHERE id = %1$L RETURNING concat_ws('' '', status, sent_back_by IS NOT NULL, sent_back_at IS NOT NULL, sent_back_note)) SELECT max(concat_ws) FROM u$q$'

SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, :c1, 400, 'NULL')), 'approved', 'a claim waiting for payroll');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, :c2, 500, 'NULL')), 'approved', 'another');

-- 1. Payroll sends it back with a note; never without one, never by others, never one's own.
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:sendBack, :c1, NULL)), 'error 23514', 'a note is required');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:sendBack, :c1, 'Attach the cab receipt')), 'null', 'not by the settings holder (row security hides the update)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:sendBack, :c1, 'Sending my own back')), 'error 55000', 'not by the claimant');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:sendBack, :c1, 'Attach the cab receipt')), 'sent_back t t Attach the cab receipt', 'payroll sends it back with the note, stamped');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format('WITH u AS (UPDATE reimbursement_claims SET sent_back_note = %L WHERE id = %L RETURNING sent_back_note) SELECT max(sent_back_note) FROM u', 'Changed', :c1)),
  'Attach the cab receipt', 'the note is fixed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format('WITH u AS (UPDATE reimbursement_claims SET status = %L WHERE id = %L RETURNING status) SELECT max(status) FROM u', 'verified', :c1)),
  'error 55000', 'a claim sent back is final');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format('WITH u AS (UPDATE reimbursement_claims SET status = %L WHERE id = %L RETURNING status) SELECT max(status) FROM u', 'withdrawn', :c1)),
  'error 55000', 'and cannot be withdrawn');

-- 2. The employee claims again, once, naming her own claim that was sent back.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, :c3, 400, quote_literal(:c2))), 'error 23514', 'not a claim that was not sent back');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, :c3, 400, quote_literal(:c1))), 'approved', 'claimed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, :c4, 400, quote_literal(:c1))), 'error 23505', 'only once');
SELECT pg_temp.assert_eq((SELECT resubmits_claim_id::text FROM reimbursement_claims WHERE id = :c3), trim(both '''' from :'c1'), 'the new claim names the one it replaces');

SELECT pg_temp.assert_eq((SELECT concat_ws(' ', category, email, mandatory) FROM app.notification_types WHERE notification_type = 'claim.sent_back'), 'payroll t f', 'the claimant is told');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action = 'reimbursement.sent_back'), '1', 'the audit action');
