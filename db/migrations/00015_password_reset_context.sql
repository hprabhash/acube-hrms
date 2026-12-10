-- Slice 2 W5, migration 00015: app.auth_password_reset_context gives acube_auth, for a live
-- reset token, the company's password_min_length and the account's email (IMP-053; design
-- addendum A-2026-12-10-W5 to TENANT_CONTEXT_DESIGN §8).
-- BR-SEC-001 requires a new password of at least the company's minimum length that is not the
-- email address. auth_confirm_password_reset receives only a hash and checks neither, and the
-- token alone names the company, so the API could not apply the rule on reset. Same live-token
-- conditions as auth_confirm_password_reset; read-only; acube_auth only.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.auth_password_reset_context(p_token text)
RETURNS TABLE (min_length integer, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT o.password_min_length, u.email
    FROM public.password_reset_tokens x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
    JOIN public.organization_settings o ON o.tenant_id = x.tenant_id
   WHERE x.token_hash = app.token_hash(p_token) AND x.used_at IS NULL AND x.expires_at > now()
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.auth_password_reset_context(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_password_reset_context(text) TO acube_auth;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00015 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.auth_password_reset_context(text);
