-- +goose Up
-- Migration 00245 (D-52 part 2; IMP-394): the platform team turns a company's IP allow-list off,
-- the recovery for a company whose org admins can no longer sign in from any listed address. A
-- platform admin with two-step verified gives a reason (3 to 500 characters); the ranges are kept,
-- the company's audit log records the switch-off with the reason (organization.ip_allowlist_disabled_by_platform,
-- shown to the company), and the platform log records it (platform.ip_allowlist_disabled). An org
-- admin's lock does not stop it, since it is the way back in. A list already off is a conflict
-- (not_enabled). The platform sees no company data: it learns only whether the list was on.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

INSERT INTO app.database_audit_actions (action) VALUES ('organization.ip_allowlist_disabled_by_platform');

-- +goose StatementBegin
CREATE FUNCTION app.platform_disable_ip_allowlist(p_token text, p_tenant uuid, p_reason text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; a public.ip_allowlists; why text := btrim(p_reason);
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF why IS NULL OR length(why) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'a reason of 3 to 500 characters' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = p_tenant) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company(p_tenant);
  SELECT * INTO a FROM public.ip_allowlists x WHERE x.tenant_id = p_tenant FOR UPDATE;
  IF NOT a.enabled THEN
    RETURN ROW('conflict', 'not_enabled', NULL)::app.action_outcome;
  END IF;
  -- Not a bound user's write, so an org admin's lock (app.policy_setting_lock_guard) lets it through.
  UPDATE public.ip_allowlists x SET enabled = false, version = x.version + 1, updated_by = NULL, updated_at = now() WHERE x.tenant_id = p_tenant;
  PERFORM app.write_audit(p_tenant, 'platform', NULL, 'organization.ip_allowlist_disabled_by_platform', 'organization', p_tenant,
                          pg_catalog.jsonb_build_object('reason', why, 'platform_admin_id', s.platform_user_id));
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.ip_allowlist_disabled', p_tenant, pg_catalog.jsonb_build_object('reason', why));
  RETURN ROW('done', NULL, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_disable_ip_allowlist(text, uuid, text) FROM PUBLIC, acube_app;
GRANT EXECUTE ON FUNCTION app.platform_disable_ip_allowlist(text, uuid, text) TO acube_platform;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00245 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.platform_disable_ip_allowlist(text, uuid, text);
DELETE FROM app.database_audit_actions WHERE action = 'organization.ip_allowlist_disabled_by_platform';
