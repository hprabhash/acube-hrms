-- Prompt 06 migration 00009, unit D6c: the second administrator for a single-admin company
-- (design v16 sections 11.11, 11.12 G; Stage D proposal r5 D.3 #24-#29, D.4 #2, D.5, D.8,
-- E.2 #6, E.3 #3; decision IMP-019).
-- * second_admin_requests (one open or fulfilled request per company; email and name
--   immutable) and the owner-only app.bootstrap_authorizations.
-- * admin_request_second_admin / admin_cancel_second_admin_request: the sole active
--   admin-equivalent user, with a two-step-verified session.
-- * platform_list_second_admin_requests: open requests without the recipient's email.
-- * platform_fulfil_second_admin_request: every 11.11 re-check under the company lock; the
--   seeded default org_admin with provenance bootstrap_second_admin; a new invitation whose
--   token goes only to the encrypted outbox.
-- * Acceptance checks 1-7; on failure the account activates without the grant, which is
--   replaced by a pending request, and the request is void.
-- * Lazy expiry; void on invitation expiry; reuse of an eligible pending account.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
\set P1 '00000000-0000-7000-8000-000000000801'
\set P2 '00000000-0000-7000-8000-000000000802'
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES
  ('invitation_max_seconds', 604800, current_date, 'synthetic test value'),
  ('second_admin_invitation_seconds', 259200, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES
  (:'P1', 'ops1@acube.example', 'Ops one', 'active'), (:'P2', 'ops2@acube.example', 'Ops two', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'P1', sha256(convert_to(repeat('9a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'P1', sha256(convert_to(repeat('9b', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL),
  (:'P2', sha256(convert_to(repeat('9c', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), 'Kappa', NULL, 'kappa', 'KAP', 'Asia/Kolkata', 'kim@kappa.example', 'Kim K') AS tk \gset
SELECT app.platform_create_tenant(repeat('9a', 32), 'Lambda', NULL, 'lambda', 'LAM', 'Asia/Kolkata', 'lee@lambda.example', 'Lee L') AS tl \gset
RESET ROLE;
SELECT first_admin_user_id AS kim FROM tenants WHERE id = :'tk' \gset
SELECT first_admin_user_id AS lee FROM tenants WHERE id = :'tl' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c1', 32), 'UTF8')) WHERE user_id = :'kim';
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c2', 32), 'UTF8')) WHERE user_id = :'lee';
SET ROLE acube_auth;
SELECT (app.auth_accept_invitation(repeat('c1', 32), :hash1, NULL, NULL) IS NOT NULL)
   AND (app.auth_accept_invitation(repeat('c2', 32), :hash1, NULL, NULL) IS NOT NULL) AS acc0 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'acc0'::text, 't', 'both first admins active');
-- An employee of Kappa without admin rights.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000811', :'tk', 'emp@kappa.example', 'Emp', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
  SELECT :'tk', '00000000-0000-7000-8000-000000000811', r.id, true, :'kim' FROM roles r WHERE r.tenant_id = :'tk' AND r.key = 'employee';
-- Sessions: d1 Kim (verified), d2 Lee (verified), d3 Kim (unverified), d4 the employee (verified).
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tk', :'kim', sha256(convert_to(repeat('d1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tl', :'lee', sha256(convert_to(repeat('d2', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tk', :'kim', sha256(convert_to(repeat('d3', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL),
  (:'tk', '00000000-0000-7000-8000-000000000811', sha256(convert_to(repeat('d4', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_true((SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'second_admin_requests_one_active_idx')
  LIKE 'CREATE UNIQUE INDEX second_admin_requests_one_active_idx ON public.second_admin_requests USING btree (tenant_id) WHERE (status = ANY (ARRAY[''open''::text, ''fulfilled''::text]))',
  'one open or fulfilled request per company');
SELECT pg_temp.assert_eq((SELECT string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name = 'second_admin_requests' AND grantee = 'acube_app'), 'SELECT', 'acube_app reads requests only');
SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'app' AND table_name = 'bootstrap_authorizations'
   AND grantee IN ('acube_app', 'acube_auth', 'acube_platform', 'PUBLIC')), 0::bigint, 'no runtime privilege on bootstrap authorizations');

-- ---------------------------------------------------------------------------
-- Request refusals
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('sam@kappa.example', 'Sam S')$$, 'ACB02', 'second_admin_request_seconds not configured');
COMMIT;
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('second_admin_request_seconds', 604800, current_date, 'synthetic test value');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('sam@kappa.example', 'Sam S')$$, 'ACB04', 'an unverified session');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d4', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('sam@kappa.example', 'Sam S')$$, 'ACB04', 'a caller who is not admin-equivalent');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('not-an-email', 'Sam S')$$, '22023', 'a bad email');
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('sam@kappa.example', '  ')$$, '22023', 'a blank name');
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('LEE@lambda.example', 'Sam S')$$, 'ACB04', 'an email taken in another company');
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('emp@kappa.example', 'Sam S')$$, 'ACB04', 'an email taken by an active user');
SELECT app.admin_request_second_admin(' Sam@Kappa.example ', ' Sam S ') AS rq1 \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('sue@kappa.example', 'Sue S')$$, 'ACB04', 'a second open request');
COMMIT;
SELECT pg_temp.assert_eq((SELECT email || '|' || display_name || '|' || status || '|' || (requested_by = :'kim') || '|' || (expires_at - created_at) || '|' || (recipient_user_id IS NULL)
   FROM second_admin_requests WHERE id = :'rq1'), 'Sam@Kappa.example|Sam S|open|true|7 days|true', 'the request');
SELECT pg_temp.assert_eq((SELECT actor_type || '|' || actor_user_id || '|' || details::text FROM audit_events WHERE action = 'second_admin.requested' AND entity_id = :'rq1'),
  'user|' || :'kim' || '|' || jsonb_build_object('request_id', :'rq1'::uuid)::text, 'second_admin.requested (r5 D.8)');
SELECT pg_temp.assert_fails(format('UPDATE second_admin_requests SET email = %L WHERE id = %L', 'x@kappa.example', :'rq1'), 'ACB05', 'the email is immutable');
SELECT pg_temp.assert_fails(format('UPDATE second_admin_requests SET status = %L WHERE id = %L', 'completed', :'rq1'), 'ACB05', 'open cannot become completed');
SELECT pg_temp.assert_fails(format('DELETE FROM second_admin_requests WHERE id = %L', :'rq1'), 'ACB05', 'a request is never deleted');

-- ---------------------------------------------------------------------------
-- Cancellation, then a new request
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT app.admin_cancel_second_admin_request() IS NULL AS c1 \gset
SELECT pg_temp.assert_fails('SELECT app.admin_cancel_second_admin_request()', 'ACB04', 'nothing open to cancel');
SELECT app.admin_request_second_admin('sam@kappa.example', 'Sam S') AS rq2 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status || '|' || (closed_at IS NOT NULL) FROM second_admin_requests WHERE id = :'rq1'), 'cancelled|true', 'cancelled');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'second_admin.cancelled'), jsonb_build_object('request_id', :'rq1'::uuid)::text, 'second_admin.cancelled');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'kim' AND notification_type = 'security.second_admin_update'), 1::bigint, 'the requester is notified (r5 E.2 #6)');

