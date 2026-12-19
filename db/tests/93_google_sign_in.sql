-- Migration 00069 (IMP-148, AUTH-002 and AUTH-003; BR-AUTH-001, BR-AUTH-003): Google sign-in.
-- The company switch google_sign_in_allowed (default on) hides every Google path of a company
-- that turns it off. An invitation accepted with Google needs the verified Google email to be
-- the invitation's email (any case). A link records the email at link and tells the person; an
-- unlink needs re-authentication and a password, revokes the person's other sessions and tells
-- them. Another company is never reached. Red first: before 00069 none of this exists.
-- Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''
\set b1 '''00000000-0000-7000-8000-0000000000b1'''
\set g1 '''00000000-0000-7000-8000-000000009301'''
\set g2 '''00000000-0000-7000-8000-000000009302'''
\set g3 '''00000000-0000-7000-8000-000000009303'''
\set gsid '''00000000-0000-7000-8000-000000009311'''
\set ISS '''https://accounts.google.com'''

-- g1, g2 and g3 are invited to Tenant A. g3 already accepted with Google and has no password,
-- with a session (token 64 x 'c') and a second session (64 x 'd').
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:g1, :A, 'Gita.G@tenant-a.example', 'Gita G', 'invited'),
  (:g2, :A, 'gopal@tenant-a.example', 'Gopal G', 'invited'),
  (:g3, :A, 'gauri@tenant-a.example', 'Gauri G', 'active');
INSERT INTO invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at) VALUES
  (:A, :g1, app.token_hash(repeat('91', 32)), :a1, now() + interval '2 days'),
  (:A, :g2, app.token_hash(repeat('92', 32)), :a1, now() + interval '2 days');
INSERT INTO external_identities (tenant_id, user_id, issuer, subject, email_at_link) VALUES
  (:A, :g3, :ISS, 'google-subject-g3', 'gauri@tenant-a.example');
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:gsid, :A, :g3, sha256(convert_to(repeat('c', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000009312', :A, :g3, sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
-- Asha (a1) has a second session (64 x 'e'), so an unlink can be seen to revoke it.
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000009313', :A, :a1, sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- Runs one statement as acube_app bound to a session, and commits it (the caller's own
-- transaction). Returns the value, or 'error <SQLSTATE>'.
CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query INTO v;
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;

-- 00106 (D-36b): each company lists its own domain; test 128 covers the list itself.
UPDATE organization_settings SET google_sign_in_domains = '{tenant-a.example}' WHERE tenant_id = :A;
UPDATE organization_settings SET google_sign_in_domains = '{tenant-b.example}' WHERE tenant_id = :B;

-- 1. The company switch: on by default, for every company.
SELECT pg_temp.assert_eq((SELECT string_agg(google_sign_in_allowed::text, ',' ORDER BY tenant_id) FROM organization_settings), 'true,true',
  'Google sign-in is allowed by default (recorded default)');

-- 2. Sign-in lookup: a linked identity is found; another company's switch hides only its own.
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT user_id::text FROM app.find_google_account(:ISS, 'google-subject-b', 'bala@tenant-b.example', 'tenant-b.example')), :b1, 'Tenant B''s linked identity is found');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_google_account(:ISS, 'no-such-subject', 'bala@tenant-b.example', 'tenant-b.example')), 0::bigint, 'an unknown identity is not found');
RESET ROLE;
UPDATE organization_settings SET google_sign_in_allowed = false WHERE tenant_id = :B;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_google_account(:ISS, 'google-subject-b', 'bala@tenant-b.example', 'tenant-b.example')), 0::bigint, 'switch off: Tenant B''s identity signs in no more');
SELECT pg_temp.assert_eq((SELECT user_id::text FROM app.find_google_account(:ISS, 'google-subject-g3', 'gauri@tenant-a.example', 'tenant-a.example')), :g3, 'Tenant A is unaffected');
RESET ROLE;
UPDATE organization_settings SET google_sign_in_allowed = true WHERE tenant_id = :B;

