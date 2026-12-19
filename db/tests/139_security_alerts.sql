-- Migration 00117 (Z-09c1; owner decision D-08; KL-27): the security alerts. Thresholds are
-- platform settings (app.security_parameters); a missing one turns its alert off. Alerts carry no
-- secret or personal data: the event, the company and where to look.
-- * Lock starts in one company (password or two-step) reaching alert_lockouts within
--   alert_lockout_minutes: the company's admins, in the app and by email.
-- * Every platform admin lock start: the platform log (platform.security_alert).
-- * A person's exports past alert_daily_exports in a company day: the company's admins.
-- * Authorization denials by one user or address reaching alert_denials within
--   alert_denial_minutes (reported by the API): the company's admins.
-- * Unknown-account sign-ins from one address reaching alert_unknown_sign_ins within
--   alert_unknown_minutes: the platform log.
-- * Every tenant-binding refusal: the platform log, urgent.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set P1 '00000000-0000-7000-8000-000000000f01'
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES
  ('invitation_max_seconds', 604800, current_date, 'synthetic test value'),
  ('job_token_seconds', 3600, current_date, 'synthetic test value'),
  ('export_max_rows', 100, current_date, 'synthetic test value'),
  ('export_daily_starts', 10, current_date, 'synthetic test value'),
  ('export_file_seconds', 86400, current_date, 'synthetic test value'),
  ('alert_lockouts', 2, current_date, 'synthetic test value'),
  ('alert_lockout_minutes', 15, current_date, 'synthetic test value'),
  ('alert_denials', 2, current_date, 'synthetic test value'),
  ('alert_denial_minutes', 10, current_date, 'synthetic test value'),
  ('alert_unknown_sign_ins', 2, current_date, 'synthetic test value'),
  ('alert_unknown_minutes', 10, current_date, 'synthetic test value'),
  ('alert_daily_exports', 1, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES (:'P1', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'P1', sha256(convert_to(repeat('a1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('a1', 32), 'Tau', NULL, 'tau', 'TAU', 'Asia/Kolkata', 'p1@tau.example', 'P one') AS tp \gset
RESET ROLE;
SELECT first_admin_user_id AS p1 FROM tenants WHERE id = :'tp' \gset
UPDATE invitations SET accepted_at = now() WHERE user_id = :'p1';
UPDATE users SET status = 'active' WHERE id = :'p1';
UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = :'tp';

-- h1 holds HR (reports.export); u1 to u3 are employees with passwords.
\set h1 '00000000-0000-7000-8000-000000000f12'
\set u1 '00000000-0000-7000-8000-000000000f21'
\set u2 '00000000-0000-7000-8000-000000000f22'
\set u3 '00000000-0000-7000-8000-000000000f23'
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:'h1', :'tp', 'h1@tau.example', 'H one', 'active'), (:'u1', :'tp', 'u1@tau.example', 'Uma One', 'active'),
  (:'u2', :'tp', 'u2@tau.example', 'Uma Two', 'active'), (:'u3', :'tp', 'u3@tau.example', 'Uma Three', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
SELECT :'tp', :'h1', r.id, true, :'p1' FROM roles r WHERE r.tenant_id = :'tp' AND r.key = 'hr';
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES
  (:'u1', :'tp', '$argon2id$x'), (:'u2', :'tp', '$argon2id$x'), (:'u3', :'tp', '$argon2id$x');
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:'u3', :'tp', '\x00', now());
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'tp', :'h1', sha256(convert_to(repeat('c1', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'tp', :'u1', sha256(convert_to(repeat('c2', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());

CREATE TEMP VIEW alerts AS
  SELECT n.notification_type, n.recipient_user_id, n.title, n.link_path FROM notifications n
   WHERE n.tenant_id = :'tp' AND n.notification_type IN ('security.lockouts_alert', 'security.denials_alert', 'security.exports_alert');
CREATE TEMP VIEW platform_alerts AS
  SELECT e.details, e.target_tenant_id, e.platform_user_id FROM platform_audit_events e WHERE e.action = 'platform.security_alert';

-- 1. Lockouts: the first lock start is not an alert; the second within the window is, once, to
-- the company's admins only; extending a lock is not a new lock; a two-step lock counts too.
UPDATE password_credentials SET failed_attempts = 5, locked_until = now() + interval '15 minutes' WHERE user_id = :'u1';
SELECT pg_temp.assert_eq((SELECT count(*) FROM alerts), 0::bigint, 'one lockout is not an alert');
UPDATE password_credentials SET locked_until = now() + interval '30 minutes' WHERE user_id = :'u1';
SELECT pg_temp.assert_eq((SELECT count(*) FROM alerts), 0::bigint, 'extending a lock is not a new lockout');
UPDATE password_credentials SET locked_until = now() + interval '15 minutes' WHERE user_id = :'u2';
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type || '>' || recipient_user_id, ',') FROM alerts),
  'security.lockouts_alert>' || :'p1', 'the second lockout alerts the company''s admins');
SELECT pg_temp.assert_eq((SELECT link_path FROM alerts), '/audit', 'it says where to look');
SELECT pg_temp.assert_true((SELECT title !~ '(Uma|u1@|u2@)' FROM alerts), 'no person is named');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
  WHERE n.notification_type = 'security.lockouts_alert' AND d.channel = 'email' AND d.status = 'queued'), 1::bigint, 'and by email');
UPDATE mfa_totp_factors SET locked_until = now() + interval '15 minutes' WHERE user_id = :'u3';
SELECT pg_temp.assert_eq((SELECT count(*) FROM alerts WHERE notification_type = 'security.lockouts_alert'), 1::bigint,
  'a third lockout in the window raises no second alert');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.security_signals WHERE kind = 'lockout' AND tenant_id = :'tp'), 3::bigint,
  'the two-step lock is counted with the others');

-- 2. Every platform admin lock start reaches the platform log, without who.
UPDATE platform_users SET locked_until = now() + interval '15 minutes' WHERE id = :'P1';
UPDATE platform_users SET locked_until = now() + interval '30 minutes' WHERE id = :'P1';
UPDATE platform_users SET otp_locked_until = now() + interval '15 minutes' WHERE id = :'P1';
SELECT pg_temp.assert_eq((SELECT string_agg(details->>'kind', ',') FROM platform_alerts), 'platform_lockout,platform_lockout',
  'a platform password lock and a two-step lock, not an extension');
SELECT pg_temp.assert_true((SELECT bool_and(platform_user_id IS NULL AND details::text !~ 'ops1|Ops one') FROM platform_alerts), 'no one named');

-- 3. Exports: past alert_daily_exports (1) in a company day, once.
\set f1 '00000000-0000-7000-8000-000000000ff1'
\set f2 '00000000-0000-7000-8000-000000000ff2'
\set f3 '00000000-0000-7000-8000-000000000ff3'
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT outcome AS o1 FROM app.record_export('report', :'f1', 'headcount.csv', 'text/csv', 10, sha256('x'), 1, '{}') \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM alerts WHERE notification_type = 'security.exports_alert'), 0::bigint, 'one export is usual');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT outcome AS o2 FROM app.record_export('report', :'f2', 'leave.csv', 'text/csv', 10, sha256('x'), 1, '{}') \gset
SELECT outcome AS o3 FROM app.record_export('report', :'f3', 'movement.csv', 'text/csv', 10, sha256('x'), 1, '{}') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o1' || :'o2' || :'o3', 'okokok', 'the exports themselves go ahead');
SELECT pg_temp.assert_eq((SELECT string_agg(recipient_user_id::text, ',') FROM alerts WHERE notification_type = 'security.exports_alert'),
  :'p1'::text, 'the second export of the day alerts the admins, once');