-- ---------------------------------------------------------------------------
-- Platform list
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq(pg_get_function_result('app.platform_list_second_admin_requests(text,uuid,integer)'::regprocedure),
  'TABLE(request_id uuid, tenant_id uuid, tenant_name text, created_at timestamp with time zone, expires_at timestamp with time zone)', 'no recipient email in the list');
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_second_admin_requests(repeat('9b', 32), NULL, 10)), 0::bigint, 'an unverified session lists nothing');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_second_admin_requests(repeat('9a', 32), NULL, 0)), 0::bigint, 'a bad page size');
SELECT pg_temp.assert_eq((SELECT string_agg(request_id || '|' || tenant_name, ',') FROM app.platform_list_second_admin_requests(repeat('9a', 32), NULL, 10)),
  :'rq2' || '|Kappa', 'open requests only');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Fulfilment refusals
-- ---------------------------------------------------------------------------
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_fulfil_second_admin_request(repeat(%L, 32), %L)', '9b', :'rq2'), 'ACB04', 'an unverified platform session');
SELECT pg_temp.assert_fails(format('SELECT app.platform_fulfil_second_admin_request(repeat(%L, 32), %L)', '9a', '00000000-0000-7000-8000-0000000008ff'), 'ACB04', 'an unknown request');
SELECT pg_temp.assert_fails(format('SELECT app.platform_fulfil_second_admin_request(repeat(%L, 32), %L)', '9a', :'rq1'), 'ACB04', 'a cancelled request');
RESET ROLE;
DELETE FROM app.security_parameters WHERE key = 'second_admin_invitation_seconds';
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_fulfil_second_admin_request(repeat(%L, 32), %L)', '9a', :'rq2'), 'ACB02', 'second_admin_invitation_seconds not configured');
RESET ROLE;
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('second_admin_invitation_seconds', 259200, current_date, 'synthetic test value');
UPDATE platform_users SET email = 'KIM@kappa.example' WHERE id = :'P2';
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_fulfil_second_admin_request(repeat(%L, 32), %L)', '9c', :'rq2'), 'ACB04', 'the platform admin has the requester''s email');
RESET ROLE;
UPDATE platform_users SET email = 'sam@KAPPA.example' WHERE id = :'P2';
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_fulfil_second_admin_request(repeat(%L, 32), %L)', '9c', :'rq2'), 'ACB04', 'the platform admin has the recipient''s email');
RESET ROLE;
UPDATE platform_users SET email = 'ops2@acube.example' WHERE id = :'P2';
-- A second active admin-equivalent user appears.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000812', :'tk', 'adm@kappa.example', 'Adm', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
  SELECT :'tk', '00000000-0000-7000-8000-000000000812', r.id, true, :'kim' FROM roles r WHERE r.tenant_id = :'tk' AND r.key = 'org_admin';
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_fulfil_second_admin_request(repeat(%L, 32), %L)', '9a', :'rq2'), 'ACB04', 'the requester is no longer the only admin');
RESET ROLE;
DELETE FROM user_roles WHERE user_id = '00000000-0000-7000-8000-000000000812';
SELECT pg_temp.assert_eq((SELECT status FROM second_admin_requests WHERE id = :'rq2'), 'open', 'refusals change nothing');

