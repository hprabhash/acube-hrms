-- Migration 00066 (IMP-142, HR-008): self-service contact edits and change requests.
-- The employee edits their own contact fields through app.app_update_own_contact (the self-edit
-- list only, versioned, audited with field names, never values); HR edits every contact field
-- through app.app_set_employee_contact (employees.records.manage covering the branch). Change
-- requests: the employee inserts their own, pending, sealed values only; one pending per type;
-- the employee cancels; a covering employees.bank.manage holder who is not the requester
-- decides, a rejection with a reason; nothing else changes, nothing is deleted; another company
-- sees nothing. Red first: before 00066 none of this exists. Synthetic data; no real bank or
-- identity data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-000000009001'''
\set uHr2 '''00000000-0000-7000-8000-000000009002'''
\set eHr '''00000000-0000-7000-8000-000000009003'''
\set eMeena '''00000000-0000-7000-8000-000000009004'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'pc-hr@tenant-a.example', 'Profile HR', 'active'),
  (:uHr2, :A, 'pc-hr2@tenant-a.example', 'Profile HR two', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, user_id, status) VALUES
  (:eHr, :A, 'ATS-000901', 'Hema', 'R', '2025-01-01', :uHr, 'active'),
  (:eMeena, :A, 'ATS-000902', 'Meena', 'K', '2025-01-01', NULL, 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000009010', :A, 'pc_bank', 'Bank details', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000009010', 'employees.bank.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000009010', 'employees.records.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000009011', :A, :uHr, '00000000-0000-7000-8000-000000009010', true, :uHr),
  ('00000000-0000-7000-8000-000000009012', :A, :uHr2, '00000000-0000-7000-8000-000000009010', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uHr2, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- Runs a statement as a bound user and keeps its effect (value_as rolls back; do_as commits).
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

-- Contact: the employee's own self-edit list, versioned and audited by field name only.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$SELECT (app.app_update_own_contact(%L, '{"personal_email": "asha.home@example.org", "current_city": "Chennai", "current_pin": "600042"}') > %L)::text$q$,
  (SELECT updated_at FROM employees WHERE id = :asha), (SELECT updated_at FROM employees WHERE id = :asha))), 'true', 'the employee edits their own contact fields; a new version');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$SELECT app.app_update_own_contact(%L, '{"first_name": "X"}')::text$q$, (SELECT updated_at FROM employees WHERE id = :asha))),
  'error 22023', 'the legal name is HR-owned');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$SELECT app.app_update_own_contact(%L, '{"permanent_city": "Madurai"}')::text$q$, (SELECT updated_at FROM employees WHERE id = :asha))),
  'error 22023', 'the permanent address is HR-owned');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$SELECT app.app_update_own_contact(%L, '{"aadhaar": "0000"}')::text$q$, (SELECT updated_at FROM employees WHERE id = :asha))),
  'error 22023', 'no Aadhaar field');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$SELECT app.app_update_own_contact('2000-01-01', '{"current_city": "Chennai"}')::text$q$),
  'error ACB06', 'a stale version is refused');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$SELECT app.app_update_own_contact(%L, '{"current_pin": "12345"}')::text$q$, (SELECT updated_at FROM employees WHERE id = :asha))),
  'error 23514', 'a PIN has six digits');
SELECT pg_temp.do_as(repeat('a', 64), format($q$SELECT app.app_update_own_contact(%L, '{"personal_email": "asha.home@example.org", "emergency_contact_name": "Ravi A", "emergency_contact_phone": "+91 90000 00001"}')::text$q$,
  (SELECT updated_at FROM employees WHERE id = :asha)));
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', personal_email, emergency_contact_name) FROM employees WHERE id = :asha), 'asha.home@example.org Ravi A', 'saved');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'employee.contact_updated' ORDER BY occurred_at DESC LIMIT 1),
  '{"fields": ["emergency_contact_name", "emergency_contact_phone", "personal_email"]}', 'audited with the field names, never the values');
