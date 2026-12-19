-- +goose Up
-- IMP-216 (KL-75; design 04-04 "Signed in now"): the read behind Admin > Users & roles > Signed in
-- now. acube_app reads only its own sessions (00008, own_rows), so app.list_live_sessions lists the
-- bound company's live sessions (not revoked, not past the idle or absolute expiry) to a holder of
-- users.view within its scope (current_user_covers_user, as the user list), most recently active
-- first, at most 200, with the caller's own session marked and the full count. It writes nothing;
-- ending sessions stays app.admin_revoke_user_sessions. No rule, permission code or event is added.

-- +goose StatementBegin
CREATE FUNCTION app.list_live_sessions()
RETURNS TABLE (id uuid, user_id uuid, display_name text, email text, created_at timestamptz,
               last_seen_at timestamptz, ip text, user_agent text, is_current boolean, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('users.view') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY
  SELECT s.id, u.id, u.display_name, u.email, s.created_at, s.last_seen_at, host(s.ip), s.user_agent,
         s.id = b.session_id, count(*) OVER ()
    FROM public.sessions s
    JOIN public.users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
   WHERE s.tenant_id = b.tenant_id AND s.revoked_at IS NULL
     AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
     AND app.current_user_covers_user('users.view', u.id)
   ORDER BY s.last_seen_at DESC, s.id DESC
   LIMIT 200;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.list_live_sessions() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.list_live_sessions() TO acube_app;
COMMENT ON FUNCTION app.list_live_sessions() IS 'The bound company''s live sessions (IMP-216, KL-75; design 04-04 Signed in now) for a holder of users.view within its scope (ACB04 otherwise): not revoked, not expired, most recently active first, at most 200, own session marked, total of all. Reads only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00096 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.list_live_sessions();
