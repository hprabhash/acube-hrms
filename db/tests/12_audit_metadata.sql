-- Gate 1 correction G1-6 (owner decision, 2026-12-07): the audit-record metadata boundary.
-- The database sets the record ID and the creation time. For events written in a bound
-- transaction the database records the bound session's sign-in address as ip (sessions.ip
-- is written only by acube_auth at sign-in). The actor must be the bound user (11.6
-- policy). acube_app cannot update or delete audit records, and no runtime role holds a
-- generic audit-writing function. request_id remains an application correlation value.
-- Fixtures are committed by db/scripts/test.sh.

\set A '''00000000-0000-7000-8000-00000000000a'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''
UPDATE sessions SET ip = '198.51.100.10' WHERE id = '00000000-0000-7000-8000-0000000000a6';

-- Privileges: acube_app may supply only the event payload columns; since 00273 (D-80 (4)) also the
-- sensitive mark of a read and a settings change's values, never the address or the client.
SELECT pg_temp.assert_eq((SELECT string_agg(a.attname, ',' ORDER BY a.attname) FROM pg_attribute a
    WHERE a.attrelid = 'audit_events'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege('acube_app', 'audit_events', a.attname, 'INSERT')),
  'action,actor_type,actor_user_id,changes,details,entity_id,entity_type,request_id,sensitive,tenant_id', 'audit columns acube_app may insert');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'audit_events', 'INSERT')
  AND NOT has_any_column_privilege('acube_app', 'audit_events', 'UPDATE')
  AND NOT has_table_privilege('acube_app', 'audit_events', 'UPDATE, DELETE, TRUNCATE'), 'acube_app cannot update, delete or fully insert audit rows');
SELECT pg_temp.assert_eq((SELECT string_agg(r || ':' || p.proname, ',' ORDER BY r, p.proname)
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'app',
         unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform']) r
   WHERE p.proname LIKE '%audit%' AND has_function_privilege(r, p.oid, 'EXECUTE')),
  -- 00254: audit_summary_today reads two counts of the bound company's day for an all-branch audit.view
  -- holder (db test 265); it writes nothing.
  'acube_app:audit_result,acube_app:audit_summary_today,acube_platform:platform_list_audit_events', 'audit functions any runtime role can execute (00273: audit_result names an event''s result from its action, reading no table)');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
-- Database-controlled metadata cannot be supplied.
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (id, tenant_id, actor_type, actor_user_id, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000ad01', '00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'employee.bank_accounts_viewed', 'employee')$$,
  '42501', 'choose the audit record ID');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, occurred_at, actor_type, actor_user_id, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', '2020-01-01', 'user', '00000000-0000-7000-8000-0000000000a1', 'employee.bank_accounts_viewed', 'employee')$$,
  '42501', 'backdate an audit event');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, ip)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'employee.bank_accounts_viewed', 'employee', '203.0.113.99')$$,
  '42501', 'choose the audit IP address');
-- Attribution must be the bound user.
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000b1', 'employee.bank_accounts_viewed', 'employee')$$,
  '42501', 'audit as another user');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'system', 'employee.bank_accounts_viewed', 'employee')$$, '42501', 'audit as the system');
-- A legitimate event: the payload is the application's, the metadata the database's.
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, request_id, details)
  VALUES (:A, 'user', :a1, 'employee.bank_accounts_viewed', 'employee', '00000000-0000-7000-8000-0000000000a5', 'req-g16', '{"field": "phone"}');
-- 00023: the audit log is read only with an all-branch audit.view grant, so read back as the owner.
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE request_id = 'req-g16' AND id IS NOT NULL
    AND occurred_at = now() AND ip = '198.51.100.10' AND actor_user_id = :a1 AND details = '{"field": "phone"}'), 1::bigint,
  'legitimate event: database ID, transaction time, session address, bound actor, application payload');
SET LOCAL ROLE acube_app;
-- Audit rows cannot be changed or removed.
SELECT pg_temp.assert_fails($$UPDATE audit_events SET occurred_at = '2020-01-01' WHERE request_id = 'req-g16'$$, '42501', 'update an audit event');
SELECT pg_temp.assert_fails($$DELETE FROM audit_events WHERE request_id = 'req-g16'$$, '42501', 'delete an audit event');
COMMIT;

-- Events written by definer functions in a bound transaction carry the same metadata.
-- a1 gets users.manage and revokes another user's sessions (an audited admin function).
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-0000000000a8', :A, 'other@tenant-a.example', 'Other A', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES ('00000000-0000-7000-8000-0000000000a7', :A, 'users_admin', 'Users admin', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000000a7', 'users.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:A, :a1, '00000000-0000-7000-8000-0000000000a7', true, :a1);
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT app.admin_revoke_user_sessions('00000000-0000-7000-8000-0000000000a8') AS revoked \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT host(ip) || ' ' || (occurred_at > now() - interval '1 minute')::text FROM audit_events
    WHERE actor_user_id = :a1 AND action = 'user.sessions_revoked'), '198.51.100.10 true', 'function-written event carries the session address');

-- Even the superuser cannot change or delete audit rows (append-only trigger).
SELECT pg_temp.assert_fails($$UPDATE audit_events SET ip = NULL WHERE request_id = 'req-g16'$$, 'P0001', 'superuser updates an audit event');
SELECT pg_temp.assert_fails($$DELETE FROM audit_events WHERE request_id = 'req-g16'$$, 'P0001', 'superuser deletes an audit event');
