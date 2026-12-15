-- Migration 00062 (IMP-129; E10 and KL-25): the platform administration API's database side.
--
-- 1. E10, first platform authenticator enrolment (r5 Part C, approved C1 and C3 to C7; U-10 and
--    U-5 taken as defaults under the owner's directive of 2026-12-13, IMPLEMENTATION_DECISIONS
--    "IMP-129 and IMP-130"):
--    - app.platform_start_totp_enrolment returns a typed outcome instead of a boolean: ok,
--      invalid_code, locked, confirmed or no_session, with the lock's end. Check order (r5 C.2):
--      the session; the ciphertext (16 to 1024 bytes, else 22023, a server invariant); an
--      authenticator already confirmed; the lock; the code. A wrong, empty, malformed or missing
--      code is counted through app.platform_otp_failure (the approved D22 values: 3 attempts, then
--      15 minutes) and audited; a locked attempt is audited, not counted, and the code is not
--      checked. platform.totp_enrolment_failed records only the reason and the attempts left
--      (r5 D.8): never the code, its length or why it failed. The API commits every outcome
--      (a single statement): U-10.
--    - A correct code binds the enrolment to the session that started it
--      (platform_users.totp_enrolment_session_id, r5 C.4). Confirmation needs that session and no
--      lock (r5 C.5), and clears the binding. A restart from another session replaces the secret
--      and the binding.
--    - app.platform_pending_totp gives the bound session its pending secret, for the API to check
--      the confirmation code.
--    - Wrong confirmation codes are counted and locked like two-step codes (U-5, default: yes),
--      through app.platform_record_two_step_failure.
-- 2. Failure audits the contract names: platform.sign_in_failed (app.platform_record_sign_in_failure)
--    and platform.two_step_failed (the two-step recorder and a wrong recovery code).
-- 3. app.platform_touch_session: a request is activity; the idle expiry is extended once more
--    than half the window (platform_idle_minutes, D22) has passed, never past the absolute end.
-- 4. Reads for verified platform sessions: app.platform_get_tenant (the company record);
--    app.platform_overview (per company: the record's status and dates, counts of current
--    employees and active users, the day of the latest sign-in in the company's time zone, open
--    platform requests, and whether the first admin's invitation may be re-issued, and from
--    when; PLAT-004 and PLAT-006: no name, email or other identity data of a company's people);
--    app.platform_security_posture (platform admins, with two-step, locked, failed sign-ins in
--    24 hours); app.platform_list_audit_events gains the admin's display name and the company's
--    name.

-- +goose Up
ALTER TABLE platform_users
  ADD COLUMN totp_enrolment_session_id uuid REFERENCES platform_sessions (id) ON DELETE SET NULL;
COMMENT ON COLUMN platform_users.totp_enrolment_session_id IS 'The platform session that started the pending authenticator enrolment (E10, r5 C.4); only it may confirm.';

DROP FUNCTION app.platform_start_totp_enrolment(text, text, bytea);

-- +goose StatementBegin
CREATE FUNCTION app.platform_start_totp_enrolment(p_token text, p_enrolment_code text, p_secret_ciphertext bytea,
                                                  OUT outcome text, OUT locked_until timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE; n integer;
  max_attempts integer := app.require_parameter('platform_otp_max_attempts');
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN
    outcome := 'no_session';
    RETURN;
  END IF;
  IF p_secret_ciphertext IS NULL OR pg_catalog.length(p_secret_ciphertext) NOT BETWEEN 16 AND 1024 THEN
    RAISE EXCEPTION 'invalid secret ciphertext' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  IF a.totp_confirmed_at IS NOT NULL THEN
    outcome := 'confirmed';
    RETURN;
  END IF;
  IF a.otp_locked_until IS NOT NULL AND a.otp_locked_until > now() THEN
    PERFORM app.write_platform_audit(a.id, 'platform.totp_enrolment_failed', NULL,
      pg_catalog.jsonb_build_object('reason', 'locked', 'attempts_remaining', NULL));
    outcome := 'locked';
    locked_until := a.otp_locked_until;
    RETURN;
  END IF;
  IF a.enrolment_token_hash IS NULL OR app.token_hash(p_enrolment_code) IS NULL
     OR a.enrolment_token_hash <> app.token_hash(p_enrolment_code) THEN
    PERFORM app.platform_otp_failure(a.id);
    SELECT x.otp_failed_attempts, x.otp_locked_until INTO n, locked_until FROM public.platform_users x WHERE x.id = a.id;
    PERFORM app.write_platform_audit(a.id, 'platform.totp_enrolment_failed', NULL,
      pg_catalog.jsonb_build_object('reason', 'invalid_code', 'attempts_remaining', greatest(max_attempts - n, 0)));
    outcome := 'invalid_code';
    RETURN;
  END IF;
  UPDATE public.platform_users x
     SET totp_secret_ciphertext = p_secret_ciphertext, otp_failed_attempts = 0, otp_locked_until = NULL,
         totp_enrolment_session_id = s.id
   WHERE x.id = a.id;
  PERFORM app.write_platform_audit(a.id, 'platform.totp_enrolment_started', NULL);
  outcome := 'ok';
END
$$;

CREATE OR REPLACE FUNCTION app.platform_confirm_totp_enrolment(p_token text, p_assertion app.assertion)
RETURNS TABLE (session_token text, codes text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE; v record; ns record; c text[];
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN; END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  IF a.totp_confirmed_at IS NOT NULL OR a.totp_secret_ciphertext IS NULL OR a.enrolment_token_hash IS NULL
     OR a.totp_enrolment_session_id IS DISTINCT FROM s.id
     OR (a.otp_locked_until IS NOT NULL AND a.otp_locked_until > now()) THEN
    RETURN;
  END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'platform_totp_enrol', a.id,
                                            encode(sha256(a.totp_secret_ciphertext), 'hex'), true);
  IF NOT v.ok THEN RETURN; END IF;
  UPDATE public.platform_users x SET totp_confirmed_at = now(), last_totp_step = v.step, enrolment_token_hash = NULL,
                                      otp_failed_attempts = 0, otp_locked_until = NULL, totp_enrolment_session_id = NULL
   WHERE x.id = a.id;
  DELETE FROM public.platform_recovery_codes rc WHERE rc.platform_user_id = a.id;
  c := app.new_recovery_codes();
  INSERT INTO public.platform_recovery_codes (platform_user_id, code_hash) SELECT a.id, sha256(convert_to(x, 'UTF8')) FROM unnest(c) x;
  UPDATE public.platform_sessions x SET revoked_at = now() WHERE x.id = s.id;
  SELECT * INTO ns FROM app.platform_new_session(a.id, now(), s.ip, s.user_agent, s.absolute_expires_at);
  PERFORM app.write_platform_audit(a.id, 'platform.totp_enabled', NULL);
  RETURN QUERY SELECT ns.token, c;
END
$$;

-- The pending authenticator secret, for the session bound to it only (r5 C.4).
CREATE FUNCTION app.platform_pending_totp(p_token text)
RETURNS TABLE (admin_id uuid, secret_ciphertext bytea, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT a.id, a.totp_secret_ciphertext, a.otp_locked_until
    FROM app.platform_check(p_token, false) s JOIN public.platform_users a ON a.id = s.platform_user_id
   WHERE s.id IS NOT NULL AND a.totp_confirmed_at IS NULL AND a.totp_secret_ciphertext IS NOT NULL
     AND a.enrolment_token_hash IS NOT NULL AND a.totp_enrolment_session_id = s.id
$$;

CREATE OR REPLACE FUNCTION app.platform_record_two_step_failure(p_token text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE; locked boolean;
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN; END IF;
  -- The lock is read under the row lock: a concurrent wrong code that passed the caller's earlier
  -- check while another request locked the account is audited, not counted, and leaves the lock's
  -- end as it is (r5 C.5).
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  locked := a.otp_locked_until IS NOT NULL AND a.otp_locked_until > now();
  IF NOT locked THEN
    PERFORM app.platform_otp_failure(a.id);
  END IF;
  PERFORM app.write_platform_audit(a.id, 'platform.two_step_failed', NULL,
    pg_catalog.jsonb_build_object('method', 'totp', 'phase', CASE WHEN a.totp_confirmed_at IS NOT NULL THEN 'sign_in' ELSE 'enrolment' END)
      || CASE WHEN locked THEN pg_catalog.jsonb_build_object('locked', true) ELSE '{}'::jsonb END);
END
$$;

CREATE OR REPLACE FUNCTION app.platform_complete_two_step_recovery(p_token text, p_recovery_code text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE; code_id uuid; ns record;
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  IF a.totp_confirmed_at IS NULL OR (a.otp_locked_until IS NOT NULL AND a.otp_locked_until > now()) THEN RETURN NULL; END IF;
  SELECT rc.id INTO code_id FROM public.platform_recovery_codes rc
   WHERE rc.platform_user_id = a.id AND rc.used_at IS NULL
     AND rc.code_hash = sha256(convert_to(coalesce(p_recovery_code, ''), 'UTF8'))
   FOR UPDATE;
  IF code_id IS NULL THEN
    PERFORM app.platform_otp_failure(a.id);
    PERFORM app.write_platform_audit(a.id, 'platform.two_step_failed', NULL,
      pg_catalog.jsonb_build_object('method', 'recovery_code', 'phase', 'sign_in'));
    RETURN NULL;
  END IF;
  UPDATE public.platform_recovery_codes rc SET used_at = now() WHERE rc.id = code_id;
  UPDATE public.platform_users x SET otp_failed_attempts = 0, otp_locked_until = NULL WHERE x.id = a.id;
  UPDATE public.platform_sessions x SET revoked_at = now() WHERE x.id = s.id;
  SELECT * INTO ns FROM app.platform_new_session(a.id, now(), s.ip, s.user_agent, s.absolute_expires_at);
  PERFORM app.write_platform_audit(a.id, 'platform.recovery_code_used', NULL);
  RETURN ns.token;
END
$$;

CREATE OR REPLACE FUNCTION app.platform_record_sign_in_failure(p_admin_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a public.platform_users%ROWTYPE; n integer;
  threshold integer := app.require_parameter('platform_lockout_threshold');
  window_m  integer := app.require_parameter('platform_lockout_window_minutes');
  lock_m    integer := app.require_parameter('platform_lockout_minutes');
BEGIN
  SELECT * INTO a FROM public.platform_users x WHERE x.id = p_admin_id FOR UPDATE;
  IF a.id IS NULL THEN RETURN; END IF;
  IF a.first_failed_at IS NULL OR a.first_failed_at < now() - make_interval(mins => window_m) THEN
    n := 1;
    UPDATE public.platform_users x SET failed_attempts = 1, first_failed_at = now() WHERE x.id = a.id;
  ELSE
    n := a.failed_attempts + 1;
    UPDATE public.platform_users x SET failed_attempts = n WHERE x.id = a.id;
  END IF;
  IF n >= threshold THEN
    UPDATE public.platform_users x SET locked_until = now() + make_interval(mins => lock_m) WHERE x.id = a.id;
  END IF;
  PERFORM app.write_platform_audit(a.id, 'platform.sign_in_failed', NULL, pg_catalog.jsonb_build_object('locked', n >= threshold));
END
$$;

CREATE FUNCTION app.platform_touch_session(p_token text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; mins integer := app.require_parameter('platform_idle_minutes');
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN; END IF;
  IF s.idle_expires_at < now() + pg_catalog.make_interval(secs => mins * 30) THEN
    UPDATE public.platform_sessions x
       SET idle_expires_at = least(now() + pg_catalog.make_interval(mins => mins), x.absolute_expires_at), last_seen_at = now()
     WHERE x.id = s.id;
  END IF;
END
$$;

CREATE FUNCTION app.platform_get_tenant(p_token text, p_tenant_id uuid)
RETURNS TABLE (id uuid, name text, legal_name text, slug text, employee_id_prefix text, status text,
               timezone text, suspended_at timestamptz, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT t.id, t.name, t.legal_name, t.slug, t.employee_id_prefix, t.status, t.timezone, t.suspended_at, t.created_at
    FROM public.tenants t WHERE t.id = p_tenant_id;
END
$$;

-- Aggregates only (PLAT-004, PLAT-006): no column names or identifies a company's people.
CREATE FUNCTION app.platform_overview(p_token text)
RETURNS TABLE (id uuid, name text, status text, created_at timestamptz, suspended_at timestamptz,
               employees bigint, active_users bigint, last_sign_in_on date, open_requests bigint,
               first_admin_pending boolean, reissue_available_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE minsec integer;
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL THEN RETURN; END IF;
  -- Not require_parameter: without the approved value, re-issue is simply not offered.
  SELECT p.value INTO minsec FROM app.security_parameters p WHERE p.key = 'first_admin_reissue_min_seconds';
  RETURN QUERY
  SELECT t.id, t.name, t.status, t.created_at, t.suspended_at,
         (SELECT count(*) FROM public.employees e WHERE e.tenant_id = t.id AND e.status <> 'exited'),
         (SELECT count(*) FROM public.users u WHERE u.tenant_id = t.id AND u.status = 'active'),
         (SELECT (max(x.created_at) AT TIME ZONE t.timezone)::date FROM public.sessions x WHERE x.tenant_id = t.id),
         (SELECT count(*) FROM public.second_admin_requests r WHERE r.tenant_id = t.id AND r.status = 'open' AND r.expires_at > now())
           + (SELECT count(*) FROM public.company_suspension_requests r WHERE r.tenant_id = t.id AND r.status = 'open'),
         f.pending,
         CASE WHEN f.pending AND t.status = 'active' AND minsec IS NOT NULL
              THEN greatest(now(), coalesce(t.first_admin_last_reissued_at + pg_catalog.make_interval(secs => minsec), now())) END
    FROM public.tenants t
    CROSS JOIN LATERAL (SELECT t.first_admin_user_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = t.id AND u.id = t.first_admin_user_id AND u.status = 'invited')
        AND NOT EXISTS (SELECT 1 FROM public.users a WHERE a.tenant_id = t.id AND a.status = 'active' AND app.is_admin_equivalent(a.id)) AS pending) f
   ORDER BY t.name, t.id;
END
$$;

CREATE FUNCTION app.platform_security_posture(p_token text)
RETURNS TABLE (admins bigint, admins_with_two_step bigint, locked_admins bigint, failed_sign_ins_24h bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT count(*), count(*) FILTER (WHERE a.totp_confirmed_at IS NOT NULL),
         count(*) FILTER (WHERE a.locked_until > now() OR a.otp_locked_until > now()),
         (SELECT count(*) FROM public.platform_audit_events e WHERE e.action = 'platform.sign_in_failed' AND e.occurred_at > now() - interval '24 hours')
    FROM public.platform_users a WHERE a.status = 'active';
END
$$;

DROP FUNCTION app.platform_list_audit_events(text, uuid, integer);
CREATE FUNCTION app.platform_list_audit_events(p_token text, p_after_id uuid, p_page_size integer)
RETURNS TABLE (id uuid, occurred_at timestamptz, platform_user_id uuid, admin_display_name text, action text,
               target_tenant_id uuid, target_tenant_name text, details jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL OR p_page_size NOT BETWEEN 1 AND 100 THEN RETURN; END IF;
  RETURN QUERY
  SELECT e.id, e.occurred_at, e.platform_user_id, a.display_name, e.action, e.target_tenant_id, t.name, e.details
    FROM public.platform_audit_events e
    LEFT JOIN public.platform_users a ON a.id = e.platform_user_id
    LEFT JOIN public.tenants t ON t.id = e.target_tenant_id
   WHERE p_after_id IS NULL OR e.id < p_after_id
   ORDER BY e.id DESC LIMIT p_page_size;
END
$$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.platform_start_totp_enrolment(text, text, bytea), app.platform_pending_totp(text),
  app.platform_touch_session(text), app.platform_get_tenant(text, uuid), app.platform_overview(text),
  app.platform_security_posture(text), app.platform_list_audit_events(text, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_start_totp_enrolment(text, text, bytea), app.platform_pending_totp(text),
  app.platform_touch_session(text), app.platform_get_tenant(text, uuid), app.platform_overview(text),
  app.platform_security_posture(text), app.platform_list_audit_events(text, uuid, integer) TO acube_platform;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00062 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.platform_list_audit_events(text, uuid, integer);
DROP FUNCTION app.platform_security_posture(text);
DROP FUNCTION app.platform_overview(text);
DROP FUNCTION app.platform_get_tenant(text, uuid);
DROP FUNCTION app.platform_touch_session(text);
DROP FUNCTION app.platform_pending_totp(text);
DROP FUNCTION app.platform_start_totp_enrolment(text, text, bytea);

-- +goose StatementBegin
CREATE FUNCTION app.platform_list_audit_events(p_token text, p_after_id uuid, p_page_size integer)
RETURNS TABLE (id uuid, occurred_at timestamptz, platform_user_id uuid, action text, target_tenant_id uuid, details jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL OR p_page_size NOT BETWEEN 1 AND 100 THEN RETURN; END IF;
  RETURN QUERY
  SELECT e.id, e.occurred_at, e.platform_user_id, e.action, e.target_tenant_id, e.details
    FROM public.platform_audit_events e
   WHERE p_after_id IS NULL OR e.id < p_after_id
   ORDER BY e.id DESC LIMIT p_page_size;
END
$$;

CREATE FUNCTION app.platform_start_totp_enrolment(p_token text, p_enrolment_token text, p_secret_ciphertext bytea) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE;
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL OR p_secret_ciphertext IS NULL OR length(p_secret_ciphertext) NOT BETWEEN 16 AND 1024 THEN RETURN false; END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  IF a.totp_confirmed_at IS NOT NULL OR a.enrolment_token_hash IS NULL
     OR a.enrolment_token_hash IS DISTINCT FROM app.token_hash(p_enrolment_token) THEN
    RETURN false;
  END IF;
  UPDATE public.platform_users x SET totp_secret_ciphertext = p_secret_ciphertext, otp_failed_attempts = 0, otp_locked_until = NULL
   WHERE x.id = a.id;
  PERFORM app.write_platform_audit(a.id, 'platform.totp_enrolment_started', NULL);
  RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION app.platform_confirm_totp_enrolment(p_token text, p_assertion app.assertion)
RETURNS TABLE (session_token text, codes text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE; v record; ns record; c text[];
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN; END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  IF a.totp_confirmed_at IS NOT NULL OR a.totp_secret_ciphertext IS NULL OR a.enrolment_token_hash IS NULL THEN RETURN; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'platform_totp_enrol', a.id,
                                            encode(sha256(a.totp_secret_ciphertext), 'hex'), true);
  IF NOT v.ok THEN RETURN; END IF;
  UPDATE public.platform_users x SET totp_confirmed_at = now(), last_totp_step = v.step, enrolment_token_hash = NULL,
                                      otp_failed_attempts = 0, otp_locked_until = NULL
   WHERE x.id = a.id;
  DELETE FROM public.platform_recovery_codes rc WHERE rc.platform_user_id = a.id;
  c := app.new_recovery_codes();
  INSERT INTO public.platform_recovery_codes (platform_user_id, code_hash) SELECT a.id, sha256(convert_to(x, 'UTF8')) FROM unnest(c) x;
  UPDATE public.platform_sessions x SET revoked_at = now() WHERE x.id = s.id;
  SELECT * INTO ns FROM app.platform_new_session(a.id, now(), s.ip, s.user_agent, s.absolute_expires_at);
  PERFORM app.write_platform_audit(a.id, 'platform.totp_enabled', NULL);
  RETURN QUERY SELECT ns.token, c;
END
$$;

CREATE OR REPLACE FUNCTION app.platform_record_two_step_failure(p_token text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions;
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN; END IF;
  PERFORM app.platform_otp_failure(s.platform_user_id);
END
$$;

CREATE OR REPLACE FUNCTION app.platform_complete_two_step_recovery(p_token text, p_recovery_code text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.platform_users%ROWTYPE; code_id uuid; ns record;
BEGIN
  s := app.platform_check(p_token, false);
  IF s.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO a FROM public.platform_users x WHERE x.id = s.platform_user_id FOR UPDATE;
  IF a.totp_confirmed_at IS NULL OR (a.otp_locked_until IS NOT NULL AND a.otp_locked_until > now()) THEN RETURN NULL; END IF;
  SELECT rc.id INTO code_id FROM public.platform_recovery_codes rc
   WHERE rc.platform_user_id = a.id AND rc.used_at IS NULL
     AND rc.code_hash = sha256(convert_to(coalesce(p_recovery_code, ''), 'UTF8'))
   FOR UPDATE;
  IF code_id IS NULL THEN
    PERFORM app.platform_otp_failure(a.id);
    RETURN NULL;
  END IF;
  UPDATE public.platform_recovery_codes rc SET used_at = now() WHERE rc.id = code_id;
  UPDATE public.platform_users x SET otp_failed_attempts = 0, otp_locked_until = NULL WHERE x.id = a.id;
  UPDATE public.platform_sessions x SET revoked_at = now() WHERE x.id = s.id;
  SELECT * INTO ns FROM app.platform_new_session(a.id, now(), s.ip, s.user_agent, s.absolute_expires_at);
  PERFORM app.write_platform_audit(a.id, 'platform.recovery_code_used', NULL);
  RETURN ns.token;
END
$$;

CREATE OR REPLACE FUNCTION app.platform_record_sign_in_failure(p_admin_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a public.platform_users%ROWTYPE; n integer;
  threshold integer := app.require_parameter('platform_lockout_threshold');
  window_m  integer := app.require_parameter('platform_lockout_window_minutes');
  lock_m    integer := app.require_parameter('platform_lockout_minutes');
BEGIN
  SELECT * INTO a FROM public.platform_users x WHERE x.id = p_admin_id FOR UPDATE;
  IF a.id IS NULL THEN RETURN; END IF;
  IF a.first_failed_at IS NULL OR a.first_failed_at < now() - make_interval(mins => window_m) THEN
    n := 1;
    UPDATE public.platform_users x SET failed_attempts = 1, first_failed_at = now() WHERE x.id = a.id;
  ELSE
    n := a.failed_attempts + 1;
    UPDATE public.platform_users x SET failed_attempts = n WHERE x.id = a.id;
  END IF;
  IF n >= threshold THEN
    UPDATE public.platform_users x SET locked_until = now() + make_interval(mins => lock_m) WHERE x.id = a.id;
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_start_totp_enrolment(text, text, bytea), app.platform_list_audit_events(text, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_start_totp_enrolment(text, text, bytea), app.platform_list_audit_events(text, uuid, integer) TO acube_platform;
ALTER TABLE platform_users DROP COLUMN totp_enrolment_session_id;
