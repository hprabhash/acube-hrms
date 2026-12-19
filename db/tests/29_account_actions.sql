-- Prompt 06 migration 00009, unit D7b: account actions, recovery restrictions and digests
-- (design v16 sections 11.13, 11.16 B-E, 11.17; Stage D proposal r5 D.3 #11-#15 and #21,
-- D.8, E.2 #1-#2, F.2-F.3; decision IMP-021).
-- * admin_request_account_action: an unprotected target is executed now; a protected one gets
--   a pending request bound to the 11.13 digest. Recorded refusals: self, dominance,
--   restricted actor. The recoveries use users.recovery.manage (00108, D-03; test 130).
-- * Approval re-checks the approver, the digests and the requester, then executes atomically;
--   rejection and cancellation.
-- * A successful recovery adds a restriction row (baseline captured once) and invalidates
--   every open gated request for the target.
-- * clear_protection clears the sticky flag only through an approved request.
-- * admin_set_user_status reactivates only through this workflow.
-- * Grant approvals bind the target's account digest (11.16 B).
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000a01', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000a01', sha256(convert_to(repeat('9a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), 'Xi', NULL, 'xi', 'XII', 'Asia/Kolkata', 'x1@xi.example', 'X one') AS tx \gset
RESET ROLE;
SELECT first_admin_user_id AS x1 FROM tenants WHERE id = :'tx' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c1', 32), 'UTF8')) WHERE user_id = :'x1';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c1', 32), :hash1, NULL, NULL) IS NOT NULL AS acc0 \gset
RESET ROLE;
-- x2, x3: further admins; h1: HR (protected); p1, p2: employees (unprotected); e1: employee session.
INSERT INTO users (id, tenant_id, email, display_name, status, disabled_at) VALUES
  ('00000000-0000-7000-8000-000000000a12', :'tx', 'x2@xi.example', 'X two', 'active', NULL),
  ('00000000-0000-7000-8000-000000000a13', :'tx', 'x3@xi.example', 'X three', 'active', NULL),
  ('00000000-0000-7000-8000-000000000a21', :'tx', 'h1@xi.example', 'H one', 'disabled', now()),
  ('00000000-0000-7000-8000-000000000a31', :'tx', 'p1@xi.example', 'P one', 'disabled', now()),
  ('00000000-0000-7000-8000-000000000a32', :'tx', 'p2@xi.example', 'P two', 'disabled', now()),
  ('00000000-0000-7000-8000-000000000a41', :'tx', 'e1@xi.example', 'E one', 'active', NULL);
\set x2 '00000000-0000-7000-8000-000000000a12'
\set x3 '00000000-0000-7000-8000-000000000a13'
\set h1 '00000000-0000-7000-8000-000000000a21'
\set p1 '00000000-0000-7000-8000-000000000a31'
\set p2 '00000000-0000-7000-8000-000000000a32'
\set e1 '00000000-0000-7000-8000-000000000a41'
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', v.u::uuid, r.id, true, :'x1' FROM (VALUES (:'x2', 'org_admin'), (:'x3', 'org_admin'), (:'h1', 'hr'),
                                                       (:'p1', 'employee'), (:'p2', 'employee'), (:'e1', 'employee')) v (u, k)
  JOIN roles r ON r.tenant_id = :'tx' AND r.key = v.k;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :'tx', v.u::uuid, sha256(convert_to(repeat(v.t, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:'x1', 'd1'), (:'x2', 'd2'), (:'x3', 'd3'), (:'e1', 'd4')) v (u, t);
CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-') || '/' || CASE WHEN o.result_id IS NULL THEN '-' ELSE 'id' END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;
SELECT pg_temp.assert_eq((SELECT string_agg(display_name || ':' || recovery_protected, ',' ORDER BY display_name) FROM users WHERE tenant_id = :'tx'),
  'E one:false,H one:true,P one:false,P two:false,X one:true,X three:true,X two:true', 'protection by rights (D7a)');

-- ---------------------------------------------------------------------------
-- Digests (11.16 E)
-- ---------------------------------------------------------------------------
SELECT app.account_digest(:'tx', :'p1', true) AS dg1 \gset
SELECT pg_temp.assert_eq(length(:'dg1'::bytea), 32, 'a sha256 digest');
SELECT pg_temp.assert_true(app.account_digest(:'tx', :'p1', true) <> app.account_digest(:'tx', :'p1', false), 'the 11.13 digest differs from the account digest');
SELECT pg_temp.assert_eq(app.account_digest(:'tx', '00000000-0000-7000-8000-000000000aff', true), NULL::bytea, 'unknown user');
UPDATE password_credentials SET locked_until = now() + interval '1 hour' WHERE user_id = :'x1';
SELECT app.account_digest(:'tx', :'x1', false) AS ad1, app.account_digest(:'tx', :'x1', true) AS fd1 \gset
UPDATE password_credentials SET locked_until = NULL WHERE user_id = :'x1';
SELECT pg_temp.assert_eq(app.account_digest(:'tx', :'x1', false), :'ad1'::bytea, 'lockout is not in the account digest (11.16 B)');
SELECT pg_temp.assert_true(app.account_digest(:'tx', :'x1', true) <> :'fd1'::bytea, 'lockout is in the 11.13 digest');
-- Test vector: an encoding computed independently of app.account_digest (11.16 E).
SELECT pg_temp.assert_eq(app.digest_field(1, convert_to('ab', 'UTF8')), '\x01000000026162'::bytea, 'field encoding: tag, big-endian length, bytes');
SELECT pg_temp.assert_eq(app.digest_field(1, NULL), '\x0000000000'::bytea, 'null field');

-- ---------------------------------------------------------------------------
-- Request refusals and immediate execution (unprotected target)
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d4', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'p1', 'reactivate', '{"reason":"returned"}'), 'ACB04', 'no users.manage');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, NULL)', :'p1', 'bogus'), '22023', 'an unknown action');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'p1', 'reactivate', '{"x":1}'), '22023', 'reactivate takes no change');
-- 00108 (D-03, KL-18): the three recoveries now have their code; test 130 covers them.
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', :'p1', 'change_email', '{"email":"no-at-sign"}'), '22023',
  'an email recovery checks its address');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, %L)', '00000000-0000-7000-8000-000000000aff', 'reactivate', '{"reason":"returned"}'), 'ACB04', 'an unknown target');
