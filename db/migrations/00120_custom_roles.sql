-- +goose Up
-- Z-12, owner decision D-02b (KL-78): custom roles.
-- * D-02b names the sensitive permissions: managing users and roles, setting salary, payroll
--   runs, bank details, data erasure and company settings. The last three missing from the
--   catalogue's sensitive set are marked here: access.roles.assign, users.manage and
--   organization.settings.manage. Sensitive codes gate grants and role changes (Triggers B, C).
-- * A custom role requires two-step when it is set to, or while it holds a sensitive permission for
--   use (app.role_requires_two_step; app.user_is_privileged reads it), so its holders hold none of
--   its permissions until the session is two-step verified. The default roles keep their approved
--   settings (D-02); an administrator may turn two-step on for any role, and never off while the
--   role holds a sensitive permission. A custom role is one created by app.admin_create_role
--   (created_by set); the default roles are is_system.
-- * roles gain a description, a status (active or retired), the retirement time and the creator.
--   A retired role is kept for history: never granted, changed or brought back.
-- * app.admin_create_role, app.admin_update_role and app.admin_retire_role, for an organization
--   administrator (by permissions: use of access.roles.assign and admin-equivalence, on a
--   two-step-verified session; checks never read role names). A new role starts empty, with a
--   key that can never be a default role's; the base role's permissions are proposed through
--   app.admin_request_role_change, so a sensitive set waits for a second administrator.

UPDATE app.permission_codes SET sensitive = true
 WHERE code IN ('access.roles.assign', 'users.manage', 'organization.settings.manage');

ALTER TABLE roles
  ADD COLUMN description text CHECK (description IS NULL OR length(btrim(description)) BETWEEN 1 AND 500),
  ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  ADD COLUMN retired_at timestamptz,
  ADD COLUMN created_by uuid,
  ADD CONSTRAINT roles_retired_at_check CHECK ((status = 'retired') = (retired_at IS NOT NULL)),
  ADD CONSTRAINT roles_system_never_retired CHECK (NOT (is_system AND status = 'retired')),
  ADD CONSTRAINT roles_created_by_fkey FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id);
COMMENT ON COLUMN roles.description IS 'What the role is for (D-02b), 1 to 500 characters.';
COMMENT ON COLUMN roles.status IS 'active, or retired: kept for history, never granted or changed again (D-02b).';
COMMENT ON COLUMN roles.created_by IS 'The administrator who created a custom role; null for the default roles.';

INSERT INTO app.database_audit_actions (action) VALUES ('role.created'), ('role.updated'), ('role.retired');

-- A retired role is final, and never granted, changed or the subject of a new request.
-- +goose StatementBegin
CREATE FUNCTION app.guard_role_retirement() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.status = 'retired' AND NEW.status <> 'retired' THEN
    RAISE EXCEPTION 'a retired role stays retired' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER b_guard_role_retirement BEFORE UPDATE OF status ON roles FOR EACH ROW EXECUTE FUNCTION app.guard_role_retirement();

-- +goose StatementBegin
CREATE FUNCTION app.refuse_retired_role() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.role_id ELSE NEW.role_id END;
        t uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM public.roles x WHERE x.tenant_id = t AND x.id = r AND x.status = 'retired') THEN
    IF TG_TABLE_NAME = 'user_roles' THEN
      RAISE EXCEPTION 'a retired role is never granted' USING ERRCODE = '23514';
    END IF;
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.guard_role_retirement(), app.refuse_retired_role() FROM PUBLIC;
CREATE TRIGGER a_refuse_retired_role BEFORE INSERT ON user_roles FOR EACH ROW EXECUTE FUNCTION app.refuse_retired_role();
CREATE TRIGGER a_refuse_retired_role BEFORE INSERT OR UPDATE OR DELETE ON role_permissions FOR EACH ROW EXECUTE FUNCTION app.refuse_retired_role();
CREATE TRIGGER a_refuse_retired_role BEFORE INSERT ON role_change_requests FOR EACH ROW EXECUTE FUNCTION app.refuse_retired_role();
CREATE TRIGGER a_refuse_retired_role BEFORE INSERT ON role_grant_requests FOR EACH ROW EXECUTE FUNCTION app.refuse_retired_role();

-- The two-step rule (D-02b): set on the role, or, for a custom role, a sensitive permission held
-- for use. Internal: owner-only, no runtime grant.
-- +goose StatementBegin
CREATE FUNCTION app.role_requires_two_step(p_tenant uuid, p_role uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.roles r WHERE r.tenant_id = p_tenant AND r.id = p_role
                   AND (r.requires_two_step
                        OR (NOT r.is_system AND r.created_by IS NOT NULL
                            AND EXISTS (SELECT 1 FROM public.role_permissions rp JOIN app.permission_codes pc ON pc.code = rp.permission_code AND pc.sensitive
                                         WHERE rp.tenant_id = r.tenant_id AND rp.role_id = r.id AND rp.grant_kind = 'use'))))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.role_requires_two_step(uuid, uuid) FROM PUBLIC;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.user_is_privileged(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
                  WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user AND app.role_requires_two_step(ur.tenant_id, ur.role_id))
