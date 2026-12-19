-- Prompt 06 migration 00009, unit D7d: containment by a restricted actor (design v16 section
-- 11.17; U-18 decisions in IMP-002; the IMP-002a addendum; decision IMP-023).
-- * Only a restricted actor files contain_disable, contain_revoke_sessions or
--   contain_revoke_devices; anyone else acts directly (ACB04).
-- * Filing and approval answer the conflict clearance_pending while the target has a pending
--   clearance attempt (D-07, 00111); an approved containment tells the target (D-07 (9)).
-- * No eligible approver: recorded refusal no_eligible_approver (IMP-002a).
-- * Option B: the target is not notified and cannot read the request's audit row, nor a
--   no_eligible_approver refusal about itself; other admins can.
-- * Approval by an eligible admin executes atomically.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000c01', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000c01', sha256(convert_to(repeat('9a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), 'Pi', NULL, 'pi', 'PII', 'Asia/Kolkata', 'z1@pi.example', 'Z one') AS tx \gset
RESET ROLE;
SELECT first_admin_user_id AS z1 FROM tenants WHERE id = :'tx' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c1', 32), 'UTF8')) WHERE user_id = :'z1';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c1', 32), :hash1, NULL, NULL) IS NOT NULL AS acc0 \gset
RESET ROLE;
\set z2 '00000000-0000-7000-8000-000000000c12'
\set z3 '00000000-0000-7000-8000-000000000c13'
\set t1 '00000000-0000-7000-8000-000000000c21'
\set t2 '00000000-0000-7000-8000-000000000c22'
INSERT INTO users (id, tenant_id, email, display_name, status, disabled_at) VALUES
  (:'z2', :'tx', 'z2@pi.example', 'Z two', 'active', NULL),
  (:'z3', :'tx', 'z3@pi.example', 'Z three', 'active', NULL),
  (:'t1', :'tx', 't1@pi.example', 'T one', 'disabled', now()),
  (:'t2', :'tx', 't2@pi.example', 'T two', 'disabled', now());
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', v.u::uuid, r.id, true, :'z1' FROM (VALUES (:'z2'), (:'z3'), (:'t1'), (:'t2')) v (u)
  JOIN roles r ON r.tenant_id = :'tx' AND r.key = 'org_admin';
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.t, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:'z1', 'd1'), (:'z2', 'd2'), (:'z3', 'd3')) v (u, t);
CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;

-- z1 recovers t1 and t2 (protected admins: z2 approves), so z1 is restricted for both.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT (app.admin_request_account_action(:'t1', 'reactivate', '{"reason":"returned"}')).result_id AS r1, (app.admin_request_account_action(:'t2', 'reactivate', '{"reason":"returned"}')).result_id AS r2 \gset
COMMIT;
SELECT target_rights_digest AS g1 FROM account_action_requests WHERE id = :'r1' \gset
SELECT target_rights_digest AS g2 FROM account_action_requests WHERE id = :'r2' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'r1', :'g1')) || ' ' || pg_temp.res(app.admin_approve_account_action(:'r2', :'g2')) AS rec \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rec'::text || ' ' || (SELECT count(*) FROM recovery_restrictions WHERE actor_user_id = :'z1' AND cleared_at IS NULL),
  'done/- done/- 2', 'z1 is restricted for t1 and t2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.t, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:'t1', 'd4'), (:'t2', 'd5')) v (u, t);
DELETE FROM notifications WHERE tenant_id = :'tx';

-- ---------------------------------------------------------------------------
-- Filing
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, NULL)', :'t1', 'contain_disable'), 'ACB04',
  'an unrestricted admin acts directly instead');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'t1', 'contain_disable', '{"x":1}'), '22023', 'containment takes no change');
SELECT pg_temp.res(app.admin_set_user_status(:'t1', 'disabled', 'other', NULL)) AS direct \gset
SELECT (app.admin_request_account_action(:'t1', 'contain_revoke_sessions', NULL)).result_id AS rs \gset
COMMIT;
SELECT pg_temp.assert_eq(:'direct'::text, 'refused/restricted_actor', 'the restricted actor cannot disable directly');
SELECT pg_temp.assert_eq((SELECT status || '|' || action FROM account_action_requests WHERE id = :'rs'), 'pending|contain_revoke_sessions', 'a pending containment request');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name, ',' ORDER BY u.display_name) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
   WHERE n.tenant_id = :'tx' AND n.notification_type = 'security.approval_requested'), 'T two,Z three,Z two', 'admins other than the requester and the target (Option B)');