SELECT pg_temp.res(app.admin_request_account_action(:'x1', 'reactivate', '{"reason":"returned"}')) AS self_r \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e1', 'reactivate', '{"reason":"returned"}')) AS noop_r \gset
SELECT pg_temp.res(app.admin_request_account_action(:'p1', 'reactivate', '{"reason":"returned"}')) AS p1_r \gset
COMMIT;
SELECT pg_temp.assert_eq(:'self_r'::text, 'refused/delegation_self/-', 'self');
SELECT pg_temp.assert_eq(:'noop_r'::text, 'conflict/no_change/-', 'reactivating an active user is a no-op');
SELECT pg_temp.assert_eq(:'p1_r'::text, 'done/-/id', 'an unprotected target is reactivated now');
SELECT pg_temp.assert_eq((SELECT status FROM users WHERE id = :'p1'), 'active', 'p1 active');
SELECT pg_temp.assert_eq((SELECT (actor_user_id = :'x1') || '|' || action || '|' || (account_action_request_id IS NULL) || '|' || (baseline_epoch = u.credential_epoch)
   FROM recovery_restrictions r JOIN users u ON u.id = r.target_user_id WHERE r.target_user_id = :'p1'), 'true|reactivate|true|true', 'a restriction row with the baseline');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM audit_events WHERE tenant_id = :'tx' AND entity_id = :'p1' AND action IN ('user.enabled', 'user.recovery_restricted')),
  'user.enabled,user.recovery_restricted', 'audited');
