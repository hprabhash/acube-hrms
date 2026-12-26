-- S9 migration 00025 (IMP-067): attendance access. An employee punches only for themselves,
-- now, on the company's date, alternating in and out; punches are never changed or deleted.
-- Punches and corrections are seen by the employee, the reporting manager and
-- attendance.view or attendance.manage holders covering the employee; a correction also by
-- its approver, who alone decides it, never the employee. Red first: before 00025 none of
-- these tables or rules exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set dept '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ashaU '''00000000-0000-7000-8000-0000000000a1'''
\set uMgr '''00000000-0000-7000-8000-000000000e01'''
\set uHr '''00000000-0000-7000-8000-000000000e02'''
\set uOther '''00000000-0000-7000-8000-000000000e03'''
\set eMgr '''00000000-0000-7000-8000-000000000e04'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'att-manager@tenant-a.example', 'Manager', 'active'),
  (:uHr, :A, 'att-hr@tenant-a.example', 'HR', 'active'),
  (:uOther, :A, 'att-other@tenant-a.example', 'Other', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, user_id) VALUES
  (:eMgr, :A, 'ATS-000095', 'Attendance', 'Manager', '2026-01-01', :uMgr);
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
  VALUES (:A, :asha, '2026-01-01', :hq, :dept, :desig, :eMgr);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000e10', :A, 'attendance_test', 'Attendance test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000e10', 'attendance.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000e11', :A, :uHr, '00000000-0000-7000-8000-000000000e10', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uHr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOther, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE || ' ' || SQLERRM;
END
$$;

-- Punches: own only, now, alternating.
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO attendance_punches (tenant_id, employee_id, direction) VALUES (%L, %L, 'in') RETURNING work_date::text || ' ' || (punched_at = now())::text || ' ' || source$q$, :A, :asha)), app.company_today(:A)::text || ' true web', 'Asha checks in, now, on the company''s date');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO attendance_punches (tenant_id, employee_id, direction) VALUES (%L, %L, 'in') RETURNING 'ok'$q$, :A, :asha)), 'error 23514', 'not twice in a row');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES (%L, %L, 'out', now() - interval '1 day') RETURNING 'ok'$q$, :A, :asha)), 'error 42501', 'never at another time');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO attendance_punches (tenant_id, employee_id, direction, work_date) VALUES (%L, %L, 'out', '2026-01-01') RETURNING 'ok'$q$, :A, :asha)), 'error 42501', 'nor on another date');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$INSERT INTO attendance_punches (tenant_id, employee_id, direction) VALUES (%L, %L, 'out') RETURNING 'ok'$q$, :A, :asha)), 'error 42501', 'nobody punches for someone else, not even the manager');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$INSERT INTO attendance_punches (tenant_id, employee_id, direction) VALUES (%L, %L, 'out') RETURNING 'ok'$q$, :A, :eMgr)), 'error 23514', 'a day starts with a check-in');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (UPDATE attendance_punches SET direction = ''out'' RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'punches never change');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (DELETE FROM attendance_punches RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'and are never deleted');

