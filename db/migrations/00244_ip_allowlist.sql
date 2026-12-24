-- +goose Up
-- Migration 00244 (D-52, owner decision 2026-12-24; ADM-004; IMP-393): the company's IP allow-list
-- for sign-in.
--   1. ip_allowlists, one row per company: enabled (off by default), the ranges (at most 50 CIDR
--      blocks, IPv4 or IPv6), a version for If-Match. Written only by the functions below.
--   2. ip_allowlist_requests: turning the list on is a request that a second org admin approves
--      within 72 hours (a provisional default, IMP-393); the requester cannot approve it. One open
--      request at a time; any org admin may cancel it.
--   3. app.admin_ip_allowlist(caller address): the list, whether the caller's address is inside it,
--      the latest request and whether another org admin could approve one. app.admin_set_ip_allowlist:
--      edit the ranges, turn it off, or (from off) file the request. A change that would leave the
--      caller's own address outside an enabled list answers conflict would_lock_you_out unless the
--      caller accepts it; the approver is warned the same way. Only active org admins (D-52).
--   4. Enforcement: while the list is on, a new web session from an address outside every range,
--      or from an unknown address, is refused (SQLSTATE ACB15) at every sign-in path, since each one
--      creates its session row. Report delivery sessions and the platform are not affected; sessions
--      that already exist run to their normal end.
--   5. The policy area ip_allowlist: every applied change is a version (IMP-152) and an org admin's
--      lock stops changes. The audit actions organization.ip_allowlist_*.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

INSERT INTO app.database_audit_actions (action) VALUES
  ('organization.ip_allowlist_updated'), ('organization.ip_allowlist_requested'), ('organization.ip_allowlist_approved'),
  ('organization.ip_allowlist_rejected'), ('organization.ip_allowlist_cancelled');

-- 1.
CREATE TABLE ip_allowlists (
  tenant_id  uuid PRIMARY KEY REFERENCES tenants (id),
  enabled    boolean NOT NULL DEFAULT false,
  ranges     cidr[] NOT NULL DEFAULT '{}' CHECK (cardinality(ranges) <= 50 AND array_position(ranges, NULL) IS NULL),
  version    integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT enabled OR cardinality(ranges) >= 1),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE ip_allowlists IS 'Per company: the IP allow-list for sign-in (D-52, IMP-393), area ip_allowlist. Off by default; while on, a new web session must come from an address inside a range.';
SELECT app.apply_tenant_policy('ip_allowlists');
INSERT INTO ip_allowlists (tenant_id) SELECT id FROM tenants;
REVOKE ALL ON ip_allowlists FROM acube_app, acube_platform;

-- +goose StatementBegin
CREATE FUNCTION app.add_ip_allowlist() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.ip_allowlists (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_ip_allowlist() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_ip_allowlist AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_ip_allowlist();
CREATE TRIGGER ip_allowlists_no_delete BEFORE DELETE ON ip_allowlists FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- 2.
CREATE TABLE ip_allowlist_requests (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  ranges       cidr[] NOT NULL CHECK (cardinality(ranges) BETWEEN 1 AND 50 AND array_position(ranges, NULL) IS NULL),
  requested_by uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected', 'cancelled')),
  decided_by   uuid,
  decided_at   timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id),
  CHECK (expires_at > created_at),
  CHECK ((status = 'open') = (decided_at IS NULL)),
  CHECK (status NOT IN ('approved', 'rejected') OR decided_by IS NOT NULL)
);
COMMENT ON TABLE ip_allowlist_requests IS 'A request to turn the IP allow-list on with these ranges, for a second org admin to approve within 72 hours (D-52, IMP-393). Open past expires_at reads as expired. Never deleted.';
CREATE UNIQUE INDEX ip_allowlist_requests_one_open ON ip_allowlist_requests (tenant_id) WHERE status = 'open';
SELECT app.apply_tenant_policy('ip_allowlist_requests');
REVOKE ALL ON ip_allowlist_requests FROM acube_app, acube_platform;
CREATE TRIGGER ip_allowlist_requests_no_delete BEFORE DELETE ON ip_allowlist_requests FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.ip_allowlist_covers(p_ranges cidr[], p_addr inet) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_addr IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.unnest(p_ranges) r WHERE p_addr <<= r)
$$;
-- +goose StatementEnd

-- The caller, if an active org admin (D-52: org admins set the list and approve it).
-- +goose StatementBegin
CREATE FUNCTION app.ip_allowlist_admin() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id();
BEGIN
  IF t IS NULL OR u IS NULL OR NOT (u = ANY (app.active_admins(t))) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN u;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.ip_allowlist_admin() FROM PUBLIC, acube_app, acube_platform;

