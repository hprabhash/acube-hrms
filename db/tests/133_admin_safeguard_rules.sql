-- Migration 00111 (Z-08; owner decision D-07; KL-9, 12, 13, 15, 16, 17): the administrator
-- safeguard edge rules not already built.
-- * (3) A role-change request lists the role's holders now; its approval audits the count then.
-- * (4) Company creation queues the first-admin notice (no token) with the invitation.
-- * (5) The sole admin cancels a fulfilled second-admin request while its invitation is not
--   accepted: the invitation is revoked and the seeded grant withdrawn.
-- * (7) Every second-admin step is in the platform log with the company and the request only.
-- * (8) A grant request whose target's account changed is invalidated at approval
--   (account_changed) and the requester is told.
-- * KL-16: the worker's purge closes expired second-admin requests durably.
-- Rules 9 and 10 are in tests 31 and 32.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
\set P1 '00000000-0000-7000-8000-000000000d01'
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES
  ('invitation_max_seconds', 604800, current_date, 'synthetic test value'),
  ('second_admin_invitation_seconds', 259200, current_date, 'synthetic test value'),
  ('second_admin_request_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES (:'P1', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'P1', sha256(convert_to(repeat('a1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('a1', 32), 'Sigma', NULL, 'sigma', 'SIG', 'Asia/Kolkata', 's1@sigma.example', 'S one') AS ts \gset
RESET ROLE;
SELECT first_admin_user_id AS s1 FROM tenants WHERE id = :'ts' \gset

-- ---------------------------------------------------------------------------
-- (4) The first-admin notice at company creation
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT string_agg(o.kind, ',' ORDER BY o.kind) FROM app.auth_email_outbox o WHERE o.user_id = :'s1'),
  'first_admin_invitation,first_admin_notice', 'the invitation and the notice are queued');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox o WHERE o.user_id = :'s1' AND o.kind = 'first_admin_notice'
                           AND ext.pgp_key_id(o.payload_ciphertext) = '791825CA6FE1AC75'), 1::bigint, 'the notice is encrypted to the mailer key');

UPDATE invitations SET token_hash = sha256(convert_to(repeat('c1', 32), 'UTF8')) WHERE user_id = :'s1';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c1', 32), :hash1, NULL, NULL) IS NOT NULL AS acc0 \gset
RESET ROLE;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'ts', :'s1', sha256(convert_to(repeat('f1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());

-- ---------------------------------------------------------------------------
-- (7) The platform log: requested, cancelled
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('f1', 32)) \gset
SELECT app.admin_request_second_admin('two@sigma.example', 'S two') AS rq1 \gset
SELECT app.admin_cancel_second_admin_request() IS NULL AS c1 \gset
SELECT app.admin_request_second_admin('two@sigma.example', 'S two') AS rq2 \gset
COMMIT;
CREATE FUNCTION pg_temp.plog(p_request uuid) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(replace(e.action, 'platform.second_admin_', '') || ':' || (e.platform_user_id IS NULL) || ':' || (e.target_tenant_id = r.tenant_id)
                    || ':' || (e.details = jsonb_build_object('request_id', r.id)), ',' ORDER BY e.occurred_at, e.id)
    FROM platform_audit_events e JOIN second_admin_requests r ON r.id = p_request
   WHERE e.action LIKE 'platform.second_admin_%' AND e.details ->> 'request_id' = p_request::text
$$;
SELECT pg_temp.assert_eq(pg_temp.plog(:'rq1'), 'requested:true:true:true,cancelled:true:true:true',
  'a request and its cancellation reach the platform log, with the company and the request only');

-- ---------------------------------------------------------------------------
-- (5) Cancelling a fulfilled request
-- ---------------------------------------------------------------------------
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('a1', 32), :'rq2') IS NULL AS f2 \gset
RESET ROLE;
SELECT id AS two FROM users WHERE tenant_id = :'ts' AND email = 'two@sigma.example' \gset
SELECT invitation_id AS inv2, user_role_id AS ur2 FROM second_admin_requests WHERE id = :'rq2' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('f1', 32)) \gset
SELECT app.admin_cancel_second_admin_request() IS NULL AS c2 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status || '|' || (closed_at IS NOT NULL) FROM second_admin_requests WHERE id = :'rq2'), 'void|true',
  'the fulfilled request is voided');
