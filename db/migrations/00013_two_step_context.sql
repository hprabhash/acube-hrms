-- Slice 2 W4, migration 00013: app.auth_two_step_context also returns the challenge's user and
-- the authenticator's confirmed_epoch (IMP-051; design addendum to TENANT_CONTEXT_DESIGN §8).
--   - auth_complete_two_step requires the two_step assertion's cv to equal
--     mfa_totp_factors.confirmed_epoch (11.17), but nothing gave the API that value.
--   - The user ID is the TOTP secret's encryption context (D4, AES-256-GCM associated data).
-- Neither value is secret. The function stays read-only, acube_auth only.
-- Also: app.auth_complete_two_step_recovery takes the request ID and audits a wrong recovery
-- code as auth.two_step_failed (Gate 1 F2), as auth_record_two_step_failure does for a wrong
-- TOTP code. It counted the failure but wrote no audit, and calling the failure function as
-- well would have counted it twice.

-- +goose Up
DROP FUNCTION app.auth_two_step_context(text);
CREATE FUNCTION app.auth_two_step_context(p_challenge_token text)
RETURNS TABLE (challenge_id uuid, user_id uuid, secret_ciphertext bytea, locked_until timestamptz, confirmed_epoch bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.id, c.user_id, m.secret_ciphertext, m.locked_until, m.confirmed_epoch
    FROM app.find_challenge(p_challenge_token) c
    JOIN public.mfa_totp_factors m ON m.user_id = c.user_id AND m.confirmed_at IS NOT NULL
   WHERE c.id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION app.auth_two_step_context(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_two_step_context(text) TO acube_auth;

DROP FUNCTION app.auth_complete_two_step_recovery(text, text, boolean, inet, text);
-- +goose StatementBegin
CREATE FUNCTION app.auth_complete_two_step_recovery(p_challenge_token text, p_recovery_code text, p_trust_device boolean,
                                                    p_ip inet, p_user_agent text, p_request_id text DEFAULT NULL)
RETURNS TABLE (session_token text, trusted_device_token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE c public.two_step_challenges; f public.mfa_totp_factors%ROWTYPE; code_id uuid; cur bigint;
BEGIN
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  PERFORM app.lock_company(c.tenant_id);
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.user_id = c.user_id AND m.confirmed_at IS NOT NULL FOR UPDATE;
  IF f.user_id IS NULL OR (f.locked_until IS NOT NULL AND f.locked_until > now()) THEN RETURN; END IF;
  -- Step A (11.17), as on the TOTP path: the stored sign-in cv must still be current.
  IF c.sign_in_amr = 'password' THEN
    SELECT p.set_epoch INTO cur FROM public.password_credentials p WHERE p.user_id = c.user_id;
  ELSE
    SELECT x.linked_epoch INTO cur FROM public.external_identities x WHERE x.user_id = c.user_id AND x.linked_epoch = c.sign_in_cv;
  END IF;
  IF cur IS DISTINCT FROM c.sign_in_cv THEN RETURN; END IF;
  SELECT rc.id INTO code_id FROM public.mfa_recovery_codes rc
   WHERE rc.tenant_id = c.tenant_id AND rc.user_id = c.user_id AND rc.used_at IS NULL
     AND rc.code_hash = sha256(convert_to(coalesce(p_recovery_code, ''), 'UTF8'))
   FOR UPDATE;
  IF code_id IS NULL THEN
    PERFORM app.write_unauthenticated_audit(c.tenant_id, 'auth.two_step_failed', c.user_id, p_request_id);
    PERFORM app.record_totp_failure(c.tenant_id, c.user_id);
    RETURN;
  END IF;
  UPDATE public.mfa_recovery_codes rc SET used_at = now() WHERE rc.id = code_id;
  PERFORM app.write_audit(c.tenant_id, 'user', c.user_id, 'auth.recovery_code_used', 'user', c.user_id);
  RETURN QUERY SELECT * FROM app.finish_challenge(c, p_trust_device, p_ip, p_user_agent);
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.auth_complete_two_step_recovery(text, text, boolean, inet, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_complete_two_step_recovery(text, text, boolean, inet, text, text) TO acube_auth;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00013 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.auth_two_step_context(text);
CREATE FUNCTION app.auth_two_step_context(p_challenge_token text)
RETURNS TABLE (challenge_id uuid, secret_ciphertext bytea, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.id, m.secret_ciphertext, m.locked_until
    FROM app.find_challenge(p_challenge_token) c
    JOIN public.mfa_totp_factors m ON m.user_id = c.user_id AND m.confirmed_at IS NOT NULL
   WHERE c.id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION app.auth_two_step_context(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_two_step_context(text) TO acube_auth;
DROP FUNCTION app.auth_complete_two_step_recovery(text, text, boolean, inet, text, text);
-- +goose StatementBegin
CREATE FUNCTION app.auth_complete_two_step_recovery(p_challenge_token text, p_recovery_code text, p_trust_device boolean,
                                                    p_ip inet, p_user_agent text)
RETURNS TABLE (session_token text, trusted_device_token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE c public.two_step_challenges; f public.mfa_totp_factors%ROWTYPE; code_id uuid; cur bigint;
BEGIN
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  PERFORM app.lock_company(c.tenant_id);
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.user_id = c.user_id AND m.confirmed_at IS NOT NULL FOR UPDATE;
  IF f.user_id IS NULL OR (f.locked_until IS NOT NULL AND f.locked_until > now()) THEN RETURN; END IF;
  -- Step A (11.17), as on the TOTP path: the stored sign-in cv must still be current.
  IF c.sign_in_amr = 'password' THEN
    SELECT p.set_epoch INTO cur FROM public.password_credentials p WHERE p.user_id = c.user_id;
  ELSE
    SELECT x.linked_epoch INTO cur FROM public.external_identities x WHERE x.user_id = c.user_id AND x.linked_epoch = c.sign_in_cv;
  END IF;
  IF cur IS DISTINCT FROM c.sign_in_cv THEN RETURN; END IF;
  SELECT rc.id INTO code_id FROM public.mfa_recovery_codes rc
   WHERE rc.tenant_id = c.tenant_id AND rc.user_id = c.user_id AND rc.used_at IS NULL
     AND rc.code_hash = sha256(convert_to(coalesce(p_recovery_code, ''), 'UTF8'))
   FOR UPDATE;
  IF code_id IS NULL THEN
    PERFORM app.record_totp_failure(c.tenant_id, c.user_id);
    RETURN;
  END IF;
  UPDATE public.mfa_recovery_codes rc SET used_at = now() WHERE rc.id = code_id;
  PERFORM app.write_audit(c.tenant_id, 'user', c.user_id, 'auth.recovery_code_used', 'user', c.user_id);
  RETURN QUERY SELECT * FROM app.finish_challenge(c, p_trust_device, p_ip, p_user_agent);
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.auth_complete_two_step_recovery(text, text, boolean, inet, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_complete_two_step_recovery(text, text, boolean, inet, text) TO acube_auth;
