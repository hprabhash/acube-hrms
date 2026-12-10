-- Prompt 06 migration 00009, unit D8a: company suspension and reactivation (design v16
-- section 11.17 "Company suspension"; contract suspendTenant and reactivateTenant; r5 D.3 #34,
-- the platform log pairs, E.2 #10; decision IMP-026).
-- * Only a verified platform session; a reason of 1-500 characters; an unknown company fails
--   like a refusal; a company already in the requested state is a conflict and writes nothing.
-- * Suspension, in one transaction: the company is suspended; every pending clearance attempt
--   is invalidated (cause company_suspended, actor P) and its email tokens revoked; an attempt
--   already past its window is expired instead; every session of the company is revoked;
--   restrictions stay; platform.tenant_suspended records the reason and the attempt IDs only.
-- * A clearance attempt cannot start in a suspended company.
-- * Reactivation restores nothing; the users whose attempts suspension invalidated, and the
--   admins, are told clearance must restart; Step A then works again.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
\set ops '00000000-0000-7000-8000-000000000f01'
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES (:'ops', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'ops', sha256(convert_to(repeat('9d', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
-- A platform session that has not completed two-step verification.
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'ops', sha256(convert_to(repeat('9e', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL);
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9d', 32), 'Tau', NULL, 'tau', 'TAU', 'Asia/Kolkata', 'u1@tau.example', 'U one') AS tx \gset
SELECT app.platform_create_tenant(repeat('9d', 32), 'Upsilon', NULL, 'upsilon', 'UPS', 'Asia/Kolkata', 'y1@upsilon.example', 'Y one') AS ty \gset
RESET ROLE;
SELECT first_admin_user_id AS u1 FROM tenants WHERE id = :'tx' \gset
SELECT first_admin_user_id AS y1 FROM tenants WHERE id = :'ty' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c4', 32), 'UTF8')) WHERE user_id = :'u1';
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c5', 32), 'UTF8')) WHERE user_id = :'y1';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c4', 32), :hash1, NULL, NULL) IS NOT NULL AS acc0 \gset
SELECT app.auth_accept_invitation(repeat('c5', 32), :hash1, NULL, NULL) IS NOT NULL AS acc1 \gset
RESET ROLE;
\set u2 '00000000-0000-7000-8000-000000000f12'
\set n1 '00000000-0000-7000-8000-000000000f21'
\set n2 '00000000-0000-7000-8000-000000000f22'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'u2', :'tx', 'u2@tau.example', 'U two', 'active'),
  (:'n1', :'tx', 'n1@tau.example', 'N one', 'active'),
  (:'n2', :'tx', 'n2@tau.example', 'N two', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', :'u2', r.id, true, :'u1' FROM roles r WHERE r.tenant_id = :'tx' AND r.key = 'org_admin';
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES (:'n1', :'tx', :hash1), (:'n2', :'tx', :hash1);
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES
  (:'n1', :'tx', decode(repeat('5a', 32), 'hex'), now()), (:'n2', :'tx', decode(repeat('5a', 32), 'hex'), now());
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('email_verification_seconds', 3600, current_date, 'synthetic test value');
-- A live session in the other company.
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
VALUES (:'ty', :'y1', sha256(convert_to(repeat('d8', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE TEMP SEQUENCE step_seq START 5000;
CREATE FUNCTION pg_temp.sign_in(p_user uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE ch text; cid uuid; tok text;
BEGIN
  SELECT challenge_token INTO ch FROM app.auth_sign_in(pg_temp.asrt(p_user, 'password', pg_temp.pw_cv(p_user), 'sign_in', '-'), false, NULL, NULL, NULL);
  SELECT challenge_id INTO cid FROM app.auth_two_step_context(ch);
  SELECT session_token INTO tok FROM app.auth_complete_two_step(ch,
    pg_temp.asrt(p_user, 'totp', pg_temp.totp_cv(p_user), 'two_step', cid || ':' || nextval('step_seq')), false, NULL, NULL);
  RETURN tok;
END
$$;
CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_platform;

INSERT INTO recovery_restrictions (id, tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
SELECT ('00000000-0000-7000-8000-000000000f3' || right(u.id::text, 1))::uuid, :'tx', u.id, :'u1', 'reactivate', u.credential_epoch
  FROM users u WHERE u.id IN (:'n1', :'n2');
SELECT pg_temp.sign_in(:'n1') AS s1 \gset
-- n2's first attempt ends with its session (check_failed): an invalidation that is not the
-- suspension's, so n2 is not told to restart.
SELECT pg_temp.sign_in(:'n2') AS s2a \gset
UPDATE sessions SET revoked_at = now() WHERE token_hash = sha256(convert_to(:'s2a', 'UTF8'));
SELECT pg_temp.sign_in(:'n2') AS s2 \gset
SELECT id AS a1 FROM clearance_attempts WHERE target_user_id = :'n1' AND status = 'pending' \gset
SELECT id AS a2 FROM clearance_attempts WHERE target_user_id = :'n2' AND status = 'pending' \gset
-- n1 asks for a Step B token; n2's window has already passed.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s1') \gset
SELECT pg_temp.res(app.app_request_email_confirmation()) AS rq1 \gset
COMMIT;
BEGIN; SET LOCAL session_replication_role = replica;
UPDATE clearance_attempts SET created_at = now() - interval '2 seconds', expires_at = now() - interval '1 second' WHERE id = :'a2';
COMMIT;
-- A sign-in challenge for n1 left open, for the start check below.
SELECT challenge_token AS ch FROM app.auth_sign_in(pg_temp.asrt(:'n1', 'password', pg_temp.pw_cv(:'n1'), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT challenge_id AS chid FROM app.auth_two_step_context(:'ch') \gset
SELECT pg_temp.assert_eq(:'rq1'::text || ' ' || (SELECT count(*) FROM email_verification_tokens WHERE attempt_id = :'a1' AND used_at IS NULL AND revoked_at IS NULL),
  'done/- 1', 'setup: n1 holds a live Step B token');
DELETE FROM notifications WHERE tenant_id = :'tx';

-- ---------------------------------------------------------------------------
-- Refusals
-- ---------------------------------------------------------------------------
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_suspend_tenant(repeat(%L, 32), %L, %L)', '00', :'tx', 'x'), 'ACB04', 'suspend: no platform session');
SELECT pg_temp.assert_fails(format('SELECT app.platform_suspend_tenant(repeat(%L, 32), %L, %L)', '9e', :'tx', 'x'), 'ACB04', 'suspend: an unverified platform session');
SELECT pg_temp.assert_fails(format('SELECT app.platform_suspend_tenant(repeat(%L, 32), %L, %L)', '9d', :'tx', '   '), '22023', 'suspend: a blank reason');
SELECT pg_temp.assert_fails(format('SELECT app.platform_suspend_tenant(repeat(%L, 32), %L, NULL)', '9d', :'tx'), '22023', 'suspend: no reason');
SELECT pg_temp.assert_fails(format('SELECT app.platform_suspend_tenant(repeat(%L, 32), %L, repeat(%L, 501))', '9d', :'tx', 'r'), '22023', 'suspend: a reason over 500 characters');
SELECT pg_temp.assert_fails(format('SELECT app.platform_suspend_tenant(repeat(%L, 32), %L, %L)', '9d', '00000000-0000-7000-8000-00000000ffff', 'x'), 'ACB04', 'suspend: an unknown company');
SELECT pg_temp.assert_fails(format('SELECT app.platform_reactivate_tenant(repeat(%L, 32), %L, %L)', '9e', :'tx', 'x'), 'ACB04', 'reactivate: an unverified platform session');
SELECT pg_temp.assert_fails(format('SELECT app.platform_reactivate_tenant(repeat(%L, 32), %L, %L)', '9d', :'tx', ''), '22023', 'reactivate: an empty reason');
SELECT pg_temp.assert_fails(format('SELECT app.platform_reactivate_tenant(repeat(%L, 32), %L, %L)', '9d', '00000000-0000-7000-8000-00000000ffff', 'x'), 'ACB04', 'reactivate: an unknown company');
SELECT pg_temp.res(app.platform_reactivate_tenant(repeat('9d', 32), :'ty', 'x')) AS ra0 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'ra0'::text || ' ' || (SELECT count(*) FROM platform_audit_events WHERE action IN ('platform.tenant_suspended', 'platform.tenant_reactivated'))
  || ' ' || (SELECT status FROM tenants WHERE id = :'tx'), 'conflict/no_change 0 active', 'nothing was written; reactivating an active company is a conflict');
SELECT pg_temp.assert_fails('SET ROLE acube_app; SELECT app.platform_suspend_tenant(repeat(''9d'', 32), ''' || :'tx' || ''', ''x'')', '42501', 'acube_app cannot suspend a company');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Suspension
-- ---------------------------------------------------------------------------
SELECT count(*) AS live_restrictions FROM recovery_restrictions WHERE tenant_id = :'tx' AND cleared_at IS NULL \gset
SELECT count(*) AS other_sessions FROM sessions WHERE tenant_id = :'ty' AND revoked_at IS NULL \gset
SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_suspend_tenant(repeat('9d', 32), :'tx', '  Containment requested.  ')) AS su1 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'su1'::text || ' ' || (SELECT status || ' ' || (suspended_at IS NOT NULL) FROM tenants WHERE id = :'tx'),
  'done/- suspended true', 'the company is suspended');
SELECT pg_temp.assert_eq((SELECT string_agg(status, ',' ORDER BY target_user_id, id) FROM clearance_attempts WHERE tenant_id = :'tx'),
  'invalidated,invalidated,expired', 'the pending attempt is invalidated; the one past its window is expired; closed ones are untouched');
SELECT pg_temp.assert_eq((SELECT count(*) FROM email_verification_tokens WHERE attempt_id = :'a1' AND revoked_at IS NOT NULL AND used_at IS NULL), 1::bigint,
  'the invalidated attempt''s email token is revoked');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE tenant_id = :'tx' AND revoked_at IS NULL), 0::bigint, 'every session of the company is revoked');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE tenant_id = :'ty' AND revoked_at IS NULL) || ' ' || (SELECT status FROM tenants WHERE id = :'ty'),
  :'other_sessions' || ' active', 'the other company is untouched');
SELECT pg_temp.assert_eq((:'other_sessions'::int >= 1)::text, 'true', 'the other company had live sessions to keep');
SELECT pg_temp.assert_eq((SELECT count(*) FROM recovery_restrictions WHERE tenant_id = :'tx' AND cleared_at IS NULL), :'live_restrictions'::bigint,
  'restrictions are never cleared by suspension');
SELECT pg_temp.assert_eq((SELECT string_agg(actor_type || ' ' || coalesce(actor_user_id::text, '-') || ' ' || (details ->> 'cause') || ' ' || (details ->> 'platform_admin_id'), ';')
                            FROM audit_events WHERE tenant_id = :'tx' AND action = 'clearance.invalidated' AND entity_id = :'n1'),
  'platform - company_suspended ' || :'ops', 'clearance.invalidated names the platform admin only in details');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :'tx' AND action = 'clearance.expired' AND entity_id = :'n2'), 1::bigint,
  'the passed window is recorded as expired');
SELECT pg_temp.assert_eq((SELECT platform_user_id || ' ' || target_tenant_id || ' ' || (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(details) k)
                                 || ' ' || (details ->> 'reason') || ' ' || (details -> 'invalidated_attempt_ids')::text || ' ' || (details ->> 'outcome')
                            FROM platform_audit_events WHERE action = 'platform.tenant_suspended'),
  :'ops' || ' ' || :'tx' || ' invalidated_attempt_ids,outcome,reason Containment requested. ["' || :'a1' || '"] suspended',
  'platform.tenant_suspended: the company, the trimmed reason, the attempt IDs and the outcome; no user');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE tenant_id = :'tx'), 0::bigint, 'nobody is notified at suspension');

SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_suspend_tenant(repeat('9d', 32), :'tx', 'again')) AS su2 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'su2'::text || ' ' || (SELECT count(*) FROM platform_audit_events WHERE action = 'platform.tenant_suspended'),
  'conflict/no_change 1', 'suspending a suspended company is a conflict and writes nothing');

-- A clearance attempt cannot start in a suspended company, even from a live session.
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
VALUES (:'tx', :'n1', sha256(convert_to(repeat('d9', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
SELECT app.start_clearance(c, 0, repeat('d9', 32)) IS NULL AS started FROM two_step_challenges c WHERE c.id = :'chid' \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM clearance_attempts WHERE tenant_id = :'tx' AND status = 'pending'), 0::bigint,
  'no attempt starts while the company is suspended');
UPDATE sessions SET revoked_at = now() WHERE token_hash = sha256(convert_to(repeat('d9', 32), 'UTF8'));

-- ---------------------------------------------------------------------------
-- Reactivation
-- ---------------------------------------------------------------------------
SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_reactivate_tenant(repeat('9d', 32), :'tx', 'Resolved.')) AS ra1 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'ra1'::text || ' ' || (SELECT status || ' ' || (suspended_at IS NULL) FROM tenants WHERE id = :'tx'),
  'done/- active true', 'the company is active again');
SELECT pg_temp.assert_eq((SELECT string_agg(status, ',' ORDER BY target_user_id, id) FROM clearance_attempts WHERE tenant_id = :'tx')
                         || ' ' || (SELECT count(*) FROM recovery_restrictions WHERE tenant_id = :'tx' AND cleared_at IS NULL)
                         || ' ' || (SELECT count(*) FROM sessions WHERE tenant_id = :'tx' AND revoked_at IS NULL),
  'invalidated,invalidated,expired ' || :'live_restrictions' || ' 0', 'reactivation restores nothing');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name, ',' ORDER BY u.display_name) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
                            WHERE n.tenant_id = :'tx' AND n.notification_type = 'security.clearance_restart_required'),
  'N one,U one,U two', 'the user whose attempt suspension invalidated, and the admins, are told once each; not a user whose attempt ended otherwise');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE tenant_id = :'tx' AND notification_type <> 'security.clearance_restart_required'), 0::bigint,
  'no other notification');
SELECT pg_temp.assert_eq((SELECT platform_user_id || ' ' || target_tenant_id || ' ' || (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(details) k)
                                 || ' ' || (details ->> 'reason') || ' ' || (details ->> 'outcome')
                            FROM platform_audit_events WHERE action = 'platform.tenant_reactivated'),
  :'ops' || ' ' || :'tx' || ' outcome,reason Resolved. reactivated', 'platform.tenant_reactivated: the company, the reason and the outcome');

SET ROLE acube_platform;
SELECT pg_temp.res(app.platform_reactivate_tenant(repeat('9d', 32), :'tx', 'again')) AS ra2 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'ra2'::text || ' ' || (SELECT count(*) FROM platform_audit_events WHERE action = 'platform.tenant_reactivated')
                         || ' ' || (SELECT count(*) FROM notifications WHERE tenant_id = :'tx'),
  'conflict/no_change 1 3', 'reactivating an active company is a conflict and writes nothing');

-- Step A starts again; nothing from the invalidated attempt is reused.
SELECT pg_temp.sign_in(:'n1') AS s3 \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM clearance_attempts WHERE target_user_id = :'n1' AND status = 'pending' AND id <> :'a1')
                         || ' ' || (SELECT count(*) FROM email_verification_tokens WHERE attempt_id = :'a1' AND revoked_at IS NULL),
  '1 0', 'after reactivation a new sign-in starts a new attempt; the old token stays dead');