-- Option B for audit reads: the target cannot read the request's row; another admin can.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d4', 32)) \gset
SELECT count(*) AS seen_t1 FROM audit_events WHERE action = 'account_action.requested' AND entity_id = :'t1' AND details ->> 'action' = 'contain_revoke_sessions' \gset
SELECT count(*) AS seen_t1_rec FROM audit_events WHERE action = 'account_action.requested' AND entity_id = :'t1' AND details ->> 'action' = 'reactivate' \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT count(*) AS seen_z2 FROM audit_events WHERE action = 'account_action.requested' AND entity_id = :'t1' AND details ->> 'action' = 'contain_revoke_sessions' \gset
COMMIT;
SELECT pg_temp.assert_eq(:'seen_t1'::text || ' ' || :'seen_t1_rec' || ' ' || :'seen_z2', '0 1 1', 'the target sees only non-containment rows about itself');

-- ---------------------------------------------------------------------------
-- A pending clearance attempt blocks filing and approval
-- ---------------------------------------------------------------------------
INSERT INTO authentication_events (id, tenant_id, user_id, session_id, method, qualifies_for_clearance)
SELECT '00000000-0000-7000-8000-000000000c31', :'tx', :'t1', s.id, 'password', true FROM sessions s WHERE s.token_hash = sha256(convert_to(repeat('d4', 32), 'UTF8'));
INSERT INTO clearance_attempts (id, tenant_id, target_user_id, auth_event_id, session_id, restriction_ids, email_changed_by_recovery, credential_epoch, expires_at)
SELECT '00000000-0000-7000-8000-000000000c32', :'tx', :'t1', '00000000-0000-7000-8000-000000000c31', e.session_id,
       ARRAY(SELECT id FROM recovery_restrictions WHERE target_user_id = :'t1'), false, 0, now() + interval '1 hour'
  FROM authentication_events e WHERE e.id = '00000000-0000-7000-8000-000000000c31';
SELECT target_rights_digest AS gs FROM account_action_requests WHERE id = :'rs' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
-- D-07 (9), 00111: a named conflict instead of the generic refusal; nothing is filed.
SELECT pg_temp.res(app.admin_request_account_action(:'t1', 'contain_disable', NULL)) AS pf \gset
COMMIT;
SELECT count(*) AS pf_n FROM account_action_requests WHERE target_user_id = :'t1' AND action = 'contain_disable' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rs', :'gs')) AS pa \gset
COMMIT;
SELECT pg_temp.assert_eq(:'pf'::text || ' ' || :'pf_n' || ' ' || :'pa', 'conflict/clearance_pending 0 conflict/clearance_pending',
  'filing and approving while clearance is pending answer clearance_pending (D-07)');
SELECT pg_temp.assert_eq((SELECT status FROM account_action_requests WHERE id = :'rs'), 'pending', 'the request still waits');
-- An attempt past its window no longer blocks.
SET session_replication_role = replica;
UPDATE clearance_attempts SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE id = '00000000-0000-7000-8000-000000000c32';
SET session_replication_role = origin;

-- ---------------------------------------------------------------------------
-- Approval executes
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rs', :'gs')) AS own \gset
COMMIT;
SELECT pg_temp.assert_eq(:'own'::text, 'refused/approver_ineligible', 'the requester cannot approve');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rs', :'gs')) AS apr \gset
COMMIT;
SELECT pg_temp.assert_eq(:'apr'::text || ' ' || (SELECT count(*) FROM sessions WHERE user_id = :'t1' AND revoked_at IS NULL)
  || ' ' || (SELECT (actor_user_id = :'z1') || ':' || (details ->> 'count') FROM audit_events WHERE action = 'user.sessions_revoked' AND entity_id = :'t1'),
  'done/- 0 true:1', 'the sessions are revoked, attributed to the requester');
-- D-07 (9): the target is told that administrators acted on the account.
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'t1' AND notification_type = 'security.account_contained'), 1::bigint,
  'the target is told after the approval');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT (app.admin_request_account_action(:'t1', 'contain_disable', NULL)).result_id AS rd \gset
COMMIT;
SELECT target_rights_digest AS gd FROM account_action_requests WHERE id = :'rd' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rd', :'gd')) AS apd \gset
COMMIT;
SELECT pg_temp.assert_eq(:'apd'::text || ' ' || (SELECT status FROM users WHERE id = :'t1'), 'done/- disabled', 'the target is disabled');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'t1' AND notification_type = 'security.account_contained'), 2::bigint,
  'a disabled target is told too, before the disable');
