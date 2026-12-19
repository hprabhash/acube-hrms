-- IMP-224 (KL-75; design 04-04 "Signed in now", "Sign everyone out ... Including you. Use this after
-- a security incident"). One action ends the company's live sessions, for incident response.
--
-- Security-first reading of the design (recorded in IMPLEMENTATION_DECISIONS, IMP-224):
-- - Only a holder of users.manage for all branches may use it (42501 otherwise): it acts on the
--   whole company, so branch-scoped holders sign people out one by one.
-- - Each other person is signed out under the same rules as app.admin_revoke_user_sessions: the
--   caller must dominate them and not be restricted towards them. Anyone else is skipped and
--   counted, never signed out; one person's refusal does not stop the rest.
-- - Only live sessions count (not revoked, not past their idle or absolute expiry), as the
--   "Signed in now" list shows them.
-- - The caller's own sessions end last, the current one included, as the design says.
-- - Audit: user.sessions_revoked for each person signed out (as signing one person out writes),
--   then user.all_sessions_revoked on the caller with the two counts; admins are notified once.

-- +goose Up
INSERT INTO app.database_audit_actions (action) VALUES ('user.all_sessions_revoked');

-- +goose StatementBegin
CREATE FUNCTION app.admin_revoke_all_sessions(OUT signed_out integer, OUT skipped integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; t uuid; n integer;
BEGIN
  signed_out := 0;
  skipped := 0;
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  IF NOT app.current_user_code_covers('users.manage', NULL) THEN
    RAISE EXCEPTION 'users.manage for all branches is needed' USING ERRCODE = '42501';
  END IF;
  FOR t IN SELECT DISTINCT s.user_id FROM public.sessions s
            WHERE s.tenant_id = b.tenant_id AND s.user_id <> b.user_id AND s.revoked_at IS NULL
              AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
            ORDER BY s.user_id
  LOOP
    IF NOT app.current_user_dominates(t) OR app.is_restricted(b.tenant_id, b.user_id, t) THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    UPDATE public.sessions x SET revoked_at = now()
     WHERE x.tenant_id = b.tenant_id AND x.user_id = t AND x.revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.sessions_revoked', 'user', t, pg_catalog.jsonb_build_object('count', n));
    signed_out := signed_out + 1;
  END LOOP;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.all_sessions_revoked', 'user', b.user_id,
    pg_catalog.jsonb_build_object('signed_out', signed_out, 'skipped', skipped));
  PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', NULL);
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.tenant_id = b.tenant_id AND x.user_id = b.user_id AND x.revoked_at IS NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_revoke_all_sessions() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.admin_revoke_all_sessions() TO acube_app;
COMMENT ON FUNCTION app.admin_revoke_all_sessions() IS 'Sign everyone out (IMP-224, KL-75; design 04-04): for a holder of users.manage for all branches (42501 otherwise), ends the live sessions of every other person the caller dominates and is not restricted towards (others are skipped and counted), then the caller''s own. Audits each person and the whole; notifies admins once.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00101 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.admin_revoke_all_sessions();
DELETE FROM app.database_audit_actions WHERE action = 'user.all_sessions_revoked';