-- ---------------------------------------------------------------------------
-- Fulfilment
-- ---------------------------------------------------------------------------
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('9a', 32), :'rq2') IS NULL AS f1 \gset
RESET ROLE;
SELECT id AS sam FROM users WHERE tenant_id = :'tk' AND email = 'sam@kappa.example' \gset
SELECT pg_temp.assert_eq((SELECT display_name || '|' || status FROM users WHERE id = :'sam'), 'Sam S|invited', 'the recipient is invited');
SELECT pg_temp.assert_eq((SELECT r.key || '|' || ur.all_branches || '|' || (ur.granted_by = :'kim') || '|' || ur.provenance FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = :'sam'),
  'org_admin|true|true|bootstrap_second_admin', 'the seeded org_admin with bootstrap_second_admin provenance');
SELECT pg_temp.assert_eq((SELECT q.status || '|' || (q.fulfilled_by = :'P1') || '|' || (q.recipient_user_id = :'sam') || '|' || (q.invitation_id = i.id) || '|' || (q.user_role_id = ur.id)
   FROM second_admin_requests q, invitations i, user_roles ur WHERE q.id = :'rq2' AND i.user_id = :'sam' AND ur.user_id = :'sam'), 'fulfilled|true|true|true|true', 'the request is fulfilled');
SELECT pg_temp.assert_eq((SELECT (a.requester_user_id = :'kim') || '|' || (a.platform_admin_id = :'P1') || '|' || (a.role_id = r.id) || '|' || (a.role_version = r.permission_version) || '|' || (a.used_at IS NULL)
   FROM app.bootstrap_authorizations a JOIN roles r ON r.tenant_id = a.tenant_id AND r.key = 'org_admin' WHERE a.request_id = :'rq2'), 'true|true|true|true|true', 'the bootstrap authorization record');
