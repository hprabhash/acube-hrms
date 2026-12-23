-- Migration 00236 (Z-92c; owner decision D-43; KL-122; IMP-378): leave encashment on request. The
-- employee asks and may cancel, never decides; HR covering them decides once; an approved request
-- names its leave adjustment and is due to payroll from December of its year. The limits and the
-- pay run in TestLeaveEncashmentRequests; this checks the database's own rules. Red first: before
-- 00236 none of this exists. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000250c1'''
\set lt '''00000000-0000-7000-8000-0000000250a1'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:uHr, :A, 'enc-hr@tenant-a.example', 'Hema HR', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000250d1', :A, 'enc_hr', 'Leave HR', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000250d1', 'leave.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000250d1', 'payroll.runs.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000250e1', :A, :uHr, '00000000-0000-7000-8000-0000000250d1', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set balaT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES (:lt, :A, 'E250', 'Earned leave 250', true, 24);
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
END $$;

-- The policy limit: null by default (the days above the cap), whole or half days from 0 to 365.
SELECT pg_temp.assert_eq((SELECT count(*) FROM leave_policy_settings WHERE encash_request_limit IS NOT NULL), 0::bigint, 'the default is the days above the cap');
SELECT pg_temp.assert_fails($q$UPDATE leave_policy_settings SET encash_request_limit = 2.3$q$, '23514', 'half days at most');

\set ask 'INSERT INTO leave_encashment_requests (tenant_id, employee_id, leave_type_id, year, days, reason) VALUES (app.current_tenant_id(), %s, %s, 2026, %s, NULL) RETURNING status'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:'ask', quote_literal(:asha), quote_literal(:lt), '3')), 'pending', 'the employee asks');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:'ask', quote_literal(:asha), quote_literal(:lt), '1')), 'error 23505', 'one pending request a leave type and year');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:'ask', quote_literal(:asha), quote_literal(:lt), '1')), 'error 42501', 'HR does not ask for the employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:balaT, $q$SELECT count(*)::text FROM leave_encashment_requests$q$), '0', 'another company sees none');

-- The employee cannot decide their own; HR decides, naming itself, and an approval needs its adjustment.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE leave_encashment_requests SET status = 'rejected', decided_by_user_id = app.current_user_id(), decided_at = now() RETURNING status$q$),
  'error 42501', 'the employee does not decide');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE leave_encashment_requests SET status = 'approved', decided_by_user_id = app.current_user_id(), decided_at = now() RETURNING status$q$),
  'error 23514', 'an approval names its leave adjustment');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE leave_encashment_requests SET status = 'cancelled' RETURNING status$q$), 'error 42501', 'only the employee cancels');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH a AS (INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id)
    VALUES (app.current_tenant_id(), %s, %s, 2026, -3, 'Encashed on request', app.current_user_id()) RETURNING id)
  UPDATE leave_encashment_requests SET status = 'approved', decided_by_user_id = app.current_user_id(), decided_at = now(), adjustment_id = (SELECT id FROM a) RETURNING status$q$,
  quote_literal(:asha), quote_literal(:lt))), 'approved', 'HR approves');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE leave_encashment_requests SET decision_comment = 'Later' RETURNING status$q$), 'error 23514', 'a decision is final');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE leave_encashment_requests SET status = 'cancelled' RETURNING status$q$), 'error 23514', 'nor cancelled after it');

-- Due to payroll from December of its year, to all-branch payroll run managers.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT count(*)::text FROM app.leave_encashments_due('2026-11-01') WHERE request$q$), '0', 'not before December');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT string_agg(concat_ws(' ', leave_type, year, days), ',') FROM app.leave_encashments_due('2026-12-01') WHERE request$q$),
  'Earned leave 250 2026 3.0', 'due in December');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM app.leave_encashments_due('2026-12-01')$q$), '0', 'not to the employee');

-- The catalogue.
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type || ':' || email, ',' ORDER BY position) FROM app.notification_types WHERE notification_type LIKE 'leave.encashment_%'),
  'leave.encashment_requested:true,leave.encashment_approved:true,leave.encashment_rejected:true', 'the notices');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action LIKE 'leave.encashment_%'), 4::bigint, 'the audit actions');
