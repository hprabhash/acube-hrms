-- S10 migration 00024 (IMP-066): leave and approval access. An employee files only their own
-- pending request; it is seen by the employee, the reporting manager, the approvers and
-- leave.view holders covering the employee; adjustments need leave.manage covering the
-- employee and never the holder's own record; leave types and settings need all-branch
-- leave.manage; an approval step's approver is never the requester, and only the approver
-- decides it. Red first: before 00024 none of these tables or rules exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set dept '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ashaU '''00000000-0000-7000-8000-0000000000a1'''
\set uMgr '''00000000-0000-7000-8000-000000000d01'''
\set uHr '''00000000-0000-7000-8000-000000000d02'''
\set uOther '''00000000-0000-7000-8000-000000000d03'''
\set eMgr '''00000000-0000-7000-8000-000000000d04'''
\set lt '''00000000-0000-7000-8000-000000000d05'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'leave-manager@tenant-a.example', 'Manager', 'active'),
  (:uHr, :A, 'leave-hr@tenant-a.example', 'HR', 'active'),
  (:uOther, :A, 'leave-other@tenant-a.example', 'Other', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, user_id) VALUES
  (:eMgr, :A, 'ATS-000096', 'Leave', 'Manager', '2026-01-01', :uMgr);
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
  VALUES (:A, :asha, '2026-01-01', :hq, :dept, :desig, :eMgr);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000d10', :A, 'leave_test', 'Leave test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000d10', 'leave.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000000d10', 'leave.manage', 'use');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000d12', :A, 'approver_test', 'Approver test', false, false);
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000d11', :A, :uHr, '00000000-0000-7000-8000-000000000d10', true, :uHr),
  ('00000000-0000-7000-8000-000000000d13', :A, :uMgr, '00000000-0000-7000-8000-000000000d12', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uHr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOther, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:lt, :A, 'CL', 'Casual leave', true, 12);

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
-- Like value_as, but keeps what the statement did.
CREATE FUNCTION pg_temp.do_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE || ' ' || SQLERRM;
END
$$;

SELECT pg_temp.assert_eq((SELECT count(*) FROM leave_settings), (SELECT count(*) FROM tenants), 'every company has leave settings');
SELECT pg_temp.assert_eq((SELECT weekly_off_days::text FROM leave_settings WHERE tenant_id = :A), '{6,7}', 'weekly offs default to Saturday and Sunday');

-- Leave types and settings: all-branch leave.manage only.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), $q$INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-00000000000a', 'SL', 'Sick', true, 6) RETURNING 'ok'$q$), 'ok', 'HR adds a leave type');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-00000000000a', 'SL', 'Sick', true, 6) RETURNING 'ok'$q$), 'error 42501', 'an employee does not');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$WITH u AS (UPDATE leave_settings SET weekly_off_days = '{7}' RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'nor changes the settings');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), $q$WITH u AS (UPDATE leave_types SET code = 'X' RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 42501', 'a code never changes');
SELECT pg_temp.assert_fails($$INSERT INTO leave_types (tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-00000000000a', 'PX', 'Paid unlimited', true, NULL)$$, '23514', 'a paid type is never unlimited');

-- Requests: own only, pending only.
SELECT pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days) VALUES (%L, %L, %L, '2026-12-21', '2026-12-22', 2) RETURNING id::text$q$, :A, :asha, :lt)) AS req \gset
\set req '''':req''''
SELECT pg_temp.assert_true(:req ~ '^[0-9a-f-]{36}$', 'Asha files her own request');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, days) VALUES (%L, %L, %L, '2026-12-23', '2026-12-23', 1) RETURNING 'ok'$q$, :A, :asha, :lt)), 'error 42501', 'nobody files for someone else');
SELECT pg_temp.assert_fails(format($q$INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days) VALUES (%L, %L, %L, '2026-12-23', '2026-12-23', 'second_half', 'first_half', 0.5)$q$, :A, :asha, :lt), '23514', 'a day cannot start in the afternoon and end at noon');