$$;
-- +goose StatementEnd

-- The organization administrator's gate for creating, changing and retiring roles (D-02b):
-- use of access.roles.assign, admin-equivalence, and a two-step-verified session. ACB04 otherwise.
-- +goose StatementBegin
CREATE FUNCTION app.require_role_administrator() RETURNS TABLE (tenant_id uuid, user_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding() c;
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('access.roles.assign')
     OR NOT app.is_admin_equivalent(b.user_id) OR NOT app.current_session_verified() THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  RETURN QUERY SELECT b.tenant_id, b.user_id;
END
$$;
-- +goose StatementEnd
-- A role name: trimmed, 1 to 100 characters (22023 otherwise).
-- +goose StatementBegin
CREATE FUNCTION app.valid_role_name(p_name text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'a role name has 1 to 100 characters' USING ERRCODE = '22023';
  END IF;
  RETURN btrim(p_name);
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.valid_role_description(p_text text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF p_text IS NULL OR btrim(p_text) = '' THEN
    RETURN NULL;
  END IF;
  IF length(btrim(p_text)) > 500 THEN
    RAISE EXCEPTION 'a role description has at most 500 characters' USING ERRCODE = '22023';
  END IF;
  RETURN btrim(p_text);
END
$$;
-- +goose StatementEnd
-- Another active role of the company has the name, in any case.
-- +goose StatementBegin
CREATE FUNCTION app.role_name_taken(p_tenant uuid, p_name text, p_except uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.roles r WHERE r.tenant_id = p_tenant AND r.status = 'active'
                   AND r.id IS DISTINCT FROM p_except AND lower(r.name) = lower(p_name))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.require_role_administrator(), app.valid_role_name(text), app.valid_role_description(text),
  app.role_name_taken(uuid, text, uuid) FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION app.admin_create_role(p_name text, p_description text, p_base_role uuid, p_requires_two_step boolean)
RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; nm text; ds text; base jsonb := '[]'::jsonb; rid uuid; k text; o app.action_outcome;
BEGIN
  SELECT * INTO b FROM app.require_role_administrator();
  nm := app.valid_role_name(p_name);
  ds := app.valid_role_description(p_description);
  IF p_requires_two_step IS NULL THEN
    RAISE EXCEPTION 'requires_two_step is required' USING ERRCODE = '22023';
  END IF;
  IF p_base_role IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.tenant_id = b.tenant_id AND r.id = p_base_role AND r.status = 'active') THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    base := app.role_pairs(b.tenant_id, p_base_role);
  END IF;
  IF app.role_name_taken(b.tenant_id, nm, NULL) THEN
    RETURN ROW('conflict', 'name_taken', NULL)::app.action_outcome;
  END IF;
  -- A key no default role can have: a fixed prefix and 32 letters.
  k := 'custom_' || pg_catalog.translate(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), '0123456789', 'ghijklmnop');
  INSERT INTO public.roles (tenant_id, key, name, is_system, requires_two_step, description, created_by)
  VALUES (b.tenant_id, k, nm, false, p_requires_two_step, ds, b.user_id) RETURNING id INTO rid;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role.created', 'role', rid,
    pg_catalog.jsonb_build_object('name', nm, 'base_role_id', p_base_role, 'requires_two_step', p_requires_two_step));
  IF base = '[]'::jsonb THEN
    RETURN ROW('done', NULL, rid)::app.action_outcome;
  END IF;
  o := app.admin_request_role_change(rid, 1, base);
  IF o.outcome NOT IN ('done', 'pending') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN ROW(o.outcome, NULL, rid)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.admin_update_role(p_role uuid, p_name text, p_description text, p_requires_two_step boolean)
RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; r record; nm text; ds text;
BEGIN
  SELECT * INTO b FROM app.require_role_administrator();
  SELECT x.* INTO r FROM public.roles x WHERE x.tenant_id = b.tenant_id AND x.id = p_role;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  nm := app.valid_role_name(p_name);
  ds := app.valid_role_description(p_description);
  IF p_requires_two_step IS NULL THEN
    RAISE EXCEPTION 'requires_two_step is required' USING ERRCODE = '22023';
  END IF;
  IF r.status = 'retired' THEN
    RETURN ROW('conflict', 'role_retired', NULL)::app.action_outcome;
  END IF;
  IF r.is_system AND (nm IS DISTINCT FROM r.name OR ds IS DISTINCT FROM r.description) THEN
    RETURN ROW('conflict', 'system_role', NULL)::app.action_outcome;
  END IF;
  IF app.role_name_taken(b.tenant_id, nm, p_role) THEN
    RETURN ROW('conflict', 'name_taken', NULL)::app.action_outcome;
  END IF;
  IF NOT p_requires_two_step AND (r.requires_two_step OR NOT r.is_system) AND EXISTS (SELECT 1 FROM public.role_permissions rp JOIN app.permission_codes pc ON pc.code = rp.permission_code AND pc.sensitive
                                          WHERE rp.tenant_id = b.tenant_id AND rp.role_id = p_role AND rp.grant_kind = 'use') THEN
    RETURN ROW('conflict', 'two_step_required', NULL)::app.action_outcome;
  END IF;
  IF nm = r.name AND ds IS NOT DISTINCT FROM r.description AND p_requires_two_step = r.requires_two_step THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  UPDATE public.roles SET name = nm, description = ds, requires_two_step = p_requires_two_step WHERE tenant_id = b.tenant_id AND id = p_role;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role.updated', 'role', p_role,
    pg_catalog.jsonb_build_object('name', nm, 'previous_name', r.name, 'requires_two_step', p_requires_two_step,
      'previous_requires_two_step', r.requires_two_step, 'description_changed', ds IS DISTINCT FROM r.description));
  RETURN ROW('done', NULL, p_role)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.admin_retire_role(p_role uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; r record;
BEGIN
  SELECT * INTO b FROM app.require_role_administrator();
  SELECT x.* INTO r FROM public.roles x WHERE x.tenant_id = b.tenant_id AND x.id = p_role;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF r.is_system THEN
    RETURN ROW('conflict', 'system_role', NULL)::app.action_outcome;
  END IF;
  IF r.status = 'retired' THEN
    RETURN ROW('conflict', 'already_retired', NULL)::app.action_outcome;
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.role_id = p_role) THEN
    RETURN ROW('conflict', 'role_held', NULL)::app.action_outcome;
  END IF;
  IF EXISTS (SELECT 1 FROM public.role_change_requests q WHERE q.tenant_id = b.tenant_id AND q.role_id = p_role AND q.status = 'pending')
     OR EXISTS (SELECT 1 FROM public.role_grant_requests q WHERE q.tenant_id = b.tenant_id AND q.role_id = p_role AND q.status = 'pending') THEN
    RETURN ROW('conflict', 'pending_requests', NULL)::app.action_outcome;
  END IF;
  UPDATE public.roles SET status = 'retired', retired_at = now() WHERE tenant_id = b.tenant_id AND id = p_role;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role.retired', 'role', p_role, pg_catalog.jsonb_build_object('name', r.name));
  RETURN ROW('done', NULL, p_role)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_create_role(text, text, uuid, boolean), app.admin_update_role(uuid, text, text, boolean),
  app.admin_retire_role(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_create_role(text, text, uuid, boolean), app.admin_update_role(uuid, text, text, boolean),
  app.admin_retire_role(uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00120 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.admin_retire_role(uuid);
DROP FUNCTION app.admin_update_role(uuid, text, text, boolean);
DROP FUNCTION app.admin_create_role(text, text, uuid, boolean);
DROP FUNCTION app.role_name_taken(uuid, text, uuid);
DROP FUNCTION app.valid_role_description(text);
DROP FUNCTION app.valid_role_name(text);
DROP FUNCTION app.require_role_administrator();
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.user_is_privileged(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
                   JOIN public.roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                  WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user AND r.requires_two_step)
$$;
-- +goose StatementEnd
DROP FUNCTION app.role_requires_two_step(uuid, uuid);
DROP TRIGGER a_refuse_retired_role ON role_grant_requests;
DROP TRIGGER a_refuse_retired_role ON role_change_requests;
DROP TRIGGER a_refuse_retired_role ON role_permissions;
DROP TRIGGER a_refuse_retired_role ON user_roles;
DROP TRIGGER b_guard_role_retirement ON roles;
DROP FUNCTION app.refuse_retired_role();
DROP FUNCTION app.guard_role_retirement();
DELETE FROM app.database_audit_actions WHERE action IN ('role.created', 'role.updated', 'role.retired');
ALTER TABLE roles DROP CONSTRAINT roles_created_by_fkey, DROP CONSTRAINT roles_system_never_retired, DROP CONSTRAINT roles_retired_at_check,
  DROP COLUMN created_by, DROP COLUMN retired_at, DROP COLUMN status, DROP COLUMN description;
UPDATE app.permission_codes SET sensitive = false
 WHERE code IN ('access.roles.assign', 'users.manage', 'organization.settings.manage');
