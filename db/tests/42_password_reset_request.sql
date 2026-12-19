-- P09 migration 00012: auth_request_password_reset (v16 section 11.6, specified then and built
-- with the mailer; U-14, owner answer A17 of 2026-12-10: outbox kind password_reset;
-- password_reset_seconds 3,600, A11). acube_auth only; returns nothing, so the caller learns
-- nothing about the account. Red first: before 00012 the function does not exist. Synthetic data only.
\set A '\'00000000-0000-7000-8000-00000000000a\''
\set a1 '\'00000000-0000-7000-8000-0000000000a1\''

SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
   WHERE has_function_privilege(r, 'app.auth_request_password_reset(text, text)', 'EXECUTE')), 'acube_auth', 'only acube_auth requests resets');

-- Configuration first: without the lifetime or a mailer key the function refuses for every input,
-- so the refusal says nothing about any account.
SET ROLE acube_auth;
SELECT pg_temp.assert_fails($$SELECT app.auth_request_password_reset('Asha@tenant-a.example', 'req-1')$$, 'ACB02', 'no lifetime: refused');
SELECT pg_temp.assert_fails($$SELECT app.auth_request_password_reset('nobody@example.test', 'req-1')$$, 'ACB02', 'no lifetime: refused for an unknown address too');
RESET ROLE;
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('password_reset_seconds', 3600, '2026-12-10', 'Owner approval A11 (test copy)');
SET ROLE acube_auth;
SELECT pg_temp.assert_fails($$SELECT app.auth_request_password_reset('Asha@tenant-a.example', 'req-1')$$, 'ACB02', 'no mailer key: refused');
RESET ROLE;
\i db/tests/_mailer_key.sql

-- An active account in an active company, matched by email (any case, spaces trimmed).
SET ROLE acube_auth;
SELECT app.auth_request_password_reset('  asha@TENANT-A.example ', 'req-2');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM password_reset_tokens WHERE user_id = :a1 AND used_at IS NULL
   AND expires_at - created_at = interval '3600 seconds'), 1::bigint, 'one reset token, valid for password_reset_seconds');
SELECT pg_temp.assert_eq((SELECT o.kind || ' ' || o.source_kind || ' ' || (o.source_id = t.id)::text || ' ' || (o.tenant_id = :A)::text
     FROM app.auth_email_outbox o JOIN password_reset_tokens t ON t.user_id = o.user_id WHERE o.user_id = :a1),
  'password_reset password_reset_token true true', 'the outbox row names its kind and its token');
SELECT pg_temp.assert_true((SELECT payload_ciphertext NOT IN (SELECT convert_to(x, 'UTF8') FROM unnest(ARRAY['', 'reset']) x)
   AND length(payload_ciphertext) > 64 FROM app.auth_email_outbox WHERE user_id = :a1), 'the token is stored encrypted');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || action || ' ' || entity_id::text || ' ' || coalesce(request_id, '-') FROM audit_events
   WHERE action = 'auth.password_reset_requested'),
  'unauthenticated auth.password_reset_requested 00000000-0000-7000-8000-0000000000a1 req-2', 'the request is audited without the identifier');

-- One outstanding reset: a second request writes nothing new.
SET ROLE acube_auth;
SELECT app.auth_request_password_reset('Asha@tenant-a.example', 'req-3');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM password_reset_tokens WHERE user_id = :a1), 1::bigint, 'no second token while one is outstanding');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE user_id = :a1), 1::bigint, 'no second email while one is outstanding');
-- Once it expires, a new request issues a new token.
UPDATE password_reset_tokens SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE user_id = :a1;
SET ROLE acube_auth;
SELECT app.auth_request_password_reset('Asha@tenant-a.example', 'req-4');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM password_reset_tokens WHERE user_id = :a1), 2::bigint, 'an expired reset allows a new one');

-- Matched by employee code too.
DELETE FROM app.auth_email_outbox; DELETE FROM password_reset_tokens;
SELECT lower(employee_code) AS code FROM employees WHERE user_id = :a1 \gset
SET ROLE acube_auth;
SELECT app.auth_request_password_reset(:'code', 'req-5');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM password_reset_tokens WHERE user_id = :a1), 1::bigint, 'an employee code matches');

-- Nothing for: an unknown identifier; a disabled or invited account; a suspended company; a
-- protected account whose current email was set by a recovery (11.17). The return is the same.
DELETE FROM app.auth_email_outbox; DELETE FROM password_reset_tokens;
SET ROLE acube_auth;
SELECT app.auth_request_password_reset('nobody@example.test', 'req-6');
SELECT app.auth_request_password_reset('', 'req-6');
SELECT app.auth_request_password_reset(NULL, 'req-6');
RESET ROLE;
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :a1;
SET ROLE acube_auth;
SELECT app.auth_request_password_reset('Asha@tenant-a.example', 'req-7');
RESET ROLE;
UPDATE users SET status = 'invited', disabled_at = NULL WHERE id = :a1;
SET ROLE acube_auth;
SELECT app.auth_request_password_reset('Asha@tenant-a.example', 'req-8');
RESET ROLE;
UPDATE users SET status = 'active', disabled_at = NULL WHERE id = :a1;
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = :A;
SET ROLE acube_auth;
SELECT app.auth_request_password_reset('Asha@tenant-a.example', 'req-9');
RESET ROLE;
UPDATE tenants SET status = 'active', suspended_at = NULL WHERE id = :A;
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-0000000000a9', :A, 'recoverer@tenant-a.example', 'Recoverer', 'active');
INSERT INTO recovery_restrictions (tenant_id, target_user_id, actor_user_id, action, baseline_epoch, set_email) VALUES
  (:A, :a1, '00000000-0000-7000-8000-0000000000a9', 'change_email', 0, 'a1-set@tenant-a.example');
SET ROLE acube_auth;
SELECT app.auth_request_password_reset('Asha@tenant-a.example', 'req-10');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM password_reset_tokens), 0::bigint, 'no token for any refused case');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox), 0::bigint, 'no email for any refused case');
-- An existing account is audited whatever its state, so a request for a disabled account or a
-- suspended company is visible to its company; an unknown identifier has no company and records
-- nothing (00008 design). The caller sees the same empty result in every case (CX-P09-2 #2).
SELECT pg_temp.assert_eq((SELECT string_agg(request_id, ',' ORDER BY request_id) FROM audit_events
   WHERE action = 'auth.password_reset_requested' AND request_id IN ('req-6', 'req-7', 'req-8', 'req-9', 'req-10')),
  'req-10,req-7,req-8,req-9', 'refused requests for an existing account are audited; an unknown identifier is not');
-- A restriction that did not change the email does not suppress the reset (restrictions are
-- immutable, so this uses company B's employee).
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-0000000000b9', '00000000-0000-7000-8000-00000000000b', 'recoverer@tenant-b.example', 'Recoverer B', 'active');
INSERT INTO recovery_restrictions (tenant_id, target_user_id, actor_user_id, action, baseline_epoch) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-0000000000b9', 'reset_authenticator', 0);
SET ROLE acube_auth;
SELECT app.auth_request_password_reset('bala@tenant-b.example', 'req-11');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM password_reset_tokens WHERE user_id = '00000000-0000-7000-8000-0000000000b1'), 1::bigint,
  'a restriction without an email change does not suppress');

-- Exactly one email is waiting for the mailer.
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'password_reset'), 1::bigint, 'one email to deliver');
