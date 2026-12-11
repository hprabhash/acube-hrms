-- Slice 2 W9, migration 00016: app.auth_invitation_context gives acube_auth, for an open
-- invitation, the company's password_min_length and the invitee's email (IMP-058; design
-- addendum A-2026-12-11-W9 to TENANT_CONTEXT_DESIGN §8).
-- BR-SEC-001 applies to the first password too: at least the company's minimum length and not
-- the email address. auth_accept_invitation receives only a hash and checks neither, and the
-- token alone names the company, so the API could not apply the rule on acceptance. Same
-- conditions as find_open_invitation; read-only; acube_auth only.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.auth_invitation_context(p_token text)
RETURNS TABLE (min_length integer, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT o.password_min_length, u.email
    FROM app.find_open_invitation(p_token) i
    JOIN public.users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id
    JOIN public.organization_settings o ON o.tenant_id = i.tenant_id
   WHERE i.id IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.auth_invitation_context(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_invitation_context(text) TO acube_auth;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00016 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.auth_invitation_context(text);
