-- Prompt 06 migration 00009, unit D7f: recovery clearance Step B (design v16 section 11.17;
-- r5 D.3 #16, #32, #33, D.8, E.2 #9, E.3 #4-#5; decision IMP-025).
-- * Only the qualifying session acts, on the bound user only.
-- * No recovery email change: a single-use token to the current email; confirming clears every
--   restriction in the attempt's set. Confirming the current address is refused otherwise.
-- * After a recovery email change: a token to a new address that differs from the current one
--   and from every address a recovery set; a taken or invalid address gets the generic error.
-- * email_verification_seconds missing: ACB02.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000e01', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000e01', sha256(convert_to(repeat('9c', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9c', 32), 'Sigma', NULL, 'sigma', 'SIG', 'Asia/Kolkata', 'v1@sigma.example', 'V one') AS tx \gset
RESET ROLE;
SELECT first_admin_user_id AS v1 FROM tenants WHERE id = :'tx' \gset
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c3', 32), 'UTF8')) WHERE user_id = :'v1';
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c3', 32), :hash1, NULL, NULL) IS NOT NULL AS acc0 \gset
RESET ROLE;
\set v2 '00000000-0000-7000-8000-000000000e12'
\set m1 '00000000-0000-7000-8000-000000000e21'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'v2', :'tx', 'v2@sigma.example', 'V two', 'active'),
  ('00000000-0000-7000-8000-000000000e13', :'tx', ' spaced@sigma.example ', 'Spaced', 'active'),
  (:'m1', :'tx', 'm1@sigma.example', 'M one', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tx', v.u::uuid, r.id, true, :'v1' FROM (VALUES (:'v2'), (:'m1')) v (u)
  JOIN roles r ON r.tenant_id = :'tx' AND r.key = 'org_admin';
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES (:'m1', :'tx', :hash1);
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:'m1', :'tx', decode(repeat('5a', 32), 'hex'), now());
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('email_verification_seconds', 3600, current_date, 'synthetic test value');

CREATE TEMP SEQUENCE step_seq START 4000;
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
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;
-- The raw token reaches only the encrypted outbox; the test gives the newest token a known
-- value in the real format (64 lowercase hex characters, app.token_hash).
CREATE FUNCTION pg_temp.set_token(p_raw text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE email_verification_tokens SET token_hash = sha256(convert_to(p_raw, 'UTF8'))
   WHERE id = (SELECT id FROM email_verification_tokens ORDER BY id DESC LIMIT 1);
END
$$;
-- m1 signs in once before any restriction: that session never qualifies.
SELECT pg_temp.sign_in(:'m1') AS s0 \gset
INSERT INTO recovery_restrictions (id, tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
SELECT '00000000-0000-7000-8000-000000000e31', :'tx', :'m1', :'v1', 'reactivate', credential_epoch FROM users WHERE id = :'m1';
SELECT pg_temp.sign_in(:'m1') AS s1 \gset
SELECT id AS a1, auth_event_id AS e1 FROM clearance_attempts WHERE target_user_id = :'m1' AND status = 'pending' \gset
DELETE FROM notifications WHERE tenant_id = :'tx';

-- ---------------------------------------------------------------------------
-- Confirming the current email
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s0') \gset
SELECT pg_temp.assert_fails('SELECT app.app_request_email_confirmation()', 'ACB04', 'another session of the user cannot act');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s1') \gset
SELECT pg_temp.assert_fails('SELECT app.app_request_email_change(''new@sigma.example'')', 'ACB04', 'no recovery changed the email: the change path is refused');
SELECT pg_temp.res(app.app_request_email_confirmation()) AS rq1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rq1'::text || ' ' || (SELECT count(*) FROM app.auth_email_outbox WHERE user_id = :'m1' AND kind = 'email_confirmation')
  || ' ' || (SELECT kind || '|' || email || '|' || (attempt_id = :'a1') || '|' || (expires_at = created_at + interval '3600 seconds') FROM email_verification_tokens),
  'done/- 1 email_confirmation|m1@sigma.example|true|true', 'a token for the current email goes to the outbox');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'clearance.email_requested'),
  jsonb_build_object('attempt_id', :'a1'::uuid, 'kind', 'email_confirmation')::text, 'clearance.email_requested');
SELECT pg_temp.set_token(repeat('e1', 32));
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s1') \gset
SELECT pg_temp.res(app.app_request_email_confirmation()) AS rq2 \gset
COMMIT;
SELECT pg_temp.set_token(repeat('e2', 32));
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s0') \gset
SELECT pg_temp.assert_fails('SELECT app.app_confirm_email(repeat(''e2'', 32))', 'ACB04', 'the right token from another session');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s1') \gset
SELECT pg_temp.assert_fails('SELECT app.app_confirm_email(repeat(''e1'', 32))', 'ACB04', 'a superseded token is dead');
SELECT pg_temp.assert_fails('SELECT app.app_confirm_email(repeat(''e3'', 32))', 'ACB04', 'an unknown token');
SELECT pg_temp.assert_fails('SELECT app.app_confirm_email_change(repeat(''e2'', 32))', 'ACB04', 'the wrong confirmation function');
SELECT pg_temp.res(app.app_confirm_email(repeat('e2', 32))) AS cf \gset
COMMIT;
SELECT pg_temp.assert_eq(:'cf'::text || ' ' || (SELECT status FROM clearance_attempts WHERE id = :'a1')
  || ' ' || (SELECT bool_and(cleared_at IS NOT NULL AND cleared_by_auth_event_id = :'e1') FROM recovery_restrictions WHERE target_user_id = :'m1'),
  'done/- completed true', 'confirmation clears every restriction, naming the qualifying sign-in');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'clearance.completed'),
  jsonb_build_object('attempt_id', :'a1'::uuid, 'cleared_restriction_ids', jsonb_build_array('00000000-0000-7000-8000-000000000e31'))::text, 'clearance.completed');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name, ',' ORDER BY u.display_name) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
   WHERE n.tenant_id = :'tx' AND n.notification_type = 'security.clearance_completed'), 'M one,V one,V two', 'the target and the admins are told once each');