-- 4. The API's reports: the functions are acube_auth's, never acube_app's.
SET ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT app.auth_record_denial(repeat('c2', 32), '198.51.100.7')$$, '42501', 'not the app''s');
SELECT pg_temp.assert_fails($$SELECT app.notify_in('00000000-0000-7000-8000-000000000001', 'security.lockouts_alert', NULL, NULL, '{}', true)$$, '42501',
  'notify_in is internal');
RESET ROLE;
SET ROLE acube_auth;
SELECT app.auth_record_denial(repeat('c2', 32), '198.51.100.7');
SELECT app.auth_record_denial(repeat('ff', 32), '198.51.100.7');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM alerts WHERE notification_type = 'security.denials_alert'), 0::bigint,
  'one denial is not an alert, and an unknown session is not counted');
SET ROLE acube_auth;
SELECT app.auth_record_denial(repeat('c2', 32), '198.51.100.8');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM alerts WHERE notification_type = 'security.denials_alert'), 1::bigint,
  'the second denial by one user alerts the admins');
SELECT pg_temp.assert_true((SELECT bool_and(subject !~ '198\.51') FROM app.security_signals), 'addresses are kept hashed');

SET ROLE acube_auth;
SELECT app.auth_record_unknown_sign_in('203.0.113.9');
SELECT app.auth_record_unknown_sign_in('203.0.113.10');
SELECT app.auth_record_unknown_sign_in('203.0.113.9');
SELECT app.auth_record_unknown_sign_in('203.0.113.9');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT string_agg(details->>'kind' || ':' || (details->>'count'), ',') FROM platform_alerts WHERE details->>'kind' = 'unknown_sign_ins'),
  'unknown_sign_ins:2', 'unknown-account sign-ins from one address, once');
SELECT pg_temp.assert_true((SELECT bool_and(details::text !~ '203\.0\.113') FROM platform_alerts), 'the address is not in the log');

SET ROLE acube_auth;
SELECT app.auth_record_binding_refusal(repeat('c2', 32));
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT (details->>'urgent') || ':' || target_tenant_id FROM platform_alerts WHERE details->>'kind' = 'tenant_binding_refused'),
  'true:' || :'tp', 'a tenant-binding refusal is urgent and names the company');

-- The platform console counts the alerts of the last 24 hours and the urgent ones.
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT alerts_24h || ' ' || urgent_alerts_24h FROM app.platform_security_posture(repeat('a1', 32))), '4 1',
  'two platform lockouts, the unknown sign-ins and the urgent binding refusal');
RESET ROLE;

-- 5. A missing threshold turns its alert off.
DELETE FROM app.security_parameters WHERE key = 'alert_lockouts';
DELETE FROM app.security_signals WHERE kind = 'lockout'; -- with a threshold of 2, these two would alert again
UPDATE password_credentials SET locked_until = now() - interval '1 minute' WHERE user_id IN (:'u1', :'u2');
UPDATE password_credentials SET locked_until = now() + interval '15 minutes' WHERE user_id IN (:'u1', :'u2');
SELECT pg_temp.assert_eq((SELECT count(*) FROM alerts WHERE notification_type = 'security.lockouts_alert'), 1::bigint, 'no threshold, no alert');