SELECT pg_temp.assert_eq((SELECT extract(epoch FROM i.expires_at - q.fulfilled_at)::int FROM invitations i JOIN second_admin_requests q ON q.invitation_id = i.id WHERE q.id = :'rq2'),
  259200, 'the invitation expires second_admin_invitation_seconds after fulfilment');
SELECT pg_temp.assert_eq((SELECT string_agg(o.kind || ':' || ext.pgp_key_id(o.payload_ciphertext), ',') FROM app.auth_email_outbox o WHERE o.user_id = :'sam'),
  'second_admin_invitation:791825CA6FE1AC75', 'the token goes only to the encrypted outbox');
SELECT pg_temp.assert_eq((SELECT e.actor_type || '|' || (e.actor_user_id IS NULL) || '|' || e.details::text FROM audit_events e WHERE e.action = 'second_admin.fulfilled'),
  'platform|true|' || (SELECT jsonb_build_object('request_id', q.id, 'invitation_id', q.invitation_id, 'recipient_user_id', q.recipient_user_id, 'platform_admin_id', :'P1'::uuid)::text
                         FROM second_admin_requests q WHERE q.id = :'rq2'), 'second_admin.fulfilled (r5 D.8)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :'tk' AND action = 'user.role_granted' AND entity_id = :'sam' AND actor_type = 'platform'), 1::bigint, 'the grant is audited');
SELECT pg_temp.assert_eq((SELECT target_tenant_id || '|' || details::text FROM platform_audit_events WHERE action = 'platform.second_admin_fulfilled'),
  :'tk' || '|' || jsonb_build_object('request_id', :'rq2'::uuid)::text, 'platform log: no tenant user (r5 D.4, D.5; U-2 default)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'kim' AND notification_type = 'security.second_admin_update'), 2::bigint, 'the requester is notified');
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_second_admin_requests(repeat('9a', 32), NULL, 10)), 0::bigint, 'a fulfilled request is not listed');
SELECT pg_temp.assert_fails(format('SELECT app.platform_fulfil_second_admin_request(repeat(%L, 32), %L)', '9a', :'rq2'), 'ACB04', 'fulfilled twice');
RESET ROLE;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_fails('SELECT app.admin_cancel_second_admin_request()', 'ACB04', 'a fulfilled request is not cancelled (IMP-019)');
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('sue@kappa.example', 'Sue S')$$, 'ACB04', 'a new request while one is fulfilled');
SELECT pg_temp.assert_fails(format('SELECT app.admin_issue_invitation(%L, NULL, NULL, now() + interval %L)', :'sam', '1 day'), 'ACB04', 'no ordinary re-issue for the recipient');
COMMIT;

-- ---------------------------------------------------------------------------
-- Acceptance passes every check
-- ---------------------------------------------------------------------------
UPDATE invitations SET token_hash = sha256(convert_to(repeat('e1', 32), 'UTF8')) WHERE user_id = :'sam';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('e1', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$' AS acc1 \gset
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT u.status || '|' || r.key || '|' || ur.provenance FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE u.id = :'sam'),
  'active|org_admin|bootstrap_second_admin', 'the second admin is active with org_admin');
SELECT pg_temp.assert_eq((SELECT q.status || '|' || (a.used_at IS NOT NULL) || '|' || (a.voided_at IS NULL) FROM second_admin_requests q JOIN app.bootstrap_authorizations a ON a.request_id = q.id WHERE q.id = :'rq2'),
  'completed|true|true', 'request completed; authorization used');