SELECT pg_temp.assert_eq((SELECT (revoked_at IS NOT NULL) || '|' || (accepted_at IS NULL) FROM invitations WHERE id = :'inv2'), 'true|true',
  'its invitation no longer works');
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_roles WHERE id = :'ur2'), 0::bigint, 'the seeded grant is withdrawn');
SELECT pg_temp.assert_eq((SELECT (voided_at IS NOT NULL) || '|' || (used_at IS NULL) FROM app.bootstrap_authorizations WHERE request_id = :'rq2'), 'true|true',
  'and its authorization voided');
SELECT pg_temp.assert_eq((SELECT string_agg(e.action || ':' || e.actor_type || ':' || coalesce(e.details ->> 'cause', e.details ->> 'reason', '-'), ',' ORDER BY e.occurred_at, e.id)
                            FROM audit_events e WHERE e.tenant_id = :'ts' AND e.occurred_at >= (SELECT fulfilled_at FROM second_admin_requests WHERE id = :'rq2')
                             AND e.action IN ('second_admin.cancelled', 'second_admin.voided', 'user.role_revoked')),
  'second_admin.cancelled:user:-,user.role_revoked:system:cancelled,second_admin.voided:system:cancelled', 'each step is audited');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'s1' AND notification_type = 'security.second_admin_update'
                           AND created_at >= (SELECT fulfilled_at FROM second_admin_requests WHERE id = :'rq2')), 2::bigint,
  'the requester is told of the fulfilment and the void');
SELECT pg_temp.assert_eq(pg_temp.plog(:'rq2'), 'requested:true:true:true,fulfilled:false:true:true,voided:true:true:true',
  'the void reaches the platform log (fulfilment keeps its own row, with the platform administrator)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM platform_audit_events WHERE action = 'platform.second_admin_fulfilled' AND platform_user_id = :'P1'
                           AND details ->> 'request_id' = :'rq2'), 1::bigint, 'the fulfilment row is unchanged');

-- A new request can follow at once; the pending account is reused.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('f1', 32)) \gset
SELECT app.admin_request_second_admin('two@sigma.example', 'S two') AS rq3 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status FROM second_admin_requests WHERE id = :'rq3'), 'open', 'a new request after the cancellation');

-- ---------------------------------------------------------------------------
-- KL-16: the worker closes an expired request durably; (7) expiry in the platform log
-- ---------------------------------------------------------------------------
SET session_replication_role = replica;
UPDATE second_admin_requests SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day' WHERE id = :'rq3';
SET session_replication_role = origin;
SELECT pg_temp.assert_true(NOT has_function_privilege('acube_app', 'app.second_admin_expiry_purge(integer)', 'EXECUTE'), 'the app cannot run the purge');
SET ROLE acube_worker;
SELECT pg_temp.assert_fails('SELECT app.second_admin_expiry_purge(0)', '22023', 'a limit of at least one');
SELECT app.second_admin_expiry_purge(100) AS n1 \gset
SELECT app.second_admin_expiry_purge(100) AS n2 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'n1'::text || ' ' || :'n2', '1 0', 'one company handled, then nothing left');
SELECT pg_temp.assert_eq((SELECT status FROM second_admin_requests WHERE id = :'rq3'), 'expired', 'the request is expired by the worker');
SELECT pg_temp.assert_eq((SELECT actor_type || '|' || details::text FROM audit_events WHERE action = 'second_admin.expired' AND entity_id = :'rq3'),
  'system|' || jsonb_build_object('request_id', :'rq3'::uuid)::text, 'and audited');
SELECT pg_temp.assert_eq(pg_temp.plog(:'rq3'), 'requested:true:true:true,expired:true:true:true', 'the expiry reaches the platform log');

-- ---------------------------------------------------------------------------
-- (7) Completion in the platform log
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('f1', 32)) \gset
SELECT app.admin_request_second_admin('two@sigma.example', 'S two') AS rq4 \gset
COMMIT;
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('a1', 32), :'rq4') IS NULL AS f4 \gset
RESET ROLE;
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c4', 32), 'UTF8')) WHERE id = (SELECT invitation_id FROM second_admin_requests WHERE id = :'rq4');
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c4', 32), :hash1, NULL, NULL) IS NOT NULL AS acc4 \gset
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT status FROM second_admin_requests WHERE id = :'rq4'), 'completed', 'the second admin accepted');
SELECT pg_temp.assert_eq(pg_temp.plog(:'rq4'), 'requested:true:true:true,fulfilled:false:true:true,completed:true:true:true', 'the completion reaches the platform log');
SELECT pg_temp.assert_eq((SELECT count(*) FROM platform_audit_events WHERE target_tenant_id = :'ts' AND action LIKE 'platform.second_admin_%'
                           AND (details - 'request_id') <> '{}'::jsonb), 0::bigint, 'no platform row names a tenant user');