-- HR: every contact field, records.manage covering; the employee cannot use it.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$SELECT (app.app_set_employee_contact(%L, %L, '{"permanent_city": "Madurai", "permanent_pin": "625001"}') IS NOT NULL)::text$q$,
  '00000000-0000-7000-8000-0000000000a5', (SELECT updated_at FROM employees WHERE id = :asha))), 'true', 'HR edits the permanent address');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$SELECT app.app_set_employee_contact(%L, %L, '{"permanent_city": "Madurai"}')::text$q$,
  '00000000-0000-7000-8000-0000000000a5', (SELECT updated_at FROM employees WHERE id = :asha))), 'error ACB04', 'an employee is not HR');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$SELECT app.app_set_employee_contact(%L, %L, '{"first_name": "X"}')::text$q$,
  '00000000-0000-7000-8000-0000000000a5', (SELECT updated_at FROM employees WHERE id = :asha))), 'error 22023', 'names go through the employee update');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), format($q$SELECT app.app_set_employee_contact(%L, %L, '{"current_city": "X"}')::text$q$,
  '00000000-0000-7000-8000-0000000000a5', (SELECT updated_at FROM employees WHERE id = :asha))), 'error ACB04', 'another company cannot');

-- Bank accounts gain their bank, branch and type.
SELECT pg_temp.assert_fails($$INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, account_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'Asha A', '\x00112233445566778899aabbccddeeff', '1234', 'TEST0000001', 'cheque')$$,
  '23514', 'savings, current or salary');

-- Change requests.
\set req '''00000000-0000-7000-8000-000000009020'''
\set acct '''00000000-0000-7000-8000-000000009021'''
\set bankins 'INSERT INTO employee_change_requests (id, tenant_id, employee_id, change_type, account_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, bank_name, account_type, make_primary)'
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$INSERT INTO employee_change_requests (tenant_id, employee_id, change_type, account_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, bank_name, account_type, make_primary)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000009004', 'bank_account', uuidv7(), 'Meena K', '\x00112233445566778899aabbccddeeff', '1234', 'TEST0000001', 'Test Bank', 'savings', true) RETURNING 'ok'$q$),
  'error 42501', 'nobody asks for a change to someone else''s details');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$INSERT INTO employee_change_requests (tenant_id, employee_id, change_type, status, account_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, bank_name, account_type, make_primary)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'bank_account', 'approved', uuidv7(), 'Asha A', '\x00112233445566778899aabbccddeeff', '1234', 'TEST0000001', 'Test Bank', 'savings', true) RETURNING 'ok'$q$),
  'error 42501', 'a request starts pending');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$INSERT INTO employee_change_requests (tenant_id, employee_id, change_type, account_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, bank_name, account_type, make_primary, pan_last5, pan_ciphertext)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'bank_account', uuidv7(), 'Asha A', '\x00112233445566778899aabbccddeeff', '1234', 'TEST0000001', 'Test Bank', 'savings', true, '1234Z', '\x00112233445566778899aabbccddeeff') RETURNING 'ok'$q$),
  'error 23514', 'a bank request carries no PAN');