SELECT pg_temp.assert_eq((SELECT e.actor_type || '|' || e.actor_user_id || '|' || e.details::text FROM audit_events e WHERE e.action = 'second_admin.completed'),
  'user|' || :'sam' || '|' || (SELECT jsonb_build_object('request_id', q.id, 'invitation_id', q.invitation_id, 'user_role_id', q.user_role_id)::text FROM second_admin_requests q WHERE q.id = :'rq2'),
  'second_admin.completed, actor the invitee (U-12)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'kim' AND notification_type = 'security.second_admin_update'), 3::bigint, 'the requester is notified');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('sue@kappa.example', 'Sue S')$$, 'ACB04', 'two admins: no further request');
COMMIT;

-- ---------------------------------------------------------------------------
-- Acceptance fails a check (Lambda): org_admin no longer equals the default
-- ---------------------------------------------------------------------------
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000821', :'tl', 'adm@lambda.example', 'Adm', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
  SELECT :'tl', '00000000-0000-7000-8000-000000000821', r.id, true, :'lee' FROM roles r WHERE r.tenant_id = :'tl' AND r.key = 'org_admin';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('ned@lambda.example', 'Ned N')$$, 'ACB04', 'not the only admin-equivalent user');
COMMIT;
DELETE FROM user_roles WHERE user_id = '00000000-0000-7000-8000-000000000821';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT app.admin_request_second_admin('ned@lambda.example', 'Ned N') AS rq3 \gset
COMMIT;
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('9a', 32), :'rq3') IS NULL AS f3 \gset
RESET ROLE;
SELECT id AS ned FROM users WHERE tenant_id = :'tl' AND email = 'ned@lambda.example' \gset
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :'tl', r.id, 'employees.records.view', 'use' FROM roles r WHERE r.tenant_id = :'tl' AND r.key = 'org_admin';
UPDATE invitations SET token_hash = sha256(convert_to(repeat('e2', 32), 'UTF8')) WHERE user_id = :'ned';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('e2', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$' AS acc3 \gset
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT status || '|' || (SELECT count(*) FROM user_roles WHERE user_id = :'ned') FROM users WHERE id = :'ned'), 'active|0', 'the account activates without the grant');
SELECT pg_temp.assert_eq((SELECT r.key || '|' || q.status || '|' || (q.requested_by = :'lee') || '|' || ('A' = ANY (q.triggers)) FROM role_grant_requests q JOIN roles r ON r.id = q.role_id WHERE q.target_user_id = :'ned'),
  'org_admin|pending|true|true', 'the grant is replaced by a pending request (11.7)');
SELECT pg_temp.assert_eq((SELECT q.status || '|' || (a.voided_at IS NOT NULL) || '|' || (a.used_at IS NULL) FROM second_admin_requests q JOIN app.bootstrap_authorizations a ON a.request_id = q.id WHERE q.id = :'rq3'),
  'void|true|true', 'request void; authorization void');
SELECT pg_temp.assert_eq((SELECT e.actor_type || '|' || (e.details->>'cause') || '|' || ((e.details->>'invitation_id')::uuid = q.invitation_id) FROM audit_events e, second_admin_requests q
   WHERE e.action = 'second_admin.voided' AND q.id = :'rq3' AND (e.details->>'request_id')::uuid = q.id), 'system|acceptance_check_failed|true', 'second_admin.voided');
SELECT pg_temp.assert_eq((SELECT details->>'reason' FROM audit_events WHERE action = 'user.role_revoked' AND entity_id = :'ned'), 'acceptance_check_failed', 'the removed grant is audited');
DELETE FROM role_permissions WHERE tenant_id = :'tl' AND permission_code = 'employees.records.view' AND grant_kind = 'use'
  AND role_id = (SELECT id FROM roles WHERE tenant_id = :'tl' AND key = 'org_admin');

