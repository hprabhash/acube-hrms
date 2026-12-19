-- +goose Up
-- D-36b (owner, 2026-12-20; AUTH-002, AUTH-003; amends IMP-148): Google sign-in only for the
-- company's own email domains, never consumer Google accounts.
--
-- 1. organization_settings.google_sign_in_domains: the company's allowed Google domains, set by
--    an all-branch settings manager (audited as organization.settings_updated and covered by the
--    organization settings lock). Lower case, a host name each, at most 20, no repeats, and never
--    a consumer domain (gmail.com, googlemail.com). Empty by default: with no domain listed,
--    Google is unavailable for the company.
-- 2. app.google_domain_ok(tenant, email, hd): Google is on for the company, the verified email's
--    domain is listed, and Google's hosted-domain claim (hd, present only for a Workspace account)
--    is listed too. hd names the Workspace organization's primary domain, so an email at its
--    secondary domain carries the primary one: the company lists both. Internal, owner only.
-- 3. Signing in (app.find_google_account, which replaces app.find_external_identity), linking
--    (app.app_link_google) and accepting an invitation (app.auth_accept_invitation_google) all
--    need it, with the email and hd of the sign-in at hand. An identity linked earlier whose
--    account is outside the list no longer signs in; the person uses their password.
-- 4. Inspecting an invitation offers Google, and the Google acceptance context is given, only when
--    the invitee's email domain is listed.
-- Nothing here grants access by domain (BR-AUTH-001): the identity must still be linked, or the
-- invitation's own email must match.

