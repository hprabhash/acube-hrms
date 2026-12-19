-- Prompt 06 migration 00009, unit D7c: restricted-actor bars (design v16 section 11.17;
-- Stage D proposal r5 F.2 restricted_actor; decision IMP-022).
-- A recoverer (an actor with an uncleared restriction row for the target) may not, for that
-- target: disable it or revoke its sessions; request or approve a gated grant; request or
-- approve a gated edit of a role the target holds. Each refusal is recorded (user.action_refused)
-- and other admins are notified. A requester who becomes restricted before approval
-- invalidates the request (requester_not_entitled). Admins outside the restricted set keep
-- every power. A non-gated change stays allowed.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000b01', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000b01', sha256(convert_to(repeat('9a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), 'Omicron', NULL, 'omicron', 'OMI', 'Asia/Kolkata', 'y1@omicron.example', 'Y one') AS tx \gset
RESET ROLE;
SELECT first_admin_user_id AS y1 FROM tenants WHERE id = :'tx' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c1', 32), 'UTF8')) WHERE user_id = :'y1';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c1', 32), :hash1, NULL, NULL) IS NOT NULL AS acc0 \gset
RESET ROLE;
\set y2 '00000000-0000-7000-8000-000000000b12'
\set y3 '00000000-0000-7000-8000-000000000b13'
\set q1 '00000000-0000-7000-8000-000000000b31'
INSERT INTO users (id, tenant_id, email, display_name, status, disabled_at) VALUES
  (:'y2', :'tx', 'y2@omicron.example', 'Y two', 'active', NULL),
  (:'y3', :'tx', 'y3@omicron.example', 'Y three', 'active', NULL),
  (:'q1', :'tx', 'q1@omicron.example', 'Q one', 'disabled', now());
INSERT INTO roles (id, tenant_id, key, name) VALUES ('00000000-0000-7000-8000-000000000b41', :'tx', 'plain', 'Plain');
\set plain '00000000-0000-7000-8000-000000000b41'
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:'tx', :'plain', 'holidays.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', v.u::uuid, r.id, true, :'y1' FROM (VALUES (:'y2', 'org_admin'), (:'y3', 'org_admin'), (:'q1', 'employee')) v (u, k)
  JOIN roles r ON r.tenant_id = :'tx' AND r.key = v.k;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.t, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:'y1', 'd1'), (:'y2', 'd2'), (:'y3', 'd3')) v (u, t);
SELECT id AS hr FROM roles WHERE tenant_id = :'tx' AND key = 'hr' \gset
CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;

-- y1 recovers q1 (unprotected, so immediate) and joins q1's restricted set.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_set_user_status(:'q1', 'active', 'returned', NULL)) AS rec \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rec'::text || ' ' || (SELECT count(*) FROM recovery_restrictions WHERE target_user_id = :'q1' AND actor_user_id = :'y1'), 'done/- 1', 'y1 is restricted for q1');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:'tx', :'q1', sha256(convert_to(repeat('e9', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- ---------------------------------------------------------------------------
-- Disabling and session revocation
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_set_user_status(:'q1', 'disabled', 'other', NULL)) AS dis \gset
SELECT pg_temp.res(app.admin_revoke_user_sessions(:'q1')) AS rvk \gset
COMMIT;
SELECT pg_temp.assert_eq(:'dis'::text || ' ' || :'rvk', 'refused/restricted_actor refused/restricted_actor', 'a restricted actor can neither disable nor revoke sessions');
SELECT pg_temp.assert_eq((SELECT status FROM users WHERE id = :'q1') || ' ' || (SELECT count(*) FROM sessions WHERE user_id = :'q1' AND revoked_at IS NULL),
  'active 1', 'nothing changed');
SELECT pg_temp.assert_eq((SELECT string_agg(details ->> 'operation', ',' ORDER BY details ->> 'operation') FROM audit_events
   WHERE tenant_id = :'tx' AND action = 'user.action_refused' AND details ->> 'reason_code' = 'restricted_actor'),
  'admin_revoke_user_sessions,admin_set_user_status', 'both refusals recorded');
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT u.display_name, ',' ORDER BY u.display_name) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
   WHERE n.tenant_id = :'tx' AND n.notification_type = 'security.action_refused'), 'Y three,Y two', 'the other admins are told');

-- ---------------------------------------------------------------------------
-- Gated grants
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_grant_user_role(:'q1', :'hr', true, NULL)) AS g1 \gset
SELECT pg_temp.res(app.admin_grant_user_role(:'q1', :'plain', true, NULL)) AS g2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'g1'::text || ' ' || :'g2', 'refused/restricted_actor done/-', 'a gated grant is refused; a non-gated grant is allowed');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT (app.admin_grant_user_role(:'q1', :'hr', true, NULL)).result_id AS grq \gset
COMMIT;
SELECT role_version AS grv FROM role_grant_requests WHERE id = :'grq' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'grq', :'grv')) AS ga1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ga1'::text || ' ' || (SELECT status FROM role_grant_requests WHERE id = :'grq'), 'refused/restricted_actor pending',
  'a restricted actor cannot approve a gated grant for the target');

-- ---------------------------------------------------------------------------
-- Gated edits of a role the target holds
-- ---------------------------------------------------------------------------
SELECT permission_version AS pv FROM roles WHERE id = :'plain' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_request_role_change(:'plain', :pv, '[{"code": "holidays.view", "kind": "use"}, {"code": "employees.records.view", "kind": "use"}]')) AS rc1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rc1'::text, 'refused/restricted_actor', 'a gated edit of a role q1 holds');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT (app.admin_request_role_change(:'plain', :pv, '[{"code": "holidays.view", "kind": "use"}, {"code": "employees.records.view", "kind": "use"}]')).result_id AS crq \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'crq', :pv)) AS ca1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ca1'::text || ' ' || (SELECT status FROM role_change_requests WHERE id = :'crq'), 'refused/restricted_actor pending',
  'a restricted actor cannot approve a gated edit of a role q1 holds');

-- ---------------------------------------------------------------------------
-- A requester who becomes restricted before approval invalidates the request
-- ---------------------------------------------------------------------------
INSERT INTO recovery_restrictions (tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
SELECT :'tx', :'q1', :'y2', 'reactivate', baseline_epoch FROM recovery_restrictions WHERE target_user_id = :'q1' LIMIT 1;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'grq', :'grv')) AS ga2 \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'crq', :pv)) AS ca2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ga2'::text || ' ' || (SELECT invalidation_cause FROM role_grant_requests WHERE id = :'grq'),
  'invalidated/- requester_not_entitled', 'the grant request of a now-restricted requester');
SELECT pg_temp.assert_eq(:'ca2'::text || ' ' || (SELECT invalidation_cause FROM role_change_requests WHERE id = :'crq'),
  'invalidated/- requester_not_entitled', 'the role-change request of a now-restricted requester');

-- ---------------------------------------------------------------------------
-- Admins outside the restricted set keep their powers
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.res(app.admin_revoke_user_sessions(:'q1')) AS rv3 \gset
SELECT pg_temp.res(app.admin_set_user_status(:'q1', 'disabled', 'other', NULL)) AS ds3 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rv3'::text || ' ' || :'ds3' || ' ' || (SELECT status FROM users WHERE id = :'q1'), 'done/- done/- disabled', 'y3 is not restricted');
-- The restricted actor keeps every power over other users.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_revoke_user_sessions(:'y3')) AS rv4 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rv4'::text, 'done/-', 'the bar is per target');
