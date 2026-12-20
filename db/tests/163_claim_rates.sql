-- Migration 00141 (Z-26a, KL-106; owner decision D-18 (1)): a claim type's business limit per km,
-- night or day. A claim of a rated type gives the quantity and keeps the type's rate; the database
-- works out the excess over rate times quantity, never refuses it, and a claim with an excess is
-- verified, or approved by the manager, only with a reason. Red first: before 00141 none of this
-- exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uSet '''00000000-0000-7000-8000-000000163a01'''
\set uPay '''00000000-0000-7000-8000-000000163a02'''
\set c1 '''00000000-0000-7000-8000-000000163c01'''
\set c2 '''00000000-0000-7000-8000-000000163c02'''
\set c3 '''00000000-0000-7000-8000-000000163c03'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uSet, :A, 'cr-settings@tenant-a.example', 'Rate Settings', 'active'),
  (:uPay, :A, 'cr-payroll@tenant-a.example', 'Rate Payroll', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000163d01', :A, 'cr_settings_test', 'Claim rate settings test', false, false),
  ('00000000-0000-7000-8000-000000163d02', :A, 'cr_payroll_test', 'Claim rate payroll test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000163d01', 'payroll.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000163d02', 'payroll.salary.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000163e01', :A, :uSet, '00000000-0000-7000-8000-000000163d01', true, :uSet),
  ('00000000-0000-7000-8000-000000163e02', :A, :uPay, '00000000-0000-7000-8000-000000163d02', true, :uSet);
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

-- Claims go straight to payroll here (no manager step), so payroll's step is what is checked; no
-- bill upload is needed (that is IMP-166's test).
UPDATE claim_settings SET manager_first = false, bill_threshold = 1000000 WHERE tenant_id = :A;

\set addType '$q$INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment, rate_unit, rate_amount) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, ''business'', NULL, ''none'', false, false, ''exempt'', %L, %s) RETURNING concat_ws('' '', code, rate_unit, rate_amount)$q$'

-- 1. A type's rate: a unit and an amount, both or neither, set by the settings holder.
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'HOTEL_R', 'Hotel stay', 'night', '3000')), 'HOTEL_R night 3000.00', 'a rate per night');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'CONV_R', 'Own car', 'km', '11.50')), 'CONV_R km 11.50', 'a rate per km');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'BAD_R', 'Bad rate', 'night', 'NULL')), 'error 23514', 'a unit needs an amount');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'BAD_S', 'Bad unit', 'week', '100')), 'error 23514', 'per km, night or day only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format('WITH u AS (UPDATE claim_types SET rate_amount = 3500 WHERE code = %L RETURNING 1) SELECT count(*)::text FROM u', 'HOTEL_R')), '1', 'the rate can change');

-- 2. Asha's claims: the quantity is required for a rated type and refused for others; the claim
-- keeps the rate it was filed under and the excess is the database's.
\set claim '$q$INSERT INTO reimbursement_claims (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, quantity) VALUES (%1$L, ''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', (SELECT id FROM claim_types WHERE code = %2$L), ''2026-11-20'', %3$s, ''Client visit'', true, %4$s) RETURNING concat_ws('' '', status, rate_unit, rate_amount, quantity, rate_excess)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, :c1, 'HOTEL_R', 400, 'NULL')), 'error 23514', 'a rated type needs the quantity');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, :c1, 'HOTEL_R', 400, '0')), 'error 23514', 'more than zero');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, :c1, 'HOTEL_R', 8000, '2')), 'approved night 3500.00 2.00 1000.00', 'two nights at Rs 3,500: Rs 1,000 over, flagged not refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, :c2, 'CONV_R', 1420.25, '123.5')), 'approved km 11.50 123.50 0.00', 'within the rate');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, :c3, 'CONV_R', 400, 'NULL')), 'error 23514', 'per km needs the km');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.reimbursement_claims', 'rate_amount', 'INSERT')::text, 'false', 'the rate is the type''s, not typed in');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.reimbursement_claims', 'quantity', 'UPDATE')::text, 'false', 'the quantity never changes');
UPDATE claim_types SET rate_amount = 9000 WHERE tenant_id = :A AND code = 'HOTEL_R';
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', rate_amount, rate_excess) FROM reimbursement_claims WHERE id = :c1), '3500.00 1000.00', 'a later rate leaves a filed claim alone');

-- 3. Payroll verifies the excess only with a reason, and only at verifying.
\set verify '$q$WITH u AS (UPDATE reimbursement_claims SET status = ''verified'', payroll_excess_reason = %2$L WHERE id = %1$L RETURNING payroll_excess_reason) SELECT coalesce(max(payroll_excess_reason), ''none'') FROM u$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:verify, :c1, NULL)), 'error 23514', 'not verified over the rate without a reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:verify, :c1, 'Only hotel near the site')), 'Only hotel near the site', 'verified with the reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format('WITH u AS (UPDATE reimbursement_claims SET payroll_excess_reason = %L WHERE id = %L RETURNING payroll_excess_reason) SELECT max(payroll_excess_reason) FROM u', 'Changed later', :c1)),
  'Only hotel near the site', 'the reason is fixed once verified');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, format(:verify, :c2, NULL)), 'none', 'within the rate needs no reason');

-- 4. The manager's approval of an excess needs a reason too (the database's rule).
\set mgrClaim '$q$INSERT INTO reimbursement_claims (tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept, quantity, status, manager_decided_by, manager_decided_at, manager_excess_reason, submitted_by) SELECT ''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', id, ''2026-11-20'', 12000, ''Client visit'', true, 1, ''approved'', ''00000000-0000-7000-8000-0000000000a1'', now(), %s, ''00000000-0000-7000-8000-0000000000a1'' FROM claim_types WHERE code = ''HOTEL_R''$q$'
SELECT pg_temp.assert_fails(format(:mgrClaim, 'NULL'), '23514', 'a manager-approved excess needs the manager''s reason');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM reimbursement_claims WHERE manager_excess_reason IS NULL AND rate_excess > 0 AND status = 'approved' AND manager_decided_at IS NOT NULL), '0', 'none stored without it');
SELECT format(:mgrClaim, quote_literal('Client paid the room')) AS q \gset
:q;
SELECT pg_temp.assert_eq((SELECT manager_excess_reason FROM reimbursement_claims WHERE amount = 12000 AND quantity = 1), 'Client paid the room', 'with the manager''s reason it goes in');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM information_schema.columns WHERE table_name = 'reimbursement_claims' AND column_name IN ('manager_excess_reason', 'payroll_excess_reason')), '2', 'both reasons are kept');