-- Earlier punches (demo data, by the owner) fall on the company's date of their time: 20:00 UTC on
-- 9 December is 01:30 on 10 December in Chennai.
INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES (:A, :eMgr, 'in', '2026-12-09 20:00Z');
SELECT pg_temp.assert_eq((SELECT work_date::text FROM attendance_punches WHERE employee_id = :eMgr), '2026-12-10', 'a punch falls on the company''s date');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM attendance_punches'), '1', 'the employee sees only her punch');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), 'SELECT count(*)::text FROM attendance_punches'), '2', 'the reporting manager sees it, and his own');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), 'SELECT count(*)::text FROM attendance_punches WHERE employee_id = ''00000000-0000-7000-8000-0000000000a5'''), '1', 'an attendance.view holder covering her sees it');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'SELECT count(*)::text FROM attendance_punches'), '0', 'anyone else does not');

-- Corrections.
SELECT pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason) VALUES (%L, %L, '2026-12-10', '09:00', '18:00', 'Forgot') RETURNING id::text$q$, :A, :asha)) AS cor \gset
\set cor '''':cor''''
SELECT pg_temp.assert_true(:cor ~ '^[0-9a-f-]{36}$', 'Asha asks for a correction');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason) VALUES (%L, %L, '2026-12-10', '09:00', '17:00', 'Again') RETURNING 'ok'$q$, :A, :asha)), 'error 23505', 'one pending correction a day');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason) VALUES (%L, %L, '2026-12-09', '18:00', '09:00', 'Backwards') RETURNING 'ok'$q$, :A, :asha)), 'error 23514', 'check-out comes after check-in');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason) VALUES (%L, %L, '2026-12-09', '09:07', '18:00', 'Odd') RETURNING 'ok'$q$, :A, :asha)), 'error 23514', 'times are in 15-minute steps');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), format($q$INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason) VALUES (%L, %L, '2026-12-09', '09:00', '18:00', 'Not mine') RETURNING 'ok'$q$, :A, :asha)), 'error 42501', 'nobody asks for someone else');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), 'SELECT count(*)::text FROM attendance_corrections'), '1', 'the manager sees the correction');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'SELECT count(*)::text FROM attendance_corrections'), '0', 'others do not');

-- Routed to the manager, who alone decides it; Asha never approves her own.
SELECT pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id) VALUES (%L, 'attendance.correction', %L, %L) RETURNING id::text$q$, :A, :cor, :ashaU)) AS apr \gset
\set apr '''':apr''''
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('a', 64), format($q$INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES (%L, %L, 1, %L) RETURNING 'ok'$q$, :A, :apr, :uMgr)), 'ok', 'Asha routes it to her manager');
UPDATE attendance_corrections SET approval_request_id = :apr WHERE id = :cor;
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (UPDATE attendance_corrections SET status = ''approved'' RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'Asha never approves her own correction');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('3', 64), 'WITH u AS (UPDATE attendance_corrections SET status = ''approved'' RETURNING 1) SELECT count(*)::text FROM u'), '0', 'nor does anyone else');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (UPDATE attendance_corrections SET check_in = ''08:00'' RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'the times never change');
SELECT pg_temp.assert_eq(pg_temp.do_as(repeat('1', 64), 'WITH u AS (UPDATE attendance_corrections SET status = ''approved'' RETURNING 1) SELECT count(*)::text FROM u'), '1', 'the approver approves it');
SELECT pg_temp.assert_fails(format('UPDATE attendance_corrections SET status = ''cancelled'' WHERE id = %L', :cor), '23514', 'a decided correction stays decided');
SELECT pg_temp.assert_fails(format('UPDATE attendance_corrections SET decision_comment = ''changed'' WHERE id = %L', :cor), '23514', 'and so does its comment (review CL-S9-1 #4)');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (DELETE FROM attendance_corrections RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'corrections are never deleted');

-- Permissions.
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || permission_code || ':' || grant_kind, ',' ORDER BY role_key, permission_code, grant_kind) FROM app.default_role_permissions WHERE permission_code LIKE 'attendance.%'),
  -- 00176 (Z-32d, D-08): attendance.export, HR's by default (missed in Z-32d's checks, caught by checkpoint cp12).
  -- 00258 (D-75, D-08): the organisation administrator may assign the list export codes; no role uses them by default.
  'hr:attendance.export:use,hr:attendance.manage:use,hr:attendance.view:use,org_admin:attendance.export:may_assign,org_admin:attendance.manage:may_assign,org_admin:attendance.own_export:may_assign,org_admin:attendance.view:may_assign,payroll:attendance.view:use', 'the matrix''s attendance roles');

SELECT 'PASS 55_attendance' AS result;
