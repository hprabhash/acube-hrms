-- +goose Up
-- IMP-204 (KL-63; design 16-05 trusted browsers): a trusted browser keeps the user agent it was
-- trusted from, as a session does (sessions.user_agent, at most 512 characters), so My profile >
-- Security can name each one before it is forgotten. app.finish_challenge stores it; existing rows
-- stay NULL ("Unknown browser"). The app role may read the column. No rule or permission is added.

ALTER TABLE trusted_devices ADD COLUMN user_agent text CHECK (length(user_agent) <= 512);
GRANT SELECT (user_agent) ON trusted_devices TO acube_app;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.finish_challenge(c public.two_step_challenges, p_trust_device boolean, p_ip inet, p_ua text)
RETURNS TABLE (session_token text, trusted_device_token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE ns record; s public.organization_settings%ROWTYPE; dtoken text;
BEGIN
  UPDATE public.two_step_challenges x SET consumed_at = now() WHERE x.id = c.id;
  UPDATE public.mfa_totp_factors m SET failed_attempts = 0, locked_until = NULL WHERE m.user_id = c.user_id;
  SELECT * INTO ns FROM app.create_session(c.tenant_id, c.user_id, false, now(), p_ip, p_ua);
  SELECT * INTO s FROM public.organization_settings o WHERE o.tenant_id = c.tenant_id;
  IF coalesce(p_trust_device, false) AND s.trusted_device_days > 0 THEN
    dtoken := app.new_token();
    INSERT INTO public.trusted_devices (tenant_id, user_id, token_hash, expires_at, user_agent)
    VALUES (c.tenant_id, c.user_id, app.token_hash(dtoken), now() + make_interval(days => s.trusted_device_days),
            nullif(left(p_ua, 512), ''));
  END IF;
  RETURN QUERY SELECT ns.token, dtoken;
END
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00092 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.finish_challenge(c public.two_step_challenges, p_trust_device boolean, p_ip inet, p_ua text)
RETURNS TABLE (session_token text, trusted_device_token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE ns record; s public.organization_settings%ROWTYPE; dtoken text;
BEGIN
  UPDATE public.two_step_challenges x SET consumed_at = now() WHERE x.id = c.id;
  UPDATE public.mfa_totp_factors m SET failed_attempts = 0, locked_until = NULL WHERE m.user_id = c.user_id;
  SELECT * INTO ns FROM app.create_session(c.tenant_id, c.user_id, false, now(), p_ip, p_ua);
  SELECT * INTO s FROM public.organization_settings o WHERE o.tenant_id = c.tenant_id;
  IF coalesce(p_trust_device, false) AND s.trusted_device_days > 0 THEN
    dtoken := app.new_token();
    INSERT INTO public.trusted_devices (tenant_id, user_id, token_hash, expires_at)
    VALUES (c.tenant_id, c.user_id, app.token_hash(dtoken), now() + make_interval(days => s.trusted_device_days));
  END IF;
  RETURN QUERY SELECT ns.token, dtoken;
END
$$;
-- +goose StatementEnd
REVOKE SELECT (user_agent) ON trusted_devices FROM acube_app;
ALTER TABLE trusted_devices DROP COLUMN user_agent;
