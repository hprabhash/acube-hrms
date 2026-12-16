-- +goose Up
-- IMP-148 (AUTH-002, AUTH-003; BR-AUTH-001, BR-AUTH-003, X-12): Google sign-in.
--
-- 1. organization_settings.google_sign_in_allowed: the company's switch, on by default (a
--    recorded default). Off, the company's people neither sign in nor accept an invitation with
--    Google, inspecting an invitation does not offer it, and nobody links an account.
-- 2. app.find_external_identity: an identity of a company whose switch is off is not found.
-- 3. app.auth_invitation_google_context and app.auth_accept_invitation_google: a Google
--    acceptance needs the verified Google email to be the invitation's email, ignoring case (a
--    recorded security default). A matching domain is never enough (AUTH-003).
-- 4. app.app_link_google keeps the email at link and tells the person (a mandatory email,
--    security.google_linked). app.app_unlink_google needs re-authentication and a password, so
--    Google is never the last method removed; it revokes the person's other sessions (sessions
--    do not record how they began) and tells them (security.google_unlinked).
-- 5. The audit action auth.identity_unlinked, written by the database.
-- Nothing here grants access: an identity is linked only through an invitation or a signed-in,
-- re-authenticated session, and the key is the issuer and subject, never the email.

INSERT INTO app.database_audit_actions (action) VALUES ('auth.identity_unlinked');
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (43, 'security.google_linked', 'system', 'Google sign-in was set up for you', '/me/profile/security', true, true, 'Security', 'Google account linked',
     'When someone links a Google account to their sign-in',
     'A Google account was linked to your sign-in', 'Hi {first_name}, a Google account was linked to your {company} sign-in. If this was not you, contact your administrator.'),
  (44, 'security.google_unlinked', 'system', 'Google sign-in was removed for you', '/me/profile/security', true, true, 'Security', 'Google account unlinked',
     'When someone unlinks the Google account from their sign-in',
     'A Google account was unlinked from your sign-in', 'Hi {first_name}, the Google account was unlinked from your {company} sign-in. If this was not you, contact your administrator.');

-- Rule 1.
ALTER TABLE organization_settings ADD COLUMN google_sign_in_allowed boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN organization_settings.google_sign_in_allowed IS 'Whether the company''s people may sign in, accept an invitation and link an account with Google (IMP-148; default on, a recorded default). Google never grants access by email domain (AUTH-003).';

