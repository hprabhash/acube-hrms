-- Prompt 06 migration 00009, unit D7e: recovery clearance Step A (design v16 section 11.17;
-- r5 D.3 #31, #34-#36, D.8, E.2 #7-#8; decision IMP-024).
-- * A qualifying two-step sign-in by a restricted user records an authentication event and a
--   pending clearance attempt; the restrictions stay.
-- * Not qualifying: no restrictions; credentials newer than the baseline; no
--   email_verification_seconds (fails closed: no attempt, sign-in still succeeds).
-- * The window ends at the earlier of the session's absolute expiry and the verification
--   lifetime. Rotation keeps the attempt; ending the session invalidates it.
-- * Attempts end: superseded by a newer attempt (superseded, D-07 and 00111), cancelled by the user, expired
--   lazily, invalidated by a recovery or a credential change.
-- * Notifications: clearance_pending to the target and admins; clearance_repeated to admins
--   from the second attempt since the last clearance.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000d01', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000d01', sha256(convert_to(repeat('9b', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9b', 32), 'Rho', NULL, 'rho', 'RHO', 'Asia/Kolkata', 'w1@rho.example', 'W one') AS tx \gset
RESET ROLE;
SELECT first_admin_user_id AS w1 FROM tenants WHERE id = :'tx' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c2', 32), 'UTF8')) WHERE user_id = :'w1';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c2', 32), :hash1, NULL, NULL) IS NOT NULL AS acc0 \gset
RESET ROLE;
\set w2 '00000000-0000-7000-8000-000000000d12'
\set k1 '00000000-0000-7000-8000-000000000d21'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'w2', :'tx', 'w2@rho.example', 'W two', 'active'),
  (:'k1', :'tx', 'k1@rho.example', 'K one', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', v.u::uuid, r.id, true, :'w1' FROM (VALUES (:'w2'), (:'k1')) v (u)
  JOIN roles r ON r.tenant_id = :'tx' AND r.key = 'org_admin';
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES (:'k1', :'tx', :hash1);
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:'k1', :'tx', decode(repeat('5a', 32), 'hex'), now());

-- A full two-step sign-in by k1; the TOTP step must grow on each call.
CREATE TEMP SEQUENCE step_seq START 3000;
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
CREATE FUNCTION pg_temp.att() RETURNS text LANGUAGE sql AS $$
  -- In creation order: ids are time-ordered (uuidv7); created_at is backdated below.
  SELECT coalesce(string_agg(status, ',' ORDER BY id), '-') FROM clearance_attempts WHERE target_user_id = '00000000-0000-7000-8000-000000000d21'
$$;
CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;

-- ---------------------------------------------------------------------------
-- Not qualifying
-- ---------------------------------------------------------------------------
SELECT (pg_temp.sign_in(:'k1') IS NOT NULL)::text AS s0 \gset
SELECT pg_temp.assert_eq(:'s0'::text || ' ' || (SELECT count(*) FROM authentication_events) || ' ' || pg_temp.att(), 'true 0 -', 'no restrictions: nothing recorded');
INSERT INTO recovery_restrictions (id, tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
SELECT '00000000-0000-7000-8000-000000000d31', :'tx', :'k1', :'w1', 'reactivate', credential_epoch FROM users WHERE id = :'k1';
SELECT (pg_temp.sign_in(:'k1') IS NOT NULL)::text AS s1 \gset
SELECT pg_temp.assert_eq(:'s1'::text || ' ' || (SELECT count(*) FROM authentication_events) || ' ' || pg_temp.att(), 'true 0 -',
  'no email_verification_seconds: the sign-in succeeds, no attempt (fails closed)');
-- Synthetic and longer than any session (absolute_session_hours is at most 12), so the
-- session's absolute expiry decides the window.
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('email_verification_seconds', 86400, current_date, 'synthetic test value');
DELETE FROM notifications WHERE tenant_id = :'tx';

-- ---------------------------------------------------------------------------
-- A qualifying sign-in
-- ---------------------------------------------------------------------------
SELECT pg_temp.sign_in(:'k1') AS s2 \gset
SELECT id AS a1, session_id AS a1s FROM clearance_attempts WHERE target_user_id = :'k1' \gset
SELECT pg_temp.assert_eq((SELECT e.qualifies_for_clearance || '|' || e.method || '|' || (e.session_id = x.id) || '|' || (e.user_id = :'k1')
   FROM authentication_events e JOIN sessions x ON x.token_hash = sha256(convert_to(:'s2', 'UTF8'))), 'true|password|true|true', 'the authentication event names the new session');
SELECT pg_temp.assert_eq((SELECT c.status || '|' || (c.restriction_ids = ARRAY['00000000-0000-7000-8000-000000000d31'::uuid]) || '|' || c.email_changed_by_recovery
     || '|' || (c.credential_epoch = u.credential_epoch) || '|' || (c.expires_at = x.absolute_expires_at AND x.absolute_expires_at < c.created_at + interval '86400 seconds')
   FROM clearance_attempts c JOIN users u ON u.id = c.target_user_id JOIN sessions x ON x.id = c.session_id WHERE c.id = :'a1'),
  'pending|true|false|true|true', 'a pending attempt: the active set, no email recovery, the epoch, the window');
SELECT pg_temp.assert_eq((SELECT count(*) FROM recovery_restrictions WHERE target_user_id = :'k1' AND cleared_at IS NULL), 1::bigint, 'the restrictions stay');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'clearance.started' AND entity_id = :'k1'),
  jsonb_build_object('attempt_id', :'a1'::uuid, 'restriction_count', 1, 'email_changed_by_recovery', false)::text, 'clearance.started');
