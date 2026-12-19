-- Z-02 (D-04, owner 2026-12-20; KL-51, KL-53).
--
-- 1. A wrong password or code typed to re-confirm identity counts toward the same lockout as
--    sign-in. That covers changing the password, turning two-step off, linking or unlinking
--    Google, and a wrong code when confirming enrolment. Password failures use the account's
--    sign-in counter (BR-SEC-001: lockout_threshold failures in lockout_window_minutes lock
--    password sign-in). Code failures use the authenticator's counter (otp_max_attempts, then
--    otp_lock_minutes). A failure that reaches a lock signs the person out of every session.
--    Audited as auth.reauth_failed, and auth.reauth_locked when a lock starts.
-- 2. Starting two-step enrolment needs a fresh sign-in, or the password typed again (the API
--    checks the password). app.app_session_fresh tells the API whether the session is fresh.
-- 3. The owner is emailed when two-step is turned on: security.two_step_enabled, a mandatory
--    email.
-- 4. A pending authenticator locked by wrong enrolment codes cannot be confirmed until the lock
--    ends.

-- +goose Up
INSERT INTO app.database_audit_actions (action) VALUES ('auth.reauth_failed'), ('auth.reauth_locked');

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (60, 'security.two_step_enabled', 'system', 'Two-step verification was turned on for you', '/me/profile/security', true, true, 'Security', 'Two-step verification turned on',
     'When two-step verification is turned on for someone''s sign-in',
     'Two-step verification was turned on', 'Hi {first_name}, two-step verification was turned on for your {company} sign-in. If this was not you, contact your administrator at once.');