-- Rule 2.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.find_external_identity(p_issuer text, p_subject text)
RETURNS TABLE (user_id uuid, linked_epoch bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT x.user_id, x.linked_epoch
    FROM public.external_identities x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
    JOIN public.organization_settings o ON o.tenant_id = x.tenant_id AND o.google_sign_in_allowed
   WHERE x.issuer = p_issuer AND x.subject = p_subject
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_inspect_invitation(p_token text)
RETURNS TABLE (organization_name text, email text, display_name text, expires_at timestamptz, sign_in_methods text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT t.name, u.email, u.display_name, i.expires_at,
         CASE WHEN coalesce(o.google_sign_in_allowed, false) THEN ARRAY['password', 'google'] ELSE ARRAY['password'] END
    FROM app.find_open_invitation(p_token) i
    JOIN public.users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id
    JOIN public.tenants t ON t.id = i.tenant_id
    LEFT JOIN public.organization_settings o ON o.tenant_id = i.tenant_id
   WHERE i.id IS NOT NULL
$$;
-- +goose StatementEnd

-- Rule 3. The invitee and email an accept_invitation start is for, while the company allows Google.
-- +goose StatementBegin
CREATE FUNCTION app.auth_invitation_google_context(p_token text)
RETURNS TABLE (user_id uuid, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.user_id, u.email
    FROM app.find_open_invitation(p_token) i
    JOIN public.users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id
    JOIN public.organization_settings o ON o.tenant_id = i.tenant_id AND o.google_sign_in_allowed
   WHERE i.id IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.auth_invitation_google_context(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_invitation_google_context(text) TO acube_auth;
COMMENT ON FUNCTION app.auth_invitation_google_context(text) IS 'The invitee and invitation email for a Google acceptance (IMP-148), only while the company allows Google sign-in.';

DROP FUNCTION app.auth_accept_invitation_google(text, text, text, app.assertion, inet, text);
-- +goose StatementBegin
CREATE FUNCTION app.auth_accept_invitation_google(p_token text, p_issuer text, p_subject text, p_email text, p_assertion app.assertion,
                                                  p_ip inet, p_user_agent text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE i public.invitations; v record; ns record; u_email text;
BEGIN
  IF p_issuer IS NULL OR p_issuer !~ '^https://[^\s|]{1,250}$' OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255
     OR p_email IS NULL OR length(p_email) NOT BETWEEN 3 AND 320 THEN
    RETURN NULL;
  END IF;
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(i.tenant_id);
  i := app.find_open_invitation(p_token);
  SELECT u.email INTO u_email FROM public.users u WHERE u.tenant_id = i.tenant_id AND u.id = i.user_id;
  IF i.id IS NULL
     OR lower(u_email) IS DISTINCT FROM lower(p_email)
     OR NOT EXISTS (SELECT 1 FROM public.organization_settings o WHERE o.tenant_id = i.tenant_id AND o.google_sign_in_allowed)
     OR EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = i.user_id AND m.confirmed_at IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.external_identities x WHERE x.issuer = p_issuer AND x.subject = p_subject) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'link_google', i.user_id, app.google_ctx(p_issuer, p_subject), false);
  IF NOT v.ok THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.invitations x WHERE x.id = i.id FOR UPDATE;
  PERFORM app.recheck_invitee_grants(i.tenant_id, i.user_id, i.id);
  INSERT INTO public.external_identities (tenant_id, user_id, issuer, subject, email_at_link) VALUES (i.tenant_id, i.user_id, p_issuer, p_subject, p_email);
  UPDATE public.users u SET status = 'active' WHERE u.tenant_id = i.tenant_id AND u.id = i.user_id;
  UPDATE public.invitations x SET accepted_at = now() WHERE x.id = i.id;
  SELECT * INTO ns FROM app.create_session(i.tenant_id, i.user_id, false, NULL, p_ip, p_user_agent);
  PERFORM app.write_audit(i.tenant_id, 'user', i.user_id, 'auth.invitation_accepted', 'user', i.user_id, '{"method": "google"}');
  RETURN ns.token;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.auth_accept_invitation_google(text, text, text, text, app.assertion, inet, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_accept_invitation_google(text, text, text, text, app.assertion, inet, text) TO acube_auth;
COMMENT ON FUNCTION app.auth_accept_invitation_google(text, text, text, text, app.assertion, inet, text) IS 'Accepts an invitation with a verified Google identity (IMP-148): the Google email must be the invitation''s (any case), the company must allow Google, and the identity must be unlinked.';

-- Rule 4.
DROP FUNCTION app.app_link_google(text, text, app.assertion);
-- +goose StatementBegin
CREATE FUNCTION app.app_link_google(p_issuer text, p_subject text, p_email text, p_assertion app.assertion) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; v record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR p_issuer IS NULL OR p_issuer !~ '^https://[^\s|]{1,250}$'
     OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255
     OR (p_email IS NOT NULL AND length(p_email) > 320) THEN
    RETURN false;
  END IF;
  PERFORM app.lock_company(b.tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.organization_settings o WHERE o.tenant_id = b.tenant_id AND o.google_sign_in_allowed)
     OR EXISTS (SELECT 1 FROM public.external_identities x WHERE x.issuer = p_issuer AND x.subject = p_subject) THEN
    RETURN false;
  END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'link_google', b.user_id, app.google_ctx(p_issuer, p_subject), false);
  IF NOT v.ok THEN RETURN false; END IF;
  INSERT INTO public.external_identities (tenant_id, user_id, issuer, subject, email_at_link) VALUES (b.tenant_id, b.user_id, p_issuer, p_subject, p_email);
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'auth.identity_linked', 'user', b.user_id);
  PERFORM app.notify('security.google_linked', ARRAY[b.user_id], NULL, '{}'::jsonb, true);
  RETURN true;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_link_google(text, text, text, app.assertion) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_link_google(text, text, text, app.assertion) TO acube_app;
COMMENT ON FUNCTION app.app_link_google(text, text, text, app.assertion) IS 'Links a verified Google identity to the bound user (IMP-148): keeps the email at link, audits, and tells the person by a mandatory email.';

-- 'unlinked', or the refusal: 'refused' (re-authentication), 'not_linked', 'last_method' (no password).
-- +goose StatementBegin
CREATE FUNCTION app.app_unlink_google(p_reauth app.assertion) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN 'refused'; END IF;
  PERFORM app.lock_company(b.tenant_id);
  IF NOT app.check_reauth(p_reauth, b) THEN RETURN 'refused'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.external_identities x WHERE x.tenant_id = b.tenant_id AND x.user_id = b.user_id) THEN
    RETURN 'not_linked';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.password_credentials c WHERE c.tenant_id = b.tenant_id AND c.user_id = b.user_id) THEN
    RETURN 'last_method';
  END IF;
  DELETE FROM public.external_identities x WHERE x.tenant_id = b.tenant_id AND x.user_id = b.user_id;
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.tenant_id = b.tenant_id AND x.user_id = b.user_id AND x.id <> b.session_id AND x.revoked_at IS NULL;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'auth.identity_unlinked', 'user', b.user_id);
  PERFORM app.notify('security.google_unlinked', ARRAY[b.user_id], NULL, '{}'::jsonb, true);
  RETURN 'unlinked';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_unlink_google(app.assertion) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_unlink_google(app.assertion) TO acube_app;
