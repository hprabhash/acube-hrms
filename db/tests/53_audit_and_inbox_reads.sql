-- S4 migration 00023 (IMP-065): audit reads need an all-branch audit.view grant; a person
-- reads and marks only their own notifications. Red first: before 00023 every user of the
-- company reads the whole audit log and everyone's notifications. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set asha '''00000000-0000-7000-8000-0000000000a1'''
\set aud '''00000000-0000-7000-8000-000000000f01'''
\set audBr '''00000000-0000-7000-8000-000000000f02'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:aud, :A, 'auditor@tenant-a.example', 'Auditor', 'active'),
  (:audBr, :A, 'auditor-branch@tenant-a.example', 'Branch auditor', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000f10', :A, 'audit_test', 'Audit test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000f10', 'audit.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000f11', :A, :aud, '00000000-0000-7000-8000-000000000f10', true, :aud),
  ('00000000-0000-7000-8000-000000000f12', :A, :audBr, '00000000-0000-7000-8000-000000000f10', false, :aud);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000f12', :hq);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :aud, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :audBr, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id) VALUES
  (:A, 'user', :asha, 'employee.updated', 'employee', '00000000-0000-7000-8000-0000000000a5');
INSERT INTO notifications (id, tenant_id, recipient_user_id, notification_type, title) VALUES
  ('00000000-0000-7000-8000-000000000f20', :A, :asha, 'holiday_calendar.published', 'For Asha'),
  ('00000000-0000-7000-8000-000000000f21', :A, :aud, 'holiday_calendar.published', 'For the auditor');
INSERT INTO notification_deliveries (tenant_id, notification_id, channel) VALUES
  (:A, '00000000-0000-7000-8000-000000000f20', 'email'), (:A, '00000000-0000-7000-8000-000000000f21', 'email');

CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    IF tok <> 'unbound' THEN
      PERFORM app.bind_session(tok);
    END IF;
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;

SELECT pg_temp.assert_true(pg_temp.value_as(repeat('4', 64), 'SELECT count(*)::text FROM audit_events')::int > 0, 'an all-branch auditor reads the audit log');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('5', 64), 'SELECT count(*)::text FROM audit_events'), '0', 'a branch-limited one does not');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM audit_events'), '0', 'nor a user without audit.view');
SELECT pg_temp.assert_eq(pg_temp.value_as('unbound', 'SELECT count(*)::text FROM audit_events'), '0', 'nor an unbound caller');

SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT string_agg(title, '','') FROM notifications'), 'For Asha', 'a person reads only their own notifications');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'SELECT count(*)::text FROM notification_deliveries'), '1', 'and only their deliveries');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (UPDATE notifications SET read_at = now() RETURNING 1) SELECT count(*)::text FROM u'), '1', 'and marks only their own read');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (UPDATE notifications SET title = ''x'' RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'nothing but read_at changes');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), 'WITH u AS (DELETE FROM notifications RETURNING 1) SELECT count(*)::text FROM u'), 'error 42501', 'notifications are never deleted by the application');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), format($q$INSERT INTO notifications (tenant_id, recipient_user_id, notification_type, title) VALUES (%L, %L, 'x.y', 'Forged') RETURNING 'ok'$q$, :A, :aud)), 'error 42501', 'nor written by it');
SELECT pg_temp.assert_eq(pg_temp.value_as('unbound', 'SELECT count(*)::text FROM notifications'), '0', 'an unbound caller sees none');