-- ---------------------------------------------------------------------------
-- Fixtures for rules 3 and 8: a third admin, employees, a custom role
-- ---------------------------------------------------------------------------
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000d13', :'ts', 's3@sigma.example', 'S three', 'active'),
  ('00000000-0000-7000-8000-000000000d31', :'ts', 'e1@sigma.example', 'E one', 'active'),
  ('00000000-0000-7000-8000-000000000d32', :'ts', 'e2@sigma.example', 'E two', 'active'),
  ('00000000-0000-7000-8000-000000000d33', :'ts', 'e3@sigma.example', 'E three', 'active');
\set s3 '00000000-0000-7000-8000-000000000d13'
\set e1 '00000000-0000-7000-8000-000000000d31'
\set e2 '00000000-0000-7000-8000-000000000d32'
\set e3 '00000000-0000-7000-8000-000000000d33'
\set rclerk '00000000-0000-7000-8000-000000000d41'
INSERT INTO roles (id, tenant_id, key, name) VALUES (:'rclerk', :'ts', 'clerk', 'Clerk');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:'ts', :'rclerk', 'announcements.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'ts', v.u::uuid, r.id, true, :'s1' FROM (VALUES (:'s3', 'org_admin'), (:'e1', 'employee'), (:'e2', 'employee'), (:'e3', 'employee')) v (u, k)
  JOIN roles r ON r.tenant_id = :'ts' AND r.key = v.k;
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:'ts', :'e2', :'rclerk', true, :'s1');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'ts', :'s3', sha256(convert_to(repeat('f3', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-') || '/' || CASE WHEN o.result_id IS NULL THEN '-' ELSE 'id' END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;

-- ---------------------------------------------------------------------------
-- (8) A grant request whose target's account changed
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('f1', 32)) \gset
SELECT (app.admin_grant_user_role(:'e1', r.id, true, NULL)).result_id AS gq FROM roles r WHERE r.tenant_id = :'ts' AND r.key = 'org_admin' \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status FROM role_grant_requests WHERE id = :'gq'), 'pending', 'granting org_admin waits for a second admin');
UPDATE users SET email = 'e1.new@sigma.example' WHERE id = :'e1';
SELECT role_version AS gv FROM role_grant_requests WHERE id = :'gq' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('f3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'gq', :'gv')) AS ga \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ga'::text, 'invalidated/-/id', 'approval invalidates the request instead of refusing it');
SELECT pg_temp.assert_eq((SELECT status || '|' || invalidation_cause || '|' || (decided_by = :'s3') FROM role_grant_requests WHERE id = :'gq'),
  'invalidated|account_changed|true', 'the cause is account_changed');
SELECT pg_temp.assert_eq((SELECT details ->> 'cause' FROM audit_events WHERE action = 'role_grant.invalidated' AND details ->> 'request_id' = :'gq'),
  'account_changed', 'and audited');
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = :'e1' AND r.key = 'org_admin'), 0::bigint,
  'nothing is granted');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'s1' AND notification_type = 'security.approval_decided'), 1::bigint,
  'the requester is told');

-- ---------------------------------------------------------------------------
-- (3) The holders of a role, now and at approval
-- ---------------------------------------------------------------------------
SELECT permission_version AS cv FROM roles WHERE id = :'rclerk' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('f1', 32)) \gset
SELECT (app.admin_request_role_change(:'rclerk', :cv,
  '[{"code": "announcements.manage", "kind": "use"}, {"code": "users.recovery.manage", "kind": "use"}]')).result_id AS cq \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status || '|' || (details ->> 'affected_user_count') FROM role_change_requests q
                           JOIN audit_events e ON e.action = 'role_change.requested' AND e.details ->> 'request_id' = q.id::text WHERE q.id = :'cq'),
  'pending|1', 'filed with one holder');
-- A holder is added while the request waits.
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:'ts', :'e3', :'rclerk', true, :'s1');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('f3', 32)) \gset
SELECT holders_now AS hn FROM app.list_role_change_requests('pending') WHERE id = :'cq' \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'cq', :cv)) AS ca \gset
COMMIT;
SELECT pg_temp.assert_eq(:'hn'::text, '2', 'the approver sees the holders now');
SELECT pg_temp.assert_eq(:'ca'::text, 'done/-/id', 'approved');
SELECT pg_temp.assert_eq((SELECT details ->> 'affected_user_count' FROM audit_events WHERE action = 'role_change.applied' AND details ->> 'request_id' = :'cq'),
  '2', 'the approval audits the count at approval');