-- The restricted actor cannot recover the same account again.
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :'p1';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_request_account_action(:'p1', 'reactivate', '{"reason":"returned"}')) AS again_r \gset
COMMIT;
SELECT pg_temp.assert_eq(:'again_r'::text, 'refused/restricted_actor/-', 'a repeat recovery by a restricted actor (11.17)');
-- Another actor adds a row; the baseline is copied.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.res(app.admin_request_account_action(:'p1', 'reactivate', '{"reason":"returned"}')) AS p1b_r \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) || '|' || count(DISTINCT baseline_epoch) || '|' || count(DISTINCT actor_user_id) FROM recovery_restrictions WHERE target_user_id = :'p1'),
  '2|1|2', 'the restricted set grows; the baseline is captured once');

-- ---------------------------------------------------------------------------
-- A protected target: pending request, approval
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT (app.admin_request_account_action(:'h1', 'reactivate', '{"reason":"returned"}')).result_id AS rq1 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status || '|' || action || '|' || (target_rights_digest = app.account_digest(:'tx', :'h1', true)) FROM account_action_requests WHERE id = :'rq1'),
  'pending|reactivate|true', 'a pending request bound to the 11.13 digest');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name, ',' ORDER BY u.display_name) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
   WHERE n.tenant_id = :'tx' AND n.notification_type = 'security.approval_requested'), 'X three,X two', 'admins other than the requester and the target');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'account_action.requested' AND entity_id = :'h1'),
  jsonb_build_object('request_id', :'rq1'::uuid, 'action', 'reactivate')::text, 'account_action.requested (r5 D.8)');
SELECT target_rights_digest AS dgh FROM account_action_requests WHERE id = :'rq1' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rq1', :'dgh')) AS selfappr \gset
COMMIT;
SELECT pg_temp.assert_eq(:'selfappr'::text, 'refused/approver_ineligible/-', 'the requester cannot approve');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_approve_account_action(%L, %L)', :'rq1', '\x' || repeat('00', 32)), 'ACB06', 'a stale digest');
SELECT pg_temp.res(app.admin_approve_account_action(:'rq1', :'dgh')) AS appr1 \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rq1', :'dgh')) AS appr1b \gset
COMMIT;
SELECT pg_temp.assert_eq(:'appr1' || ' ' || :'appr1b', 'done/-/id conflict/already_decided/-', 'approved and executed once');
SELECT pg_temp.assert_eq((SELECT u.status || '|' || q.status || '|' || (q.decided_by = :'x2') || '|' || (r.actor_user_id = :'x1') || '|' || (r.account_action_request_id = q.id)
   FROM users u, account_action_requests q, recovery_restrictions r WHERE u.id = :'h1' AND q.id = :'rq1' AND r.target_user_id = :'h1'),
  'active|approved|true|true|true', 'executed; the requester is the recoverer');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :'x1' AND notification_type = 'security.approval_decided'), 1::bigint,
  'the requester is told (r5 E.2 #2)');

-- ---------------------------------------------------------------------------
-- Digest change, restricted approver, rejection, cancellation
-- ---------------------------------------------------------------------------
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :'h1';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT (app.admin_request_account_action(:'h1', 'reactivate', '{"reason":"returned"}')).result_id AS rq2 \gset
COMMIT;
SELECT target_rights_digest AS dg2 FROM account_action_requests WHERE id = :'rq2' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rq2', :'dg2')) AS restr \gset
COMMIT;
SELECT pg_temp.assert_eq(:'restr'::text, 'refused/restricted_actor/-', 'a restricted actor cannot approve a recovery of the target');
UPDATE users SET email = 'h1new@xi.example' WHERE id = :'h1';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rq2', :'dg2')) AS inval \gset
COMMIT;
SELECT pg_temp.assert_eq(:'inval' || ' ' || (SELECT status || ':' || invalidation_cause FROM account_action_requests WHERE id = :'rq2'),
  'invalidated/-/id invalidated:digest_changed', 'a changed target invalidates the request (committed)');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT (app.admin_request_account_action(:'h1', 'reactivate', '{"reason":"returned"}')).result_id AS rq3 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_reject_account_action(%L, %L)', :'rq3', '  '), '22023', 'a blank reason');