COMMENT ON FUNCTION app.app_unlink_google(app.assertion) IS 'Unlinks the bound user''s Google identity after re-authentication (IMP-148), only while a password remains; ends the person''s other sessions, audits and tells them.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00069 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.app_unlink_google(app.assertion);
DROP FUNCTION app.app_link_google(text, text, text, app.assertion);
-- +goose StatementBegin
CREATE FUNCTION app.app_link_google(p_issuer text, p_subject text, p_assertion app.assertion) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; v record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR p_issuer IS NULL OR p_issuer !~ '^https://[^\s|]{1,250}$'
     OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255 THEN
    RETURN false;
  END IF;
  PERFORM app.lock_company(b.tenant_id);
  IF EXISTS (SELECT 1 FROM public.external_identities x WHERE x.issuer = p_issuer AND x.subject = p_subject) THEN
    RETURN false;
  END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'link_google', b.user_id, app.google_ctx(p_issuer, p_subject), false);
  IF NOT v.ok THEN RETURN false; END IF;
  INSERT INTO public.external_identities (tenant_id, user_id, issuer, subject) VALUES (b.tenant_id, b.user_id, p_issuer, p_subject);
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'auth.identity_linked', 'user', b.user_id);
  RETURN true;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_link_google(text, text, app.assertion) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_link_google(text, text, app.assertion) TO acube_app;
DROP FUNCTION app.auth_accept_invitation_google(text, text, text, text, app.assertion, inet, text);
-- +goose StatementBegin
CREATE FUNCTION app.auth_accept_invitation_google(p_token text, p_issuer text, p_subject text, p_assertion app.assertion,
                                                  p_ip inet, p_user_agent text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE i public.invitations; v record; ns record;
BEGIN
  IF p_issuer IS NULL OR p_issuer !~ '^https://[^\s|]{1,250}$' OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255 THEN
    RETURN NULL;
  END IF;
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(i.tenant_id);
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL
     OR EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = i.user_id AND m.confirmed_at IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.external_identities x WHERE x.issuer = p_issuer AND x.subject = p_subject) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'link_google', i.user_id, app.google_ctx(p_issuer, p_subject), false);
  IF NOT v.ok THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.invitations x WHERE x.id = i.id FOR UPDATE;
  PERFORM app.recheck_invitee_grants(i.tenant_id, i.user_id, i.id);
  INSERT INTO public.external_identities (tenant_id, user_id, issuer, subject) VALUES (i.tenant_id, i.user_id, p_issuer, p_subject);
  UPDATE public.users u SET status = 'active' WHERE u.tenant_id = i.tenant_id AND u.id = i.user_id;
  UPDATE public.invitations x SET accepted_at = now() WHERE x.id = i.id;
  SELECT * INTO ns FROM app.create_session(i.tenant_id, i.user_id, false, NULL, p_ip, p_user_agent);
  PERFORM app.write_audit(i.tenant_id, 'user', i.user_id, 'auth.invitation_accepted', 'user', i.user_id, '{"method": "google"}');
  RETURN ns.token;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.auth_accept_invitation_google(text, text, text, app.assertion, inet, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_accept_invitation_google(text, text, text, app.assertion, inet, text) TO acube_auth;
DROP FUNCTION app.auth_invitation_google_context(text);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_inspect_invitation(p_token text)
RETURNS TABLE (organization_name text, email text, display_name text, expires_at timestamptz, sign_in_methods text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT t.name, u.email, u.display_name, i.expires_at, ARRAY['password', 'google']
    FROM app.find_open_invitation(p_token) i
    JOIN public.users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id
    JOIN public.tenants t ON t.id = i.tenant_id
   WHERE i.id IS NOT NULL
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.find_external_identity(p_issuer text, p_subject text)
RETURNS TABLE (user_id uuid, linked_epoch bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT x.user_id, x.linked_epoch
    FROM public.external_identities x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.issuer = p_issuer AND x.subject = p_subject
$$;
-- +goose StatementEnd
ALTER TABLE organization_settings DROP COLUMN google_sign_in_allowed;
DELETE FROM notification_deliveries d USING notifications n WHERE d.notification_id = n.id AND n.notification_type IN ('security.google_linked', 'security.google_unlinked');
DELETE FROM notifications WHERE notification_type IN ('security.google_linked', 'security.google_unlinked');
DELETE FROM app.notification_types WHERE notification_type IN ('security.google_linked', 'security.google_unlinked');
DELETE FROM app.database_audit_actions WHERE action IN ('auth.identity_unlinked');