-- +goose StatementBegin
CREATE FUNCTION app.auth_record_reauth_failure(p_session_token text, p_method text, p_request_id text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  s  record;
  c  public.password_credentials%ROWTYPE;
  st public.organization_settings%ROWTYPE;
  n  integer;
  locked boolean := false;
BEGIN
  IF p_method IS NULL OR p_method NOT IN ('password', 'totp') THEN
    RAISE EXCEPTION 'unknown re-authentication method' USING ERRCODE = '22023';
  END IF;
  SELECT x.id, x.tenant_id, x.user_id INTO s FROM app.find_live_session(p_session_token) x;
  IF s.id IS NULL THEN RETURN false; END IF;
  SELECT * INTO st FROM public.organization_settings o WHERE o.tenant_id = s.tenant_id;
  PERFORM app.write_audit(s.tenant_id, 'user', s.user_id, 'auth.reauth_failed', 'user', s.user_id,
    jsonb_strip_nulls(jsonb_build_object('method', p_method, 'request_id', p_request_id)));
  IF p_method = 'password' THEN
    SELECT * INTO c FROM public.password_credentials x WHERE x.tenant_id = s.tenant_id AND x.user_id = s.user_id FOR UPDATE;
    IF c.user_id IS NULL THEN RETURN false; END IF;
    IF c.first_failed_at IS NULL OR c.first_failed_at < now() - make_interval(mins => st.lockout_window_minutes) THEN
      n := 1;
      UPDATE public.password_credentials x SET failed_attempts = 1, first_failed_at = now() WHERE x.user_id = s.user_id;
    ELSE
      n := c.failed_attempts + 1;
      UPDATE public.password_credentials x SET failed_attempts = n WHERE x.user_id = s.user_id;
    END IF;
    IF n >= st.lockout_threshold THEN
      UPDATE public.password_credentials x
         SET locked_until = greatest(coalesce(x.locked_until, now()), now() + make_interval(mins => st.lockout_duration_minutes))
       WHERE x.user_id = s.user_id;
      locked := true;
    END IF;
  ELSE
    PERFORM app.record_totp_failure(s.tenant_id, s.user_id);
    locked := EXISTS (SELECT 1 FROM public.mfa_totp_factors m
                       WHERE m.tenant_id = s.tenant_id AND m.user_id = s.user_id AND m.locked_until > now());
  END IF;
  IF locked THEN
    UPDATE public.sessions x SET revoked_at = now()
     WHERE x.tenant_id = s.tenant_id AND x.user_id = s.user_id AND x.revoked_at IS NULL;
    PERFORM app.write_audit(s.tenant_id, 'user', s.user_id, 'auth.reauth_locked', 'user', s.user_id,
    jsonb_strip_nulls(jsonb_build_object('method', p_method, 'request_id', p_request_id)));
  END IF;
  RETURN locked;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.auth_record_reauth_failure(text, text, text) IS 'D-04: a wrong re-authentication counts toward the sign-in (password) or authenticator (totp) lockout; reaching a lock signs the person out everywhere. Returns whether a lock started.';
REVOKE ALL ON FUNCTION app.auth_record_reauth_failure(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_record_reauth_failure(text, text, text) TO acube_auth;

-- +goose StatementBegin
CREATE FUNCTION app.app_session_fresh(p_minutes integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((SELECT x.created_at >= now() - make_interval(mins => greatest(p_minutes, 0))
                     FROM public.sessions x, app.current_binding() b
                    WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id AND x.revoked_at IS NULL), false)
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.app_session_fresh(integer) IS 'D-04: whether the bound session began within the last p_minutes (a fresh sign-in counts as re-authentication for starting two-step enrolment).';
REVOKE ALL ON FUNCTION app.app_session_fresh(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_session_fresh(integer) TO acube_app;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.app_confirm_totp_enrolment(p_assertion app.assertion) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; f public.mfa_totp_factors%ROWTYPE; v record; codes text[];
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(b.tenant_id);
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.user_id = b.user_id AND m.tenant_id = b.tenant_id FOR UPDATE;
  IF f.user_id IS NULL OR f.confirmed_at IS NOT NULL THEN RETURN NULL; END IF;
  -- D-04: wrong enrolment codes lock the pending authenticator like any other.
  IF f.locked_until IS NOT NULL AND f.locked_until > now() THEN RETURN NULL; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'totp_enrol', b.user_id,
                                            encode(sha256(f.secret_ciphertext), 'hex'), true);
  IF NOT v.ok THEN RETURN NULL; END IF;
  UPDATE public.mfa_totp_factors m SET confirmed_at = now(), last_totp_step = v.step, failed_attempts = 0, locked_until = NULL
   WHERE m.user_id = b.user_id;
  DELETE FROM public.mfa_recovery_codes rc WHERE rc.tenant_id = b.tenant_id AND rc.user_id = b.user_id;
  codes := app.new_recovery_codes();
  INSERT INTO public.mfa_recovery_codes (tenant_id, user_id, code_hash)
  SELECT b.tenant_id, b.user_id, sha256(convert_to(c, 'UTF8')) FROM unnest(codes) c;
  UPDATE public.sessions x SET mfa_verified_at = now() WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id;
  -- An enrolled user never holds an unverified session (11.6): revoke the others.
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.tenant_id = b.tenant_id AND x.user_id = b.user_id AND x.id <> b.session_id
     AND x.mfa_verified_at IS NULL AND x.revoked_at IS NULL;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'auth.totp_enabled', 'user', b.user_id);
  -- D-04: the owner hears of it by email, whatever their notification choices.
  PERFORM app.notify('security.two_step_enabled', ARRAY[b.user_id], NULL, '{}'::jsonb, true);
  RETURN codes;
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
    RAISE EXCEPTION '00105 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.app_confirm_totp_enrolment(p_assertion app.assertion) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; f public.mfa_totp_factors%ROWTYPE; v record; codes text[];
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(b.tenant_id);
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.user_id = b.user_id AND m.tenant_id = b.tenant_id FOR UPDATE;
  IF f.user_id IS NULL OR f.confirmed_at IS NOT NULL THEN RETURN NULL; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'totp_enrol', b.user_id,
                                            encode(sha256(f.secret_ciphertext), 'hex'), true);
  IF NOT v.ok THEN RETURN NULL; END IF;
  UPDATE public.mfa_totp_factors m SET confirmed_at = now(), last_totp_step = v.step, failed_attempts = 0, locked_until = NULL
   WHERE m.user_id = b.user_id;
  DELETE FROM public.mfa_recovery_codes rc WHERE rc.tenant_id = b.tenant_id AND rc.user_id = b.user_id;
  codes := app.new_recovery_codes();
  INSERT INTO public.mfa_recovery_codes (tenant_id, user_id, code_hash)
  SELECT b.tenant_id, b.user_id, sha256(convert_to(c, 'UTF8')) FROM unnest(codes) c;
  UPDATE public.sessions x SET mfa_verified_at = now() WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id;
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.tenant_id = b.tenant_id AND x.user_id = b.user_id AND x.id <> b.session_id
     AND x.mfa_verified_at IS NULL AND x.revoked_at IS NULL;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'auth.totp_enabled', 'user', b.user_id);
  RETURN codes;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.app_session_fresh(integer);
DROP FUNCTION app.auth_record_reauth_failure(text, text, text);
DELETE FROM notification_deliveries d USING notifications n WHERE d.notification_id = n.id AND n.notification_type = 'security.two_step_enabled';
DELETE FROM notifications WHERE notification_type = 'security.two_step_enabled';
DELETE FROM app.notification_types WHERE notification_type = 'security.two_step_enabled';
DELETE FROM app.database_audit_actions WHERE action IN ('auth.reauth_failed', 'auth.reauth_locked');