SELECT pg_temp.assert_eq((SELECT count(*) FROM email_verification_tokens WHERE used_at IS NULL AND revoked_at IS NULL), 0::bigint, 'no live token remains');
SELECT pg_temp.assert_eq((SELECT string_agg(CASE WHEN used_at IS NOT NULL THEN 'used' ELSE 'revoked' END, ',' ORDER BY id) FROM email_verification_tokens WHERE attempt_id = :'a1'),
  'revoked,used', 'the superseded token was revoked; the confirming token was used');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s1') \gset
SELECT pg_temp.assert_fails('SELECT app.app_confirm_email(repeat(''e2'', 32))', 'ACB04', 'a used token');
SELECT pg_temp.assert_fails('SELECT app.app_request_email_confirmation()', 'ACB04', 'no pending attempt after clearance');
COMMIT;

-- ---------------------------------------------------------------------------
-- After a recovery email change
-- ---------------------------------------------------------------------------
SET session_replication_role = replica;
INSERT INTO account_action_requests (id, tenant_id, actor_user_id, target_user_id, action, change, target_rights_digest, status, decided_by, decided_at)
VALUES ('00000000-0000-7000-8000-000000000e41', :'tx', :'v2', :'m1', 'change_email', '{"email":"Old-Recovered@sigma.example"}', decode(repeat('00', 32), 'hex'), 'approved', :'v1', now());
SET session_replication_role = origin;
-- 00108 (KL-24): the restriction keeps the address the recovery set; Step B reads it there.
INSERT INTO recovery_restrictions (id, tenant_id, target_user_id, actor_user_id, account_action_request_id, action, baseline_epoch, set_email)
SELECT '00000000-0000-7000-8000-000000000e32', :'tx', :'m1', :'v2', '00000000-0000-7000-8000-000000000e41', 'change_email', credential_epoch,
       'Old-Recovered@sigma.example' FROM users WHERE id = :'m1';