-- ---------------------------------------------------------------------------
-- Lazy expiry of an open request
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT app.admin_request_second_admin('oli@lambda.example', 'Oli O') AS rq4 \gset
COMMIT;
-- The clock: move the request's window into the past (triggers bypassed for the test only).
SET session_replication_role = replica;
UPDATE second_admin_requests SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day' WHERE id = :'rq4';
SET session_replication_role = origin;
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_second_admin_requests(repeat('9a', 32), NULL, 10)), 0::bigint, 'an expired request is not listed');
SELECT pg_temp.assert_fails(format('SELECT app.platform_fulfil_second_admin_request(repeat(%L, 32), %L)', '9a', :'rq4'), 'ACB04', 'an expired request is not fulfilled');
RESET ROLE;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT app.admin_request_second_admin('oli@lambda.example', 'Oli O') AS rq5 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status FROM second_admin_requests WHERE id = :'rq4'), 'expired', 'expired lazily under the company lock');
SELECT pg_temp.assert_eq((SELECT actor_type || '|' || details::text FROM audit_events WHERE action = 'second_admin.expired'),
  'system|' || jsonb_build_object('request_id', :'rq4'::uuid)::text, 'second_admin.expired');

-- ---------------------------------------------------------------------------
-- Invitation expiry voids the request; the pending account is reused
-- ---------------------------------------------------------------------------
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('9a', 32), :'rq5') IS NULL AS f5 \gset
RESET ROLE;
SELECT id AS oli FROM users WHERE tenant_id = :'tl' AND email = 'oli@lambda.example' \gset
SELECT invitation_id AS oinv FROM second_admin_requests WHERE id = :'rq5' \gset
SET session_replication_role = replica;
UPDATE invitations SET created_at = now() - interval '4 days', expires_at = now() - interval '1 day' WHERE id = :'oinv';
SET session_replication_role = origin;
-- An invited account that was never a second-admin recipient is not eligible.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000822', :'tl', 'pat@lambda.example', 'Pat', 'invited');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('pat@lambda.example', 'Pat')$$, 'ACB04', 'an ineligible invited account');
SELECT app.admin_request_second_admin('OLI@lambda.example', 'Oli O') AS rq6 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status FROM second_admin_requests WHERE id = :'rq5'), 'void', 'the fulfilled request is void after its invitation expired');
SELECT pg_temp.assert_eq((SELECT status || '|' || (SELECT count(*) FROM user_roles WHERE user_id = :'oli') FROM users WHERE id = :'oli'), 'invited|0', 'the pending account keeps no right');
SELECT pg_temp.assert_eq((SELECT (accepted_at IS NULL) || '|' || (revoked_at IS NOT NULL) FROM invitations WHERE id = :'oinv'), 'true|true', 'the expired invitation is kept, closed (IMP-019)');
SELECT pg_temp.assert_eq((SELECT voided_at IS NOT NULL FROM app.bootstrap_authorizations WHERE request_id = :'rq5'), true, 'its authorization is void');
SELECT pg_temp.assert_eq((SELECT string_agg(e.action || ':' || coalesce(e.details->>'cause', e.details->>'reason'), ',' ORDER BY e.action) FROM audit_events e
   WHERE e.tenant_id = :'tl' AND ((e.action = 'second_admin.voided' AND (e.details->>'request_id')::uuid = :'rq5') OR (e.action = 'user.role_revoked' AND e.entity_id = :'oli'))),
  'second_admin.voided:invitation_expired,user.role_revoked:invitation_expired', 'void audited');
SELECT pg_temp.assert_eq((SELECT (recipient_user_id = :'oli') || '|' || email FROM second_admin_requests WHERE id = :'rq6'), 'true|oli@lambda.example', 'the new request names the pending account');
SELECT pg_temp.assert_eq(app.second_admin_pending_account_ok(:'tl', :'oli', 'OLI@lambda.example') || '|' || app.second_admin_pending_account_ok(:'tl', :'oli', 'other@lambda.example'),
  'true|false', 'the pending account must carry the request email (CX-D6c-2)');
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('9a', 32), :'rq6') IS NULL AS f6 \gset
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT recipient_user_id FROM second_admin_requests WHERE id = :'rq6'), :'oli'::uuid, 'the same account is used');
SELECT pg_temp.assert_eq((SELECT count(*) FROM invitations WHERE user_id = :'oli') || '/' || (SELECT count(*) FROM app.bootstrap_authorizations a JOIN second_admin_requests q ON q.id = a.request_id WHERE q.recipient_user_id = :'oli'),
  '2/2', 'a new invitation and a new authorization');