SELECT pg_temp.assert_fails(format('SELECT app.admin_cancel_account_action(%L)', :'rq3'), 'ACB04', 'only the requester cancels');
SELECT pg_temp.res(app.admin_reject_account_action(:'rq3', 'Not now')) AS rej \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rej' || ' ' || (SELECT status || ':' || decision_reason FROM account_action_requests WHERE id = :'rq3'), 'done/-/id rejected:Not now', 'rejected');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT (app.admin_request_account_action(:'h1', 'reactivate', '{"reason":"returned"}')).result_id AS rq4 \gset
SELECT pg_temp.res(app.admin_cancel_account_action(:'rq4')) AS canc \gset
COMMIT;
SELECT pg_temp.assert_eq(:'canc' || ' ' || (SELECT status FROM account_action_requests WHERE id = :'rq4'), 'done/-/id cancelled', 'cancelled by the requester');
SELECT pg_temp.assert_fails(format('UPDATE account_action_requests SET change = %L WHERE id = %L', '{"a":1}', :'rq4'), 'ACB05', 'a decided request is immutable');

-- ---------------------------------------------------------------------------
-- A recovery invalidates open gated requests for the target (11.16 B)
-- ---------------------------------------------------------------------------
INSERT INTO role_grant_requests (tenant_id, target_user_id, target_email, role_id, all_branches, branch_ids, role_version, use_codes, triggers, requested_by)
SELECT :'tx', :'p2', 'p2@xi.example', r.id, true, '{}', r.permission_version, ARRAY['employees.records.view'], ARRAY['C'], :'x2'
  FROM roles r WHERE r.tenant_id = :'tx' AND r.key = 'hr';
SELECT id AS grq FROM role_grant_requests WHERE target_user_id = :'p2' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT (app.admin_request_account_action(:'p2', 'reactivate', '{"reason":"returned"}')).result_id AS rq5 \gset
COMMIT;
SELECT target_rights_digest AS dg5 FROM account_action_requests WHERE id = :'rq5' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rq5', :'dg5')) AS appr5 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'appr5' || ' ' || (SELECT status || ':' || invalidation_cause FROM role_grant_requests WHERE id = :'grq'), 'done/-/id invalidated:recovery',
  'the pending grant request for the recovered target is invalidated');

-- ---------------------------------------------------------------------------
-- clear_protection
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_account_action(%L, %L, NULL)', :'h1', 'clear_protection'), 'ACB04', 'refused while protected by rights');
COMMIT;
DELETE FROM user_roles WHERE user_id = :'h1';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT (app.admin_request_account_action(:'h1', 'clear_protection', NULL)).result_id AS rq6 \gset
SELECT pg_temp.res(app.admin_request_account_action(:'e1', 'clear_protection', NULL)) AS cl_noop \gset
COMMIT;
SELECT pg_temp.assert_eq(:'cl_noop'::text, 'conflict/no_change/-', 'clearing an unset flag is a no-op');
SELECT target_rights_digest AS dg6 FROM account_action_requests WHERE id = :'rq6' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.res(app.admin_approve_account_action(:'rq6', :'dg6')) AS appr6 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'appr6' || ' ' || (SELECT recovery_protected FROM users WHERE id = :'h1') || ' ' || (SELECT count(*) FROM app.protection_clearings),
  'done/-/id false 0', 'the flag is cleared by the approved request; the marker is removed');
-- r5 D.3 #20, D.8 (unit D9a): user.protection_cleared with the request.
SELECT pg_temp.assert_eq((SELECT string_agg(actor_user_id || ' ' || entity_id || ' ' || (details ->> 'request_id'), ';')
                            FROM audit_events WHERE action = 'user.protection_cleared'),
  :'x3' || ' ' || :'h1' || ' ' || :'rq6', 'user.protection_cleared: the requester as actor (as user.enabled), the request');