SELECT pg_temp.sign_in(:'m1') AS s2 \gset
SELECT id AS a2 FROM clearance_attempts WHERE target_user_id = :'m1' AND status = 'pending' \gset
SELECT pg_temp.assert_eq((SELECT email_changed_by_recovery FROM clearance_attempts WHERE id = :'a2')::text, 'true', 'the attempt knows of the email recovery');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s2') \gset
SELECT pg_temp.assert_fails('SELECT app.app_request_email_confirmation()', 'ACB04', 'confirming the current address is refused');
SELECT pg_temp.assert_fails('SELECT app.app_request_email_change(''not an email'')', '22023', 'an invalid address');
SELECT pg_temp.assert_fails('SELECT app.app_request_email_change(''M1@sigma.example'')', '22023', 'the current address');
SELECT pg_temp.assert_fails('SELECT app.app_request_email_change(''v2@sigma.example'')', '22023', 'a taken address: the generic error');
SELECT pg_temp.assert_fails('SELECT app.app_request_email_change(''old-recovered@SIGMA.example'')', '22023', 'an address a recovery set');
SELECT pg_temp.assert_fails('SELECT app.app_request_email_change(''spaced@sigma.example'')', '22023', 'an address held with surrounding spaces (CX-D7f-2)');
SELECT pg_temp.res(app.app_request_email_change(' m1-new@sigma.example ')) AS rc \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rc'::text || ' ' || (SELECT count(*) FROM app.auth_email_outbox WHERE user_id = :'m1' AND kind = 'email_change_confirmation')
  || ' ' || (SELECT kind || '|' || email FROM email_verification_tokens WHERE attempt_id = :'a2'), 'done/- 1 email_change_confirmation|m1-new@sigma.example',
  'a token for the new address');
SELECT pg_temp.set_token(repeat('e4', 32));
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s2') \gset
SELECT pg_temp.assert_fails('SELECT app.app_confirm_email(repeat(''e4'', 32))', 'ACB04', 'the change token does not confirm the current email');
SELECT pg_temp.res(app.app_confirm_email_change(repeat('e4', 32))) AS cc \gset
COMMIT;
SELECT pg_temp.assert_eq(:'cc'::text || ' ' || (SELECT email FROM users WHERE id = :'m1') || ' ' || (SELECT status FROM clearance_attempts WHERE id = :'a2')
  || ' ' || (SELECT count(*) FROM recovery_restrictions WHERE target_user_id = :'m1' AND cleared_at IS NULL),
  'done/- m1-new@sigma.example completed 0', 'the email changes and the restrictions clear');
SELECT pg_temp.assert_eq((SELECT actor_type || '|' || (actor_user_id = :'m1') || '|' || details::text FROM audit_events WHERE action = 'user.email_changed'),
  'user|true|{"request_id": null}', 'user.email_changed, without an address');

-- ---------------------------------------------------------------------------
-- No approved lifetime
-- ---------------------------------------------------------------------------
INSERT INTO recovery_restrictions (tenant_id, target_user_id, actor_user_id, action, baseline_epoch)
SELECT :'tx', :'m1', :'v1', 'reactivate', credential_epoch FROM users WHERE id = :'m1';
SELECT pg_temp.sign_in(:'m1') AS s3 \gset
DELETE FROM app.security_parameters WHERE key = 'email_verification_seconds';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(:'s3') \gset
SELECT pg_temp.assert_fails('SELECT app.app_request_email_confirmation()', 'ACB02', 'no email_verification_seconds: not available');
COMMIT;
SELECT pg_temp.assert_fails('UPDATE email_verification_tokens SET email = ''x@y.example''', 'ACB05', 'tokens are immutable');