UPDATE invitations SET token_hash = sha256(convert_to(repeat('e3', 32), 'UTF8')) WHERE id = (SELECT invitation_id FROM second_admin_requests WHERE id = :'rq6');
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('e3', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$' AS acc6 \gset
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT q.status || '|' || u.status FROM second_admin_requests q JOIN users u ON u.id = q.recipient_user_id WHERE q.id = :'rq6'), 'completed|active', 'the new cycle completes');


-- ---------------------------------------------------------------------------
-- Check 5 on its own: the default set changes while the company's role does not (a partial
-- catalogue migration, 11.12 H). The role's version is unchanged, so only check 5 can fail.
-- ---------------------------------------------------------------------------
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), 'Mu', NULL, 'mu', 'MUU', 'Asia/Kolkata', 'max@mu.example', 'Max M') AS tm \gset
RESET ROLE;
SELECT first_admin_user_id AS max FROM tenants WHERE id = :'tm' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c3', 32), 'UTF8')) WHERE user_id = :'max';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c3', 32), :hash1, NULL, NULL) IS NOT NULL AS accm \gset
RESET ROLE;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tm', :'max', sha256(convert_to(repeat('d5', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d5', 32)) \gset
SELECT app.admin_request_second_admin('mia@mu.example', 'Mia M') AS rq7 \gset
COMMIT;
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('9a', 32), :'rq7') IS NULL AS f7 \gset
RESET ROLE;
SELECT recipient_user_id AS mia, invitation_id AS minv FROM second_admin_requests WHERE id = :'rq7' \gset
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES ('org_admin', 'employees.records.view', 'use');
UPDATE invitations SET token_hash = sha256(convert_to(repeat('e4', 32), 'UTF8')) WHERE id = :'minv';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('e4', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$' AS acc7 \gset
RESET ROLE;
DELETE FROM app.default_role_permissions WHERE role_key = 'org_admin' AND permission_code = 'employees.records.view' AND grant_kind = 'use';
SELECT pg_temp.assert_eq((SELECT q.status || '|' || u.status || '|' || (SELECT count(*) FROM user_roles WHERE user_id = :'mia') FROM second_admin_requests q
   JOIN users u ON u.id = q.recipient_user_id WHERE q.id = :'rq7'), 'void|active|0', 'org_admin no longer equal to the default: the grant is not activated');

-- Check 7 on its own (defence in depth): the authorization record is voided while its request
-- is still fulfilled, an inconsistent state no function produces. Acceptance must refuse it.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d5', 32)) \gset
SELECT app.admin_request_second_admin('mo@mu.example', 'Mo M') AS rq8 \gset
COMMIT;
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('9a', 32), :'rq8') IS NULL AS f8 \gset
RESET ROLE;
SELECT recipient_user_id AS mo, invitation_id AS moinv FROM second_admin_requests WHERE id = :'rq8' \gset
UPDATE app.bootstrap_authorizations SET voided_at = now() WHERE request_id = :'rq8';
UPDATE invitations SET token_hash = sha256(convert_to(repeat('e5', 32), 'UTF8')) WHERE id = :'moinv';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('e5', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$' AS acc8 \gset
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT q.status || '|' || u.status || '|' || (SELECT count(*) FROM user_roles WHERE user_id = :'mo') FROM second_admin_requests q
   JOIN users u ON u.id = q.recipient_user_id WHERE q.id = :'rq8'), 'void|active|0', 'a voided authorization is never used');