SELECT pg_temp.do_as(repeat('a', 64), $q$INSERT INTO employee_change_requests (id, tenant_id, employee_id, change_type, account_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, bank_name, account_type, make_primary)
  VALUES ('00000000-0000-7000-8000-000000009020', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'bank_account', '00000000-0000-7000-8000-000000009021', 'Asha A', '\x00112233445566778899aabbccddeeff', '4321', 'TEST0000001', 'Test Bank', 'salary', true) RETURNING 'ok'$q$);
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', status, requested_by_user_id = '00000000-0000-7000-8000-0000000000a1', pg_typeof(account_number_ciphertext)) FROM employee_change_requests WHERE id = :req),
  'pending t bytea', 'pending, stamped with the requester; the number is stored as ciphertext only');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM information_schema.columns WHERE table_name = 'employee_change_requests' AND column_name ~ '(account_number|pan)$'), '0',
  'no clear-text account number or PAN column');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$INSERT INTO employee_change_requests (tenant_id, employee_id, change_type, account_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, bank_name, account_type, make_primary)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'bank_account', uuidv7(), 'Asha A', '\x00112233445566778899aabbccddeeff', '1234', 'TEST0000001', 'Test Bank', 'savings', false) RETURNING 'ok'$q$),
  'error 23505', 'one pending request per type');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$UPDATE employee_change_requests SET status = 'approved' WHERE id = '00000000-0000-7000-8000-000000009020' RETURNING 'ok'$q$),
  'error 42501', 'nobody approves their own request');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$UPDATE employee_change_requests SET status = 'rejected' WHERE id = '00000000-0000-7000-8000-000000009020' RETURNING 'ok'$q$),
  'error 23514', 'a rejection needs a reason');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$UPDATE employee_change_requests SET status = 'cancelled' WHERE id = '00000000-0000-7000-8000-000000009020' RETURNING 'ok'$q$),
  'error 42501', 'only the employee cancels');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$UPDATE employee_change_requests SET status = 'approved' WHERE id = '00000000-0000-7000-8000-000000009020' RETURNING decided_by_user_id::text$q$),
  '00000000-0000-7000-8000-000000009001', 'a bank details manager approves; stamped');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$UPDATE employee_change_requests SET status = 'cancelled' WHERE id = '00000000-0000-7000-8000-000000009020' RETURNING status$q$),
  'cancelled', 'the employee cancels their pending request');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$UPDATE employee_change_requests SET status = 'cancelled' WHERE id = '00000000-0000-7000-8000-000000009020' RETURNING (SELECT count(*) FROM employee_change_requests WHERE ifsc = 'TEST0000001')::text$q$),
  '1', 'the employee reads their own');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT count(*)::text FROM employee_change_requests$q$), '0', 'another company sees nothing');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$WITH u AS (UPDATE employee_change_requests SET status = 'cancelled' RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'nor changes it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$UPDATE employee_change_requests SET ifsc = 'TEST0000002' WHERE id = '00000000-0000-7000-8000-000000009020' RETURNING 'ok'$q$),
  'error 42501', 'the values are not granted for update');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$DELETE FROM employee_change_requests RETURNING 'ok'$q$), 'error 42501', 'nothing is deleted');
-- An HR user's own request goes to another holder: the first cannot decide it.
SELECT pg_temp.do_as(repeat('1', 64), $q$INSERT INTO employee_change_requests (id, tenant_id, employee_id, change_type, pan_ciphertext, pan_last5)
  VALUES ('00000000-0000-7000-8000-000000009022', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000009003', 'pan', '\x00112233445566778899aabbccddeeff', '1234Z') RETURNING 'ok'$q$);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$UPDATE employee_change_requests SET status = 'approved' WHERE id = '00000000-0000-7000-8000-000000009022' RETURNING 'ok'$q$),
  'error 42501', 'an HR user does not approve their own PAN change');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), $q$UPDATE employee_change_requests SET status = 'rejected', decision_reason = 'The PAN card is unreadable.' WHERE id = '00000000-0000-7000-8000-000000009022' RETURNING status$q$),
  'rejected', 'another holder decides it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$SELECT count(*)::text FROM employee_change_requests WHERE change_type = 'pan'$q$), '0', 'an employee does not read another''s requests');

-- Catalogue: functions, audit actions, notification types.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(r || ':' || f, ', ' ORDER BY r, f) FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r,
     unnest(ARRAY['app.app_update_own_contact(timestamptz,jsonb)', 'app.app_set_employee_contact(uuid,timestamptz,jsonb)', 'app.write_employee_contact(uuid,uuid,jsonb,text[])']) f
    WHERE has_function_privilege(r, f, 'EXECUTE')),
  'acube_app:app.app_set_employee_contact(uuid,timestamptz,jsonb), acube_app:app.app_update_own_contact(timestamptz,jsonb)', 'only acube_app runs the two writers; the shared one nobody');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action IN ('employee.bank_change_requested',
  'employee.bank_change_approved', 'employee.bank_change_rejected', 'employee.bank_change_cancelled', 'employee.pan_change_requested', 'employee.pan_change_approved',
  'employee.pan_change_rejected', 'employee.pan_change_cancelled', 'employee.change_request_revealed'))
  || ' ' || (SELECT count(*) FROM app.database_audit_actions WHERE action = 'employee.contact_updated'), '9 1',
  'the audit actions: nine the API writes, and the contact edit''s, which the database writes, reserved');
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type, ',' ORDER BY position) FROM app.notification_types WHERE notification_type LIKE 'profile.%'),
  'profile.change_requested,profile.change_approved,profile.change_rejected', 'the notification types');