SELECT pg_temp.assert_eq((SELECT count(*) FROM recovery_restrictions WHERE target_user_id = :'h1' AND action = 'reactivate'), 1::bigint, 'clear_protection is not a recovery action');

-- ---------------------------------------------------------------------------
-- admin_set_user_status reactivates only through the workflow
-- ---------------------------------------------------------------------------
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :'x3';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.res(app.admin_set_user_status(:'x3', 'active', 'returned', NULL)) AS st \gset
COMMIT;
SELECT pg_temp.assert_eq(:'st' || ' ' || (SELECT status FROM users WHERE id = :'x3') || ' ' || (SELECT count(*) FROM account_action_requests WHERE target_user_id = :'x3' AND status = 'pending'),
  'pending/-/id disabled 1', 'a protected target: a pending reactivate request');

-- An unprotected target through admin_set_user_status: executed now, with a restriction row.
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :'p2';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_set_user_status(:'p2', 'active', 'returned', NULL)) AS st2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'st2' || ' ' || (SELECT status FROM users WHERE id = :'p2') || ' '
  || (SELECT string_agg(u.display_name, ',' ORDER BY u.display_name) FROM recovery_restrictions r JOIN users u ON u.id = r.actor_user_id WHERE r.target_user_id = :'p2'),
  'done/-/id active X one,X three', 'reactivated now; the actor joins the restricted set (11.17)');

-- ---------------------------------------------------------------------------
-- Grant approvals bind the account digest (11.16 B)
-- ---------------------------------------------------------------------------
INSERT INTO role_grant_requests (tenant_id, target_user_id, target_email, role_id, all_branches, branch_ids, role_version, use_codes, triggers, requested_by)
SELECT :'tx', :'e1', 'e1@xi.example', r.id, true, '{}', r.permission_version, ARRAY['employees.records.view'], ARRAY['C'], :'x2'
  FROM roles r WHERE r.tenant_id = :'tx' AND r.key = 'hr';
SELECT g.id AS grq2, g.role_version AS grv2, (g.account_digest = app.account_digest(:'tx', :'e1', false)) AS bound2
  FROM role_grant_requests g WHERE g.target_user_id = :'e1' \gset
SELECT pg_temp.assert_eq(:'bound2'::text, 't', 'the account digest is bound when the request is written');
SELECT pg_temp.assert_fails(format('UPDATE role_grant_requests SET account_digest = %L WHERE id = %L', '\x' || repeat('00', 32), :'grq2'), 'ACB05', 'the bound digest is immutable');
UPDATE users SET email = 'e1new@xi.example' WHERE id = :'e1';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
-- D-07 (8), 00111: the request is invalidated (account_changed) instead of refused.
SELECT pg_temp.res(app.admin_approve_role_grant(:'grq2', :'grv2')) AS ginv \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ginv' || ' ' || (SELECT status || ':' || invalidation_cause FROM role_grant_requests WHERE id = :'grq2'),
  'invalidated/-/id invalidated:account_changed', 'the target''s email changed after the request');
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = :'e1' AND r.key = 'hr'), 0::bigint, 'nothing granted');
UPDATE users SET email = 'e1@xi.example' WHERE id = :'e1';
-- A new request against the restored account approves.
INSERT INTO role_grant_requests (tenant_id, target_user_id, target_email, role_id, all_branches, branch_ids, role_version, use_codes, triggers, requested_by)
SELECT :'tx', :'e1', 'e1@xi.example', r.id, true, '{}', r.permission_version, ARRAY['employees.records.view'], ARRAY['C'], :'x2'
  FROM roles r WHERE r.tenant_id = :'tx' AND r.key = 'hr';
SELECT g.id AS grq2, g.role_version AS grv2 FROM role_grant_requests g WHERE g.target_user_id = :'e1' AND g.status = 'pending' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'grq2', :'grv2')) AS gappr \gset
COMMIT;
SELECT pg_temp.assert_eq(:'gappr' || ' ' || (SELECT status FROM role_grant_requests WHERE id = :'grq2'), 'done/-/id approved',
  'the restored email approves');