SELECT pg_temp.assert_eq((SELECT actor_type || ':' || (actor_user_id = :'k1') FROM audit_events WHERE action = 'clearance.started'), 'user:true', 'started by the target');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name || '=' || n.notification_type, ',' ORDER BY u.display_name) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.tenant_id = :'tx'),
  'K one=security.clearance_pending,W one=security.clearance_pending,W two=security.clearance_pending', 'the target and the admins are told; nobody twice');

-- ---------------------------------------------------------------------------
-- A second attempt supersedes the first and tells the admins
-- ---------------------------------------------------------------------------
DELETE FROM notifications WHERE tenant_id = :'tx';
SELECT pg_temp.sign_in(:'k1') AS s3 \gset
-- D-07 (10), 00111: a superseded attempt has its own status and event, not cancelled.
SELECT pg_temp.assert_eq(pg_temp.att(), 'superseded,pending', 'the older attempt is closed as superseded');
SELECT pg_temp.assert_eq((SELECT details ->> 'attempt_id' FROM audit_events WHERE action = 'clearance.superseded'), :'a1'::text, 'its closure is audited');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'clearance.cancelled'), 0::bigint, 'and is not a cancellation');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name, ',' ORDER BY u.display_name) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
   WHERE n.tenant_id = :'tx' AND n.notification_type = 'security.clearance_repeated'), 'W one,W two', 'the admins hear of the repeat; the target does not');

-- Rotation keeps the attempt on the new session.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s3') \gset
SELECT app.app_rotate_session() AS s3r \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT c.status || '|' || (x.token_hash = sha256(convert_to(:'s3r', 'UTF8'))) FROM clearance_attempts c JOIN sessions x ON x.id = c.session_id
   WHERE c.target_user_id = :'k1' AND c.status = 'pending'), 'pending|true', 'rotation moves the attempt to the new session');

-- Cancelling.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s3r') \gset
SELECT pg_temp.res(app.app_cancel_clearance_attempt()) || ' ' || pg_temp.res(app.app_cancel_clearance_attempt()) AS cn \gset
COMMIT;
SELECT pg_temp.assert_eq(:'cn'::text || ' ' || pg_temp.att(), 'done/- conflict/no_change superseded,cancelled', 'the user cancels once');

-- Ending the qualifying session invalidates the attempt.
SELECT pg_temp.sign_in(:'k1') AS s4 \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s4') \gset
SELECT app.app_sign_out();
COMMIT;
SELECT pg_temp.assert_eq(pg_temp.att() || ' ' || (SELECT details ->> 'cause' FROM audit_events WHERE action = 'clearance.invalidated' ORDER BY occurred_at DESC LIMIT 1),
  'superseded,cancelled,invalidated check_failed', 'signing out ends the attempt');

-- Lazy expiry.
SELECT pg_temp.sign_in(:'k1') AS s5 \gset
SET session_replication_role = replica;
UPDATE clearance_attempts SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE status = 'pending';
SET session_replication_role = origin;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s5') \gset
SELECT pg_temp.res(app.app_cancel_clearance_attempt()) AS ex \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ex'::text || ' ' || pg_temp.att() || ' ' || (SELECT actor_type FROM audit_events WHERE action = 'clearance.expired'),
  'conflict/no_change superseded,cancelled,invalidated,expired system', 'an attempt past its window expires when read');