-- 3. Inspecting an invitation offers Google only while the company allows it.
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT array_to_string(sign_in_methods, ',') FROM app.auth_inspect_invitation(repeat('91', 32))), 'password,google', 'Google is offered');
RESET ROLE;
UPDATE organization_settings SET google_sign_in_allowed = false WHERE tenant_id = :A;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT array_to_string(sign_in_methods, ',') FROM app.auth_inspect_invitation(repeat('91', 32))), 'password', 'switch off: Google is not offered');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_invitation_google_context(repeat('91', 32))), 0::bigint, 'switch off: no Google acceptance context');
SELECT pg_temp.assert_eq(app.auth_accept_invitation_google(repeat('91', 32), :ISS, 'google-subject-g1', 'gita.g@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(:g1, 'google', '-', 'link_google', pg_temp.gctx(:ISS, 'google-subject-g1')), NULL, NULL), NULL::text, 'switch off: Google acceptance is refused');
RESET ROLE;
UPDATE organization_settings SET google_sign_in_allowed = true WHERE tenant_id = :A;

-- 4. Google acceptance needs the invitation's email (any case); a domain match is not enough.
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT user_id::text || ' ' || email FROM app.auth_invitation_google_context(repeat('91', 32))),
  :g1 || ' Gita.G@tenant-a.example', 'the acceptance context names the invitee and email');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_invitation_google_context(repeat('9f', 32))), 0::bigint, 'an unknown invitation has no context');
SELECT pg_temp.assert_eq(app.auth_accept_invitation_google(repeat('91', 32), :ISS, 'google-subject-g1', 'someone.else@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(:g1, 'google', '-', 'link_google', pg_temp.gctx(:ISS, 'google-subject-g1')), NULL, NULL), NULL::text,
  'another address at the same domain is refused (AUTH-003)');
SELECT pg_temp.assert_eq(app.auth_accept_invitation_google(repeat('91', 32), :ISS, 'google-subject-g1', NULL, 'tenant-a.example',
  pg_temp.asrt(:g1, 'google', '-', 'link_google', pg_temp.gctx(:ISS, 'google-subject-g1')), NULL, NULL), NULL::text,
  'no email is refused');
SELECT pg_temp.assert_eq(app.auth_accept_invitation_google(repeat('92', 32), :ISS, 'google-subject-b', 'gopal@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(:g2, 'google', '-', 'link_google', pg_temp.gctx(:ISS, 'google-subject-b')), NULL, NULL), NULL::text,
  'an identity linked in another company is refused');
SELECT pg_temp.assert_true(app.auth_accept_invitation_google(repeat('91', 32), :ISS, 'google-subject-g1', 'gita.g@TENANT-A.example', 'tenant-a.example',
  pg_temp.asrt(:g1, 'google', '-', 'link_google', pg_temp.gctx(:ISS, 'google-subject-g1')), NULL, NULL) ~ '^[0-9a-f]{64}$',
  'the invitation''s email in another case is accepted');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT status || ' ' || x.email_at_link FROM users u JOIN external_identities x ON x.user_id = u.id WHERE u.id = :g1),
  'active gita.g@TENANT-A.example', 'Gita is active, linked, with the email at link');
SELECT pg_temp.assert_eq((SELECT count(*) FROM users WHERE id = :g2 AND status = 'invited'), 1::bigint, 'Gopal is still invited');

-- 5. Linking from a signed-in session records the email at link, audits and tells the person.
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), format($q$SELECT app.app_link_google(%L, 'google-subject-b', 'x@tenant-a.example', 'tenant-a.example', NULL)::text$q$, :ISS)),
  'false', 'Asha cannot take Tenant B''s identity');
UPDATE organization_settings SET google_sign_in_allowed = false WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), format($q$SELECT app.app_link_google(%L, 'google-subject-a1', 'asha.g@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(%L, 'google', '-', 'link_google', pg_temp.gctx(%L, 'google-subject-a1')))::text$q$, :ISS, :a1, :ISS)), 'false', 'switch off: no link');
UPDATE organization_settings SET google_sign_in_allowed = true WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), format($q$SELECT app.app_link_google(%L, 'google-subject-a1', 'asha.g@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(%L, 'google', '-', 'link_google', pg_temp.gctx(%L, 'google-subject-a1')))::text$q$, :ISS, :a1, :ISS)), 'true', 'Asha links her Google account');
SELECT pg_temp.assert_eq((SELECT email_at_link FROM external_identities WHERE user_id = :a1), 'asha.g@tenant-a.example', 'the email at link is kept');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :A AND action = 'auth.identity_linked' AND entity_id = :a1), 1::bigint, 'the link is audited');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :a1 AND notification_type = 'security.google_linked'), 1::bigint,
  'Asha is told her account was linked');
