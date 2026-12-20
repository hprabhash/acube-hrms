-- Migration 00143 (Z-26c, KL-144; owner decision D-18 (3)): a bill threshold per claim type,
-- falling back to the company's. The settings holder sets it; the database asks for an uploaded bill
-- above the type's own threshold, else the company's. Red first: before 00143 the column does not
-- exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uSet '''00000000-0000-7000-8000-000000165a01'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:uSet, :A, 'bt-settings@tenant-a.example', 'Threshold Settings', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000165d01', :A, 'bt_settings_test', 'Bill threshold settings test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000165d01', 'payroll.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000165e01', :A, :uSet, '00000000-0000-7000-8000-000000165d01', true, :uSet);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uSet, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set set '''5555555555555555555555555555555555555555555555555555555555555555'''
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

-- The company's threshold stays Rs 500; no manager step in the way.
UPDATE claim_settings SET manager_first = false WHERE tenant_id = :A;

\set addType '$q$INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, bill_required, manager_step, tax_treatment, bill_threshold) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, ''business'', NULL, ''none'', false, false, ''exempt'', %s) RETURNING concat_ws('' '', code, coalesce(bill_threshold::text, ''company''))$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'HOTEL_T', 'Hotel', '2000')), 'HOTEL_T 2000.00', 'a type''s own threshold');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'TAXI_T', 'Taxi', 'NULL')), 'TAXI_T company', 'or the company''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:set, format(:addType, 'BAD_T', 'Bad', '-1')), 'error 23514', 'never below zero');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:addType, 'MINE_T', 'Mine', '1')), 'error 42501', 'only the settings holder sets it');

\set claim '$q$INSERT INTO reimbursement_claims (tenant_id, employee_id, claim_type_id, expense_date, amount, purpose, bill_kept) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', (SELECT id FROM claim_types WHERE code = %L), ''2026-11-20'', %s, ''Client visit'', true) RETURNING status$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, 'HOTEL_T', 1500)), 'approved', 'Rs 1,500 under the hotel''s Rs 2,000: no upload');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, 'HOTEL_T', 2000.01)), 'error 23514', 'above it, an upload');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, 'TAXI_T', 500.01)), 'error 23514', 'the taxi follows the company''s Rs 500');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:claim, 'TAXI_T', 500)), 'approved', 'at it, none');