-- Who sees it.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM leave_requests'), '1', 'the employee sees it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), 'SELECT count(*)::text FROM leave_requests'), '1', 'the reporting manager sees it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), 'SELECT count(*)::text FROM leave_requests'), '1', 'a leave.view holder covering the employee sees it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'SELECT count(*)::text FROM leave_requests'), '0', 'anyone else does not');

-- Approval: Asha files a request with her manager as the approver, never herself.
SELECT pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id) VALUES (%L, 'leave.request', %L, %L) RETURNING id::text$q$, :A, :req, :ashaU)) AS apr \gset
\set apr '''':apr''''
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES (%L, %L, 1, %L) RETURNING 'ok'$q$, :A, :apr, :uMgr)), 'ok', 'Asha routes her request to her manager');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES (%L, %L, 2, %L) RETURNING 'ok'$q$, :A, :apr, :ashaU)), 'error 42501', 'never to herself');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES (%L, %L, 2, %L) RETURNING 'ok'$q$, :A, :apr, :uOther)), 'error 42501', 'nobody adds steps to another person''s request');
UPDATE leave_requests SET approval_request_id = :apr WHERE id = :req;
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT app.leave_approver(''00000000-0000-7000-8000-0000000000a5'')::text'), '00000000-0000-7000-8000-000000000d02', 'without approvals.decide, the manager is passed over for an all-branch leave.manage holder');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (UPDATE leave_requests SET status = ''approved'' RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'Asha never approves her own leave');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (UPDATE approval_requests SET status = ''approved'', decided_at = now() RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'nor her own approval request');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'WITH u AS (UPDATE approval_steps SET status = ''approved'', decided_by_user_id = app.current_user_id(), decided_at = now() RETURNING 1) SELECT count(*)::text FROM u'), '0', 'only the approver decides');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (UPDATE approval_steps SET status = ''approved'', decided_by_user_id = app.current_user_id(), decided_at = now() RETURNING 1) SELECT count(*)::text FROM u'), '0', 'the requester cannot approve');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), 'WITH u AS (UPDATE approval_steps SET status = ''approved'', decided_by_user_id = app.current_user_id(), decided_at = now() RETURNING 1) SELECT count(*)::text FROM u'), '1', 'the approver decides');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), 'WITH u AS (UPDATE leave_requests SET status = ''approved'' RETURNING 1) SELECT count(*)::text FROM u'), '1', 'and settles the leave request');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'SELECT count(*)::text FROM approval_requests'), '0', 'others never read approval requests');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), 'SELECT count(*)::text FROM approval_steps'), '1', 'the approver reads the step');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM approval_steps'), '1', 'and so does the requester');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (UPDATE leave_requests SET days = 1 RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'the day count never changes');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (DELETE FROM leave_requests RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'requests are never deleted');
-- Manager gains approvals.decide: now they are the approver.
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-000000000d12', 'approvals.decide', 'use');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT app.leave_approver(''00000000-0000-7000-8000-0000000000a5'')::text'), '00000000-0000-7000-8000-000000000d01', 'her reporting manager approves when they hold approvals.decide');
UPDATE leave_requests SET status = 'approved';
SELECT pg_temp.assert_fails('UPDATE leave_requests SET status = ''pending''', '23514', 'a decided request never returns to pending');
SELECT pg_temp.assert_fails('UPDATE leave_requests SET status = ''rejected''', '23514', 'nor changes to another decision');
UPDATE leave_requests SET status = 'cancelled'; -- an approved request may still be cancelled

-- Adjustments: leave.manage covering the employee, never one's own.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), format($q$INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id) VALUES (%L, %L, %L, 2026, 1, 'Worked on a holiday', %L) RETURNING 'ok'$q$, :A, :asha, :lt, :uHr)), 'ok', 'HR adjusts a balance');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), format($q$INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id) VALUES (%L, %L, %L, 2026, 1, 'For Asha, by someone else', %L) RETURNING 'ok'$q$, :A, :asha, :lt, :uMgr)), 'error 42501', 'in their own name only');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id) VALUES (%L, %L, %L, 2026, 1, 'Manager', %L) RETURNING 'ok'$q$, :A, :asha, :lt, :uMgr)), 'error 42501', 'a manager without leave.manage does not');
