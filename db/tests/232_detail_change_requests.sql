-- Migration 00215 (Z-41e, IMP-345; KL-117): "Ask HR to change" carries the new value. The person
-- asks for a new legal name, birth date, gender or permanent address as a change request of type
-- personal_details, one field at a time, one pending per field. It is decided by a holder of
-- employees.records.manage covering them who did not ask for it; holders of only the bank permissions
-- neither see nor decide it, and records holders do not see bank or PAN requests. The approval routing
-- names records managers for employee.detail_change. Red first: before 00215 none of this exists.
-- Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uRec '''00000000-0000-7000-8000-000000023201'''
\set uBank '''00000000-0000-7000-8000-000000023202'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uRec, :A, 'dc-rec@tenant-a.example', 'Records HR', 'active'),
  (:uBank, :A, 'dc-bank@tenant-a.example', 'Bank HR', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000023210', :A, 'dc_records', 'Records only', false, false),
  ('00000000-0000-7000-8000-000000023211', :A, 'dc_bank', 'Bank only', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000023210', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000023210', 'approvals.decide', 'use'),
  (:A, '00000000-0000-7000-8000-000000023211', 'employees.bank.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000023211', 'approvals.decide', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000023212', :A, :uRec, '00000000-0000-7000-8000-000000023210', true, :uRec),
  ('00000000-0000-7000-8000-000000023213', :A, :uBank, '00000000-0000-7000-8000-000000023211', true, :uRec);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uRec, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBank, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- value_as rolls back; do_as keeps the effect.
CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
CREATE FUNCTION pg_temp.do_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;

\set ask '$q$INSERT INTO employee_change_requests (tenant_id, employee_id, change_type, detail_field, new_first_name, new_middle_name, new_last_name, new_birth_date, new_gender, new_permanent_address, new_permanent_city, new_permanent_pin) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', ''personal_details'', %s) RETURNING status$q$'
-- 1. The person asks, one field at a time, with exactly that field's values.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), format(:ask, $v$'legal_name', 'Asha', NULL, 'Ramanathan', NULL, NULL, NULL, NULL, NULL$v$)), 'pending', 'Asha asks for a new legal name');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format(:ask, $v$'legal_name', 'Asha', NULL, 'R', NULL, NULL, NULL, NULL, NULL$v$)), 'error 23505', 'one pending request per field');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format(:ask, $v$'birth_date', NULL, NULL, NULL, '1994-03-02', NULL, NULL, NULL, NULL$v$)), 'pending', 'another field may be asked for meanwhile');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format(:ask, $v$'birth_date', 'Asha', NULL, NULL, '1994-03-02', NULL, NULL, NULL, NULL$v$)), 'error 23514', 'only the field''s own values');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format(:ask, $v$'permanent_address', NULL, NULL, NULL, NULL, NULL, '4 Lake Road', 'Madurai', NULL$v$)), 'error 23514', 'an address needs its PIN');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format(:ask, $v$'permanent_address', NULL, NULL, NULL, NULL, NULL, '4 Lake Road', 'Madurai', '025001'$v$)), 'error 23514', 'a PIN has six digits, not starting with 0');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format(:ask, $v$'gender', NULL, NULL, NULL, NULL, 'unknown', NULL, NULL, NULL$v$)), 'error 23514', 'a gender the record allows');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format(:ask, $v$'position', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL$v$)), 'error 23514', 'not a field the company decides');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$INSERT INTO employee_change_requests (tenant_id, employee_id, change_type, pan_ciphertext, pan_last5, detail_field)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'pan', '\x000102030405060708090a0b0c0d0e0f', '1234F', 'gender') RETURNING status$q$), 'error 23514', 'a PAN request carries no detail field');
-- A PAN request, for the visibility checks below.
SELECT pg_temp.do_as(repeat('a', 64), $q$INSERT INTO employee_change_requests (tenant_id, employee_id, change_type, pan_ciphertext, pan_last5)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'pan', '\x000102030405060708090a0b0c0d0e0f', '1234F') RETURNING status$q$);

-- 2. Who sees which.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$SELECT string_agg(change_type, ',' ORDER BY change_type) FROM employee_change_requests$q$), 'pan,personal_details', 'Asha sees both of hers');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), $q$SELECT string_agg(change_type, ',' ORDER BY change_type) FROM employee_change_requests WHERE employee_id = '00000000-0000-7000-8000-0000000000a5'$q$),
  'personal_details', 'a records manager sees the details request, not the PAN');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('8', 64), $q$SELECT string_agg(change_type, ',' ORDER BY change_type) FROM employee_change_requests WHERE employee_id = '00000000-0000-7000-8000-0000000000a5'$q$),
  'pan', 'a bank manager sees the PAN request, not the details');

-- 3. Who decides.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('8', 64), $q$UPDATE employee_change_requests SET status = 'approved' WHERE change_type = 'personal_details' RETURNING status$q$), NULL, 'the bank manager cannot reach it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$UPDATE employee_change_requests SET status = 'approved' WHERE change_type = 'personal_details' RETURNING status$q$), 'error 42501', 'nor does Asha decide her own');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), $q$UPDATE employee_change_requests SET new_last_name = 'X' WHERE change_type = 'personal_details' RETURNING status$q$), 'error 42501', 'the values never change');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), $q$UPDATE employee_change_requests SET status = 'approved' WHERE change_type = 'personal_details' RETURNING concat_ws(' ', status, (decided_by_user_id = app.current_user_id())::text)$q$),
  'approved true', 'the records manager approves');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('7', 64), $q$UPDATE employee_change_requests SET status = 'approved' WHERE change_type = 'pan' RETURNING status$q$), NULL, 'but cannot reach the PAN');

-- 4. Routing and audit names.
SELECT pg_temp.assert_eq((SELECT app.approval_hr_target(:A, 'employee.detail_change', gen_random_uuid(), :uBank)::text), :uRec, 'HR routing names a records manager');
SELECT pg_temp.assert_eq((SELECT app.approval_escalation_target(:A, 'employee.detail_change', gen_random_uuid(), :uBank)::text), :uRec, 'so does escalation');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action LIKE 'employee.detail_change_%'), 4::bigint, 'requested, approved, rejected and cancelled are audit actions');