SELECT pg_temp.assert_eq((SELECT mandatory::text || ' ' || category FROM app.notification_types WHERE notification_type = 'security.google_linked'), 'true system',
  'the link notice is a mandatory email');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), 'SELECT count(*)::text FROM external_identities'), '1', 'Asha reads only her own identity');

-- 6. Unlinking: re-authentication, then a password must remain.
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), 'SELECT app.app_unlink_google(NULL)'), 'refused', 'no re-authentication: refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), format($q$SELECT app.app_unlink_google(pg_temp.asrt(%L, 'password', pg_temp.pw_cv(%L), 'reauth', %L))$q$,
  :a1, :a1, '00000000-0000-7000-8000-000000009313')), 'refused', 'a re-authentication for another session: refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('c', 64), format($q$SELECT app.app_unlink_google(pg_temp.asrt(%L, 'password', '0', 'reauth', %L))$q$,
  :g3, :gsid)), 'refused', 'Gauri has no password to re-authenticate with');
-- Gauri, with a confirmed authenticator and no password, re-authenticates with it: still the last method.
INSERT INTO mfa_totp_factors (user_id, tenant_id, secret_ciphertext, confirmed_at) VALUES (:g3, :A, decode(repeat('5a', 32), 'hex'), now());
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('c', 64), format($q$SELECT app.app_unlink_google(pg_temp.asrt(%L, 'totp', pg_temp.totp_cv(%L), 'reauth', %L || ':1001'))$q$,
  :g3, :g3, :gsid)), 'last_method', 'Google is Gauri''s only sign-in method: kept');
SELECT pg_temp.assert_eq((SELECT count(*) FROM external_identities WHERE user_id = :g3), 1::bigint, 'Gauri stays linked');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), 'DELETE FROM external_identities RETURNING 1'), 'error 42501', 'the application cannot delete an identity directly');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), format($q$SELECT app.app_unlink_google(pg_temp.asrt(%L, 'password', pg_temp.pw_cv(%L), 'reauth', %L))$q$,
  :a1, :a1, '00000000-0000-7000-8000-0000000000a6')), 'unlinked', 'Asha unlinks with her password');
SELECT pg_temp.assert_eq((SELECT count(*) FROM external_identities WHERE user_id = :a1), 0::bigint, 'the identity is removed');
SELECT pg_temp.assert_eq((SELECT string_agg(id::text || ':' || (revoked_at IS NULL)::text, ',' ORDER BY id) FROM sessions WHERE user_id = :a1),
  '00000000-0000-7000-8000-0000000000a6:true,00000000-0000-7000-8000-000000009313:false', 'her other sessions end; this one stays');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :A AND action = 'auth.identity_unlinked' AND entity_id = :a1), 1::bigint, 'the unlink is audited');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :a1 AND notification_type = 'security.google_unlinked'), 1::bigint,
  'Asha is told her account was unlinked');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('a', 64), format($q$SELECT app.app_unlink_google(pg_temp.asrt(%L, 'password', pg_temp.pw_cv(%L), 'reauth', %L))$q$,
  :a1, :a1, '00000000-0000-7000-8000-0000000000a6')), 'not_linked', 'nothing left to unlink');
-- Tenant B's identity is untouched by anything above.
SELECT pg_temp.assert_eq((SELECT count(*) FROM external_identities WHERE tenant_id = :B), 1::bigint, 'Tenant B''s identity is untouched');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('b', 64), 'SELECT count(*)::text FROM notifications WHERE notification_type LIKE ''security.google%'''), '0',
  'Tenant B sees none of Tenant A''s notices');

-- 7. The catalogue: the new functions are each granted to exactly one runtime role.
SELECT pg_temp.assert_eq((SELECT has_function_privilege('acube_auth', 'app.auth_invitation_google_context(text)', 'EXECUTE')::text
  || has_function_privilege('acube_app', 'app.auth_invitation_google_context(text)', 'EXECUTE')::text
  || has_function_privilege('acube_app', 'app.app_unlink_google(app.assertion)', 'EXECUTE')::text
  || has_function_privilege('acube_auth', 'app.app_unlink_google(app.assertion)', 'EXECUTE')::text), 'truefalsetruefalse', 'grants');