-- ---------------------------------------------------------------------------
-- During a company suspension (11.11, 11.17; ADR-008 Amendment 11; SC-DEL-24). Coverage added
-- in P06-E (IMP-029) for rules already in the code:
-- * a request filed before the suspension can still be fulfilled during it;
-- * a request filed after the suspension began cannot;
-- * the invitation can be accepted only after reactivation.
-- ---------------------------------------------------------------------------
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), 'Nu', NULL, 'nu', 'NUU', 'Asia/Kolkata', 'nia@nu.example', 'Nia N') AS tn \gset
RESET ROLE;
SELECT first_admin_user_id AS nia FROM tenants WHERE id = :'tn' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c4', 32), 'UTF8')) WHERE user_id = :'nia';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c4', 32), :hash1, NULL, NULL) IS NOT NULL AS accn \gset
RESET ROLE;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tn', :'nia', sha256(convert_to(repeat('d6', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d6', 32)) \gset
SELECT app.admin_request_second_admin('noa@nu.example', 'Noa N') AS rq9 \gset
COMMIT;
SET ROLE acube_platform;
SELECT (app.platform_suspend_tenant(repeat('9a', 32), :'tn', 'synthetic suspension')).outcome AS sus1 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'sus1' || '|' || (SELECT status FROM tenants WHERE id = :'tn'), 'done|suspended', 'the company is suspended');
-- An actual attempt to file a request during the suspension (CX-P06E-2): even a fresh verified
-- session of the sole admin cannot bind, so no request can be filed.
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tn', :'nia', sha256(convert_to(repeat('d7', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
BEGIN; SET LOCAL ROLE acube_app;
SELECT count(*) AS nb FROM app.bind_session(repeat('d7', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_request_second_admin('ned@nu.example', 'Ned N')$$, 'ACB04', 'no request can be filed during the suspension');
COMMIT;
SELECT pg_temp.assert_eq(:'nb'::text || '|' || (SELECT count(*) FROM second_admin_requests WHERE tenant_id = :'tn'), '0|1', 'a suspended company cannot be bound; only the earlier request exists');
-- A request filed after the suspension began (simulated by moving the suspension time back
-- before the request) is not fulfilled.
SELECT suspended_at AS sat FROM tenants WHERE id = :'tn' \gset
SET session_replication_role = replica;
UPDATE tenants SET suspended_at = (SELECT created_at - interval '1 second' FROM second_admin_requests WHERE id = :'rq9') WHERE id = :'tn';
SET session_replication_role = origin;
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_fulfil_second_admin_request(repeat(%L, 32), %L)', '9a', :'rq9'), 'ACB04',
  'a request filed after the suspension began is not fulfilled during it');
RESET ROLE;
SET session_replication_role = replica;
UPDATE tenants SET suspended_at = :'sat' WHERE id = :'tn';
SET session_replication_role = origin;
-- The request filed before the suspension is fulfilled during it.
SET ROLE acube_platform;
SELECT app.platform_fulfil_second_admin_request(repeat('9a', 32), :'rq9') IS NULL AS f9 \gset
RESET ROLE;
SELECT recipient_user_id AS noa, invitation_id AS ninv FROM second_admin_requests WHERE id = :'rq9' \gset
SELECT pg_temp.assert_eq((SELECT q.status || '|' || u.status FROM second_admin_requests q JOIN users u ON u.id = q.recipient_user_id WHERE q.id = :'rq9'),
  'fulfilled|invited', 'a request filed before the suspension is fulfilled during it');
UPDATE invitations SET token_hash = sha256(convert_to(repeat('e6', 32), 'UTF8')) WHERE id = :'ninv';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('e6', 32), :hash1, NULL, NULL) IS NULL AS acc9s \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'acc9s' || '|' || (SELECT q.status || '|' || u.status || '|' || (i.accepted_at IS NULL) FROM second_admin_requests q
   JOIN users u ON u.id = q.recipient_user_id JOIN invitations i ON i.id = q.invitation_id WHERE q.id = :'rq9'),
  't|fulfilled|invited|true', 'acceptance is refused while the company is suspended');
SET ROLE acube_platform;
SELECT (app.platform_reactivate_tenant(repeat('9a', 32), :'tn', 'synthetic reactivation')).outcome AS rea1 \gset
RESET ROLE;
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('e6', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$' AS acc9 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'rea1' || '|' || :'acc9' || '|' || (SELECT q.status || '|' || u.status || '|' || (SELECT count(*) FROM user_roles WHERE user_id = :'noa')
   FROM second_admin_requests q JOIN users u ON u.id = q.recipient_user_id WHERE q.id = :'rq9'),
  'done|t|completed|active|1', 'after reactivation the invitation is accepted and the bootstrap completes');