-- +goose StatementBegin
CREATE FUNCTION app.admin_ip_allowlist(p_caller inet)
RETURNS TABLE (enabled boolean, ranges cidr[], revision integer, updated_at timestamptz, caller_allowed boolean,
               request_id uuid, request_status text, request_ranges cidr[], requested_by_name text, requested_by_me boolean,
               requested_at timestamptz, expires_at timestamptz, second_admin_available boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); a public.ip_allowlists; r public.ip_allowlist_requests;
BEGIN
  IF t IS NULL OR u IS NULL OR NOT (app.bound_user_all_scope('organization.settings.view') OR u = ANY (app.active_admins(t))) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO a FROM public.ip_allowlists x WHERE x.tenant_id = t;
  SELECT * INTO r FROM public.ip_allowlist_requests x WHERE x.tenant_id = t ORDER BY x.id DESC LIMIT 1; -- uuidv7: creation order
  RETURN QUERY SELECT a.enabled, a.ranges, a.version, a.updated_at,
    cardinality(a.ranges) = 0 OR app.ip_allowlist_covers(a.ranges, p_caller),
    r.id, CASE WHEN r.status = 'open' AND r.expires_at <= now() THEN 'expired' ELSE r.status END, r.ranges,
    (SELECT us.display_name FROM public.users us WHERE us.tenant_id = t AND us.id = r.requested_by),
    CASE WHEN r.id IS NULL THEN NULL ELSE r.requested_by = u END, r.created_at, r.expires_at,
    EXISTS (SELECT 1 FROM pg_catalog.unnest(app.active_admins(t)) x WHERE x <> u);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_ip_allowlist(inet) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.admin_ip_allowlist(inet) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.admin_set_ip_allowlist(p_ranges cidr[], p_enabled boolean, p_version integer, p_caller inet, p_accept_lockout boolean)
RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.ip_allowlist_admin(); a public.ip_allowlists; rid uuid;
BEGIN
  IF p_ranges IS NULL OR p_enabled IS NULL OR cardinality(p_ranges) > 50 OR array_position(p_ranges, NULL) IS NOT NULL
     OR (SELECT count(DISTINCT x) FROM pg_catalog.unnest(p_ranges) x) <> cardinality(p_ranges) THEN
    RAISE EXCEPTION 'at most 50 distinct ranges' USING ERRCODE = '22023';
  END IF;
  IF p_enabled AND cardinality(p_ranges) = 0 THEN
    RAISE EXCEPTION 'an enabled list needs a range' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO a FROM public.ip_allowlists x WHERE x.tenant_id = t FOR UPDATE;
  IF p_version IS DISTINCT FROM a.version THEN
    RAISE EXCEPTION 'stale' USING ERRCODE = 'ACB06';
  END IF;
  IF p_enabled AND NOT coalesce(p_accept_lockout, false) AND NOT app.ip_allowlist_covers(p_ranges, p_caller) THEN
    RETURN ROW('conflict', 'would_lock_you_out', NULL)::app.action_outcome;
  END IF;
  IF p_enabled AND NOT a.enabled THEN
    IF EXISTS (SELECT 1 FROM public.ip_allowlist_requests x WHERE x.tenant_id = t AND x.status = 'open' AND x.expires_at > now()) THEN
      RETURN ROW('conflict', 'request_open', NULL)::app.action_outcome;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(app.active_admins(t)) x WHERE x <> u) THEN
      RETURN ROW('conflict', 'no_second_admin', NULL)::app.action_outcome;
    END IF;
    -- An open request past its expiry is closed as cancelled before the new one.
    UPDATE public.ip_allowlist_requests x SET status = 'cancelled', decided_at = now() WHERE x.tenant_id = t AND x.status = 'open';
    INSERT INTO public.ip_allowlist_requests (tenant_id, ranges, requested_by, expires_at)
    VALUES (t, p_ranges, u, now() + interval '72 hours') RETURNING id INTO rid;
    PERFORM app.write_audit(t, 'user', u, 'organization.ip_allowlist_requested', 'ip_allowlist_request', rid,
                            pg_catalog.jsonb_build_object('ranges', cardinality(p_ranges)));
    RETURN ROW('pending', NULL, rid)::app.action_outcome;
  END IF;
  UPDATE public.ip_allowlists x SET enabled = p_enabled, ranges = p_ranges, version = x.version + 1, updated_by = u, updated_at = now()
   WHERE x.tenant_id = t;
  PERFORM app.write_audit(t, 'user', u, 'organization.ip_allowlist_updated', 'organization', t,
                          pg_catalog.jsonb_build_object('enabled', p_enabled, 'ranges', cardinality(p_ranges)));
  RETURN ROW('done', NULL, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_set_ip_allowlist(cidr[], boolean, integer, inet, boolean) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.admin_set_ip_allowlist(cidr[], boolean, integer, inet, boolean) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.admin_decide_ip_allowlist_request(p_id uuid, p_approve boolean, p_caller inet, p_accept_lockout boolean)
RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.ip_allowlist_admin(); r public.ip_allowlist_requests;
BEGIN
  SELECT * INTO r FROM public.ip_allowlist_requests x WHERE x.tenant_id = t AND x.id = p_id FOR UPDATE;
  IF NOT FOUND OR p_approve IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF r.status <> 'open' OR r.expires_at <= now() THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  IF r.requested_by = u THEN
    RETURN ROW('conflict', 'own_request', NULL)::app.action_outcome;
  END IF;
  IF p_approve AND NOT coalesce(p_accept_lockout, false) AND NOT app.ip_allowlist_covers(r.ranges, p_caller) THEN
    RETURN ROW('conflict', 'would_lock_you_out', NULL)::app.action_outcome;
  END IF;
  UPDATE public.ip_allowlist_requests x SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, decided_by = u, decided_at = now()
   WHERE x.id = r.id;
  IF p_approve THEN
    UPDATE public.ip_allowlists x SET enabled = true, ranges = r.ranges, version = x.version + 1, updated_by = u, updated_at = now()
     WHERE x.tenant_id = t;
    PERFORM app.write_audit(t, 'user', u, 'organization.ip_allowlist_approved', 'ip_allowlist_request', r.id,
                            pg_catalog.jsonb_build_object('ranges', cardinality(r.ranges)));
  ELSE
    PERFORM app.write_audit(t, 'user', u, 'organization.ip_allowlist_rejected', 'ip_allowlist_request', r.id,
                            pg_catalog.jsonb_build_object('ranges', cardinality(r.ranges)));
  END IF;
  RETURN ROW('done', NULL, r.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_decide_ip_allowlist_request(uuid, boolean, inet, boolean) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.admin_decide_ip_allowlist_request(uuid, boolean, inet, boolean) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.admin_cancel_ip_allowlist_request(p_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.ip_allowlist_admin(); r public.ip_allowlist_requests;
BEGIN
  SELECT * INTO r FROM public.ip_allowlist_requests x WHERE x.tenant_id = t AND x.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF r.status <> 'open' OR r.expires_at <= now() THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  UPDATE public.ip_allowlist_requests x SET status = 'cancelled', decided_by = u, decided_at = now() WHERE x.id = r.id;
  PERFORM app.write_audit(t, 'user', u, 'organization.ip_allowlist_cancelled', 'ip_allowlist_request', r.id, '{}'::jsonb);
  RETURN ROW('done', NULL, r.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_cancel_ip_allowlist_request(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.admin_cancel_ip_allowlist_request(uuid) TO acube_app;

-- 4.
-- +goose StatementBegin
CREATE FUNCTION app.ip_allowlist_session_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.purpose = 'web' AND EXISTS (SELECT 1 FROM public.ip_allowlists a
                                      WHERE a.tenant_id = NEW.tenant_id AND a.enabled AND NOT app.ip_allowlist_covers(a.ranges, NEW.ip)) THEN
    RAISE EXCEPTION 'sign-in from this address is not allowed for the company' USING ERRCODE = 'ACB15';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.ip_allowlist_session_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER sessions_ip_allowlist BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION app.ip_allowlist_session_guard();

-- The sign-in check after the credentials verify (acube_auth): whether the user's company lets a
-- web session start from this address, so the API can refuse and record it before the session
-- (or a two-step challenge) is created. The session guard above stays the backstop.
-- +goose StatementBegin
CREATE FUNCTION app.auth_ip_allowed(p_user uuid, p_addr inet) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.users u JOIN public.ip_allowlists a ON a.tenant_id = u.tenant_id
                      WHERE u.id = p_user AND a.enabled AND NOT app.ip_allowlist_covers(a.ranges, p_addr))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.auth_ip_allowed(uuid, inet) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.auth_ip_allowed(uuid, inet) TO acube_auth;

-- A sign-in refused for its address rolls back with the session, so the API records it here after
-- (the earlier recorder from 00009, with the new action added).
INSERT INTO app.database_audit_actions (action) VALUES ('auth.sign_in_network_refused');
ALTER TABLE audit_events DROP CONSTRAINT audit_events_unauthenticated_actions;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_unauthenticated_actions
  CHECK ((actor_type = 'unauthenticated')
         = (action IN ('auth.sign_in_failed', 'auth.two_step_failed', 'auth.oidc_sign_in_failed', 'auth.password_reset_requested',
                       'auth.sign_in_refused_exited', 'auth.sign_in_network_refused')));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_record_unauthenticated_event(p_action text, p_user_id uuid, p_request_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE t uuid;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('auth.oidc_sign_in_failed', 'auth.password_reset_requested', 'auth.sign_in_network_refused') THEN
    RAISE EXCEPTION 'not an unauthenticated event recorded here' USING ERRCODE = '22023';
  END IF;
  SELECT x.tenant_id INTO t FROM public.users x WHERE x.id = p_user_id;
  IF t IS NULL THEN RETURN; END IF;
  IF p_action = 'auth.oidc_sign_in_failed' THEN
    PERFORM app.write_unauthenticated_audit(t, 'auth.oidc_sign_in_failed', p_user_id, p_request_id);
  ELSIF p_action = 'auth.sign_in_network_refused' THEN
    PERFORM app.write_unauthenticated_audit(t, 'auth.sign_in_network_refused', p_user_id, p_request_id);
  ELSE
    PERFORM app.write_unauthenticated_audit(t, 'auth.password_reset_requested', p_user_id, p_request_id);
  END IF;
END
$function$;
-- +goose StatementEnd

-- 5.
INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('ip_allowlist', 'Network access (IP allow-list)', 'ip_allowlists', '{ip_allowlists}', 'organization.settings.manage', 'none', false,
   'Off by default (owner decision D-52, 2026-12-24; IMP-393)', '/admin/settings/network', 25);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'ip_allowlist', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'ip_allowlist'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'ip_allowlist') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON ip_allowlists
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('ip_allowlist');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON ip_allowlists
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('ip_allowlist');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00244 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_record_unauthenticated_event(p_action text, p_user_id uuid, p_request_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE t uuid;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('auth.oidc_sign_in_failed', 'auth.password_reset_requested') THEN
    RAISE EXCEPTION 'not an unauthenticated event recorded here' USING ERRCODE = '22023';
  END IF;
  SELECT x.tenant_id INTO t FROM public.users x WHERE x.id = p_user_id;
  IF t IS NULL THEN RETURN; END IF;
  IF p_action = 'auth.oidc_sign_in_failed' THEN
    PERFORM app.write_unauthenticated_audit(t, 'auth.oidc_sign_in_failed', p_user_id, p_request_id);
  ELSE
    PERFORM app.write_unauthenticated_audit(t, 'auth.password_reset_requested', p_user_id, p_request_id);
  END IF;
END
$function$;
-- +goose StatementEnd
ALTER TABLE audit_events DROP CONSTRAINT audit_events_unauthenticated_actions;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_unauthenticated_actions
  CHECK ((actor_type = 'unauthenticated')
         = (action IN ('auth.sign_in_failed', 'auth.two_step_failed', 'auth.oidc_sign_in_failed', 'auth.password_reset_requested',
                       'auth.sign_in_refused_exited')));
DROP TRIGGER sessions_ip_allowlist ON sessions;
DROP FUNCTION app.ip_allowlist_session_guard();
DROP FUNCTION IF EXISTS app.auth_ip_allowed(uuid, inet);
DROP TRIGGER a_policy_setting_lock ON ip_allowlists;
DROP TRIGGER zz_policy_setting_version ON ip_allowlists;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'ip_allowlist';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'ip_allowlist';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'ip_allowlist';
DROP FUNCTION app.admin_cancel_ip_allowlist_request(uuid);
DROP FUNCTION app.admin_decide_ip_allowlist_request(uuid, boolean, inet, boolean);
DROP FUNCTION app.admin_set_ip_allowlist(cidr[], boolean, integer, inet, boolean);
DROP FUNCTION app.admin_ip_allowlist(inet);
DROP FUNCTION app.ip_allowlist_admin();
DROP FUNCTION app.ip_allowlist_covers(cidr[], inet);
DROP TABLE ip_allowlist_requests;
DROP TRIGGER tenants_ip_allowlist ON tenants;
DROP FUNCTION app.add_ip_allowlist();
DROP TABLE ip_allowlists;
DELETE FROM app.database_audit_actions WHERE action LIKE 'organization.ip_allowlist_%' OR action = 'auth.sign_in_network_refused';