-- Rule 1.
-- +goose StatementBegin
CREATE FUNCTION app.google_domains_valid(p_domains text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_domains IS NOT NULL AND cardinality(p_domains) <= 20
     AND NOT EXISTS (SELECT 1 FROM unnest(p_domains) d
                      WHERE d IS NULL OR length(d) > 253
                         OR d !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
                         OR d IN ('gmail.com', 'googlemail.com'))
     AND (SELECT count(DISTINCT d) FROM unnest(p_domains) d) = cardinality(p_domains)
$$;
-- +goose StatementEnd
-- The check constraint below runs it on every write of a settings row, so the roles that write one
-- may run it; it reads no table.
REVOKE ALL ON FUNCTION app.google_domains_valid(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.google_domains_valid(text[]) TO acube_app;
COMMENT ON FUNCTION app.google_domains_valid(text[]) IS 'D-36b: an allowed Google domain list is at most 20 distinct lower-case host names and never a consumer domain (gmail.com, googlemail.com).';

ALTER TABLE organization_settings ADD COLUMN google_sign_in_domains text[] NOT NULL DEFAULT '{}';
ALTER TABLE organization_settings ADD CONSTRAINT organization_settings_google_domains_check CHECK (app.google_domains_valid(google_sign_in_domains));
COMMENT ON COLUMN organization_settings.google_sign_in_domains IS 'The company''s own email domains whose Google Workspace accounts may sign in (D-36b). Empty: Google is unavailable for the company. Never a consumer domain.';

-- Rule 2.
-- +goose StatementBegin
CREATE FUNCTION app.google_domain_ok(p_tenant uuid, p_email text, p_hd text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((
    SELECT o.google_sign_in_allowed
       AND p_hd IS NOT NULL AND p_email IS NOT NULL AND position('@' IN p_email) > 0
       AND lower(substring(p_email FROM '@([^@]+)$')) = ANY (o.google_sign_in_domains)
       AND lower(p_hd) = ANY (o.google_sign_in_domains)
      FROM public.organization_settings o WHERE o.tenant_id = p_tenant), false)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.google_domain_ok(uuid, text, text) FROM PUBLIC;
COMMENT ON FUNCTION app.google_domain_ok(uuid, text, text) IS 'D-36b: Google is on for the company, and the email''s domain and the hosted-domain claim (the Workspace organization) are both listed. Internal, owner only.';

-- Whether an email's domain is listed while Google is on (for offering Google on an invitation).
-- +goose StatementBegin
CREATE FUNCTION app.google_email_listed(p_tenant uuid, p_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((
    SELECT o.google_sign_in_allowed AND lower(split_part(p_email, '@', 2)) = ANY (o.google_sign_in_domains)
      FROM public.organization_settings o WHERE o.tenant_id = p_tenant), false)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.google_email_listed(uuid, text) FROM PUBLIC;
COMMENT ON FUNCTION app.google_email_listed(uuid, text) IS 'D-36b: Google is on for the company and the email''s domain is listed. Internal, owner only.';

-- Rule 3. Signing in.
REVOKE EXECUTE ON FUNCTION app.find_external_identity(text, text) FROM acube_auth;
DROP FUNCTION app.find_external_identity(text, text);
-- +goose StatementBegin
CREATE FUNCTION app.find_google_account(p_issuer text, p_subject text, p_email text, p_hd text)
RETURNS TABLE (user_id uuid, linked_epoch bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT x.user_id, x.linked_epoch
    FROM public.external_identities x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.issuer = p_issuer AND x.subject = p_subject
     AND app.google_domain_ok(x.tenant_id, p_email, p_hd)
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.find_google_account(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.find_google_account(text, text, text, text) TO acube_auth;
COMMENT ON FUNCTION app.find_google_account(text, text, text, text) IS 'The active account a verified Google identity is linked to, only while its company allows Google and the sign-in''s email and hosted domain are on the company''s list (D-36b; replaces find_external_identity).';

-- Rule 3. Linking from My profile.
DROP FUNCTION app.app_link_google(text, text, text, app.assertion);
-- +goose StatementBegin
CREATE FUNCTION app.app_link_google(p_issuer text, p_subject text, p_email text, p_hd text, p_assertion app.assertion) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; v record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR p_issuer IS NULL OR p_issuer !~ '^https://[^\s|]{1,250}$'
     OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255
     OR p_email IS NULL OR length(p_email) > 320 THEN
    RETURN false;
  END IF;
  PERFORM app.lock_company(b.tenant_id);
  IF NOT app.google_domain_ok(b.tenant_id, p_email, p_hd)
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
REVOKE EXECUTE ON FUNCTION app.app_link_google(text, text, text, text, app.assertion) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_link_google(text, text, text, text, app.assertion) TO acube_app;
COMMENT ON FUNCTION app.app_link_google(text, text, text, text, app.assertion) IS 'Links a verified Google identity to the bound user (IMP-148) when its email and hosted domain are on the company''s list (D-36b): keeps the email at link, audits, and tells the person by a mandatory email.';

-- Rule 3. Accepting an invitation.
DROP FUNCTION app.auth_accept_invitation_google(text, text, text, text, app.assertion, inet, text);
-- +goose StatementBegin
CREATE FUNCTION app.auth_accept_invitation_google(p_token text, p_issuer text, p_subject text, p_email text, p_hd text,
                                                  p_assertion app.assertion, p_ip inet, p_user_agent text)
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
     OR NOT app.google_domain_ok(i.tenant_id, p_email, p_hd)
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
REVOKE EXECUTE ON FUNCTION app.auth_accept_invitation_google(text, text, text, text, text, app.assertion, inet, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_accept_invitation_google(text, text, text, text, text, app.assertion, inet, text) TO acube_auth;
COMMENT ON FUNCTION app.auth_accept_invitation_google(text, text, text, text, text, app.assertion, inet, text) IS 'Accepts an invitation with a verified Google identity (IMP-148): the Google email must be the invitation''s (any case), its domain and hosted domain must be on the company''s list (D-36b), and the identity must be unlinked.';

-- Rule 4.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_inspect_invitation(p_token text)
RETURNS TABLE (organization_name text, email text, display_name text, expires_at timestamptz, sign_in_methods text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT t.name, u.email, u.display_name, i.expires_at,
         CASE WHEN app.google_email_listed(i.tenant_id, u.email) THEN ARRAY['password', 'google'] ELSE ARRAY['password'] END
    FROM app.find_open_invitation(p_token) i
    JOIN public.users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id
    JOIN public.tenants t ON t.id = i.tenant_id
   WHERE i.id IS NOT NULL
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_invitation_google_context(p_token text)
RETURNS TABLE (user_id uuid, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.user_id, u.email
    FROM app.find_open_invitation(p_token) i
    JOIN public.users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id
   WHERE i.id IS NOT NULL AND app.google_email_listed(i.tenant_id, u.email)
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.auth_invitation_google_context(text) IS 'The invitee and invitation email for a Google acceptance (IMP-148), only while the company allows Google and the email''s domain is on its list (D-36b).';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00106 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_invitation_google_context(p_token text)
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
COMMENT ON FUNCTION app.auth_invitation_google_context(text) IS 'The invitee and invitation email for a Google acceptance (IMP-148), only while the company allows Google sign-in.';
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
DROP FUNCTION app.auth_accept_invitation_google(text, text, text, text, text, app.assertion, inet, text);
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
DROP FUNCTION app.app_link_google(text, text, text, text, app.assertion);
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
DROP FUNCTION app.find_google_account(text, text, text, text);
-- +goose StatementBegin
CREATE FUNCTION app.find_external_identity(p_issuer text, p_subject text)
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
REVOKE ALL ON FUNCTION app.find_external_identity(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.find_external_identity(text, text) TO acube_auth;
DROP FUNCTION app.google_email_listed(uuid, text);
DROP FUNCTION app.google_domain_ok(uuid, text, text);
ALTER TABLE organization_settings DROP CONSTRAINT organization_settings_google_domains_check;
ALTER TABLE organization_settings DROP COLUMN google_sign_in_domains;
DROP FUNCTION app.google_domains_valid(text[]);
