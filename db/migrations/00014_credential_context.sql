-- Slice 2 W4b, migration 00014: two read-only acube_auth functions that give the API, for a
-- live tenant session, the credential material it must verify before signing an assertion
-- (IMP-052; design addendum A-2026-12-10-W4b to TENANT_CONTEXT_DESIGN §8).
--   - app_confirm_totp_enrolment needs a totp_enrol assertion whose ctx is
--     hex(sha256(secret_ciphertext)) of the pending authenticator and whose code was checked
--     against that secret (§9.2), but no function returned the pending row.
--   - app_remove_totp (and, in W5, app_change_password) need a reauth assertion issued only
--     after the API has verified the user's password or authenticator (owner condition 1), but
--     no function returned them for a signed-in user.
-- Like auth_two_step_context they take the raw token (hashed inside), require a live session
-- of an active user in an active company, write nothing, and belong to acube_auth only, so
-- acube_app still never reads a password hash or an authenticator secret (section 8 grants).

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.find_live_session(p_session_token text) RETURNS public.sessions
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  -- The conditions of bind_session (section 7).
  SELECT x.* FROM public.sessions x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.token_hash = app.token_hash(p_session_token)
     AND x.revoked_at IS NULL AND x.idle_expires_at > now() AND x.absolute_expires_at > now()
$$;

-- The session user's unconfirmed authenticator, if any.
CREATE FUNCTION app.auth_pending_totp(p_session_token text)
RETURNS TABLE (user_id uuid, secret_ciphertext bytea)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT m.user_id, m.secret_ciphertext
    FROM app.find_live_session(p_session_token) s
    JOIN public.mfa_totp_factors m ON m.tenant_id = s.tenant_id AND m.user_id = s.user_id AND m.confirmed_at IS NULL
   WHERE s.id IS NOT NULL
$$;

-- The session user's password and confirmed authenticator, with their versions (cv) and locks,
-- for a reauth assertion. ctx is the session ID (§9.2), so it is returned too.
CREATE FUNCTION app.auth_reauth_context(p_session_token text)
RETURNS TABLE (session_id uuid, user_id uuid, password_hash text, set_epoch bigint, password_locked_until timestamptz,
               totp_secret_ciphertext bytea, totp_confirmed_epoch bigint, totp_locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.id, s.user_id, p.password_hash, p.set_epoch, p.locked_until,
         m.secret_ciphertext, m.confirmed_epoch, m.locked_until
    FROM app.find_live_session(p_session_token) s
    LEFT JOIN public.password_credentials p ON p.tenant_id = s.tenant_id AND p.user_id = s.user_id
    LEFT JOIN public.mfa_totp_factors m ON m.tenant_id = s.tenant_id AND m.user_id = s.user_id AND m.confirmed_at IS NOT NULL
   WHERE s.id IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.find_live_session(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.auth_pending_totp(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.auth_reauth_context(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_pending_totp(text) TO acube_auth;
GRANT EXECUTE ON FUNCTION app.auth_reauth_context(text) TO acube_auth;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00014 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.auth_reauth_context(text);
DROP FUNCTION app.auth_pending_totp(text);
DROP FUNCTION app.find_live_session(text);