-- A further recovery invalidates the attempt; the new attempt knows of the email recovery.
SELECT pg_temp.sign_in(:'k1') AS s6 \gset
-- 00108 (KL-24): a change_email restriction records the address it set.
INSERT INTO recovery_restrictions (tenant_id, target_user_id, actor_user_id, action, baseline_epoch, set_email)
SELECT :'tx', :'k1', :'w2', 'change_email', baseline_epoch, 'k1-set@example.test' FROM recovery_restrictions WHERE id = '00000000-0000-7000-8000-000000000d31';
SELECT pg_temp.assert_eq(pg_temp.att() || ' ' || (SELECT details ->> 'cause' FROM audit_events WHERE action = 'clearance.invalidated' ORDER BY occurred_at DESC LIMIT 1),
  'superseded,cancelled,invalidated,expired,invalidated recovery', 'a recovery ends the attempt');
SELECT pg_temp.sign_in(:'k1') AS s7 \gset
SELECT pg_temp.assert_eq((SELECT cardinality(restriction_ids) || '|' || email_changed_by_recovery FROM clearance_attempts WHERE status = 'pending'), '2|true', 'the new attempt holds both restrictions');

-- A credential change invalidates the attempt, and newer credentials do not qualify.
UPDATE password_credentials SET password_hash = :hash1 WHERE user_id = :'k1';
SELECT pg_temp.assert_eq((SELECT details ->> 'cause' FROM audit_events WHERE action = 'clearance.invalidated' ORDER BY occurred_at DESC LIMIT 1), 'credential_changed', 'a credential change ends the attempt');
SELECT count(*) AS before_n FROM clearance_attempts \gset
SELECT (pg_temp.sign_in(:'k1') IS NOT NULL)::text AS s8 \gset
SELECT pg_temp.assert_eq(:'s8'::text || ' ' || ((SELECT count(*) FROM clearance_attempts) - :before_n), 'true 0', 'a password newer than the baseline does not qualify');
SELECT pg_temp.assert_fails('UPDATE clearance_attempts SET status = ''pending''', 'ACB05', 'closed attempts do not reopen');

-- CX-D7e-2: the guard moves an attempt only to its own session's replacement.
UPDATE recovery_restrictions SET cleared_at = now(), cleared_by_auth_event_id = uuidv7() WHERE target_user_id = :'k1' AND cleared_at IS NULL;
INSERT INTO recovery_restrictions (tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
SELECT :'tx', :'k1', :'w1', 'reactivate', credential_epoch FROM users WHERE id = :'k1';
SELECT pg_temp.sign_in(:'k1') AS s9 \gset
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000d41', :'tx', :'w2', sha256('w2-session'::bytea), now() + interval '1 hour', now() + interval '2 hours', now()),
  ('00000000-0000-7000-8000-000000000d42', :'tx', :'k1', sha256('k1-other'::bytea), now() + interval '1 hour', now() + interval '3 hours', now());
SELECT pg_temp.assert_fails('UPDATE clearance_attempts SET session_id = ''00000000-0000-7000-8000-000000000d41'' WHERE status = ''pending''', 'ACB05',
  'an attempt cannot move to another user''s session');
SELECT pg_temp.assert_fails('UPDATE clearance_attempts SET session_id = ''00000000-0000-7000-8000-000000000d42'' WHERE status = ''pending''', 'ACB05',
  'an attempt cannot move to a session with another absolute expiry');

-- CX-D7e-2: a TOTP factor confirmed after the baseline does not qualify, though the password does.
UPDATE mfa_totp_factors SET confirmed_at = NULL WHERE user_id = :'k1';
UPDATE mfa_totp_factors SET confirmed_at = now() WHERE user_id = :'k1';
UPDATE recovery_restrictions SET cleared_at = now(), cleared_by_auth_event_id = uuidv7() WHERE target_user_id = :'k1' AND cleared_at IS NULL;
INSERT INTO recovery_restrictions (tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
SELECT :'tx', :'k1', :'w1', 'reactivate', p.set_epoch FROM password_credentials p WHERE p.user_id = :'k1';
SELECT pg_temp.assert_true((SELECT m.confirmed_epoch > r.baseline_epoch FROM mfa_totp_factors m, recovery_restrictions r
                             WHERE m.user_id = :'k1' AND r.target_user_id = :'k1' AND r.cleared_at IS NULL), 'fixture: the factor is newer than the baseline');
SELECT count(*) AS before_t FROM clearance_attempts \gset
SELECT (pg_temp.sign_in(:'k1') IS NOT NULL)::text AS s10 \gset
SELECT pg_temp.assert_eq(:'s10'::text || ' ' || ((SELECT count(*) FROM clearance_attempts) - :before_t), 'true 0', 'a TOTP factor newer than the baseline does not qualify');