-- D-06 (00109): a containment disable is recorded as a suspected compromise, with its request.
SELECT pg_temp.assert_eq((SELECT reason || '|' || (account_action_request_id = :'rd') || '|' || (note IS NULL) FROM user_status_changes
                          WHERE user_id = :'t1' AND status = 'disabled'), 'suspected_compromise|true|true', 'containment records its reason');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'user.disabled' AND entity_id = :'t1'),
  '{"reason_code": "suspected_compromise"}', 'and audits it');

-- Disabling a user who is no longer active: conflict, nothing filed.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_request_account_action(:'t1', 'contain_disable', NULL)) AS again \gset
COMMIT;
SELECT pg_temp.assert_eq(:'again'::text || ' ' || (SELECT count(*) FROM account_action_requests WHERE target_user_id = :'t1' AND action = 'contain_disable'),
  'conflict/no_change 1', 'a disabled target cannot be disabled again');

-- Device revocation; an approver in the target's restricted set is refused.
INSERT INTO trusted_devices (tenant_id, user_id, token_hash, expires_at) VALUES (:'tx', :'t1', sha256('t1-device'::bytea), now() + interval '30 days');
INSERT INTO recovery_restrictions (tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
SELECT :'tx', :'t1', :'z2', 'reactivate', baseline_epoch FROM recovery_restrictions WHERE target_user_id = :'t1' LIMIT 1;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT (app.admin_request_account_action(:'t1', 'contain_revoke_devices', NULL)).result_id AS rv \gset
COMMIT;
SELECT target_rights_digest AS gv FROM account_action_requests WHERE id = :'rv' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rv', :'gv')) AS rz2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rz2'::text, 'refused/restricted_actor', 'a restricted admin cannot approve containment (the D7c bar)');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rv', :'gv')) AS rz3 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rz3'::text || ' ' || (SELECT count(*) FROM trusted_devices WHERE user_id = :'t1' AND revoked_at IS NULL),
  'done/- 0', 'the devices are revoked');
-- r5 D.3 #19, D.8 (unit D9a): user.trusted_devices_revoked with the request and the count.
SELECT pg_temp.assert_eq((SELECT string_agg(actor_user_id || ' ' || entity_id || ' ' || (details ->> 'request_id') || ' ' || (details ->> 'revoked_count'), ';')
                            FROM audit_events WHERE action = 'user.trusted_devices_revoked'),
  :'z1' || ' ' || :'t1' || ' ' || :'rv' || ' 1', 'user.trusted_devices_revoked: the requester as actor, the request and the count');

-- ---------------------------------------------------------------------------
-- No eligible approver (IMP-002a)
-- ---------------------------------------------------------------------------
INSERT INTO recovery_restrictions (tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
SELECT :'tx', :'t2', v.u::uuid, 'reactivate', (SELECT baseline_epoch FROM recovery_restrictions WHERE target_user_id = :'t2' LIMIT 1)
  FROM (VALUES (:'z2'), (:'z3')) v (u);
DELETE FROM notifications WHERE tenant_id = :'tx';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_request_account_action(:'t2', 'contain_revoke_devices', NULL)) AS ne \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ne'::text || ' ' || (SELECT count(*) FROM account_action_requests WHERE target_user_id = :'t2' AND action LIKE 'contain%'),
  'refused/no_eligible_approver 0', 'nobody outside the restricted set can approve: refused, nothing filed');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'user.action_refused' AND entity_id = :'t2'),
  jsonb_build_object('operation', 'admin_request_account_action', 'reason_code', 'no_eligible_approver', 'target_user_id', :'t2'::uuid,
                     'role_id', NULL, 'request_id', NULL)::text, 'the refusal is recorded');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name, ',' ORDER BY u.display_name) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
   WHERE n.tenant_id = :'tx' AND n.notification_type = 'security.action_refused'), 'Z three,Z two', 'other admins are told; the target is not');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d5', 32)) \gset
SELECT count(*) AS ref_t2 FROM audit_events WHERE action = 'user.action_refused' AND entity_id = :'t2' \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT count(*) AS ref_z2 FROM audit_events WHERE action = 'user.action_refused' AND entity_id = :'t2' \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ref_t2'::text || ' ' || :'ref_z2', '0 1', 'the target cannot read the refusal; another admin can');
SELECT pg_temp.assert_fails('UPDATE authentication_events SET method = ''google''', 'ACB05', 'authentication events are immutable');
