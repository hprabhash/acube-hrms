-- Prompt 06, migration 00009: delegation, approval, recovery and company lifecycle.
-- Design: docs/security/TENANT_CONTEXT_DESIGN.md v16 (frozen), sections 11.5 to 11.17, and
-- the Stage D proposal r5 (.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL_R5.md)
-- implemented under the owner's implementation instruction of 2026-12-09 (IMP-001; decisions
-- in .project/implementation/IMPLEMENTATION_DECISIONS.md). Built test-first in units; the
-- roadmap units are .project/implementation/IMPLEMENTATION_ROADMAP.md section 2.
--
-- Unreleased: amended in place while units are added, as 00008 was. Only test databases
-- that are rebuilt on every run have held it.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only, as for 00008. The Down section exists
-- solely for local test teardown and refuses any other database.

-- +goose Up

-- ---------------------------------------------------------------------------
-- D1. Delegation catalogue (11.5, 11.7 "Roles carry a version", 11.12, 12)
-- ---------------------------------------------------------------------------

-- Two kinds of grant. Existing rows become 'use'; no default afterwards.
ALTER TABLE role_permissions ADD COLUMN grant_kind text;
UPDATE role_permissions SET grant_kind = 'use';
ALTER TABLE role_permissions ALTER COLUMN grant_kind SET NOT NULL;
ALTER TABLE role_permissions ADD CONSTRAINT role_permissions_grant_kind_check CHECK (grant_kind IN ('use', 'may_assign'));
ALTER TABLE role_permissions DROP CONSTRAINT role_permissions_pkey;
ALTER TABLE role_permissions ADD PRIMARY KEY (role_id, permission_code, grant_kind);
-- Scope of a code: tenant codes only, checked against the catalogue (no platform code in a
-- tenant role; D-10 migrations must remove grants explicitly).
ALTER TABLE role_permissions ADD COLUMN scope text NOT NULL DEFAULT 'tenant';
ALTER TABLE role_permissions ADD CONSTRAINT role_permissions_scope_check CHECK (scope = 'tenant');
ALTER TABLE role_permissions ADD CONSTRAINT role_permissions_code_fkey
  FOREIGN KEY (permission_code, scope) REFERENCES app.permission_codes (code, scope) ON DELETE RESTRICT;
DROP INDEX role_permissions_tenant_role_idx;
CREATE INDEX role_permissions_tenant_role_kind_idx ON role_permissions (tenant_id, role_id, grant_kind);
COMMENT ON COLUMN role_permissions.grant_kind IS
  'use authorizes operations and data; may_assign only authorizes assigning roles containing the code (11.5). Every reader filters grant_kind.';

-- Roles carry a version: raised by an owner-only statement trigger on every change to the
-- role's permission rows, once per statement per role (11.7, 11.12 H). The column cannot be
-- set directly, not even by the owner: a guard trigger accepts a change only from inside a
-- trigger with the version flag set, and only by exactly one.
ALTER TABLE roles ADD COLUMN permission_version bigint NOT NULL DEFAULT 1;

-- +goose StatementBegin
CREATE FUNCTION app.guard_permission_version() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.permission_version := 1;
    RETURN NEW;
  END IF;
  -- CX-D1-1: the flag alone can be set by any session, so the change must also arrive
  -- from inside a trigger (the version trigger is the only one that updates roles).
  IF NEW.permission_version IS DISTINCT FROM OLD.permission_version
     AND (pg_catalog.pg_trigger_depth() < 2
          OR current_setting('acube.permission_version_bump', true) IS DISTINCT FROM 'on'
          OR NEW.permission_version <> OLD.permission_version + 1) THEN
    RAISE EXCEPTION 'permission_version changes only with the role''s permissions' USING ERRCODE = 'ACB04';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER a_guard_permission_version BEFORE INSERT OR UPDATE ON roles
  FOR EACH ROW EXECUTE FUNCTION app.guard_permission_version();

-- The changed rows arrive as transition tables (one trigger per event, because an INSERT
-- trigger has no OLD TABLE); each statement raises every affected role once.
-- +goose StatementBegin
CREATE FUNCTION app.bump_permission_version_ins() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM set_config('acube.permission_version_bump', 'on', true);
  UPDATE public.roles r SET permission_version = r.permission_version + 1
   WHERE (r.tenant_id, r.id) IN (SELECT DISTINCT n.tenant_id, n.role_id FROM changed_new n);
  PERFORM set_config('acube.permission_version_bump', 'off', true);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.bump_permission_version_del() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM set_config('acube.permission_version_bump', 'on', true);
  UPDATE public.roles r SET permission_version = r.permission_version + 1
   WHERE (r.tenant_id, r.id) IN (SELECT DISTINCT o.tenant_id, o.role_id FROM changed_old o);
  PERFORM set_config('acube.permission_version_bump', 'off', true);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.bump_permission_version_upd() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM set_config('acube.permission_version_bump', 'on', true);
  UPDATE public.roles r SET permission_version = r.permission_version + 1
   WHERE (r.tenant_id, r.id) IN (SELECT n.tenant_id, n.role_id FROM changed_new n
                                 UNION SELECT o.tenant_id, o.role_id FROM changed_old o);
  PERFORM set_config('acube.permission_version_bump', 'off', true);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER z_permission_version_ins AFTER INSERT ON role_permissions
  REFERENCING NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION app.bump_permission_version_ins();
CREATE TRIGGER z_permission_version_del AFTER DELETE ON role_permissions
  REFERENCING OLD TABLE AS changed_old FOR EACH STATEMENT EXECUTE FUNCTION app.bump_permission_version_del();
CREATE TRIGGER z_permission_version_upd AFTER UPDATE ON role_permissions
  REFERENCING OLD TABLE AS changed_old NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION app.bump_permission_version_upd();

-- Grant provenance (11.5, 11.7, 11.10, 11.11, 12). provenance is NULL for an ordinary
-- delegated or approved grant; v16 names only the two bootstrap values (IMP-009).
ALTER TABLE user_roles
  ADD COLUMN granted_by uuid,
  ADD COLUMN granted_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN approved_by uuid,
  ADD COLUMN approved_role_version bigint,
  ADD COLUMN provenance text;
ALTER TABLE user_roles
  ADD CONSTRAINT user_roles_granted_by_fkey FOREIGN KEY (tenant_id, granted_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT user_roles_approved_by_fkey FOREIGN KEY (tenant_id, approved_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT user_roles_provenance_check CHECK (provenance IN ('bootstrap_first_admin', 'bootstrap_second_admin')),
  ADD CONSTRAINT user_roles_approval_pair CHECK ((approved_by IS NULL) = (approved_role_version IS NULL));

-- Tenant creation in progress (owner-only marker; platform_create_tenant inserts and removes
-- its own row inside its transaction). No runtime privilege.
CREATE TABLE app.tenant_creations (
  tenant_id uuid PRIMARY KEY,
  xact_id   xid8 NOT NULL
);
COMMENT ON TABLE app.tenant_creations IS 'Marks a company being created by platform_create_tenant in the current transaction (11.5 granted_by rule). No runtime privilege.';

-- granted_by may be NULL only inside platform_create_tenant for that company (11.5).
-- +goose StatementBegin
CREATE FUNCTION app.guard_granted_by() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.granted_by IS NULL AND NOT EXISTS (
       SELECT 1 FROM app.tenant_creations c WHERE c.tenant_id = NEW.tenant_id AND c.xact_id = pg_current_xact_id()) THEN
    RAISE EXCEPTION 'a role grant records its granter' USING ERRCODE = 'ACB04';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER a_guard_granted_by BEFORE INSERT OR UPDATE OF granted_by ON user_roles
  FOR EACH ROW EXECUTE FUNCTION app.guard_granted_by();

-- Organization-admin-equivalent (11.5, 11.14): effective rights only, over every grant the
-- user holds (active or approved-but-inactive; status ignored). Requires all-branch use of
-- users.manage and access.roles.assign, and may_assign of every current tenant code.
-- app.admin_equivalent_change answers the same question as if one grant (p_skip_grant) did
-- not exist, one role (p_add_role, with p_add_all_branches) were granted, and one role
-- (p_edit_role) held exactly the pairs in p_edit_set: the D-3 checks judge a removal or an
-- edit, and Trigger A (11.12 A) judges a grant or an edit, before making it. It is the only
-- implementation of the definition. Internal: owner-only, no runtime grant.
-- +goose StatementBegin
CREATE FUNCTION app.admin_equivalent_change(p_user uuid, p_skip_grant uuid, p_add_role uuid, p_add_all_branches boolean,
                                            p_edit_role uuid, p_edit_set jsonb)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH u AS (SELECT us.tenant_id, us.id FROM public.users us WHERE us.id = p_user),
  g AS (SELECT rp.permission_code, rp.grant_kind, ur.all_branches
          FROM u JOIN public.user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id
          JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
         WHERE ur.id IS DISTINCT FROM p_skip_grant AND ur.role_id IS DISTINCT FROM p_edit_role
        UNION ALL
        SELECT e.code, e.kind, ur.all_branches
          FROM u JOIN public.user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id AND ur.role_id = p_edit_role
          CROSS JOIN pg_catalog.jsonb_to_recordset(coalesce(p_edit_set, '[]'::jsonb)) e (code text, kind text)
         WHERE ur.id IS DISTINCT FROM p_skip_grant
        UNION ALL
        SELECT rp.permission_code, rp.grant_kind, coalesce(p_add_all_branches, false)
          FROM u JOIN public.role_permissions rp ON rp.tenant_id = u.tenant_id AND rp.role_id = p_add_role)
  SELECT EXISTS (SELECT 1 FROM u)
     AND EXISTS (SELECT 1 FROM g WHERE g.permission_code = 'users.manage' AND g.grant_kind = 'use' AND g.all_branches)
     AND EXISTS (SELECT 1 FROM g WHERE g.permission_code = 'access.roles.assign' AND g.grant_kind = 'use' AND g.all_branches)
     AND NOT EXISTS (SELECT 1 FROM app.permission_codes pc
                      WHERE pc.scope = 'tenant'
                        AND NOT EXISTS (SELECT 1 FROM g WHERE g.permission_code = pc.code AND g.grant_kind = 'may_assign'))
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.is_admin_equivalent(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT app.admin_equivalent_change(p_user, NULL, NULL, NULL, NULL, NULL) $$;
-- +goose StatementEnd

-- The bound user holds effective may_assign of a tenant code, with the 11.5 two-step rule.
-- Internal: owner-only, no runtime grant; used by the delegation functions.
-- +goose StatementBegin
CREATE FUNCTION app.current_user_may_assign(p_code text) RETURNS boolean
LANGUAGE plpgsql STABLE PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); b record;
BEGIN
  IF p_code IS NULL OR p_code !~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$' OR t IS NULL THEN
    RETURN false;
  END IF;
  IF app.user_is_privileged(t, u) THEN
    SELECT * INTO b FROM app.current_binding();
    IF NOT EXISTS (SELECT 1 FROM public.sessions s
                    WHERE s.id = b.session_id AND s.tenant_id = t AND s.mfa_verified_at IS NOT NULL) THEN
      RETURN false;
    END IF;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.user_roles ur
                   JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                  WHERE ur.tenant_id = t AND ur.user_id = u AND rp.permission_code = p_code
                    AND rp.grant_kind = 'may_assign' AND rp.scope = 'tenant');
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_equivalent_change(uuid, uuid, uuid, boolean, uuid, jsonb), app.is_admin_equivalent(uuid), app.current_user_may_assign(text) FROM PUBLIC;

-- Every reader of role_permissions reads 'use' rows only (11.5). CREATE OR REPLACE keeps
-- each function's owner, grants and settings.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.current_user_has_permission(p_code text) RETURNS boolean
LANGUAGE plpgsql STABLE PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); b record;
BEGIN
  IF p_code IS NULL OR p_code !~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$' OR t IS NULL THEN
    RETURN false;
  END IF;
  -- 11.5 "Effect on two-step": a privileged user (a role with requires_two_step) holds no
  -- permission until the bound session is two-step verified.
  IF app.user_is_privileged(t, u) THEN
    SELECT * INTO b FROM app.current_binding();
    IF NOT EXISTS (SELECT 1 FROM public.sessions s
                    WHERE s.id = b.session_id AND s.tenant_id = t AND s.mfa_verified_at IS NOT NULL) THEN
      RETURN false;
    END IF;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.user_roles ur
                   JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                  WHERE ur.tenant_id = t AND ur.user_id = u AND rp.permission_code = p_code
                    AND rp.grant_kind = 'use');
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.records_manage_covers(p_branch_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_has_permission('employees.records.manage') AND EXISTS (
    SELECT 1 FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
     WHERE ur.tenant_id = app.current_tenant_id() AND ur.user_id = app.current_user_id()
       AND rp.permission_code = 'employees.records.manage' AND rp.grant_kind = 'use'
       AND (ur.all_branches OR EXISTS (SELECT 1 FROM public.user_role_branches urb
                                        WHERE urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
                                          AND urb.branch_id = p_branch_id)))
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.structure_manage_all() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_has_permission('organization.structure.manage') AND EXISTS (
    SELECT 1 FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
     WHERE ur.tenant_id = app.current_tenant_id() AND ur.user_id = app.current_user_id() AND ur.all_branches
       AND rp.permission_code = 'organization.structure.manage' AND rp.grant_kind = 'use')
$$;
-- +goose StatementEnd

-- ---------------------------------------------------------------------------
-- D2. Refusals and the immediate actions that remove access (11.5 D-2, D-3, D-5, D-6;
--     11.8; 11.13 "Immediate actions"; r5 Part F, D.2, D.8, E.2; IMP-010, IMP-011)
-- ---------------------------------------------------------------------------

-- The typed result of a Stage D function (r5 F.3). A recorded refusal is returned, never
-- raised, so the API's transaction owner can commit its audit and notification rows.
CREATE TYPE app.action_outcome AS (
  outcome     text,  -- done | pending | refused | invalidated | conflict
  reason_code text,  -- refused: an F.2 code; conflict: an F.3 conflict code; otherwise NULL
  result_id   uuid   -- the created or affected row, or the request; NULL when there is none
);
GRANT USAGE ON TYPE app.action_outcome TO acube_app;

-- After 00009 only delegation-checked database functions perform these actions (r5 D.2).
-- Each name moves in the unit that adds its writer: user.role_granted in D3, user.invited
-- in D5 (a reserved name must have a database writer: check-audit-actions.mjs).
DELETE FROM app.application_audit_actions WHERE action IN ('user.role_revoked', 'user.disabled', 'user.enabled');
INSERT INTO app.database_audit_actions (action) VALUES
  ('user.role_revoked'), ('user.disabled'), ('user.enabled'),
  -- Database-only (r5 D.3 #22): a Part F refusal.
  ('user.action_refused');

-- The security notification catalogue with its fixed titles (r5 E.2; IMP-003). Bodies are
-- always empty and links stay empty until Prompt 07 builds the screens (r5 E.1). No
-- runtime privilege.
CREATE TABLE app.security_notification_types (
  notification_type text PRIMARY KEY CHECK (notification_type ~ '^security\.[a-z][a-z_]*$'),
  title             text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200)
);
INSERT INTO app.security_notification_types (notification_type, title) VALUES
  ('security.approval_requested', 'A security change needs approval'),
  ('security.approval_decided', 'A security request was decided'),
  ('security.access_removed', 'Access was removed from an account'),
  ('security.grant_removed_at_acceptance', 'A role was not activated when an invitation was accepted'),
  ('security.action_refused', 'A restricted security action was refused'),
  ('security.second_admin_update', 'Second administrator request updated'),
  ('security.clearance_pending', 'Recovery protection remains until the email is verified'),
  ('security.clearance_repeated', 'Recovery clearance was started again'),
  ('security.clearance_completed', 'Recovery protection was cleared'),
  ('security.clearance_restart_required', 'Recovery clearance must restart'),
  ('security.suspension_requested', 'A company suspension was requested');

-- D-5: every rights-changing function runs in read committed isolation and first locks the
-- company row. Any other isolation is a server defect (0A000, mapped to 500; IMP-011).
-- After the lock the actor is re-checked against committed state: the bound session must
-- still be live and the actor still active, so an actor disabled or signed out by a
-- concurrent transaction that committed first cannot act (ACB04; IMP-011).
-- +goose StatementBegin
CREATE FUNCTION app.lock_company_for_change(p_tenant uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE sid uuid;
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'rights changes run only in read committed isolation' USING ERRCODE = '0A000';
  END IF;
  PERFORM 1 FROM public.tenants t WHERE t.id = p_tenant FOR NO KEY UPDATE;
  SELECT b.session_id INTO sid FROM app.current_binding() b;
  IF NOT EXISTS (SELECT 1 FROM public.sessions s JOIN public.users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
                  WHERE s.id = sid AND s.tenant_id = p_tenant AND s.revoked_at IS NULL AND u.status = 'active') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd

-- The bound user holds effective may_assign for every code of the role, of either kind
-- (D-1 for grants, 11.8 for revocation). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.current_user_may_assign_role(p_tenant uuid, p_role uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.role_permissions rp
                      WHERE rp.tenant_id = p_tenant AND rp.role_id = p_role
                        AND NOT app.current_user_may_assign(rp.permission_code))
$$;
-- +goose StatementEnd

-- 11.8 dominance: the bound user holds effective may_assign for every code, of either kind,
-- that the target effectively holds, including approved grants waiting for acceptance
-- (11.12 E). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.current_user_dominates(p_target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.user_roles ur
                       JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                      WHERE ur.tenant_id = app.current_tenant_id() AND ur.user_id = p_target
                        AND NOT app.current_user_may_assign(rp.permission_code))
$$;
-- +goose StatementEnd

-- D-3: an active admin-equivalent user remains if p_skip_user were not active and grant
-- p_skip_grant did not exist. Internal; called under the company lock.
-- +goose StatementBegin
CREATE FUNCTION app.active_admin_remains(p_tenant uuid, p_skip_user uuid, p_skip_grant uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.users u
                  WHERE u.tenant_id = p_tenant AND u.status = 'active' AND u.id IS DISTINCT FROM p_skip_user
                    AND app.admin_equivalent_change(u.id, p_skip_grant, NULL, NULL, NULL, NULL))
$$;
-- +goose StatementEnd

-- 11.13 protected target, judged by rights alone (status ignored): admin-equivalent, or any
-- sensitive use or may_assign right. Units D3 and D7 add pending gated requests and the
-- sticky recovery_protected flag (11.16 A). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.is_protected_target(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.is_admin_equivalent(p_user) OR EXISTS (
    SELECT 1 FROM public.users us
      JOIN public.user_roles ur ON ur.tenant_id = us.tenant_id AND ur.user_id = us.id
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
      JOIN app.permission_codes pc ON pc.code = rp.permission_code
     WHERE us.id = p_user AND pc.sensitive)
$$;
-- +goose StatementEnd

-- Security notifications to the active admin-equivalent users of a company, minus the
-- excluded users (r5 E.1, E.2). Fixed title from the catalogue; empty body; no link.
-- Internal; called under the company lock, in the same transaction as the audit row.
-- +goose StatementBegin
CREATE FUNCTION app.notify_admins(p_tenant uuid, p_type text, p_exclude uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE ttl text; ex uuid[] := pg_catalog.array_remove(coalesce(p_exclude, '{}'::uuid[]), NULL);
BEGIN
  SELECT nt.title INTO ttl FROM app.security_notification_types nt WHERE nt.notification_type = p_type;
  IF ttl IS NULL THEN
    RAISE EXCEPTION 'unknown security notification type' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, title)
  SELECT p_tenant, u.id, p_type, ttl FROM public.users u
   WHERE u.tenant_id = p_tenant AND u.status = 'active' AND u.id <> ALL (ex) AND app.is_admin_equivalent(u.id);
END
$$;
-- +goose StatementEnd

-- Records a Part F refusal (r5 F.2, F.3, F.4, D.8) and returns it. Writes exactly one
-- user.action_refused row, with the bound actor and company, and the security.action_refused
-- notifications to active admin-equivalent users other than the actor and the target (U-17
-- default B, IMP-004). The operation and reason are closed lists; no_eligible_approver is the
-- IMP-002a addendum's value (unit D7d). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.record_refusal(p_operation text, p_reason text, p_target uuid, p_role uuid, p_request uuid)
RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id();
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_operation IS NULL OR p_operation NOT IN (
       'admin_grant_user_role', 'admin_revoke_user_role', 'admin_set_user_status', 'admin_revoke_user_sessions',
       'admin_request_role_change', 'admin_approve_role_change', 'admin_reject_role_change',
       'admin_approve_role_grant', 'admin_reject_role_grant', 'admin_revoke_invitation',
       'admin_request_account_action', 'admin_approve_account_action', 'admin_reject_account_action')
     OR p_reason IS NULL OR p_reason NOT IN (
       'delegation_missing_may_assign', 'delegation_self', 'delegation_last_admin', 'delegation_branch_scope',
       'not_dominant', 'approver_ineligible', 'restricted_actor', 'no_eligible_approver')
     OR (p_target IS NULL AND p_role IS NULL) THEN
    RAISE EXCEPTION 'invalid refusal record' USING ERRCODE = '22023';
  END IF;
  PERFORM app.write_audit(t, 'user', u, 'user.action_refused',
                          CASE WHEN p_target IS NOT NULL THEN 'user' ELSE 'role' END, coalesce(p_target, p_role),
                          pg_catalog.jsonb_build_object('operation', p_operation, 'reason_code', p_reason,
                            'target_user_id', p_target, 'role_id', p_role, 'request_id', p_request));
  PERFORM app.notify_admins(t, 'security.action_refused', ARRAY[u, p_target]);
  RETURN ROW('refused', p_reason, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.lock_company_for_change(uuid), app.current_user_may_assign_role(uuid, uuid),
  app.current_user_dominates(uuid), app.active_admin_remains(uuid, uuid, uuid), app.is_protected_target(uuid),
  app.notify_admins(uuid, text, uuid[]), app.record_refusal(text, text, uuid, uuid, uuid) FROM PUBLIC;

-- Removing a grant (11.1, 11.5, 11.8; r5 F.2, F.5): access.roles.assign; not self (D-2);
-- may_assign for every code of the role being removed (not_dominant); an active
-- admin-equivalent user must remain (D-3). Writes user.role_revoked with the D-6 fields and
-- tells the admins (security.access_removed). 11.17 does not bar a restricted actor from
-- revoking roles, a protective action (IMP-022).
-- +goose StatementBegin
CREATE FUNCTION app.admin_revoke_user_role(p_user_role_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; g record; codes jsonb; branch_list jsonb;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO g FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.id = p_user_role_id FOR UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF g.user_id = b.user_id THEN
    RETURN app.record_refusal('admin_revoke_user_role', 'delegation_self', g.user_id, g.role_id, NULL);
  END IF;
  IF NOT app.current_user_may_assign_role(b.tenant_id, g.role_id) THEN
    RETURN app.record_refusal('admin_revoke_user_role', 'not_dominant', g.user_id, g.role_id, NULL);
  END IF;
  IF NOT app.active_admin_remains(b.tenant_id, NULL, g.id) THEN
    RETURN app.record_refusal('admin_revoke_user_role', 'delegation_last_admin', g.user_id, g.role_id, NULL);
  END IF;
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('code', rp.permission_code, 'kind', rp.grant_kind)
                    ORDER BY rp.permission_code COLLATE "C", rp.grant_kind COLLATE "C"), '[]'::jsonb) INTO codes
    FROM public.role_permissions rp WHERE rp.tenant_id = b.tenant_id AND rp.role_id = g.role_id;
  SELECT coalesce(pg_catalog.jsonb_agg(urb.branch_id ORDER BY urb.branch_id), '[]'::jsonb) INTO branch_list
    FROM public.user_role_branches urb WHERE urb.tenant_id = b.tenant_id AND urb.user_role_id = g.id;
  DELETE FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.id = g.id;  -- its user_role_branches rows cascade
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.role_revoked', 'user', g.user_id,
    pg_catalog.jsonb_build_object('user_role_id', g.id, 'role_id', g.role_id, 'codes', codes,
      'all_branches', g.all_branches, 'branch_ids', CASE WHEN g.all_branches THEN '[]'::jsonb ELSE branch_list END,
      'request_id', NULL));
  PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', NULL);
  RETURN ROW('done', NULL, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Status changes (11.1, 11.8, 11.13): users.manage; active <-> disabled only; never an
-- invited user; not self; dominance; D-3 for disabling. Disabling is immediate and revokes
-- sessions and trusted devices. Reactivating a protected target belongs to the 11.13
-- workflow (unit D7); until then it is refused generically (ACB04, IMP-011). Same status
-- again is a conflict (no_change). Unit D7b replaces this function (reactivation workflow);
-- unit D7c adds the restricted-actor bar for disabling.
-- +goose StatementBegin
CREATE FUNCTION app.admin_set_user_status(p_user_id uuid, p_status text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; tu record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('active', 'disabled') THEN
    RAISE EXCEPTION 'status must be active or disabled' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('users.manage') OR tu.status = 'invited' THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF tu.id = b.user_id THEN
    RETURN app.record_refusal('admin_set_user_status', 'delegation_self', tu.id, NULL, NULL);
  END IF;
  IF NOT app.current_user_dominates(tu.id) THEN
    RETURN app.record_refusal('admin_set_user_status', 'not_dominant', tu.id, NULL, NULL);
  END IF;
  IF p_status = 'disabled' AND tu.status = 'active' AND NOT app.active_admin_remains(b.tenant_id, tu.id, NULL) THEN
    RETURN app.record_refusal('admin_set_user_status', 'delegation_last_admin', tu.id, NULL, NULL);
  END IF;
  IF tu.status = p_status THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  IF p_status = 'disabled' THEN
    UPDATE public.users u SET status = 'disabled', disabled_at = now() WHERE u.tenant_id = b.tenant_id AND u.id = tu.id;
    UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = b.tenant_id AND x.user_id = tu.id AND x.revoked_at IS NULL;
    UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = b.tenant_id AND d.user_id = tu.id AND d.revoked_at IS NULL;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.disabled', 'user', tu.id);
    PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', NULL);
  ELSE
    IF app.is_protected_target(tu.id) THEN
      RAISE EXCEPTION 'reactivating a protected account needs approval' USING ERRCODE = 'ACB04';
    END IF;
    UPDATE public.users u SET status = 'active', disabled_at = NULL WHERE u.tenant_id = b.tenant_id AND u.id = tu.id;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.enabled', 'user', tu.id);
  END IF;
  RETURN ROW('done', NULL, tu.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Revoking another user's sessions (11.1, 11.8, 11.13): users.manage; not self; dominance.
-- Replaces the 00008 version, which returned the count; the count stays in the audit row.
-- A restricted actor may not revoke the target's sessions (11.17; unit D7c).
DROP FUNCTION app.admin_revoke_user_sessions(uuid);
-- +goose StatementBegin
CREATE FUNCTION app.admin_revoke_user_sessions(p_user_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; n integer;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id)
     OR NOT app.current_user_has_permission('users.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_user_id = b.user_id THEN
    RETURN app.record_refusal('admin_revoke_user_sessions', 'delegation_self', p_user_id, NULL, NULL);
  END IF;
  IF NOT app.current_user_dominates(p_user_id) THEN
    RETURN app.record_refusal('admin_revoke_user_sessions', 'not_dominant', p_user_id, NULL, NULL);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, p_user_id) THEN
    RETURN app.record_refusal('admin_revoke_user_sessions', 'restricted_actor', p_user_id, NULL, NULL);
  END IF;
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.tenant_id = b.tenant_id AND x.user_id = p_user_id AND x.revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.sessions_revoked', 'user', p_user_id, pg_catalog.jsonb_build_object('count', n));
  PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', NULL);
  RETURN ROW('done', NULL, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd
GRANT EXECUTE ON FUNCTION app.admin_revoke_user_role(uuid), app.admin_set_user_status(uuid, text),
  app.admin_revoke_user_sessions(uuid) TO acube_app;

-- ---------------------------------------------------------------------------
-- D3. Granting roles, with sensitive-role approval (11.1, 11.5 D-1, D-2, D-5, D-6; 11.7;
--     11.9 D-12; 11.12 A, E, F; 11.13; 11.14; r5 F, D.8, E.2; IMP-012)
-- ---------------------------------------------------------------------------

-- user.role_granted now has a database writer (r5 D.2); the role_grant.* names are
-- database-only (r5 D.3 #1-#5).
DELETE FROM app.application_audit_actions WHERE action IN ('user.role_granted');
INSERT INTO app.database_audit_actions (action) VALUES
  ('user.role_granted'), ('role_grant.requested'), ('role_grant.approved'), ('role_grant.rejected'),
  ('role_grant.cancelled'), ('role_grant.invalidated');

-- Sensitive-role grant requests (11.7). Immutable apart from their decision. target_email
-- is the target's email when requested (11.12 C: every approval records it; acceptance
-- compares it, unit D5). triggers records which of 11.12 A's triggers applied.
-- invalidation_cause uses r5 D.8's enum. user_role_id is a historical reference to the
-- grant created on approval (no foreign key: the grant may later be revoked).
CREATE TABLE role_grant_requests (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  target_user_id     uuid NOT NULL,
  target_email       text NOT NULL,
  role_id            uuid NOT NULL,
  all_branches       boolean NOT NULL,
  branch_ids         uuid[] NOT NULL,
  role_version       bigint NOT NULL CHECK (role_version >= 1),
  use_codes          text[] NOT NULL,
  triggers           text[] NOT NULL CHECK (cardinality(triggers) BETWEEN 1 AND 3 AND triggers <@ ARRAY['A', 'B', 'C']),
  requested_by       uuid NOT NULL,
  requested_at       timestamptz NOT NULL DEFAULT now(),
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'invalidated')),
  decided_by         uuid,
  decided_at         timestamptz,
  decision_reason    text CHECK (length(btrim(decision_reason)) BETWEEN 1 AND 500),
  invalidation_cause text CHECK (invalidation_cause IN ('role_changed', 'requester_not_entitled', 'target_removed',
                                                        'branch_removed', 'recovery', 'acceptance_check_failed')),
  user_role_id       uuid,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, target_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id),
  CHECK (all_branches = (cardinality(branch_ids) = 0)),
  CHECK ((status = 'pending') = (decided_at IS NULL)),
  CHECK ((status = 'approved') = (user_role_id IS NOT NULL)),
  CHECK ((status = 'rejected') = (decision_reason IS NOT NULL)),
  CHECK ((status = 'invalidated') = (invalidation_cause IS NOT NULL)),
  CHECK (status NOT IN ('approved', 'rejected', 'cancelled') OR decided_by IS NOT NULL)
);
CREATE INDEX role_grant_requests_pending_idx ON role_grant_requests (tenant_id, role_id) WHERE status = 'pending';
CREATE INDEX role_grant_requests_target_idx ON role_grant_requests (tenant_id, target_user_id);
SELECT app.apply_tenant_policy('role_grant_requests');
GRANT SELECT ON role_grant_requests TO acube_app;
COMMENT ON TABLE role_grant_requests IS 'Sensitive-role grant requests (design 11.7). Written only by the owner-only grant functions; immutable apart from the decision.';

-- +goose StatementBegin
CREATE FUNCTION app.guard_role_grant_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'pending' OR NEW.status = 'pending'
     OR (NEW.id, NEW.tenant_id, NEW.target_user_id, NEW.target_email, NEW.role_id, NEW.all_branches, NEW.branch_ids,
         NEW.role_version, NEW.use_codes, NEW.triggers, NEW.requested_by, NEW.requested_at)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.target_user_id, OLD.target_email, OLD.role_id, OLD.all_branches, OLD.branch_ids,
         OLD.role_version, OLD.use_codes, OLD.triggers, OLD.requested_by, OLD.requested_at) THEN
    RAISE EXCEPTION 'a role grant request changes only by its decision' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER a_guard_role_grant_request BEFORE UPDATE OR DELETE ON role_grant_requests
  FOR EACH ROW EXECUTE FUNCTION app.guard_role_grant_request();

-- A change to a role's permissions invalidates its pending grant requests at once (11.7
-- table; actor system, r5 D.3 #5). One trigger per event, as for the version trigger.
-- p_roles holds [tenant_id, role_id] pairs, so every write is filtered by tenant too
-- (Codex CX-D4-1; role ids are globally unique, so this is defence in depth).
-- +goose StatementBegin
CREATE FUNCTION app.invalidate_grant_requests(p_roles uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE q record;
BEGIN
  FOR q IN UPDATE public.role_grant_requests r SET status = 'invalidated', decided_at = now(), invalidation_cause = 'role_changed'
            WHERE r.status = 'pending'
              AND (r.tenant_id, r.role_id) IN (SELECT p_roles[i][1], p_roles[i][2] FROM pg_catalog.generate_subscripts(p_roles, 1) i)
            RETURNING r.* LOOP
    PERFORM app.write_audit(q.tenant_id, 'system', NULL, 'role_grant.invalidated', 'user', q.target_user_id,
      pg_catalog.jsonb_build_object('request_id', q.id, 'role_id', q.role_id, 'cause', 'role_changed'));
  END LOOP;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.invalidate_grant_requests_new() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.invalidate_grant_requests(ARRAY(SELECT DISTINCT ARRAY[n.tenant_id, n.role_id] FROM changed_new n));
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.invalidate_grant_requests_old() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.invalidate_grant_requests(ARRAY(SELECT DISTINCT ARRAY[o.tenant_id, o.role_id] FROM changed_old o));
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.invalidate_grant_requests_both() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.invalidate_grant_requests(ARRAY(SELECT ARRAY[n.tenant_id, n.role_id] FROM changed_new n UNION SELECT ARRAY[o.tenant_id, o.role_id] FROM changed_old o));
  RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER y_invalidate_grant_requests_ins AFTER INSERT ON role_permissions
  REFERENCING NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION app.invalidate_grant_requests_new();
CREATE TRIGGER y_invalidate_grant_requests_del AFTER DELETE ON role_permissions
  REFERENCING OLD TABLE AS changed_old FOR EACH STATEMENT EXECUTE FUNCTION app.invalidate_grant_requests_old();
CREATE TRIGGER y_invalidate_grant_requests_upd AFTER UPDATE ON role_permissions
  REFERENCING OLD TABLE AS changed_old NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION app.invalidate_grant_requests_both();

-- Delegation checks for a named user (used for the requester at approval, who has no bound
-- session; the bound user's own checks add the 11.5 two-step rule). Internal.
-- The user holds effective use of the code through any grant.
-- +goose StatementBegin
CREATE FUNCTION app.user_has_use(p_tenant uuid, p_user uuid, p_code text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
                   JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                  WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user AND rp.permission_code = p_code AND rp.grant_kind = 'use')
$$;
-- +goose StatementEnd
-- D-1 for a named user: effective may_assign for every code of the role, of either kind.
-- +goose StatementBegin
CREATE FUNCTION app.user_may_assign_role(p_tenant uuid, p_user uuid, p_role uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.role_permissions rp
                      WHERE rp.tenant_id = p_tenant AND rp.role_id = p_role
                        AND NOT EXISTS (SELECT 1 FROM public.user_roles ur
                                          JOIN public.role_permissions mp ON mp.tenant_id = ur.tenant_id AND mp.role_id = ur.role_id
                                         WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user
                                           AND mp.permission_code = rp.permission_code AND mp.grant_kind = 'may_assign'))
$$;
-- +goose StatementEnd
-- D-12: the user's assignment scope (the union of the branch scopes of their grants that
-- include use of access.roles.assign; all branches if any such grant has all_branches)
-- covers the requested scope.
-- +goose StatementBegin
CREATE FUNCTION app.user_assignment_covers(p_tenant uuid, p_user uuid, p_all boolean, p_branches uuid[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH a AS (SELECT ur.id, ur.all_branches FROM public.user_roles ur
               JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
              WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user
                AND rp.permission_code = 'access.roles.assign' AND rp.grant_kind = 'use')
  SELECT EXISTS (SELECT 1 FROM a WHERE a.all_branches)
      OR (NOT p_all AND EXISTS (SELECT 1 FROM a) AND NOT EXISTS (
            SELECT 1 FROM pg_catalog.unnest(p_branches) b (id)
             WHERE NOT EXISTS (SELECT 1 FROM a JOIN public.user_role_branches urb ON urb.tenant_id = p_tenant AND urb.user_role_id = a.id
                                WHERE urb.branch_id = b.id)))
$$;
-- +goose StatementEnd

-- 11.14 "gain": granting the role with this scope would give the user a sensitive code of
-- this kind in a scope their current grants (active or approved-but-inactive) do not cover,
-- leaving out grant p_skip_grant (acceptance judges a grant without itself, unit D5c).
-- Internal.
-- +goose StatementBegin
CREATE FUNCTION app.grant_gains_sensitive(p_user uuid, p_role uuid, p_all boolean, p_branches uuid[], p_kind text, p_skip_grant uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users us
      JOIN public.role_permissions rp ON rp.tenant_id = us.tenant_id AND rp.role_id = p_role AND rp.grant_kind = p_kind
      JOIN app.permission_codes pc ON pc.code = rp.permission_code AND pc.sensitive
     WHERE us.id = p_user
       AND NOT EXISTS (SELECT 1 FROM public.user_roles ur
                         JOIN public.role_permissions hp ON hp.tenant_id = ur.tenant_id AND hp.role_id = ur.role_id
                        WHERE ur.tenant_id = us.tenant_id AND ur.user_id = us.id AND ur.all_branches
                          AND ur.id IS DISTINCT FROM p_skip_grant
                          AND hp.permission_code = rp.permission_code AND hp.grant_kind = p_kind)
       AND (p_all OR EXISTS (
             SELECT 1 FROM pg_catalog.unnest(p_branches) b (id)
              WHERE NOT EXISTS (SELECT 1 FROM public.user_roles ur
                                  JOIN public.role_permissions hp ON hp.tenant_id = ur.tenant_id AND hp.role_id = ur.role_id
                                  JOIN public.user_role_branches urb ON urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
                                 WHERE ur.tenant_id = us.tenant_id AND ur.user_id = us.id AND urb.branch_id = b.id
                                   AND ur.id IS DISTINCT FROM p_skip_grant
                                   AND hp.permission_code = rp.permission_code AND hp.grant_kind = p_kind))))
$$;
-- +goose StatementEnd

-- 11.12 A for a grant (the grant case of v16's app.approval_required; role edits are unit
-- D4): the triggers that apply, sorted. Empty means the grant applies at once. Grant
-- p_skip_grant is left out of the user's current state (NULL for a new grant). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.grant_approval_triggers(p_user uuid, p_role uuid, p_all boolean, p_branches uuid[], p_skip_grant uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.array_remove(ARRAY[
    CASE WHEN NOT app.admin_equivalent_change(p_user, p_skip_grant, NULL, NULL, NULL, NULL)
          AND app.admin_equivalent_change(p_user, p_skip_grant, p_role, p_all, NULL, NULL) THEN 'A' END,
    CASE WHEN app.grant_gains_sensitive(p_user, p_role, p_all, p_branches, 'may_assign', p_skip_grant) THEN 'B' END,
    CASE WHEN app.grant_gains_sensitive(p_user, p_role, p_all, p_branches, 'use', p_skip_grant) THEN 'C' END], NULL)
$$;
-- +goose StatementEnd

-- Creates a grant and its branches. Internal; callers have made every check.
-- +goose StatementBegin
CREATE FUNCTION app.create_grant(p_tenant uuid, p_user uuid, p_role uuid, p_all boolean, p_branches uuid[],
                                 p_granted_by uuid, p_approved_by uuid, p_approved_version bigint) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE gid uuid;
BEGIN
  INSERT INTO public.user_roles (tenant_id, user_id, role_id, all_branches, granted_by, approved_by, approved_role_version)
  VALUES (p_tenant, p_user, p_role, p_all, p_granted_by, p_approved_by, p_approved_version) RETURNING id INTO gid;
  INSERT INTO public.user_role_branches (tenant_id, user_role_id, branch_id)
  SELECT p_tenant, gid, b FROM pg_catalog.unnest(p_branches) b;
  RETURN gid;
END
$$;
-- +goose StatementEnd

-- The D-6 fields of a grant (r5 D.8 "Moved names"): its codes now, scope and request.
-- +goose StatementBegin
CREATE FUNCTION app.grant_audit_details(p_grant uuid, p_request uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.jsonb_build_object('user_role_id', ur.id, 'role_id', ur.role_id,
    'codes', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('code', rp.permission_code, 'kind', rp.grant_kind)
                ORDER BY rp.permission_code COLLATE "C", rp.grant_kind COLLATE "C"), '[]'::jsonb)
                FROM public.role_permissions rp WHERE rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id),
    'all_branches', ur.all_branches,
    'branch_ids', (SELECT coalesce(pg_catalog.jsonb_agg(urb.branch_id ORDER BY urb.branch_id), '[]'::jsonb)
                     FROM public.user_role_branches urb WHERE urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id),
    'request_id', p_request)
    FROM public.user_roles ur WHERE ur.id = p_grant
$$;
-- +goose StatementEnd

-- Notifications to named users of the company (r5 E.2 recipients that are not "the
-- admins"). Fixed title; empty body; each user once. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.notify_users(p_tenant uuid, p_type text, p_users uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE ttl text;
BEGIN
  SELECT nt.title INTO ttl FROM app.security_notification_types nt WHERE nt.notification_type = p_type;
  IF ttl IS NULL THEN
    RAISE EXCEPTION 'unknown security notification type' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, title)
  SELECT DISTINCT p_tenant, u.id, p_type, ttl FROM public.users u
   WHERE u.tenant_id = p_tenant AND u.id = ANY (pg_catalog.array_remove(coalesce(p_users, '{}'::uuid[]), NULL));
END
$$;
-- +goose StatementEnd

-- A decision reason (r5 A5-5, U-6 default): 1-500 characters after trimming, and no control
-- character other than a line feed. Stored as given. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.valid_decision_reason(p_reason text) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_reason IS NOT NULL AND length(btrim(p_reason)) BETWEEN 1 AND 500
     AND pg_catalog.translate(p_reason, E'\n', '') !~ '[[:cntrl:]]'
$$;
-- +goose StatementEnd

-- The bound session is two-step verified. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.current_session_verified() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM app.current_binding() b JOIN public.sessions s ON s.id = b.session_id AND s.tenant_id = b.tenant_id
                  WHERE s.mfa_verified_at IS NOT NULL)
$$;
-- +goose StatementEnd

-- 11.7 and r5 A4-2 (U-9 default, IMP-004): an approver or rejecter is an active
-- admin-equivalent user with a two-step-verified session, and neither the requester nor the
-- target. The actor is known to be active (re-checked after the company lock). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.current_user_may_decide_grant(p_requested_by uuid, p_target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() <> p_requested_by AND app.current_user_id() <> p_target
     AND app.is_admin_equivalent(app.current_user_id()) AND app.current_session_verified()
$$;
-- +goose StatementEnd

-- 11.13 protected target, extended: a pending gated request for the target counts.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.is_protected_target(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.is_admin_equivalent(p_user) OR EXISTS (
    SELECT 1 FROM public.users us
      JOIN public.user_roles ur ON ur.tenant_id = us.tenant_id AND ur.user_id = us.id
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
      JOIN app.permission_codes pc ON pc.code = rp.permission_code
     WHERE us.id = p_user AND pc.sensitive)
  OR EXISTS (SELECT 1 FROM public.role_grant_requests q WHERE q.target_user_id = p_user AND q.status = 'pending')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.invalidate_grant_requests(uuid[]), app.user_has_use(uuid, uuid, text),
  app.user_may_assign_role(uuid, uuid, uuid), app.user_assignment_covers(uuid, uuid, boolean, uuid[]),
  app.grant_gains_sensitive(uuid, uuid, boolean, uuid[], text, uuid), app.grant_approval_triggers(uuid, uuid, boolean, uuid[], uuid),
  app.create_grant(uuid, uuid, uuid, boolean, uuid[], uuid, uuid, bigint), app.grant_audit_details(uuid, uuid),
  app.notify_users(uuid, text, uuid[]), app.current_session_verified(), app.current_user_may_decide_grant(uuid, uuid),
  app.valid_decision_reason(text) FROM PUBLIC;

-- Granting a role (11.1, 11.5, 11.7, 11.9, 11.12; r5 F.2, F.5). Order: binding; parameters
-- (22023); company lock; company-scoped target, role and branches, and access.roles.assign
-- (ACB04); recorded refusals D-2, D-1, D-12; conflict 11.12 F (a role the target holds).
-- A gated grant (Triggers A-C) needs a two-step-verified session and becomes a pending
-- request; otherwise the grant is made at once. A restricted actor may not request a gated
-- grant for the target (11.17; unit D7c, recorded refusal restricted_actor).
-- +goose StatementBegin
CREATE FUNCTION app.admin_grant_user_role(p_user_id uuid, p_role_id uuid, p_all_branches boolean, p_branch_ids uuid[])
RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; tu record; rv bigint; br uuid[]; trg text[]; uc text[]; rid uuid; gid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  br := ARRAY(SELECT x FROM pg_catalog.unnest(coalesce(p_branch_ids, '{}'::uuid[])) x ORDER BY x);
  IF p_all_branches IS NULL OR p_all_branches <> (cardinality(br) = 0)
     OR pg_catalog.array_position(br, NULL) IS NOT NULL
     OR (SELECT count(DISTINCT x) FROM pg_catalog.unnest(br) x) <> cardinality(br) THEN
    RAISE EXCEPTION 'all_branches and branch_ids disagree' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT u.id, u.email INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id;
  SELECT r.permission_version INTO rv FROM public.roles r WHERE r.tenant_id = b.tenant_id AND r.id = p_role_id;
  IF tu.id IS NULL OR rv IS NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.unnest(br) x
                 WHERE NOT EXISTS (SELECT 1 FROM public.branches y WHERE y.tenant_id = b.tenant_id AND y.id = x))
     OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF tu.id = b.user_id THEN
    RETURN app.record_refusal('admin_grant_user_role', 'delegation_self', tu.id, p_role_id, NULL);
  END IF;
  IF NOT app.current_user_may_assign_role(b.tenant_id, p_role_id) THEN
    RETURN app.record_refusal('admin_grant_user_role', 'delegation_missing_may_assign', tu.id, p_role_id, NULL);
  END IF;
  IF NOT app.user_assignment_covers(b.tenant_id, b.user_id, p_all_branches, br) THEN
    RETURN app.record_refusal('admin_grant_user_role', 'delegation_branch_scope', tu.id, p_role_id, NULL);
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = tu.id AND ur.role_id = p_role_id) THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  trg := app.grant_approval_triggers(tu.id, p_role_id, p_all_branches, br, NULL);
  IF cardinality(trg) > 0 THEN
    IF app.is_restricted(b.tenant_id, b.user_id, tu.id) THEN
      RETURN app.record_refusal('admin_grant_user_role', 'restricted_actor', tu.id, p_role_id, NULL);
    END IF;
    IF NOT app.current_session_verified() THEN
      RAISE EXCEPTION 'a gated request needs a two-step-verified session' USING ERRCODE = 'ACB04';
    END IF;
    uc := ARRAY(SELECT rp.permission_code FROM public.role_permissions rp
                 WHERE rp.tenant_id = b.tenant_id AND rp.role_id = p_role_id AND rp.grant_kind = 'use'
                 ORDER BY rp.permission_code COLLATE "C");
    INSERT INTO public.role_grant_requests (tenant_id, target_user_id, target_email, role_id, all_branches, branch_ids,
                                            role_version, use_codes, triggers, requested_by)
    VALUES (b.tenant_id, tu.id, tu.email, p_role_id, p_all_branches, br, rv, uc, trg, b.user_id) RETURNING id INTO rid;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_grant.requested', 'user', tu.id,
      pg_catalog.jsonb_build_object('request_id', rid, 'role_id', p_role_id, 'role_version', rv, 'use_codes', pg_catalog.to_jsonb(uc),
        'all_branches', p_all_branches, 'branch_ids', pg_catalog.to_jsonb(br), 'triggers', pg_catalog.to_jsonb(trg)));
    PERFORM app.notify_admins(b.tenant_id, 'security.approval_requested', ARRAY[b.user_id]);
    RETURN ROW('pending', NULL, rid)::app.action_outcome;
  END IF;
  gid := app.create_grant(b.tenant_id, tu.id, p_role_id, p_all_branches, br, b.user_id, NULL, NULL);
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.role_granted', 'user', tu.id, app.grant_audit_details(gid, NULL));
  RETURN ROW('done', NULL, gid)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Approving a grant request (11.7; r5 F.2 approver rules, F.3, A4-4 lock order, A4-5).
-- Order: binding; company lock; the request (FOR UPDATE) in the company and
-- access.roles.assign (ACB04); approver rules (approver_ineligible); state (conflict); the
-- caller's version (ACB06); re-checks of the role version, the requester (active, use of
-- access.roles.assign, D-1, D-12), the target (active or invited) and the branches, any
-- failure invalidating the request (committed, U-10 default); the target already holding
-- the role (conflict). Then the grant, with granted_by, approved_by and the version.
-- +goose StatementBegin
CREATE FUNCTION app.admin_approve_role_grant(p_request_id uuid, p_role_version bigint) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; q record; rv bigint; cause text; gid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.role_grant_requests r WHERE r.tenant_id = b.tenant_id AND r.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT r.permission_version INTO rv FROM public.roles r WHERE r.tenant_id = b.tenant_id AND r.id = q.role_id;
  IF NOT app.current_user_may_decide_grant(q.requested_by, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_role_grant', 'approver_ineligible', q.target_user_id, q.role_id, q.id);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_role_grant', 'restricted_actor', q.target_user_id, q.role_id, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  IF p_role_version IS DISTINCT FROM q.role_version THEN
    RAISE EXCEPTION 'stale role version' USING ERRCODE = 'ACB06';
  END IF;
  cause := CASE
    WHEN rv IS DISTINCT FROM q.role_version THEN 'role_changed'
    WHEN NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.requested_by AND u.status = 'active')
      OR NOT app.user_has_use(b.tenant_id, q.requested_by, 'access.roles.assign')
      OR NOT app.user_may_assign_role(b.tenant_id, q.requested_by, q.role_id)
      OR NOT app.user_assignment_covers(b.tenant_id, q.requested_by, q.all_branches, q.branch_ids)
      OR app.is_restricted(b.tenant_id, q.requested_by, q.target_user_id) THEN 'requester_not_entitled'
    WHEN NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.target_user_id
                        AND u.status IN ('active', 'invited')) THEN 'target_removed'
    WHEN EXISTS (SELECT 1 FROM pg_catalog.unnest(q.branch_ids) x
                  WHERE NOT EXISTS (SELECT 1 FROM public.branches y WHERE y.tenant_id = b.tenant_id AND y.id = x)) THEN 'branch_removed'
  END;
  IF cause IS NOT NULL THEN
    UPDATE public.role_grant_requests r SET status = 'invalidated', decided_by = b.user_id, decided_at = now(), invalidation_cause = cause
     WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_grant.invalidated', 'user', q.target_user_id,
      pg_catalog.jsonb_build_object('request_id', q.id, 'role_id', q.role_id, 'cause', cause));
    RETURN ROW('invalidated', NULL, q.id)::app.action_outcome;
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = q.target_user_id AND ur.role_id = q.role_id) THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  gid := app.create_grant(b.tenant_id, q.target_user_id, q.role_id, q.all_branches, q.branch_ids, q.requested_by, b.user_id, q.role_version);
  UPDATE public.role_grant_requests r SET status = 'approved', decided_by = b.user_id, decided_at = now(), user_role_id = gid
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_grant.approved', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'role_id', q.role_id, 'role_version', q.role_version,
      'user_role_id', gid, 'requested_by', q.requested_by));
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.role_granted', 'user', q.target_user_id, app.grant_audit_details(gid, q.id));
  -- 11.7: the requester, the target and the admin-equivalent users; the approver, as the
  -- actor, is not told of their own decision (IMP-012).
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.requested_by, q.target_user_id]);
  PERFORM app.notify_admins(b.tenant_id, 'security.approval_decided', ARRAY[b.user_id, q.requested_by, q.target_user_id]);
  RETURN ROW('done', NULL, gid)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Rejecting a grant request (11.7; r5 A4-2 eligibility, U-9 default; reason 1-500, U-6
-- default). Tells the requester and the target (r5 E.2).
-- +goose StatementBegin
CREATE FUNCTION app.admin_reject_role_grant(p_request_id uuid, p_reason text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; q record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.valid_decision_reason(p_reason) THEN
    RAISE EXCEPTION 'a reason of 1 to 500 characters, without control characters, is required' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.role_grant_requests r WHERE r.tenant_id = b.tenant_id AND r.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.current_user_may_decide_grant(q.requested_by, q.target_user_id) THEN
    RETURN app.record_refusal('admin_reject_role_grant', 'approver_ineligible', q.target_user_id, q.role_id, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  UPDATE public.role_grant_requests r SET status = 'rejected', decided_by = b.user_id, decided_at = now(), decision_reason = p_reason
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_grant.rejected', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'role_id', q.role_id, 'reason', p_reason));
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.requested_by, q.target_user_id]);
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Cancelling a grant request: the requester only; anyone else gets ACB04 (r5 A4-3 applied
-- to grants). Not a recorded refusal.
-- +goose StatementBegin
CREATE FUNCTION app.admin_cancel_role_grant(p_request_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; q record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.role_grant_requests r WHERE r.tenant_id = b.tenant_id AND r.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR q.requested_by <> b.user_id THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  UPDATE public.role_grant_requests r SET status = 'cancelled', decided_by = b.user_id, decided_at = now()
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_grant.cancelled', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'role_id', q.role_id));
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd
GRANT EXECUTE ON FUNCTION app.admin_grant_user_role(uuid, uuid, boolean, uuid[]), app.admin_approve_role_grant(uuid, bigint),
  app.admin_reject_role_grant(uuid, text), app.admin_cancel_role_grant(uuid) TO acube_app;

-- ---------------------------------------------------------------------------
-- D4. Editing a role through role-change requests (11.5 D-2, D-3, D-5, D-8; 11.7 "After
--     activation"; 11.9; 11.12 A, B, H; r5 Part A, D.8, E.2, F; IMP-013)
-- ---------------------------------------------------------------------------

-- The role_change.* names are database-only (r5 D.3 #6-#10).
INSERT INTO app.database_audit_actions (action) VALUES
  ('role_change.requested'), ('role_change.applied'), ('role_change.rejected'), ('role_change.cancelled'), ('role_change.invalidated');

-- Role-change requests (11.12 B). proposed is the complete new set of pairs, sorted (r5 D.8
-- "pairs"); added and removed are its difference from the set at base_permission_version.
-- Immutable apart from the decision. decided_by is set for approved and rejected only
-- (r5 A5-4: cancelled and invalidated requests have no deciding user).
CREATE TABLE role_change_requests (
  id                      uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id               uuid NOT NULL REFERENCES tenants (id),
  role_id                 uuid NOT NULL,
  base_permission_version bigint NOT NULL CHECK (base_permission_version >= 1),
  proposed                jsonb NOT NULL CHECK (jsonb_typeof(proposed) = 'array'),
  added                   jsonb NOT NULL CHECK (jsonb_typeof(added) = 'array'),
  removed                 jsonb NOT NULL CHECK (jsonb_typeof(removed) = 'array'),
  triggers                text[] NOT NULL CHECK (cardinality(triggers) BETWEEN 1 AND 3 AND triggers <@ ARRAY['A', 'B', 'C']),
  requested_by            uuid NOT NULL,
  requested_at            timestamptz NOT NULL DEFAULT now(),
  status                  text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'invalidated')),
  decided_by              uuid,
  decided_at              timestamptz,
  decision_reason         text CHECK (length(btrim(decision_reason)) BETWEEN 1 AND 500),
  invalidation_cause      text CHECK (invalidation_cause IN ('version_changed', 'other_request_approved', 'requester_not_entitled')),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id),
  CHECK (added <> '[]'::jsonb OR removed <> '[]'::jsonb),
  CHECK ((status = 'pending') = (decided_at IS NULL)),
  CHECK ((status IN ('approved', 'rejected')) = (decided_by IS NOT NULL)),
  CHECK ((status = 'rejected') = (decision_reason IS NOT NULL)),
  CHECK ((status = 'invalidated') = (invalidation_cause IS NOT NULL))
);
CREATE INDEX role_change_requests_pending_idx ON role_change_requests (tenant_id, role_id) WHERE status = 'pending';
SELECT app.apply_tenant_policy('role_change_requests');
GRANT SELECT ON role_change_requests TO acube_app;
COMMENT ON TABLE role_change_requests IS 'Role-change requests (design 11.12 B). Written only by the owner-only role-change functions; immutable apart from the decision.';

-- +goose StatementBegin
CREATE FUNCTION app.guard_role_change_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'pending' OR NEW.status = 'pending'
     OR (NEW.id, NEW.tenant_id, NEW.role_id, NEW.base_permission_version, NEW.proposed, NEW.added, NEW.removed, NEW.triggers,
         NEW.requested_by, NEW.requested_at)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.role_id, OLD.base_permission_version, OLD.proposed, OLD.added, OLD.removed, OLD.triggers,
         OLD.requested_by, OLD.requested_at) THEN
    RAISE EXCEPTION 'a role change request changes only by its decision' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER a_guard_role_change_request BEFORE UPDATE OR DELETE ON role_change_requests
  FOR EACH ROW EXECUTE FUNCTION app.guard_role_change_request();

-- A direct change to a role's permissions (a migration, 11.12 H) invalidates its open
-- change requests too (cause version_changed, actor system). The D3 statement triggers now
-- invalidate both kinds of request; they are renamed to say so.
-- +goose StatementBegin
CREATE FUNCTION app.invalidate_change_requests(p_roles uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE q record;
BEGIN
  FOR q IN UPDATE public.role_change_requests c SET status = 'invalidated', decided_at = now(), invalidation_cause = 'version_changed'
            WHERE c.status = 'pending'
              AND (c.tenant_id, c.role_id) IN (SELECT p_roles[i][1], p_roles[i][2] FROM pg_catalog.generate_subscripts(p_roles, 1) i)
            RETURNING c.id, c.tenant_id, c.role_id LOOP
    PERFORM app.write_audit(q.tenant_id, 'system', NULL, 'role_change.invalidated', 'role', q.role_id,
      pg_catalog.jsonb_build_object('request_id', q.id, 'cause', 'version_changed'));
  END LOOP;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.invalidate_grant_requests_new() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE roles uuid[] := ARRAY(SELECT DISTINCT ARRAY[n.tenant_id, n.role_id] FROM changed_new n);
BEGIN
  PERFORM app.invalidate_grant_requests(roles);
  PERFORM app.invalidate_change_requests(roles);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.invalidate_grant_requests_old() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE roles uuid[] := ARRAY(SELECT DISTINCT ARRAY[o.tenant_id, o.role_id] FROM changed_old o);
BEGIN
  PERFORM app.invalidate_grant_requests(roles);
  PERFORM app.invalidate_change_requests(roles);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.invalidate_grant_requests_both() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE roles uuid[] := ARRAY(SELECT ARRAY[n.tenant_id, n.role_id] FROM changed_new n UNION SELECT ARRAY[o.tenant_id, o.role_id] FROM changed_old o);
BEGIN
  PERFORM app.invalidate_grant_requests(roles);
  PERFORM app.invalidate_change_requests(roles);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
ALTER TRIGGER y_invalidate_grant_requests_ins ON role_permissions RENAME TO y_invalidate_requests_ins;
ALTER TRIGGER y_invalidate_grant_requests_del ON role_permissions RENAME TO y_invalidate_requests_del;
ALTER TRIGGER y_invalidate_grant_requests_upd ON role_permissions RENAME TO y_invalidate_requests_upd;

-- Pairs (r5 D.8): a role's current set, sorted by code then kind. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.role_pairs(p_tenant uuid, p_role uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('code', rp.permission_code, 'kind', rp.grant_kind)
                    ORDER BY rp.permission_code COLLATE "C", rp.grant_kind COLLATE "C"), '[]'::jsonb)
    FROM public.role_permissions rp WHERE rp.tenant_id = p_tenant AND rp.role_id = p_role
$$;
-- +goose StatementEnd
-- The pairs of a that are not in b, sorted. Both are sets of two-key objects. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.pairs_minus(a jsonb, b jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(pg_catalog.jsonb_agg(e ORDER BY e ->> 'code' COLLATE "C", e ->> 'kind' COLLATE "C"), '[]'::jsonb)
    FROM pg_catalog.jsonb_array_elements(a) e
   WHERE NOT b @> pg_catalog.jsonb_build_array(e)
$$;
-- +goose StatementEnd
-- A proposed set (11.12 B; r5 A5): a JSON array of {code, kind} objects with exactly those
-- keys, kind use or may_assign, an assignable tenant code, no duplicate. Returns it sorted;
-- anything else raises 22023 (422). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.normalize_role_set(p_set jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE e jsonb;
BEGIN
  IF p_set IS NULL OR pg_catalog.jsonb_typeof(p_set) <> 'array' THEN
    RAISE EXCEPTION 'the proposed set must be an array of pairs' USING ERRCODE = '22023';
  END IF;
  FOR e IN SELECT x FROM pg_catalog.jsonb_array_elements(p_set) x LOOP
    IF pg_catalog.jsonb_typeof(e) <> 'object'
       OR (SELECT pg_catalog.array_agg(k ORDER BY k COLLATE "C") FROM pg_catalog.jsonb_object_keys(e) k) IS DISTINCT FROM ARRAY['code', 'kind']
       OR pg_catalog.jsonb_typeof(e -> 'code') <> 'string' OR pg_catalog.jsonb_typeof(e -> 'kind') <> 'string'
       OR (e ->> 'kind') NOT IN ('use', 'may_assign')
       OR NOT EXISTS (SELECT 1 FROM app.permission_codes pc
                       WHERE pc.code = e ->> 'code' AND pc.scope = 'tenant' AND pc.delegation_policy = 'admin_assignable') THEN
      RAISE EXCEPTION 'invalid pair in the proposed set' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_catalog.jsonb_array_elements(p_set))
     <> (SELECT count(DISTINCT (x ->> 'code', x ->> 'kind')) FROM pg_catalog.jsonb_array_elements(p_set) x) THEN
    RAISE EXCEPTION 'duplicate pair in the proposed set' USING ERRCODE = '22023';
  END IF;
  RETURN (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('code', x ->> 'code', 'kind', x ->> 'kind')
                            ORDER BY x ->> 'code' COLLATE "C", x ->> 'kind' COLLATE "C"), '[]'::jsonb)
            FROM pg_catalog.jsonb_array_elements(p_set) x);
END
$$;
-- +goose StatementEnd

-- D-3 for an edit: some active user is admin-equivalent with the role holding p_set. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.active_admin_remains_after_edit(p_tenant uuid, p_role uuid, p_set jsonb) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.users u
                  WHERE u.tenant_id = p_tenant AND u.status = 'active'
                    AND app.admin_equivalent_change(u.id, NULL, NULL, NULL, p_role, p_set))
$$;
-- +goose StatementEnd

-- 11.12 A for an edit (the role-edit case of v16's app.approval_required): A if any holder,
-- including an approved-but-inactive one, would become admin-equivalent; B and C if the
-- edit adds a sensitive may_assign or use pair, which needs approval even with no holders.
-- Sorted; empty means the edit applies at once. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.role_change_triggers(p_tenant uuid, p_role uuid, p_added jsonb, p_set jsonb) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.array_remove(ARRAY[
    CASE WHEN EXISTS (SELECT 1 FROM public.user_roles ur
                       WHERE ur.tenant_id = p_tenant AND ur.role_id = p_role AND NOT app.is_admin_equivalent(ur.user_id)
                         AND app.admin_equivalent_change(ur.user_id, NULL, NULL, NULL, p_role, p_set)) THEN 'A' END,
    CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_added) e
                        JOIN app.permission_codes pc ON pc.code = e ->> 'code' AND pc.sensitive
                       WHERE e ->> 'kind' = 'may_assign') THEN 'B' END,
    CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_added) e
                        JOIN app.permission_codes pc ON pc.code = e ->> 'code' AND pc.sensitive
                       WHERE e ->> 'kind' = 'use') THEN 'C' END], NULL)
$$;
-- +goose StatementEnd

-- D-8 for a named user (the requester at approval): stored may_assign of the code. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.user_may_assign_code(p_tenant uuid, p_user uuid, p_code text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
                   JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                  WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user AND rp.permission_code = p_code AND rp.grant_kind = 'may_assign')
$$;
-- +goose StatementEnd

-- r5 A4-2 (U-9 default): an approver or rejecter is an active admin-equivalent user with a
-- verified session, not the requester, holding no grant of the role (an approved-but-inactive
-- grant is a user_roles row too). The actor's status is re-checked after the lock. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.current_user_may_decide_change(p_requested_by uuid, p_role uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() <> p_requested_by
     AND app.is_admin_equivalent(app.current_user_id()) AND app.current_session_verified()
     AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = app.current_user_id() AND ur.role_id = p_role)
$$;
-- +goose StatementEnd

-- Applies a set to a role (callers have made every check, under the company lock). Other
-- open change requests for the role are invalidated first, by the actor (cause
-- other_request_approved when a request is being approved, else version_changed); the
-- role_permissions triggers then raise the version and invalidate open grant requests.
-- Returns the role_change.applied details (r5 D.8). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.apply_role_change(p_tenant uuid, p_role uuid, p_set jsonb, p_actor uuid, p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE old_v bigint; new_v bigint; before jsonb := app.role_pairs(p_tenant, p_role); inv uuid[]; q record;
BEGIN
  SELECT r.permission_version INTO old_v FROM public.roles r WHERE r.tenant_id = p_tenant AND r.id = p_role;
  inv := ARRAY(SELECT x FROM (SELECT g.id AS x FROM public.role_grant_requests g
                               WHERE g.tenant_id = p_tenant AND g.role_id = p_role AND g.status = 'pending'
                              UNION
                              SELECT c.id FROM public.role_change_requests c
                               WHERE c.tenant_id = p_tenant AND c.role_id = p_role AND c.status = 'pending'
                                 AND c.id IS DISTINCT FROM p_request) s ORDER BY x);
  FOR q IN UPDATE public.role_change_requests c SET status = 'invalidated', decided_at = now(),
                  invalidation_cause = CASE WHEN p_request IS NULL THEN 'version_changed' ELSE 'other_request_approved' END
            WHERE c.tenant_id = p_tenant AND c.role_id = p_role AND c.status = 'pending' AND c.id IS DISTINCT FROM p_request
            RETURNING c.id, c.invalidation_cause LOOP
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'role_change.invalidated', 'role', p_role,
      pg_catalog.jsonb_build_object('request_id', q.id, 'cause', q.invalidation_cause));
  END LOOP;
  DELETE FROM public.role_permissions rp
   WHERE rp.tenant_id = p_tenant AND rp.role_id = p_role
     AND NOT p_set @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('code', rp.permission_code, 'kind', rp.grant_kind));
  INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT p_tenant, p_role, e ->> 'code', e ->> 'kind' FROM pg_catalog.jsonb_array_elements(p_set) e
   WHERE NOT EXISTS (SELECT 1 FROM public.role_permissions rp WHERE rp.tenant_id = p_tenant AND rp.role_id = p_role
                        AND rp.permission_code = e ->> 'code' AND rp.grant_kind = e ->> 'kind');
  SELECT r.permission_version INTO new_v FROM public.roles r WHERE r.tenant_id = p_tenant AND r.id = p_role;
  RETURN pg_catalog.jsonb_build_object('request_id', p_request, 'approved_by', CASE WHEN p_request IS NULL THEN NULL ELSE p_actor END,
    'old_version', old_v, 'new_version', new_v, 'codes_before', before, 'codes_after', app.role_pairs(p_tenant, p_role),
    'invalidated_request_ids', pg_catalog.to_jsonb(inv));
END
$$;
-- +goose StatementEnd

-- Invalidates one change request by the acting user (r5 A8 safety net; entitlement loss).
-- Internal.
-- +goose StatementBegin
CREATE FUNCTION app.invalidate_change_request(p_tenant uuid, p_request uuid, p_role uuid, p_actor uuid, p_cause text)
RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.role_change_requests c SET status = 'invalidated', decided_at = now(), invalidation_cause = p_cause
   WHERE c.tenant_id = p_tenant AND c.id = p_request;
  PERFORM app.write_audit(p_tenant, 'user', p_actor, 'role_change.invalidated', 'role', p_role,
    pg_catalog.jsonb_build_object('request_id', p_request, 'cause', p_cause));
  RETURN ROW('invalidated', NULL, p_request)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.invalidate_change_requests(uuid[]), app.role_pairs(uuid, uuid), app.pairs_minus(jsonb, jsonb),
  app.normalize_role_set(jsonb), app.active_admin_remains_after_edit(uuid, uuid, jsonb), app.role_change_triggers(uuid, uuid, jsonb, jsonb),
  app.user_may_assign_code(uuid, uuid, text), app.current_user_may_decide_change(uuid, uuid),
  app.apply_role_change(uuid, uuid, jsonb, uuid, uuid), app.invalidate_change_request(uuid, uuid, uuid, uuid, text) FROM PUBLIC;

-- Requesting a role change (11.12 B; r5 A1-A4, A8, F). Order: binding; the set (22023);
-- company lock; the role in the company and use of access.roles.assign (ACB04); the expected
-- version (ACB06, r5 A5-2); recorded refusals D-2, D-12 (A2: an all-branch assignment
-- scope), D-8, D-3; conflict no_change. A gated edit needs a verified session and becomes a
-- pending request (the old set stays in force); otherwise it applies at once. A gated edit
-- is refused (restricted_actor) when the caller is restricted for any holder of the role
-- (11.17 "role edits affecting the target"; unit D7c).
-- +goose StatementBegin
CREATE FUNCTION app.admin_request_role_change(p_role_id uuid, p_expected_version bigint, p_proposed jsonb)
RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; ps jsonb; rv bigint; cur jsonb; ad jsonb; rm jsonb; trg text[]; rid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  ps := app.normalize_role_set(p_proposed);
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT r.permission_version INTO rv FROM public.roles r WHERE r.tenant_id = b.tenant_id AND r.id = p_role_id;
  IF rv IS NULL OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_expected_version IS DISTINCT FROM rv THEN
    RAISE EXCEPTION 'stale role version' USING ERRCODE = 'ACB06';
  END IF;
  cur := app.role_pairs(b.tenant_id, p_role_id);
  ad := app.pairs_minus(ps, cur);
  rm := app.pairs_minus(cur, ps);
  IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = b.user_id AND ur.role_id = p_role_id) THEN
    RETURN app.record_refusal('admin_request_role_change', 'delegation_self', NULL, p_role_id, NULL);
  END IF;
  IF NOT app.user_assignment_covers(b.tenant_id, b.user_id, true, '{}'::uuid[]) THEN
    RETURN app.record_refusal('admin_request_role_change', 'delegation_branch_scope', NULL, p_role_id, NULL);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(ad || rm) e WHERE NOT app.current_user_may_assign(e ->> 'code')) THEN
    RETURN app.record_refusal('admin_request_role_change', 'delegation_missing_may_assign', NULL, p_role_id, NULL);
  END IF;
  IF NOT app.active_admin_remains_after_edit(b.tenant_id, p_role_id, ps) THEN
    RETURN app.record_refusal('admin_request_role_change', 'delegation_last_admin', NULL, p_role_id, NULL);
  END IF;
  IF ad = '[]'::jsonb AND rm = '[]'::jsonb THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  trg := app.role_change_triggers(b.tenant_id, p_role_id, ad, ps);
  IF cardinality(trg) > 0 THEN
    IF app.restricted_for_role(b.tenant_id, b.user_id, p_role_id) THEN
      RETURN app.record_refusal('admin_request_role_change', 'restricted_actor', NULL, p_role_id, NULL);
    END IF;
    IF NOT app.current_session_verified() THEN
      RAISE EXCEPTION 'a gated request needs a two-step-verified session' USING ERRCODE = 'ACB04';
    END IF;
    INSERT INTO public.role_change_requests (tenant_id, role_id, base_permission_version, proposed, added, removed, triggers, requested_by)
    VALUES (b.tenant_id, p_role_id, rv, ps, ad, rm, trg, b.user_id) RETURNING id INTO rid;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_change.requested', 'role', p_role_id,
      pg_catalog.jsonb_build_object('request_id', rid, 'base_permission_version', rv, 'added', ad, 'removed', rm,
        'triggers', pg_catalog.to_jsonb(trg),
        'affected_user_count', (SELECT count(DISTINCT ur.user_id) FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.role_id = p_role_id)));
    PERFORM app.notify_admins(b.tenant_id, 'security.approval_requested', ARRAY[b.user_id]);
    RETURN ROW('pending', NULL, rid)::app.action_outcome;
  END IF;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_change.applied', 'role', p_role_id,
    app.apply_role_change(b.tenant_id, p_role_id, ps, b.user_id, NULL));
  IF rm <> '[]'::jsonb THEN
    PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', '{}'::uuid[]);
  END IF;
  RETURN ROW('done', NULL, p_role_id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Approving a role change (11.12 B; r5 A4-2, A4-4, A4-5, A8, F). Order: binding; company
-- lock; the request (FOR UPDATE) and use of access.roles.assign (ACB04); the role row read;
-- approver rules (approver_ineligible); state (conflict); the caller's version (ACB06); the
-- A8 safety net (version_changed); the requester active with use of access.roles.assign
-- (requester_not_entitled); the requester's D-12 and D-8 (recorded refusals); D-3. Then the
-- change applies, and every other open request for the role is invalidated.
-- +goose StatementBegin
CREATE FUNCTION app.admin_approve_role_change(p_request_id uuid, p_base_permission_version bigint) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; q record; rv bigint;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.role_change_requests c WHERE c.tenant_id = b.tenant_id AND c.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT r.permission_version INTO rv FROM public.roles r WHERE r.tenant_id = b.tenant_id AND r.id = q.role_id;
  IF NOT app.current_user_may_decide_change(q.requested_by, q.role_id) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'approver_ineligible', NULL, q.role_id, q.id);
  END IF;
  IF app.restricted_for_role(b.tenant_id, b.user_id, q.role_id) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'restricted_actor', NULL, q.role_id, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  IF p_base_permission_version IS DISTINCT FROM q.base_permission_version THEN
    RAISE EXCEPTION 'stale role version' USING ERRCODE = 'ACB06';
  END IF;
  IF rv IS DISTINCT FROM q.base_permission_version THEN
    RETURN app.invalidate_change_request(b.tenant_id, q.id, q.role_id, b.user_id, 'version_changed');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.requested_by AND u.status = 'active')
     OR NOT app.user_has_use(b.tenant_id, q.requested_by, 'access.roles.assign')
     OR app.restricted_for_role(b.tenant_id, q.requested_by, q.role_id) THEN
    RETURN app.invalidate_change_request(b.tenant_id, q.id, q.role_id, b.user_id, 'requester_not_entitled');
  END IF;
  IF NOT app.user_assignment_covers(b.tenant_id, q.requested_by, true, '{}'::uuid[]) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'delegation_branch_scope', NULL, q.role_id, q.id);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(q.added || q.removed) e
              WHERE NOT app.user_may_assign_code(b.tenant_id, q.requested_by, e ->> 'code')) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'delegation_missing_may_assign', NULL, q.role_id, q.id);
  END IF;
  IF NOT app.active_admin_remains_after_edit(b.tenant_id, q.role_id, q.proposed) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'delegation_last_admin', NULL, q.role_id, q.id);
  END IF;
  UPDATE public.role_change_requests c SET status = 'approved', decided_by = b.user_id, decided_at = now()
   WHERE c.tenant_id = b.tenant_id AND c.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_change.applied', 'role', q.role_id,
    app.apply_role_change(b.tenant_id, q.role_id, q.proposed, b.user_id, q.id));
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.requested_by]);
  IF q.removed <> '[]'::jsonb THEN
    PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', '{}'::uuid[]);
  END IF;
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Rejecting a role change: the approver's eligibility (r5 A4-2, U-9 default); reason
-- 1-500 characters without control characters other than a line feed (r5 A5-5, U-6).
-- +goose StatementBegin
CREATE FUNCTION app.admin_reject_role_change(p_request_id uuid, p_reason text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; q record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.valid_decision_reason(p_reason) THEN
    RAISE EXCEPTION 'a reason of 1 to 500 characters, without control characters, is required' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.role_change_requests c WHERE c.tenant_id = b.tenant_id AND c.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.current_user_may_decide_change(q.requested_by, q.role_id) THEN
    RETURN app.record_refusal('admin_reject_role_change', 'approver_ineligible', NULL, q.role_id, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  UPDATE public.role_change_requests c SET status = 'rejected', decided_by = b.user_id, decided_at = now(), decision_reason = p_reason
   WHERE c.tenant_id = b.tenant_id AND c.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_change.rejected', 'role', q.role_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'reason', p_reason));
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.requested_by]);
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Cancelling a role change: the requester only; anyone else gets ACB04 (r5 A4-3).
-- +goose StatementBegin
CREATE FUNCTION app.admin_cancel_role_change(p_request_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; q record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.role_change_requests c WHERE c.tenant_id = b.tenant_id AND c.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR q.requested_by <> b.user_id OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  UPDATE public.role_change_requests c SET status = 'cancelled', decided_at = now()
   WHERE c.tenant_id = b.tenant_id AND c.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_change.cancelled', 'role', q.role_id,
    pg_catalog.jsonb_build_object('request_id', q.id));
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd
GRANT EXECUTE ON FUNCTION app.admin_request_role_change(uuid, bigint, jsonb), app.admin_approve_role_change(uuid, bigint),
  app.admin_reject_role_change(uuid, text), app.admin_cancel_role_change(uuid) TO acube_app;

-- ---------------------------------------------------------------------------
-- D5a. Revoking an invitation; one open invitation per user (11.8, 11.10, 11.12 C, E;
--      r5 Part B, D.8, F; IMP-014)
-- ---------------------------------------------------------------------------

-- user.invitation_revoked is database-only (r5 D.3 #23, widened by D1).
INSERT INTO app.database_audit_actions (action) VALUES ('user.invitation_revoked');

-- 11.10: one open invitation per user. Expiry cannot be part of an index predicate, so an
-- expired but unaccepted, unrevoked invitation also occupies the slot; issuing a new one
-- revokes it first (unit D5b).
CREATE UNIQUE INDEX invitations_one_open_idx ON invitations (tenant_id, user_id) WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- The branch of the user's employee record on the company's business date (the rule
-- app_update_employee uses), or NULL when the user has no employee record or position.
-- Internal.
-- +goose StatementBegin
CREATE FUNCTION app.user_employee_branch(p_tenant uuid, p_user uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.branch_id FROM public.employees e
    JOIN public.employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
   WHERE e.tenant_id = p_tenant AND e.user_id = p_user
     AND p.effective_from <= app.company_today(p_tenant)
     AND (p.effective_to IS NULL OR p.effective_to > app.company_today(p_tenant))
$$;
-- +goose StatementEnd
-- The bound user holds use of the code for all branches, or for this branch. A NULL branch
-- is covered only by an all-branch grant. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.current_user_code_covers(p_code text, p_branch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
                   JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                  WHERE ur.tenant_id = app.current_tenant_id() AND ur.user_id = app.current_user_id()
                    AND rp.permission_code = p_code AND rp.grant_kind = 'use'
                    AND (ur.all_branches OR (p_branch IS NOT NULL AND EXISTS (
                          SELECT 1 FROM public.user_role_branches urb
                           WHERE urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id AND urb.branch_id = p_branch))))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.user_employee_branch(uuid, uuid), app.current_user_code_covers(text, uuid) FROM PUBLIC;

-- Revoking an invitation (r5 B2-1, B3-B5). Order, under the company lock: the user in the
-- company, use of employees.invitations.create, the invitee's employee record in the
-- caller's branch scope (ACB04, indistinguishable); not self, dominance (recorded
-- refusals, before any invitation state is read, r5 B2-2); bootstrap provenance (conflict);
-- the open invitations, locked (conflict invitation_not_open when none). Revokes every open
-- invitation of the user. 11.17 does not bar revocation; an invited user is never the target
-- of a restriction row in any case (IMP-022).
-- +goose StatementBegin
CREATE FUNCTION app.admin_revoke_invitation(p_user_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; ids uuid[]; exps timestamptz[];
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id)
     OR NOT app.current_user_has_permission('employees.invitations.create')
     OR NOT app.current_user_code_covers('employees.invitations.create', app.user_employee_branch(b.tenant_id, p_user_id)) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_user_id = b.user_id THEN
    RETURN app.record_refusal('admin_revoke_invitation', 'delegation_self', p_user_id, NULL, NULL);
  END IF;
  IF NOT app.current_user_dominates(p_user_id) THEN
    RETURN app.record_refusal('admin_revoke_invitation', 'not_dominant', p_user_id, NULL, NULL);
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = p_user_id
                AND ur.provenance IN ('bootstrap_first_admin', 'bootstrap_second_admin')) THEN
    RETURN ROW('conflict', 'bootstrap_invitation', NULL)::app.action_outcome;
  END IF;
  SELECT pg_catalog.array_agg(s.id ORDER BY s.id), pg_catalog.array_agg(s.expires_at ORDER BY s.id) INTO ids, exps
    FROM (SELECT i.id, i.expires_at FROM public.invitations i
           WHERE i.tenant_id = b.tenant_id AND i.user_id = p_user_id
             AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
           FOR UPDATE) s;
  IF ids IS NULL THEN
    RETURN ROW('conflict', 'invitation_not_open', NULL)::app.action_outcome;
  END IF;
  UPDATE public.invitations i SET revoked_at = now() WHERE i.tenant_id = b.tenant_id AND i.id = ANY (ids);
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.invitation_revoked', 'user', p_user_id,
    pg_catalog.jsonb_build_object('invitation_ids', pg_catalog.to_jsonb(ids), 'cause', 'admin_revoke', 'expires_at', pg_catalog.to_jsonb(exps)));
  RETURN ROW('done', NULL, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd
GRANT EXECUTE ON FUNCTION app.admin_revoke_invitation(uuid) TO acube_app;

-- ---------------------------------------------------------------------------
-- D5b. Issuing and re-issuing invitations; the mailer key store (11.6, 11.10, 11.12 C;
--      r5 E.3 #1, D.8; owner decision 2026-12-07 on app.mailer_keys; IMP-015)
-- ---------------------------------------------------------------------------

-- user.invited is now written by the database (it keeps its contract meaning).
DELETE FROM app.application_audit_actions WHERE action IN ('user.invited');
INSERT INTO app.database_audit_actions (action) VALUES ('user.invited');

-- The mailer's public key (owner decision 2026-12-07). Ships empty; installed by an
-- owner-run step. The private key lives only in the mailer's secrets.
CREATE TABLE app.mailer_keys (
  kid        text PRIMARY KEY CHECK (kid ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
  public_key bytea NOT NULL CHECK (length(public_key) BETWEEN 1 AND 16384),
  status     text NOT NULL CHECK (status IN ('active', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  CHECK ((status = 'retired') = (retired_at IS NOT NULL))
);
CREATE UNIQUE INDEX mailer_keys_one_active ON app.mailer_keys ((true)) WHERE status = 'active';
COMMENT ON TABLE app.mailer_keys IS 'Mailer public keys for the encrypted outbox (11.6). Ships empty. No runtime privilege.';
REVOKE ALL ON app.mailer_keys FROM PUBLIC;

-- Owner-only. Accepts only an ASCII-armored PGP public key that pgcrypto can read, and
-- never a private key. The new key becomes the only active one.
-- +goose StatementBegin
CREATE FUNCTION app.install_mailer_key(p_kid text, p_armored text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE k bytea;
BEGIN
  IF p_armored IS NULL OR p_armored !~ '^\s*-----BEGIN PGP PUBLIC KEY BLOCK-----' OR p_armored ~ 'PRIVATE KEY' THEN
    RAISE EXCEPTION 'not an armored PGP public key' USING ERRCODE = '22023';
  END IF;
  BEGIN
    k := ext.dearmor(p_armored);
    PERFORM ext.pgp_key_id(k);
    PERFORM ext.pgp_pub_encrypt('probe', k);
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'not a usable PGP public key' USING ERRCODE = '22023';
  END;
  UPDATE app.mailer_keys m SET status = 'retired', retired_at = now() WHERE m.status = 'active';
  INSERT INTO app.mailer_keys (kid, public_key, status) VALUES (p_kid, k, 'active');
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.retire_mailer_key(p_kid text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE app.mailer_keys m SET status = 'retired', retired_at = now() WHERE m.kid = p_kid AND m.status <> 'retired';
END
$$;
-- +goose StatementEnd
-- Encrypts to the active key; fails closed (ACB02) when none is active (r5 E.3). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.mailer_encrypt(p_plain text) RETURNS bytea
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE k bytea;
BEGIN
  SELECT m.public_key INTO k FROM app.mailer_keys m WHERE m.status = 'active';
  IF k IS NULL THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;
  RETURN ext.pgp_pub_encrypt(p_plain, k);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.install_mailer_key(text, text), app.retire_mailer_key(text), app.mailer_encrypt(text) FROM PUBLIC;

-- Issue or re-issue (v16 sections 6 and 11.12 C). Order: binding; company lock; use of
-- employees.invitations.create (ACB04); expiry (22023) within invitation_max_seconds
-- (ACB02 until approved); an active mailer key (ACB02). A new account: all-branch scope
-- (ACB04), email and name (22023), an email taken anywhere (ACB04, the same as any other
-- failure). A re-issue: an invited user in the company and in the caller's branch scope
-- (ACB04), the same email and name (22023), dominance and no bootstrap grant (ACB04:
-- r5 F.2 does not list this function among recorded refusals, and F.1 keeps the generic
-- error for every other failure). Then every unaccepted, unrevoked invitation, expired
-- ones included, is revoked (cause reissue), a new token is written only to the encrypted
-- outbox, and the invitation ID is returned (v16 section 6: returns uuid). The 11.17 bar on
-- invitations cannot apply: only an invited user is invited, and an invited user is never
-- recovered, so never the target of a restriction row (IMP-022).
-- +goose StatementBegin
CREATE FUNCTION app.admin_issue_invitation(p_user_id uuid, p_email text, p_display_name text, p_expires_at timestamptz)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; u record; em text; dn text; uid uuid; created boolean := false;
        ids uuid[]; exps timestamptz[]; tok text; inv uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  IF NOT app.current_user_has_permission('employees.invitations.create') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_expires_at IS NULL OR p_expires_at <= now()
     OR p_expires_at > now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds')) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;
  em := pg_catalog.btrim(p_email);
  dn := pg_catalog.btrim(p_display_name);

  IF p_user_id IS NULL THEN
    IF NOT app.current_user_code_covers('employees.invitations.create', NULL) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    IF em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'
       OR dn IS NULL OR pg_catalog.length(dn) NOT BETWEEN 1 AND 200 OR dn ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
    END IF;
    BEGIN
      INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (b.tenant_id, em, dn, 'invited') RETURNING id INTO uid;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END;
    created := true;
  ELSE
    SELECT x.id, x.email, x.display_name, x.status INTO u FROM public.users x
     WHERE x.tenant_id = b.tenant_id AND x.id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR u.status <> 'invited'
       OR NOT app.current_user_code_covers('employees.invitations.create', app.user_employee_branch(b.tenant_id, u.id)) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    IF (p_email IS NOT NULL AND pg_catalog.lower(em) IS DISTINCT FROM pg_catalog.lower(u.email))
       OR (p_display_name IS NOT NULL AND dn IS DISTINCT FROM u.display_name) THEN
      RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
    END IF;
    IF NOT app.current_user_dominates(u.id)
       OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = u.id
                     AND ur.provenance IN ('bootstrap_first_admin', 'bootstrap_second_admin'))
       OR EXISTS (SELECT 1 FROM public.second_admin_requests r WHERE r.tenant_id = b.tenant_id AND r.recipient_user_id = u.id) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    uid := u.id;
    SELECT pg_catalog.array_agg(s.id ORDER BY s.id), pg_catalog.array_agg(s.expires_at ORDER BY s.id) INTO ids, exps
      FROM (SELECT i.id, i.expires_at FROM public.invitations i
             WHERE i.tenant_id = b.tenant_id AND i.user_id = uid AND i.accepted_at IS NULL AND i.revoked_at IS NULL
             FOR UPDATE) s;
    IF ids IS NOT NULL THEN
      UPDATE public.invitations i SET revoked_at = now() WHERE i.tenant_id = b.tenant_id AND i.id = ANY (ids);
      PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.invitation_revoked', 'user', uid,
        pg_catalog.jsonb_build_object('invitation_ids', pg_catalog.to_jsonb(ids), 'cause', 'reissue', 'expires_at', pg_catalog.to_jsonb(exps)));
    END IF;
  END IF;

  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (b.tenant_id, uid, app.token_hash(tok), b.user_id, p_expires_at) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (b.tenant_id, uid, 'invitation', app.mailer_encrypt(tok));
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.invited', 'user', uid,
    pg_catalog.jsonb_build_object('invitation_id', inv, 'expires_at', p_expires_at, 'account_created', created));
  RETURN inv;
END
$$;
-- +goose StatementEnd
GRANT EXECUTE ON FUNCTION app.admin_issue_invitation(uuid, text, text, timestamptz) TO acube_app;

-- ---------------------------------------------------------------------------
-- D5c. Acceptance re-checks every latent grant (D-4, D-9, D-12, 11.7 "Invited targets",
--      11.12 A, C, D; r5 E.2 #1, #4; U-12; IMP-016)
-- ---------------------------------------------------------------------------

-- Re-checks the invitee's grants under the company lock, before activation. Bootstrap
-- grants: a bootstrap_first_admin grant is kept only for the company's recorded first admin
-- with the recorded email, granted_by NULL and the org_admin role (11.10, unit D6a);
-- a bootstrap_second_admin grant is kept only when every 11.11 acceptance check passes for
-- its request, invitation and authorization record (unit D6c); otherwise it is replaced by a
-- pending request and the request is void. Each other grant is checked, in ID order, and the
-- pass repeats until a pass removes nothing, so no kept grant relies on a grant removed
-- after it was checked (CX-D5c-2):
-- * D-4: the granter is active, not the invitee, holds use of access.roles.assign with
--   D-12 scope for the grant, and may_assign for every code of the role;
-- * 11.12 A: the triggers the grant would raise now, judged without the grant itself;
-- * an approved grant: the role version equals the approved version, the approver is
--   still an active admin-equivalent user, and the approved request names this user,
--   email, role and branch scope (11.7, 11.12 C).
-- A grant is kept when D-4 holds and it either raises no trigger or holds a valid approval.
-- Otherwise it is deleted and audited (user.role_revoked, reason acceptance_check_failed).
-- If it needs approval now and it was approved or passed D-4, a new pending request from
-- the original requester replaces it (role_grant.requested; security.approval_requested to
-- the admins other than the requester); otherwise the admins receive
-- security.grant_removed_at_acceptance. Events name the invitee as actor (U-12). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.recheck_invitee_grants(p_tenant uuid, p_user uuid, p_invitation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE g record; q record; em text; br uuid[]; trg text[]; rv bigint; uc text[]; ok_d4 boolean; ok_appr boolean;
        det jsonb; rid uuid; qid uuid; removed boolean; sr record; ba record; has_sr boolean; ok boolean; rq uuid;
BEGIN
  SELECT u.email INTO em FROM public.users u WHERE u.tenant_id = p_tenant AND u.id = p_user;
  FOR g IN SELECT ur.id, ur.role_id, ur.all_branches, ur.granted_by, ur.approved_by, ur.approved_role_version
             FROM public.user_roles ur
            WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user AND ur.provenance = 'bootstrap_first_admin'
            ORDER BY ur.id FOR UPDATE LOOP
    CONTINUE WHEN g.granted_by IS NULL
      AND EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = p_tenant AND t.first_admin_user_id = p_user
                     AND pg_catalog.lower(t.first_admin_email) = pg_catalog.lower(em))
      AND EXISTS (SELECT 1 FROM public.roles r WHERE r.tenant_id = p_tenant AND r.id = g.role_id AND r.key = 'org_admin' AND r.is_system);
    det := app.grant_audit_details(g.id, NULL) || pg_catalog.jsonb_build_object('reason', 'acceptance_check_failed');
    DELETE FROM public.user_roles ur WHERE ur.tenant_id = p_tenant AND ur.id = g.id;
    PERFORM app.write_audit(p_tenant, 'user', p_user, 'user.role_revoked', 'user', p_user, det);
    PERFORM app.notify_admins(p_tenant, 'security.grant_removed_at_acceptance', ARRAY[p_user]);
  END LOOP;
  -- 11.11 acceptance checks 1-7 for a bootstrap_second_admin grant (unit D6c).
  FOR g IN SELECT ur.id, ur.role_id, ur.granted_by FROM public.user_roles ur
            WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user AND ur.provenance = 'bootstrap_second_admin'
            ORDER BY ur.id FOR UPDATE LOOP
    SELECT x.id, x.status, x.invitation_id, x.recipient_user_id, x.email, x.requested_by INTO sr
      FROM public.second_admin_requests x WHERE x.tenant_id = p_tenant AND x.user_role_id = g.id FOR UPDATE;
    has_sr := FOUND;
    ok := false;
    IF has_sr THEN
      SELECT a.id, a.used_at, a.voided_at, a.requester_user_id, a.role_id, a.role_version, a.platform_admin_id INTO ba
        FROM app.bootstrap_authorizations a WHERE a.request_id = sr.id AND a.tenant_id = p_tenant FOR UPDATE;
      IF FOUND THEN
        ok := sr.status = 'fulfilled' AND sr.invitation_id = p_invitation AND sr.recipient_user_id = p_user
          AND pg_catalog.lower(sr.email) = pg_catalog.lower(em)
          AND EXISTS (SELECT 1 FROM public.tenants x WHERE x.id = p_tenant AND x.status = 'active')
          AND EXISTS (SELECT 1 FROM public.users x WHERE x.tenant_id = p_tenant AND x.id = sr.requested_by AND x.status = 'active')
          AND app.active_admins(p_tenant) = ARRAY[sr.requested_by]
          AND ba.used_at IS NULL AND ba.voided_at IS NULL AND ba.requester_user_id = sr.requested_by
          AND ba.role_id = g.role_id AND g.granted_by = sr.requested_by
          AND app.role_matches_default(p_tenant, g.role_id, 'org_admin')
          AND EXISTS (SELECT 1 FROM public.roles x WHERE x.tenant_id = p_tenant AND x.id = g.role_id AND x.permission_version = ba.role_version)
          AND EXISTS (SELECT 1 FROM public.platform_users pu WHERE pu.id = ba.platform_admin_id AND pu.status = 'active');
      END IF;
    END IF;
    IF ok THEN
      UPDATE app.bootstrap_authorizations a SET used_at = now() WHERE a.id = ba.id;
      UPDATE public.second_admin_requests x SET status = 'completed', closed_at = now() WHERE x.id = sr.id;
      PERFORM app.write_audit(p_tenant, 'user', p_user, 'second_admin.completed', 'second_admin_request', sr.id,
        pg_catalog.jsonb_build_object('request_id', sr.id, 'invitation_id', p_invitation, 'user_role_id', g.id));
      PERFORM app.notify_users(p_tenant, 'security.second_admin_update', ARRAY[sr.requested_by]);
      CONTINUE;
    END IF;
    rq := g.granted_by;
    IF has_sr THEN
      rq := sr.requested_by;
    END IF;
    br := '{}'::uuid[];
    trg := app.grant_approval_triggers(p_user, g.role_id, true, br, g.id);
    SELECT r.permission_version INTO rv FROM public.roles r WHERE r.tenant_id = p_tenant AND r.id = g.role_id;
    det := app.grant_audit_details(g.id, NULL) || pg_catalog.jsonb_build_object('reason', 'acceptance_check_failed');
    DELETE FROM public.user_roles ur WHERE ur.tenant_id = p_tenant AND ur.id = g.id;
    PERFORM app.write_audit(p_tenant, 'user', p_user, 'user.role_revoked', 'user', p_user, det);
    IF pg_catalog.cardinality(trg) > 0 AND rq IS NOT NULL THEN
      uc := ARRAY(SELECT rp.permission_code FROM public.role_permissions rp
                   WHERE rp.tenant_id = p_tenant AND rp.role_id = g.role_id AND rp.grant_kind = 'use'
                   ORDER BY rp.permission_code COLLATE "C");
      INSERT INTO public.role_grant_requests (tenant_id, target_user_id, target_email, role_id, all_branches, branch_ids,
                                              role_version, use_codes, triggers, requested_by)
      VALUES (p_tenant, p_user, em, g.role_id, true, br, rv, uc, trg, rq) RETURNING id INTO rid;
      PERFORM app.write_audit(p_tenant, 'user', p_user, 'role_grant.requested', 'user', p_user,
        pg_catalog.jsonb_build_object('request_id', rid, 'role_id', g.role_id, 'role_version', rv, 'use_codes', pg_catalog.to_jsonb(uc),
          'all_branches', true, 'branch_ids', pg_catalog.to_jsonb(br), 'triggers', pg_catalog.to_jsonb(trg)));
      PERFORM app.notify_admins(p_tenant, 'security.approval_requested', ARRAY[rq, p_user]);
    ELSE
      PERFORM app.notify_admins(p_tenant, 'security.grant_removed_at_acceptance', ARRAY[p_user]);
    END IF;
    IF has_sr THEN
      IF sr.status = 'fulfilled' THEN
        PERFORM app.void_second_admin_request(sr.id, 'acceptance_check_failed');
      END IF;
    END IF;
  END LOOP;
  LOOP
  removed := false;
  FOR g IN SELECT ur.id, ur.role_id, ur.all_branches, ur.granted_by, ur.approved_by, ur.approved_role_version
             FROM public.user_roles ur
            WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user AND ur.provenance IS NULL
            ORDER BY ur.id FOR UPDATE LOOP
    br := ARRAY(SELECT urb.branch_id FROM public.user_role_branches urb
                 WHERE urb.tenant_id = p_tenant AND urb.user_role_id = g.id ORDER BY urb.branch_id);
    ok_d4 := g.granted_by IS NOT NULL AND g.granted_by <> p_user
             AND EXISTS (SELECT 1 FROM public.users x WHERE x.tenant_id = p_tenant AND x.id = g.granted_by AND x.status = 'active')
             AND app.user_has_use(p_tenant, g.granted_by, 'access.roles.assign')
             AND app.user_assignment_covers(p_tenant, g.granted_by, g.all_branches, br)
             AND app.user_may_assign_role(p_tenant, g.granted_by, g.role_id);
    trg := app.grant_approval_triggers(p_user, g.role_id, g.all_branches, br, g.id);
    SELECT r.permission_version INTO rv FROM public.roles r WHERE r.tenant_id = p_tenant AND r.id = g.role_id;
    qid := NULL;
    ok_appr := false;
    IF g.approved_by IS NOT NULL THEN
      SELECT r.id, r.target_user_id, r.target_email, r.role_id, r.all_branches, r.branch_ids, r.role_version, r.requested_by
        INTO q FROM public.role_grant_requests r
       WHERE r.tenant_id = p_tenant AND r.user_role_id = g.id AND r.status = 'approved';
      IF FOUND THEN
        qid := q.id;
      END IF;
      ok_appr := qid IS NOT NULL
                 AND rv = g.approved_role_version AND q.role_version = g.approved_role_version
                 AND EXISTS (SELECT 1 FROM public.users x WHERE x.tenant_id = p_tenant AND x.id = g.approved_by AND x.status = 'active')
                 AND app.is_admin_equivalent(g.approved_by)
                 AND q.target_user_id = p_user AND pg_catalog.lower(q.target_email) = pg_catalog.lower(em)
                 AND q.role_id = g.role_id AND q.requested_by = g.granted_by AND q.all_branches = g.all_branches
                 AND ARRAY(SELECT x FROM pg_catalog.unnest(q.branch_ids) x ORDER BY x) = br;
    END IF;
    CONTINUE WHEN ok_d4 AND (pg_catalog.cardinality(trg) = 0 OR ok_appr);

    removed := true;
    det := app.grant_audit_details(g.id, qid) || pg_catalog.jsonb_build_object('reason', 'acceptance_check_failed');
    DELETE FROM public.user_roles ur WHERE ur.tenant_id = p_tenant AND ur.id = g.id;  -- its branch rows cascade
    PERFORM app.write_audit(p_tenant, 'user', p_user, 'user.role_revoked', 'user', p_user, det);
    IF pg_catalog.cardinality(trg) > 0 AND g.granted_by IS NOT NULL AND (g.approved_by IS NOT NULL OR ok_d4) THEN
      uc := ARRAY(SELECT rp.permission_code FROM public.role_permissions rp
                   WHERE rp.tenant_id = p_tenant AND rp.role_id = g.role_id AND rp.grant_kind = 'use'
                   ORDER BY rp.permission_code COLLATE "C");
      INSERT INTO public.role_grant_requests (tenant_id, target_user_id, target_email, role_id, all_branches, branch_ids,
                                              role_version, use_codes, triggers, requested_by)
      VALUES (p_tenant, p_user, em, g.role_id, g.all_branches, br, rv, uc, trg, g.granted_by) RETURNING id INTO rid;
      PERFORM app.write_audit(p_tenant, 'user', p_user, 'role_grant.requested', 'user', p_user,
        pg_catalog.jsonb_build_object('request_id', rid, 'role_id', g.role_id, 'role_version', rv, 'use_codes', pg_catalog.to_jsonb(uc),
          'all_branches', g.all_branches, 'branch_ids', pg_catalog.to_jsonb(br), 'triggers', pg_catalog.to_jsonb(trg)));
      PERFORM app.notify_admins(p_tenant, 'security.approval_requested', ARRAY[g.granted_by, p_user]);
    ELSE
      PERFORM app.notify_admins(p_tenant, 'security.grant_removed_at_acceptance', ARRAY[p_user]);
    END IF;
  END LOOP;
  EXIT WHEN NOT removed;
  END LOOP;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.recheck_invitee_grants(uuid, uuid, uuid) FROM PUBLIC;

-- Both acceptance functions: as 00008, plus the re-check under the company lock, after the
-- invitation is re-read and before the account is activated (D-9, 11.12 D).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_accept_invitation(p_token text, p_password_hash text, p_ip inet, p_user_agent text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE i public.invitations; ns record;
BEGIN
  IF NOT app.valid_password_hash(p_password_hash) THEN RETURN NULL; END IF;
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(i.tenant_id);
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL
     OR EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = i.user_id AND m.confirmed_at IS NOT NULL) THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM public.invitations x WHERE x.id = i.id FOR UPDATE;
  PERFORM app.recheck_invitee_grants(i.tenant_id, i.user_id, i.id);
  INSERT INTO public.password_credentials (user_id, tenant_id, password_hash) VALUES (i.user_id, i.tenant_id, p_password_hash)
  ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, changed_at = now();
  UPDATE public.users u SET status = 'active' WHERE u.tenant_id = i.tenant_id AND u.id = i.user_id;
  UPDATE public.invitations x SET accepted_at = now() WHERE x.id = i.id;
  SELECT * INTO ns FROM app.create_session(i.tenant_id, i.user_id, false, NULL, p_ip, p_user_agent);
  PERFORM app.write_audit(i.tenant_id, 'user', i.user_id, 'auth.invitation_accepted', 'user', i.user_id);
  RETURN ns.token;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_accept_invitation_google(p_token text, p_issuer text, p_subject text, p_assertion app.assertion,
                                                             p_ip inet, p_user_agent text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE i public.invitations; v record; ns record;
BEGIN
  IF p_issuer IS NULL OR p_issuer !~ '^https://[^\s|]{1,250}$' OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255 THEN
    RETURN NULL;
  END IF;
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(i.tenant_id);
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL
     OR EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = i.user_id AND m.confirmed_at IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.external_identities x WHERE x.issuer = p_issuer AND x.subject = p_subject) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'link_google', i.user_id, app.google_ctx(p_issuer, p_subject), false);
  IF NOT v.ok THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.invitations x WHERE x.id = i.id FOR UPDATE;
  PERFORM app.recheck_invitee_grants(i.tenant_id, i.user_id, i.id);
  INSERT INTO public.external_identities (tenant_id, user_id, issuer, subject) VALUES (i.tenant_id, i.user_id, p_issuer, p_subject);
  UPDATE public.users u SET status = 'active' WHERE u.tenant_id = i.tenant_id AND u.id = i.user_id;
  UPDATE public.invitations x SET accepted_at = now() WHERE x.id = i.id;
  SELECT * INTO ns FROM app.create_session(i.tenant_id, i.user_id, false, NULL, p_ip, p_user_agent);
  PERFORM app.write_audit(i.tenant_id, 'user', i.user_id, 'auth.invitation_accepted', 'user', i.user_id, '{"method": "google"}');
  RETURN ns.token;
END
$$;
-- +goose StatementEnd

-- ---------------------------------------------------------------------------
-- D6a. Company creation: the default role set, the first admin (11.10, 11.5; r5 D.3, D.8,
--      E.3 #2; role matrix sections 4 and 5a; BR-SEC-001; BR-PRJ-001; IMP-017)
-- ---------------------------------------------------------------------------

-- The version-controlled default role set (11.10). Owner-only; test 25 pins the exact
-- contents. The use rights are the code-level reading of the approved role matrix (IMP-017;
-- owner confirmation pending, KL-11); may_assign follows matrix 5a.
CREATE TABLE app.default_roles (
  key               text PRIMARY KEY CHECK (key ~ '^[a-z][a-z_]{1,49}$'),
  name              text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  requires_two_step boolean NOT NULL
);
CREATE TABLE app.default_role_permissions (
  role_key        text NOT NULL REFERENCES app.default_roles (key),
  permission_code text NOT NULL REFERENCES app.permission_codes (code),
  grant_kind      text NOT NULL CHECK (grant_kind IN ('use', 'may_assign')),
  PRIMARY KEY (role_key, permission_code, grant_kind)
);
COMMENT ON TABLE app.default_roles IS 'Default role set copied into every new company (11.10). No runtime privilege.';
COMMENT ON TABLE app.default_role_permissions IS 'Default role permissions (11.10). No runtime privilege.';
REVOKE ALL ON app.default_roles, app.default_role_permissions FROM PUBLIC;
-- Two-step: org admin, HR and payroll (BR-SEC-001, owner 2026-12-05).
INSERT INTO app.default_roles (key, name, requires_two_step) VALUES
  ('employee', 'Employee', false), ('people_manager', 'People manager', false), ('project_manager', 'Project manager', false),
  ('hr', 'HR', true), ('payroll', 'Payroll', true), ('finance_viewer', 'Finance viewer', false),
  ('it_admin', 'IT admin', false), ('org_admin', 'Organization admin', true);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind)
SELECT r, c, 'use' FROM (VALUES
  -- employee: directory data, organization lists, published holidays.
  ('employee', 'employees.directory.view'), ('employee', 'holidays.view'), ('employee', 'organization.structure.view'),
  -- people_manager: team approvals and assignments view; no records.view (sensitive; matrix 5a sentence on approvals).
  ('people_manager', 'approvals.decide'), ('people_manager', 'holidays.view'), ('people_manager', 'projects.assignments.view'),
  -- project_manager: own projects, assignments, approvals (timesheets).
  ('project_manager', 'approvals.decide'), ('project_manager', 'holidays.view'), ('project_manager', 'projects.assignments.manage'),
  ('project_manager', 'projects.assignments.view'), ('project_manager', 'projects.master.manage'), ('project_manager', 'projects.master.view'),
  -- hr: employee records, documents, identifiers (reveal), invitations, organization, holidays, disable on exit.
  ('hr', 'approvals.decide'), ('hr', 'employees.bank.view'), ('hr', 'employees.documents.manage'), ('hr', 'employees.documents.view'),
  ('hr', 'employees.invitations.create'), ('hr', 'employees.records.manage'), ('hr', 'employees.records.view'), ('hr', 'holidays.calendar.manage'),
  ('hr', 'holidays.view'), ('hr', 'organization.settings.view'), ('hr', 'organization.structure.manage'), ('hr', 'organization.structure.view'),
  ('hr', 'projects.assignments.view'), ('hr', 'projects.master.view'), ('hr', 'users.manage'),
  -- payroll: payroll approvals and settings view; no employee records (blocked modules; no sensitive default).
  ('payroll', 'approvals.decide'), ('payroll', 'holidays.view'), ('payroll', 'organization.settings.view'), ('payroll', 'organization.structure.view'),
  -- finance_viewer: billing rates (BR-PRJ-001).
  ('finance_viewer', 'holidays.view'), ('finance_viewer', 'projects.billing.view'),
  -- it_admin: client and project master, assignments, asset approvals.
  ('it_admin', 'approvals.decide'), ('it_admin', 'holidays.view'), ('it_admin', 'organization.structure.view'), ('it_admin', 'projects.assignments.manage'),
  ('it_admin', 'projects.assignments.view'), ('it_admin', 'projects.master.manage'), ('it_admin', 'projects.master.view'),
  -- org_admin: settings, users and roles, invitations, audit, billing (BR-PRJ-001).
  ('org_admin', 'access.roles.assign'), ('org_admin', 'access.roles.view'), ('org_admin', 'audit.export'), ('org_admin', 'audit.view'),
  ('org_admin', 'employees.invitations.create'), ('org_admin', 'holidays.view'), ('org_admin', 'organization.settings.manage'),
  ('org_admin', 'organization.settings.view'), ('org_admin', 'organization.structure.view'), ('org_admin', 'projects.billing.manage'),
  ('org_admin', 'projects.billing.view'), ('org_admin', 'users.manage'), ('org_admin', 'users.view')) v (r, c)
UNION ALL
-- Matrix 5a: org_admin may assign every tenant permission; no other role may assign any.
SELECT 'org_admin', pc.code, 'may_assign' FROM app.permission_codes pc WHERE pc.scope = 'tenant';

-- The first admin (11.10, 11.12 I).
ALTER TABLE tenants
  ADD COLUMN first_admin_user_id uuid,
  ADD COLUMN first_admin_email text CHECK (first_admin_email LIKE '%_@_%' AND length(first_admin_email) <= 320),
  ADD COLUMN first_admin_last_reissued_at timestamptz,
  ADD CONSTRAINT tenants_first_admin_fk FOREIGN KEY (id, first_admin_user_id) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT tenants_first_admin_pair CHECK ((first_admin_user_id IS NULL) = (first_admin_email IS NULL));

-- Creates a company (11.10). Order: a verified platform session (ACB04); input shape
-- (22023); invitation_max_seconds (ACB02 until approved); an active mailer key (ACB02). Then
-- the company (a slug or prefix in use: 23505), default settings and employee ID sequence,
-- the default roles as system roles, the first admin (an email in use in any company: the
-- generic ACB04), org_admin with granted_by NULL under the creation marker and provenance
-- bootstrap_first_admin, and the invitation, whose token goes only to the encrypted outbox.
-- No role input; returns the company ID. Audited in both logs.
-- +goose StatementBegin
CREATE FUNCTION app.platform_create_tenant(p_token text, p_name text, p_legal_name text, p_slug text, p_prefix text,
                                           p_timezone text, p_admin_email text, p_admin_display_name text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; nm text := pg_catalog.btrim(p_name); ln text := pg_catalog.btrim(p_legal_name);
        em text := pg_catalog.btrim(p_admin_email); dn text := pg_catalog.btrim(p_admin_display_name);
        exp timestamptz; tid uuid; uid uuid; oa uuid; gid uuid; tok text; inv uuid;
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF nm IS NULL OR pg_catalog.length(nm) NOT BETWEEN 1 AND 200 OR nm ~ '[[:cntrl:]]'
     OR (p_legal_name IS NOT NULL AND (pg_catalog.length(ln) NOT BETWEEN 1 AND 300 OR ln ~ '[[:cntrl:]]'))
     OR p_slug IS NULL OR p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR pg_catalog.length(p_slug) > 63
     OR p_prefix IS NULL OR p_prefix !~ '^[A-Z][A-Z0-9]{1,9}$'
     OR p_timezone IS NULL OR pg_catalog.length(p_timezone) > 64
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_timezone)
     OR em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'
     OR dn IS NULL OR pg_catalog.length(dn) NOT BETWEEN 1 AND 200 OR dn ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  exp := now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds'));
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;

  INSERT INTO public.tenants (name, legal_name, slug, employee_id_prefix, timezone)
  VALUES (nm, ln, p_slug, p_prefix, p_timezone) RETURNING id INTO tid;
  INSERT INTO public.organization_settings (tenant_id) VALUES (tid);
  INSERT INTO public.employee_id_sequences (tenant_id) VALUES (tid);
  INSERT INTO public.roles (tenant_id, key, name, is_system, requires_two_step)
  SELECT tid, d.key, d.name, true, d.requires_two_step FROM app.default_roles d;
  INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT tid, r.id, d.permission_code, d.grant_kind
    FROM app.default_role_permissions d JOIN public.roles r ON r.tenant_id = tid AND r.key = d.role_key;
  BEGIN
    INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (tid, em, dn, 'invited') RETURNING id INTO uid;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END;
  UPDATE public.tenants t SET first_admin_user_id = uid, first_admin_email = em WHERE t.id = tid;
  SELECT r.id INTO oa FROM public.roles r WHERE r.tenant_id = tid AND r.key = 'org_admin';
  INSERT INTO app.tenant_creations (tenant_id, xact_id) VALUES (tid, pg_catalog.pg_current_xact_id());
  INSERT INTO public.user_roles (tenant_id, user_id, role_id, all_branches, granted_by, provenance)
  VALUES (tid, uid, oa, true, NULL, 'bootstrap_first_admin') RETURNING id INTO gid;
  DELETE FROM app.tenant_creations c WHERE c.tenant_id = tid;
  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (tid, uid, app.token_hash(tok), NULL, exp) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (tid, uid, 'first_admin_invitation', app.mailer_encrypt(tok));
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.invited', 'user', uid,
    pg_catalog.jsonb_build_object('invitation_id', inv, 'expires_at', exp, 'account_created', true, 'platform_admin_id', s.platform_user_id));
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.role_granted', 'user', uid,
    app.grant_audit_details(gid, NULL) || pg_catalog.jsonb_build_object('platform_admin_id', s.platform_user_id));
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.tenant_created', tid, '{}');
  RETURN tid;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_create_tenant(text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_create_tenant(text, text, text, text, text, text, text, text) TO acube_platform;

-- ---------------------------------------------------------------------------
-- D6b. Re-issuing the first admin's invitation (11.10; r5 D.3 #30, D.8, platform log #1,
--      E.3 #2 and #6, E1; IMP-018)
-- ---------------------------------------------------------------------------
-- first_admin.invitation_reissued is database-only (r5 D.3 #30).
INSERT INTO app.database_audit_actions (action) VALUES ('first_admin.invitation_reissued');

-- Order: a verified platform session (ACB04); first_admin_reissue_min_seconds and
-- invitation_max_seconds (ACB02 until approved); an active mailer key (ACB02). Then, under the
-- company lock, every 11.10 condition; any failure is the generic ACB04. Revokes every
-- unaccepted, unrevoked invitation of the first admin (expired ones too, as in D5b), creates
-- one new invitation, writes first_admin_invitation (the token, encrypted) and
-- first_admin_notice (no token, E1; a fixed marker until U-13 sets its content) to the outbox.
-- Takes no user, email or role input; returns nothing.
-- +goose StatementBegin
CREATE FUNCTION app.platform_reissue_first_admin_invitation(p_token text, p_tenant_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; minsec integer; exp timestamptz; t public.tenants; u public.users;
        prev uuid[]; inv uuid; tok text;
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  minsec := app.require_parameter('first_admin_reissue_min_seconds');
  exp := now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds'));
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;
  SELECT * INTO t FROM public.tenants x WHERE x.id = p_tenant_id FOR UPDATE;
  IF t.id IS NOT NULL AND t.first_admin_user_id IS NOT NULL THEN
    SELECT * INTO u FROM public.users x WHERE x.tenant_id = t.id AND x.id = t.first_admin_user_id FOR UPDATE;
  END IF;
  IF t.id IS NULL OR t.status <> 'active' OR u.id IS NULL OR u.status <> 'invited'
     OR pg_catalog.lower(u.email) <> pg_catalog.lower(t.first_admin_email)
     OR EXISTS (SELECT 1 FROM public.users a WHERE a.tenant_id = t.id AND a.status = 'active' AND app.is_admin_equivalent(a.id))
     OR (t.first_admin_last_reissued_at IS NOT NULL AND t.first_admin_last_reissued_at + pg_catalog.make_interval(secs => minsec) > now()) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;

  WITH r AS (
    UPDATE public.invitations i SET revoked_at = now()
     WHERE i.tenant_id = t.id AND i.user_id = u.id AND i.accepted_at IS NULL AND i.revoked_at IS NULL
    RETURNING i.id)
  SELECT coalesce(pg_catalog.array_agg(r.id ORDER BY r.id), '{}') INTO prev FROM r;
  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (t.id, u.id, app.token_hash(tok), NULL, exp) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext) VALUES
    (t.id, u.id, 'first_admin_invitation', app.mailer_encrypt(tok)),
    (t.id, u.id, 'first_admin_notice', app.mailer_encrypt('{"notice":"first_admin_invitation_reissued"}'));
  UPDATE public.tenants x SET first_admin_last_reissued_at = now() WHERE x.id = t.id;
  PERFORM app.write_audit(t.id, 'platform', NULL, 'first_admin.invitation_reissued', 'user', u.id,
    pg_catalog.jsonb_build_object('previous_invitation_ids', pg_catalog.to_jsonb(prev), 'new_invitation_id', inv,
                                  'platform_admin_id', s.platform_user_id));
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.first_admin_invitation_reissued', t.id,
    pg_catalog.jsonb_build_object('previous_invitation_ids', pg_catalog.to_jsonb(prev), 'new_invitation_id', inv));
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_reissue_first_admin_invitation(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_reissue_first_admin_invitation(text, uuid) TO acube_platform;

-- ---------------------------------------------------------------------------
-- D6c. The second administrator for a single-admin company (11.11, 11.12 G; r5 D.3
--      #24-#29, D.4 #2, D.5, D.8, E.2 #6, E.3 #3; IMP-019)
-- ---------------------------------------------------------------------------
-- second_admin.* are database-only (r5 D.3 #24-#29).
INSERT INTO app.database_audit_actions (action) VALUES
  ('second_admin.requested'), ('second_admin.cancelled'), ('second_admin.expired'),
  ('second_admin.fulfilled'), ('second_admin.completed'), ('second_admin.voided');

-- One request per cycle (11.11, 11.12 G). Email and display name are immutable; the status
-- moves only open -> fulfilled | cancelled | expired and fulfilled -> completed | void.
-- recipient_user_id names the account: set at the request for a reused pending account, else
-- at fulfilment. closed_at records the move to a final status.
CREATE TABLE second_admin_requests (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  requested_by      uuid NOT NULL,
  email             text NOT NULL CHECK (email LIKE '%_@_%' AND length(email) <= 320),
  display_name      text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 200),
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'completed', 'cancelled', 'expired', 'void')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz NOT NULL,
  recipient_user_id uuid,
  fulfilled_by      uuid REFERENCES platform_users (id),
  fulfilled_at      timestamptz,
  invitation_id     uuid,
  user_role_id      uuid,
  closed_at         timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, recipient_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, invitation_id) REFERENCES invitations (tenant_id, id),
  CHECK (expires_at > created_at),
  CHECK ((status IN ('open', 'cancelled', 'expired')) = (fulfilled_at IS NULL)),
  CHECK (fulfilled_at IS NULL OR (fulfilled_by IS NOT NULL AND invitation_id IS NOT NULL AND user_role_id IS NOT NULL AND recipient_user_id IS NOT NULL)),
  CHECK ((status IN ('open', 'fulfilled')) = (closed_at IS NULL))
);
CREATE UNIQUE INDEX second_admin_requests_one_active_idx ON second_admin_requests (tenant_id) WHERE status IN ('open', 'fulfilled');
CREATE INDEX second_admin_requests_recipient_idx ON second_admin_requests (tenant_id, recipient_user_id);
SELECT app.apply_tenant_policy('second_admin_requests');
GRANT SELECT ON second_admin_requests TO acube_app;
COMMENT ON TABLE second_admin_requests IS 'Second-administrator requests (design 11.11, 11.12 G). Written only by the owner-only functions.';

-- +goose StatementBegin
CREATE FUNCTION app.guard_second_admin_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     OR (NEW.id, NEW.tenant_id, NEW.requested_by, NEW.email, NEW.display_name, NEW.created_at, NEW.expires_at)
        IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.requested_by, OLD.email, OLD.display_name, OLD.created_at, OLD.expires_at)
     OR NOT ((OLD.status = 'open' AND NEW.status IN ('open', 'fulfilled', 'cancelled', 'expired'))
             OR (OLD.status = 'fulfilled' AND NEW.status IN ('completed', 'void')))
     OR (OLD.recipient_user_id IS NOT NULL AND NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id)
     OR (OLD.status <> 'open' AND (NEW.fulfilled_by, NEW.fulfilled_at, NEW.invitation_id, NEW.user_role_id)
                                  IS DISTINCT FROM (OLD.fulfilled_by, OLD.fulfilled_at, OLD.invitation_id, OLD.user_role_id)) THEN
    RAISE EXCEPTION 'a second-admin request changes only through its lifecycle' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER second_admin_requests_guard BEFORE UPDATE OR DELETE ON second_admin_requests
  FOR EACH ROW EXECUTE FUNCTION app.guard_second_admin_request();

-- The dedicated authorization record (11.11 fulfilment step 3). Owner-only; used or voided once.
CREATE TABLE app.bootstrap_authorizations (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  request_id        uuid NOT NULL UNIQUE REFERENCES public.second_admin_requests (id),
  tenant_id         uuid NOT NULL REFERENCES public.tenants (id),
  requester_user_id uuid NOT NULL,
  platform_admin_id uuid NOT NULL REFERENCES public.platform_users (id),
  role_id           uuid NOT NULL,
  role_version      bigint NOT NULL CHECK (role_version >= 1),
  created_at        timestamptz NOT NULL DEFAULT now(),
  used_at           timestamptz,
  voided_at         timestamptz,
  CHECK (used_at IS NULL OR voided_at IS NULL),
  FOREIGN KEY (tenant_id, requester_user_id) REFERENCES public.users (tenant_id, id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES public.roles (tenant_id, id)
);
COMMENT ON TABLE app.bootstrap_authorizations IS 'Second-admin bootstrap authorizations (11.11). No runtime privilege.';
REVOKE ALL ON app.bootstrap_authorizations FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION app.guard_bootstrap_authorization() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.used_at IS NOT NULL OR OLD.voided_at IS NOT NULL
     OR (NEW.id, NEW.request_id, NEW.tenant_id, NEW.requester_user_id, NEW.platform_admin_id, NEW.role_id, NEW.role_version, NEW.created_at)
        IS DISTINCT FROM (OLD.id, OLD.request_id, OLD.tenant_id, OLD.requester_user_id, OLD.platform_admin_id, OLD.role_id, OLD.role_version, OLD.created_at) THEN
    RAISE EXCEPTION 'a bootstrap authorization is used or voided once' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER bootstrap_authorizations_guard BEFORE UPDATE OR DELETE ON app.bootstrap_authorizations
  FOR EACH ROW EXECUTE FUNCTION app.guard_bootstrap_authorization();

-- The role's codes equal the default role's codes, of both kinds (11.11 acceptance check 5).
-- +goose StatementBegin
CREATE FUNCTION app.role_matches_default(p_tenant uuid, p_role uuid, p_key text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.roles r WHERE r.tenant_id = p_tenant AND r.id = p_role AND r.key = p_key AND r.is_system)
     AND NOT EXISTS (
       (SELECT rp.permission_code, rp.grant_kind FROM public.role_permissions rp WHERE rp.tenant_id = p_tenant AND rp.role_id = p_role
        EXCEPT SELECT d.permission_code, d.grant_kind FROM app.default_role_permissions d WHERE d.role_key = p_key)
       UNION ALL
       (SELECT d.permission_code, d.grant_kind FROM app.default_role_permissions d WHERE d.role_key = p_key
        EXCEPT SELECT rp.permission_code, rp.grant_kind FROM public.role_permissions rp WHERE rp.tenant_id = p_tenant AND rp.role_id = p_role))
$$;
-- +goose StatementEnd

-- The company's active admin-equivalent users, in ID order.
-- +goose StatementBegin
CREATE FUNCTION app.active_admins(p_tenant uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(pg_catalog.array_agg(u.id ORDER BY u.id), '{}'::uuid[]) FROM public.users u
   WHERE u.tenant_id = p_tenant AND u.status = 'active' AND app.is_admin_equivalent(u.id)
$$;
-- +goose StatementEnd

-- An eligible pending account (11.11, "The same email in a later request"): p_email is the
-- request's email, compared case-insensitively (CX-D6c-2).
-- +goose StatementBegin
CREATE FUNCTION app.second_admin_pending_account_ok(p_tenant uuid, p_user uuid, p_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = p_tenant AND u.id = p_user AND u.status = 'invited'
                  AND pg_catalog.lower(u.email) = pg_catalog.lower(p_email))
     AND NOT EXISTS (SELECT 1 FROM public.password_credentials c WHERE c.user_id = p_user)
     AND NOT EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = p_user)
     AND NOT EXISTS (SELECT 1 FROM public.external_identities x WHERE x.tenant_id = p_tenant AND x.user_id = p_user)
     AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user)
     AND NOT EXISTS (SELECT 1 FROM public.invitations i WHERE i.tenant_id = p_tenant AND i.user_id = p_user
                       AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now())
     AND EXISTS (SELECT 1 FROM public.second_admin_requests r WHERE r.tenant_id = p_tenant AND r.recipient_user_id = p_user
                   AND r.status IN ('void', 'expired'))
$$;
-- +goose StatementEnd

-- Voids a fulfilled request (11.11): the request, its authorization; for invitation expiry
-- also the grant (deleted, as a failed grant in 11.12) and the expired invitation, which is
-- kept but closed so that the one-open-invitation index admits the next cycle (IMP-019).
-- Actor S. The caller holds the company lock.
-- +goose StatementBegin
CREATE FUNCTION app.void_second_admin_request(p_request uuid, p_cause text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r public.second_admin_requests; det jsonb;
BEGIN
  SELECT * INTO r FROM public.second_admin_requests x WHERE x.id = p_request AND x.status = 'fulfilled' FOR UPDATE;
  IF r.id IS NULL OR p_cause NOT IN ('invitation_expired', 'acceptance_check_failed') THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  UPDATE public.second_admin_requests x SET status = 'void', closed_at = now() WHERE x.id = r.id;
  UPDATE app.bootstrap_authorizations a SET voided_at = now() WHERE a.request_id = r.id AND a.used_at IS NULL AND a.voided_at IS NULL;
  IF p_cause = 'invitation_expired' THEN
    UPDATE public.invitations i SET revoked_at = now()
     WHERE i.tenant_id = r.tenant_id AND i.id = r.invitation_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL;
    IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = r.tenant_id AND ur.id = r.user_role_id) THEN
      det := app.grant_audit_details(r.user_role_id, NULL) || pg_catalog.jsonb_build_object('reason', 'invitation_expired');
      DELETE FROM public.user_roles ur WHERE ur.tenant_id = r.tenant_id AND ur.id = r.user_role_id;
      PERFORM app.write_audit(r.tenant_id, 'system', NULL, 'user.role_revoked', 'user', r.recipient_user_id, det);
    END IF;
  END IF;
  PERFORM app.write_audit(r.tenant_id, 'system', NULL, 'second_admin.voided', 'second_admin_request', r.id,
    pg_catalog.jsonb_build_object('request_id', r.id, 'invitation_id', r.invitation_id, 'cause', p_cause));
  PERFORM app.notify_users(r.tenant_id, 'security.second_admin_update', ARRAY[r.requested_by]);
END
$$;
-- +goose StatementEnd

-- Lazy expiry under the company lock (11.12 G): an open request past expires_at becomes
-- expired; a fulfilled request whose invitation passed its expiry unaccepted becomes void.
-- Actor S. A Prompt 09 job may run the same step.
-- +goose StatementBegin
CREATE FUNCTION app.expire_second_admin_requests(p_tenant uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT x.id, x.requested_by FROM public.second_admin_requests x
            WHERE x.tenant_id = p_tenant AND x.status = 'open' AND x.expires_at <= now() ORDER BY x.id FOR UPDATE LOOP
    UPDATE public.second_admin_requests x SET status = 'expired', closed_at = now() WHERE x.id = r.id;
    PERFORM app.write_audit(p_tenant, 'system', NULL, 'second_admin.expired', 'second_admin_request', r.id,
      pg_catalog.jsonb_build_object('request_id', r.id));
    PERFORM app.notify_users(p_tenant, 'security.second_admin_update', ARRAY[r.requested_by]);
  END LOOP;
  FOR r IN SELECT x.id FROM public.second_admin_requests x
             JOIN public.invitations i ON i.tenant_id = x.tenant_id AND i.id = x.invitation_id
            WHERE x.tenant_id = p_tenant AND x.status = 'fulfilled' AND i.accepted_at IS NULL AND i.expires_at <= now()
            ORDER BY x.id FOR UPDATE OF x LOOP
    PERFORM app.void_second_admin_request(r.id, 'invitation_expired');
  END LOOP;
END
$$;
-- +goose StatementEnd

-- Files a request (11.11). Order: binding (ACB04); company lock with the actor re-check;
-- second_admin_request_seconds (ACB02); lazy expiry; the company is active, the session is
-- two-step verified, the caller is the only active admin-equivalent user, and no request is
-- open or fulfilled (ACB04); input shape (22023); a taken email is refused (ACB04) unless it
-- names an eligible pending account of this company. Returns the request ID.
-- +goose StatementBegin
CREATE FUNCTION app.admin_request_second_admin(p_email text, p_display_name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); sec integer;
        em text := pg_catalog.btrim(p_email); dn text := pg_catalog.btrim(p_display_name); x public.users; rcp uuid; rid uuid;
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(t);
  sec := app.require_parameter('second_admin_request_seconds');
  PERFORM app.expire_second_admin_requests(t);
  IF NOT EXISTS (SELECT 1 FROM public.tenants y WHERE y.id = t AND y.status = 'active')
     OR NOT app.current_session_verified()
     OR app.active_admins(t) IS DISTINCT FROM ARRAY[u]
     OR EXISTS (SELECT 1 FROM public.second_admin_requests r WHERE r.tenant_id = t AND r.status IN ('open', 'fulfilled')) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'
     OR dn IS NULL OR pg_catalog.length(dn) NOT BETWEEN 1 AND 200 OR dn ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO x FROM public.users y WHERE pg_catalog.lower(y.email) = pg_catalog.lower(em);
  IF x.id IS NOT NULL THEN
    IF x.tenant_id <> t OR NOT app.second_admin_pending_account_ok(t, x.id, em) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    rcp := x.id;
    em := x.email;
  END IF;
  INSERT INTO public.second_admin_requests (tenant_id, requested_by, email, display_name, expires_at, recipient_user_id)
  VALUES (t, u, em, dn, now() + pg_catalog.make_interval(secs => sec), rcp) RETURNING id INTO rid;
  PERFORM app.write_audit(t, 'user', u, 'second_admin.requested', 'second_admin_request', rid, pg_catalog.jsonb_build_object('request_id', rid));
  RETURN rid;
END
$$;
-- +goose StatementEnd

-- Cancels the company's open request (11.11). The caller meets the same conditions as for
-- filing. A fulfilled request is not cancelled: its invitation's expiry governs (IMP-019).
-- +goose StatementBegin
CREATE FUNCTION app.admin_cancel_second_admin_request() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); r record;
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(t);
  PERFORM app.expire_second_admin_requests(t);
  SELECT x.id, x.requested_by INTO r FROM public.second_admin_requests x WHERE x.tenant_id = t AND x.status = 'open' FOR UPDATE;
  IF r.id IS NULL OR NOT app.current_session_verified() OR app.active_admins(t) IS DISTINCT FROM ARRAY[u] THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.second_admin_requests x SET status = 'cancelled', closed_at = now() WHERE x.id = r.id;
  PERFORM app.write_audit(t, 'user', u, 'second_admin.cancelled', 'second_admin_request', r.id, pg_catalog.jsonb_build_object('request_id', r.id));
  PERFORM app.notify_users(t, 'security.second_admin_update', ARRAY[r.requested_by]);
END
$$;
-- +goose StatementEnd

-- Open, unexpired requests for verified platform admins (11.12 G). Never the recipient's email
-- or any other company data.
-- +goose StatementBegin
CREATE FUNCTION app.platform_list_second_admin_requests(p_token text, p_after_id uuid, p_page_size integer)
RETURNS TABLE (request_id uuid, tenant_id uuid, tenant_name text, created_at timestamptz, expires_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL OR p_page_size IS NULL OR p_page_size NOT BETWEEN 1 AND 100 THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT r.id, r.tenant_id, t.name, r.created_at, r.expires_at
    FROM public.second_admin_requests r JOIN public.tenants t ON t.id = r.tenant_id
   WHERE r.status = 'open' AND r.expires_at > now() AND (p_after_id IS NULL OR r.id > p_after_id)
   ORDER BY r.id LIMIT p_page_size;
END
$$;
-- +goose StatementEnd

-- Fulfils a request (11.11). Order: a verified platform session (ACB04);
-- second_admin_invitation_seconds and an active mailer key (ACB02); an unknown request
-- (ACB04); the company lock; lazy expiry; every re-check (ACB04): open and unexpired; the
-- company is active, or suspended after the request was filed; the requester is the only
-- active admin-equivalent user; the platform admin's email differs from the requester's and
-- the recipient's; org_admin is the seeded default; a reused pending account is still
-- eligible. Then, atomically: the account, the grant, the authorization record, a new
-- invitation (token only to the encrypted outbox), the request marked fulfilled.
-- +goose StatementBegin
CREATE FUNCTION app.platform_fulfil_second_admin_request(p_token text, p_request_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s public.platform_sessions; isec integer; tid uuid; t public.tenants; r public.second_admin_requests; rem text; pem text;
        oa uuid; rv bigint; uid uuid; gid uuid; tok text; inv uuid;
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  isec := app.require_parameter('second_admin_invitation_seconds');
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;
  SELECT x.tenant_id INTO tid FROM public.second_admin_requests x WHERE x.id = p_request_id;
  IF tid IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company(tid);
  PERFORM app.expire_second_admin_requests(tid);
  SELECT * INTO t FROM public.tenants x WHERE x.id = tid;
  SELECT * INTO r FROM public.second_admin_requests x WHERE x.id = p_request_id FOR UPDATE;
  SELECT u.email INTO rem FROM public.users u WHERE u.tenant_id = tid AND u.id = r.requested_by;
  SELECT pu.email INTO pem FROM public.platform_users pu WHERE pu.id = s.platform_user_id;
  SELECT x.id, x.permission_version INTO oa, rv FROM public.roles x WHERE x.tenant_id = tid AND x.key = 'org_admin' AND x.is_system;
  IF r.status <> 'open' OR r.expires_at <= now()
     OR NOT (t.status = 'active' OR (t.status = 'suspended' AND r.created_at < t.suspended_at))
     OR app.active_admins(tid) IS DISTINCT FROM ARRAY[r.requested_by]
     OR pem IS NULL OR pg_catalog.lower(pem) = pg_catalog.lower(rem) OR pg_catalog.lower(pem) = pg_catalog.lower(r.email)
     OR oa IS NULL OR NOT app.role_matches_default(tid, oa, 'org_admin')
     OR (r.recipient_user_id IS NOT NULL AND NOT app.second_admin_pending_account_ok(tid, r.recipient_user_id, r.email)) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;

  IF r.recipient_user_id IS NULL THEN
    BEGIN
      INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (tid, r.email, r.display_name, 'invited') RETURNING id INTO uid;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END;
  ELSE
    uid := r.recipient_user_id;
  END IF;
  INSERT INTO public.user_roles (tenant_id, user_id, role_id, all_branches, granted_by, provenance)
  VALUES (tid, uid, oa, true, r.requested_by, 'bootstrap_second_admin') RETURNING id INTO gid;
  INSERT INTO app.bootstrap_authorizations (request_id, tenant_id, requester_user_id, platform_admin_id, role_id, role_version)
  VALUES (r.id, tid, r.requested_by, s.platform_user_id, oa, rv);
  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (tid, uid, app.token_hash(tok), r.requested_by, now() + pg_catalog.make_interval(secs => isec)) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (tid, uid, 'second_admin_invitation', app.mailer_encrypt(tok));
  UPDATE public.second_admin_requests x
     SET status = 'fulfilled', fulfilled_by = s.platform_user_id, fulfilled_at = now(), invitation_id = inv, user_role_id = gid, recipient_user_id = uid
   WHERE x.id = r.id;
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.role_granted', 'user', uid,
    app.grant_audit_details(gid, NULL) || pg_catalog.jsonb_build_object('platform_admin_id', s.platform_user_id));
  PERFORM app.write_audit(tid, 'platform', NULL, 'second_admin.fulfilled', 'second_admin_request', r.id,
    pg_catalog.jsonb_build_object('request_id', r.id, 'invitation_id', inv, 'recipient_user_id', uid, 'platform_admin_id', s.platform_user_id));
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.second_admin_fulfilled', tid, pg_catalog.jsonb_build_object('request_id', r.id));
  PERFORM app.notify_users(tid, 'security.second_admin_update', ARRAY[r.requested_by]);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.guard_second_admin_request(), app.guard_bootstrap_authorization(),
  app.role_matches_default(uuid, uuid, text), app.active_admins(uuid), app.second_admin_pending_account_ok(uuid, uuid, text),
  app.void_second_admin_request(uuid, text), app.expire_second_admin_requests(uuid),
  app.admin_request_second_admin(text, text), app.admin_cancel_second_admin_request(),
  app.platform_list_second_admin_requests(text, uuid, integer), app.platform_fulfil_second_admin_request(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_request_second_admin(text, text), app.admin_cancel_second_admin_request() TO acube_app;
GRANT EXECUTE ON FUNCTION app.platform_list_second_admin_requests(text, uuid, integer), app.platform_fulfil_second_admin_request(text, uuid) TO acube_platform;

-- ---------------------------------------------------------------------------
-- D7a. The sticky recovery_protected flag (11.16 A; 11.13; IMP-020)
-- ---------------------------------------------------------------------------
-- Set whenever the user's effective rights make them protected (active or
-- approved-but-inactive grants; never a pending request). Never cleared except by an approved
-- clear_protection account action (unit D7b), which works under the owner-only marker below.
ALTER TABLE users ADD COLUMN recovery_protected boolean NOT NULL DEFAULT false;

-- clear_protection in progress (owner-only; inserted and removed by the clearing function in
-- its own transaction, as app.tenant_creations is for the first admin's grant).
CREATE TABLE app.protection_clearings (
  user_id uuid PRIMARY KEY,
  xact_id xid8 NOT NULL
);
COMMENT ON TABLE app.protection_clearings IS 'Marks a recovery_protected flag being cleared by an approved clear_protection action in the current transaction (11.16 A). No runtime privilege.';
REVOKE ALL ON app.protection_clearings FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION app.guard_recovery_protected() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.recovery_protected AND NOT NEW.recovery_protected AND NOT EXISTS (
       SELECT 1 FROM app.protection_clearings c WHERE c.user_id = NEW.id AND c.xact_id = pg_catalog.pg_current_xact_id()) THEN
    RAISE EXCEPTION 'recovery protection is cleared only by an approved clear_protection action' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER users_recovery_protected_guard BEFORE UPDATE OF recovery_protected ON users
  FOR EACH ROW EXECUTE FUNCTION app.guard_recovery_protected();

-- Protected by rights alone (status ignored): admin-equivalent, or any sensitive use or
-- may_assign right through a grant, active or approved-but-inactive. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.rights_protected(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.is_admin_equivalent(p_user) OR EXISTS (
    SELECT 1 FROM public.users us
      JOIN public.user_roles ur ON ur.tenant_id = us.tenant_id AND ur.user_id = us.id
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
      JOIN app.permission_codes pc ON pc.code = rp.permission_code
     WHERE us.id = p_user AND pc.sensitive)
$$;
-- +goose StatementEnd

-- Sets the flag for the given users (NULL: every user) who are protected by rights now.
-- Used by the backfill below and by the statement-level triggers. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.mark_recovery_protected(p_users uuid[]) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  UPDATE public.users u SET recovery_protected = true
   WHERE NOT u.recovery_protected AND (p_users IS NULL OR u.id = ANY (p_users)) AND app.rights_protected(u.id)
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.mark_protected_after_user_roles() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.mark_recovery_protected(ARRAY(SELECT DISTINCT n.user_id FROM new_rows n));
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.mark_protected_after_role_permissions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.mark_recovery_protected(ARRAY(
    SELECT DISTINCT ur.user_id FROM new_rows n JOIN public.user_roles ur ON ur.tenant_id = n.tenant_id AND ur.role_id = n.role_id));
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.mark_protected_after_permission_codes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.mark_recovery_protected(NULL);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER user_roles_mark_protected_ins AFTER INSERT ON user_roles REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION app.mark_protected_after_user_roles();
CREATE TRIGGER user_roles_mark_protected_upd AFTER UPDATE ON user_roles REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION app.mark_protected_after_user_roles();
CREATE TRIGGER role_permissions_mark_protected_ins AFTER INSERT ON role_permissions REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION app.mark_protected_after_role_permissions();
CREATE TRIGGER role_permissions_mark_protected_upd AFTER UPDATE ON role_permissions REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION app.mark_protected_after_role_permissions();
CREATE TRIGGER permission_codes_mark_protected AFTER INSERT OR UPDATE ON app.permission_codes
  FOR EACH STATEMENT EXECUTE FUNCTION app.mark_protected_after_permission_codes();
REVOKE EXECUTE ON FUNCTION app.guard_recovery_protected(), app.rights_protected(uuid), app.mark_recovery_protected(uuid[]),
  app.mark_protected_after_user_roles(), app.mark_protected_after_role_permissions(), app.mark_protected_after_permission_codes() FROM PUBLIC;

-- Backfill: every user protected at this moment (11.16 A).
SELECT app.mark_recovery_protected(NULL);

-- 11.13 protected target (11.16 A): protected by rights now, a pending gated request for the
-- target, or the sticky flag. CREATE OR REPLACE keeps owner, grants and settings.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.is_protected_target(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.rights_protected(p_user)
      OR EXISTS (SELECT 1 FROM public.role_grant_requests q WHERE q.target_user_id = p_user AND q.status = 'pending')
      OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_user AND u.recovery_protected)
$$;
-- +goose StatementEnd

-- ---------------------------------------------------------------------------
-- D7b. Account actions, recovery restrictions and canonical digests (11.13, 11.16 B-E,
--      11.17; r5 D.3 #11-#15, #21, D.8, E.2 #1-#2, F.2-F.3; IMP-021)
-- ---------------------------------------------------------------------------

-- Canonical digest field (11.16 E): a one-byte type tag, a 4-byte big-endian length, then the
-- bytes; a null is tag 0x00 with length 0. Tags (IMP-021): 0x01 UTF-8 text, 0x02 binary,
-- 0x03 signed 8-byte big-endian integer, 0x04 boolean (one byte, 0x00 or 0x01). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.digest_field(p_tag integer, p_bytes bytea) RETURNS bytea
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN p_bytes IS NULL THEN '\x0000000000'::bytea
              ELSE pg_catalog.set_byte('\x00'::bytea, 0, p_tag) || pg_catalog.int4send(pg_catalog.length(p_bytes)) || p_bytes END
$$;
-- +goose StatementEnd

-- The account's canonical digest (11.16 E), sha256 over:
--   version byte: 0x01 for the 11.13 target digest (p_full), 0x02 for the grant-approval
--   account digest (11.16 B);
--   p_full only: the triple count, then the triples (code, kind, scope) sorted by code, kind
--   and scope; scope is 0x2A for all branches, else the sorted 16-byte branch UUIDs;
--   status; lowercase email; authenticator state (none, pending, confirmed) and the factor's
--   identity (its creation time in Unix microseconds; the factor table has no separate ID);
--   the Google link count, then issuer and subject pairs, sorted;
--   p_full only: the password and authenticator locked-until times in Unix seconds, then
--   recovery_protected.
-- The account digest omits the triples: 11.16 B lists only the fields an administrator can
-- change (status, email, authenticator, Google link), and a grant approval creates its grant
-- before it records the decision (IMP-021). NULL for an unknown user. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.account_digest(p_tenant uuid, p_user uuid, p_full boolean) RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH u AS (SELECT * FROM public.users x WHERE x.tenant_id = p_tenant AND x.id = p_user),
  tr AS (
    SELECT DISTINCT rp.permission_code AS code, rp.grant_kind AS kind,
           CASE WHEN ur.all_branches THEN '\x2a'::bytea
                ELSE coalesce((SELECT pg_catalog.string_agg(pg_catalog.uuid_send(b.branch_id), ''::bytea ORDER BY pg_catalog.uuid_send(b.branch_id))
                                 FROM public.user_role_branches b WHERE b.tenant_id = ur.tenant_id AND b.user_role_id = ur.id), ''::bytea) END AS scope
      FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
     WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user),
  f AS (SELECT m.confirmed_at, m.created_at, m.locked_until FROM public.mfa_totp_factors m WHERE m.tenant_id = p_tenant AND m.user_id = p_user),
  g AS (SELECT x.issuer, x.subject FROM public.external_identities x WHERE x.tenant_id = p_tenant AND x.user_id = p_user),
  pc AS (SELECT c.locked_until FROM public.password_credentials c WHERE c.tenant_id = p_tenant AND c.user_id = p_user)
  SELECT pg_catalog.sha256(
      CASE WHEN p_full THEN '\x01'::bytea ELSE '\x02'::bytea END
   || CASE WHEN p_full THEN
           app.digest_field(3, pg_catalog.int8send((SELECT count(*) FROM tr)))
        || coalesce((SELECT pg_catalog.string_agg(app.digest_field(1, pg_catalog.convert_to(tr.code, 'UTF8'))
                                                 || app.digest_field(1, pg_catalog.convert_to(tr.kind, 'UTF8'))
                                                 || app.digest_field(2, tr.scope), ''::bytea
                                                 ORDER BY tr.code COLLATE "C", tr.kind COLLATE "C", tr.scope) FROM tr), ''::bytea)
      ELSE ''::bytea END
   || app.digest_field(1, pg_catalog.convert_to(u.status, 'UTF8'))
   || app.digest_field(1, pg_catalog.convert_to(pg_catalog.lower(u.email), 'UTF8'))
   || app.digest_field(1, pg_catalog.convert_to(coalesce((SELECT CASE WHEN f.confirmed_at IS NULL THEN 'pending' ELSE 'confirmed' END FROM f), 'none'), 'UTF8'))
   || app.digest_field(3, (SELECT pg_catalog.int8send((extract(epoch FROM f.created_at) * 1000000)::bigint) FROM f))
   || app.digest_field(3, pg_catalog.int8send((SELECT count(*) FROM g)))
   || coalesce((SELECT pg_catalog.string_agg(app.digest_field(1, pg_catalog.convert_to(g.issuer, 'UTF8'))
                                            || app.digest_field(1, pg_catalog.convert_to(g.subject, 'UTF8')), ''::bytea
                                            ORDER BY g.issuer COLLATE "C", g.subject COLLATE "C") FROM g), ''::bytea)
   || CASE WHEN p_full THEN
           app.digest_field(3, (SELECT pg_catalog.int8send(extract(epoch FROM pc.locked_until)::bigint) FROM pc))
        || app.digest_field(3, (SELECT pg_catalog.int8send(extract(epoch FROM f.locked_until)::bigint) FROM f))
        || app.digest_field(4, CASE WHEN u.recovery_protected THEN '\x01'::bytea ELSE '\x00'::bytea END)
      ELSE ''::bytea END)
  FROM u
$$;
-- +goose StatementEnd

-- Grant approvals bind the target's account digest (11.16 B). It is computed when the request
-- row is written (whatever the writer supplies) and never changes. Approval refuses a target
-- whose account digest changed (ACB04, nothing written; r5 has no invalidation cause for it,
-- so the request stays pending until rejected or cancelled; IMP-021, KL-17). Acceptance does
-- not use it (11.16 B).
ALTER TABLE role_grant_requests ADD COLUMN account_digest bytea NOT NULL CHECK (length(account_digest) = 32);
-- +goose StatementBegin
CREATE FUNCTION app.bind_grant_request_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.account_digest := app.account_digest(NEW.tenant_id, NEW.target_user_id, false);
  ELSIF NEW.account_digest IS DISTINCT FROM OLD.account_digest THEN
    RAISE EXCEPTION 'a role grant request changes only by its decision' USING ERRCODE = 'ACB05';
  ELSIF OLD.status = 'pending' AND NEW.status = 'approved'
        AND app.account_digest(NEW.tenant_id, NEW.target_user_id, false) IS DISTINCT FROM OLD.account_digest THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER b_bind_grant_request_account BEFORE INSERT OR UPDATE ON role_grant_requests
  FOR EACH ROW EXECUTE FUNCTION app.bind_grant_request_account();

-- account_action.* and user.recovery_restricted are database-only (r5 D.3 #11-#15, #21).
-- Unit D9a adds user.protection_cleared and user.trusted_devices_revoked (r5 D.3 #19, #20),
-- written below. user.authenticator_reset and user.identity_unlinked (#17, #18) are reserved
-- with their writers, when their actions get an approved permission code (KL-18); no
-- application role can write them meanwhile, as neither is an application name.
INSERT INTO app.database_audit_actions (action) VALUES
  ('account_action.requested'), ('account_action.approved'), ('account_action.rejected'),
  ('account_action.cancelled'), ('account_action.invalidated'), ('user.recovery_restricted'),
  ('user.protection_cleared'), ('user.trusted_devices_revoked');

-- 11.13 requests. change is the exact requested change, immutable; target_rights_digest is
-- the 11.13 digest (app.account_digest, full) when requested.
CREATE TABLE account_action_requests (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL REFERENCES tenants (id),
  actor_user_id        uuid NOT NULL,
  target_user_id       uuid NOT NULL,
  action               text NOT NULL CHECK (action IN ('reactivate', 'change_email', 'reset_authenticator', 'unlink_google', 'clear_protection',
                                                       'contain_disable', 'contain_revoke_sessions', 'contain_revoke_devices')),
  change               jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(change) = 'object'),
  target_rights_digest bytea NOT NULL CHECK (length(target_rights_digest) = 32),
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'invalidated')),
  requested_at         timestamptz NOT NULL DEFAULT now(),
  decided_by           uuid,
  decided_at           timestamptz,
  decision_reason      text CHECK (length(btrim(decision_reason)) BETWEEN 1 AND 500),
  invalidation_cause   text CHECK (invalidation_cause IN ('digest_changed', 'recovery')),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, actor_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, target_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id),
  CHECK ((status = 'pending') = (decided_at IS NULL)),
  CHECK ((status = 'rejected') = (decision_reason IS NOT NULL)),
  CHECK ((status = 'invalidated') = (invalidation_cause IS NOT NULL)),
  CHECK (status NOT IN ('approved', 'rejected', 'cancelled') OR decided_by IS NOT NULL)
);
CREATE INDEX account_action_requests_pending_idx ON account_action_requests (tenant_id, target_user_id) WHERE status = 'pending';
SELECT app.apply_tenant_policy('account_action_requests');
COMMENT ON TABLE account_action_requests IS 'Gated account actions (design 11.13, 11.16, 11.17). Written only by the owner-only functions; immutable apart from the decision. No direct runtime read (U-18: the target must not see a pending containment request).';

-- +goose StatementBegin
CREATE FUNCTION app.guard_account_action_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'pending' OR NEW.status = 'pending'
     OR (NEW.id, NEW.tenant_id, NEW.actor_user_id, NEW.target_user_id, NEW.action, NEW.change, NEW.target_rights_digest, NEW.requested_at)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.actor_user_id, OLD.target_user_id, OLD.action, OLD.change, OLD.target_rights_digest, OLD.requested_at) THEN
    RAISE EXCEPTION 'an account action request changes only by its decision' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER account_action_requests_guard BEFORE UPDATE OR DELETE ON account_action_requests
  FOR EACH ROW EXECUTE FUNCTION app.guard_account_action_request();

-- 11.17 restriction records. Immutable apart from the two clearance columns.
CREATE TABLE recovery_restrictions (
  id                        uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                 uuid NOT NULL REFERENCES tenants (id),
  target_user_id            uuid NOT NULL,
  actor_user_id             uuid NOT NULL,
  account_action_request_id uuid,
  action                    text NOT NULL CHECK (action IN ('reactivate', 'change_email', 'reset_authenticator', 'unlink_google')),
  created_at                timestamptz NOT NULL DEFAULT now(),
  baseline_epoch            bigint NOT NULL CHECK (baseline_epoch >= 0),
  cleared_at                timestamptz,
  cleared_by_auth_event_id  uuid,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, target_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, actor_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, account_action_request_id) REFERENCES account_action_requests (tenant_id, id),
  CHECK ((cleared_at IS NULL) = (cleared_by_auth_event_id IS NULL))
);
CREATE INDEX recovery_restrictions_active_idx ON recovery_restrictions (tenant_id, target_user_id) WHERE cleared_at IS NULL;
SELECT app.apply_tenant_policy('recovery_restrictions');
COMMENT ON TABLE recovery_restrictions IS 'Cumulative recovery-actor restrictions (design 11.17). Written only by owner-only functions; immutable apart from clearance.';

-- +goose StatementBegin
CREATE FUNCTION app.guard_recovery_restriction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.cleared_at IS NOT NULL
     OR (NEW.id, NEW.tenant_id, NEW.target_user_id, NEW.actor_user_id, NEW.account_action_request_id, NEW.action, NEW.created_at, NEW.baseline_epoch)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.target_user_id, OLD.actor_user_id, OLD.account_action_request_id, OLD.action, OLD.created_at, OLD.baseline_epoch) THEN
    RAISE EXCEPTION 'a recovery restriction changes only by clearance' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER recovery_restrictions_guard BEFORE UPDATE OR DELETE ON recovery_restrictions
  FOR EACH ROW EXECUTE FUNCTION app.guard_recovery_restriction();

-- The actor is in the target's restricted set (an uncleared restriction row). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.is_restricted(p_tenant uuid, p_actor uuid, p_target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.recovery_restrictions r
                  WHERE r.tenant_id = p_tenant AND r.target_user_id = p_target AND r.actor_user_id = p_actor AND r.cleared_at IS NULL)
$$;
-- +goose StatementEnd

-- Records a successful recovery (11.17): one row; the baseline is the target's
-- credential_epoch just before the first row of the active set, copied by later rows.
-- Audited (user.recovery_restricted). Called under the company lock, before the recovery's
-- own credential change. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.add_recovery_restriction(p_tenant uuid, p_actor uuid, p_target uuid, p_request uuid, p_action text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE base bigint; rid uuid;
BEGIN
  SELECT r.baseline_epoch INTO base FROM public.recovery_restrictions r
   WHERE r.tenant_id = p_tenant AND r.target_user_id = p_target AND r.cleared_at IS NULL ORDER BY r.created_at, r.id LIMIT 1;
  IF base IS NULL THEN
    SELECT u.credential_epoch INTO base FROM public.users u WHERE u.tenant_id = p_tenant AND u.id = p_target;
  END IF;
  INSERT INTO public.recovery_restrictions (tenant_id, target_user_id, actor_user_id, account_action_request_id, action, baseline_epoch)
  VALUES (p_tenant, p_target, p_actor, p_request, p_action, base) RETURNING id INTO rid;
  PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.recovery_restricted', 'user', p_target,
    pg_catalog.jsonb_build_object('restriction_id', rid, 'request_id', p_request, 'action', p_action));
END
$$;
-- +goose StatementEnd

-- Executing an 11.13 action on a user invalidates every open gated request whose target is
-- that user (11.16 B): role grant requests (cause recovery) and other account action
-- requests (cause recovery). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.invalidate_requests_for_target(p_tenant uuid, p_target uuid, p_except uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE q record;
BEGIN
  FOR q IN UPDATE public.role_grant_requests r SET status = 'invalidated', decided_at = now(), invalidation_cause = 'recovery'
            WHERE r.tenant_id = p_tenant AND r.target_user_id = p_target AND r.status = 'pending'
           RETURNING r.id, r.role_id, r.requested_by LOOP
    PERFORM app.write_audit(p_tenant, 'system', NULL, 'role_grant.invalidated', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', q.id, 'role_id', q.role_id, 'cause', 'recovery'));
  END LOOP;
  FOR q IN UPDATE public.account_action_requests r SET status = 'invalidated', decided_at = now(), invalidation_cause = 'recovery'
            WHERE r.tenant_id = p_tenant AND r.target_user_id = p_target AND r.status = 'pending' AND r.id IS DISTINCT FROM p_except
           RETURNING r.id, r.action LOOP
    PERFORM app.write_audit(p_tenant, 'system', NULL, 'account_action.invalidated', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', q.id, 'action', q.action, 'cause', 'recovery'));
  END LOOP;
END
$$;
-- +goose StatementEnd

-- The permission code of an account action (11.13 "the action's permission code"). Only
-- actions whose code is approved are available: reactivate and clear_protection use
-- users.manage, the code of the status change (admin_set_user_status). The Prompt 07 actions
-- (change_email, reset_authenticator, unlink_google) have no approved code (v16 11.13: "add
-- the matching ... permission codes, each confirmed with the owner"), so they return NULL and
-- fail closed with ACB02 (IMP-021, KL-18). The containment actions use users.manage, the code
-- of the direct actions they replace (unit D7d, IMP-023). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.account_action_code(p_action text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN p_action IN ('reactivate', 'clear_protection', 'contain_disable', 'contain_revoke_sessions',
                                'contain_revoke_devices') THEN 'users.manage' END
$$;
-- +goose StatementEnd

-- Executes an account action under the company lock (11.13, 11.16 A-B, 11.17). The caller has
-- re-checked every condition. A recovery action adds the actor's restriction row first; the
-- action then invalidates every other open gated request for the target. Returns false for a
-- no-op (11.17: refused). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.execute_account_action(p_tenant uuid, p_actor uuid, p_target uuid, p_action text, p_request uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE tu public.users; n integer;
BEGIN
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = p_tenant AND u.id = p_target FOR NO KEY UPDATE;
  IF p_action = 'reactivate' THEN
    IF tu.status IS DISTINCT FROM 'disabled' THEN
      RETURN false;
    END IF;
    PERFORM app.add_recovery_restriction(p_tenant, p_actor, p_target, p_request, 'reactivate');
    UPDATE public.users u SET status = 'active', disabled_at = NULL WHERE u.tenant_id = p_tenant AND u.id = p_target;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.enabled', 'user', p_target);
  ELSIF p_action = 'clear_protection' THEN
    IF NOT coalesce(tu.recovery_protected, false) THEN
      RETURN false;
    END IF;
    INSERT INTO app.protection_clearings (user_id, xact_id) VALUES (p_target, pg_catalog.pg_current_xact_id());
    UPDATE public.users u SET recovery_protected = false WHERE u.tenant_id = p_tenant AND u.id = p_target;
    DELETE FROM app.protection_clearings c WHERE c.user_id = p_target;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.protection_cleared', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', p_request));  -- r5 D.3 #20, D.8 (unit D9a)
  ELSIF p_action = 'contain_disable' THEN
    IF tu.status IS DISTINCT FROM 'active' THEN
      RETURN false;
    END IF;
    UPDATE public.users u SET status = 'disabled', disabled_at = now() WHERE u.tenant_id = p_tenant AND u.id = p_target;
    UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = p_tenant AND x.user_id = p_target AND x.revoked_at IS NULL;
    UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = p_tenant AND d.user_id = p_target AND d.revoked_at IS NULL;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.disabled', 'user', p_target);
    PERFORM app.notify_admins(p_tenant, 'security.access_removed', NULL);
  ELSIF p_action = 'contain_revoke_sessions' THEN
    UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = p_tenant AND x.user_id = p_target AND x.revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.sessions_revoked', 'user', p_target, pg_catalog.jsonb_build_object('count', n));
    PERFORM app.notify_admins(p_tenant, 'security.access_removed', NULL);
  ELSIF p_action = 'contain_revoke_devices' THEN
    UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = p_tenant AND d.user_id = p_target AND d.revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.trusted_devices_revoked', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', p_request, 'revoked_count', n));  -- r5 D.3 #19, D.8 (unit D9a)
    PERFORM app.notify_admins(p_tenant, 'security.access_removed', NULL);
  ELSE
    RAISE EXCEPTION 'account action is not available' USING ERRCODE = 'ACB02';
  END IF;
  PERFORM app.invalidate_requests_for_target(p_tenant, p_target, p_request);
  RETURN true;
END
$$;
-- +goose StatementEnd

-- The shared start of an account action (11.13, 11.16 A, C; 11.17) for the bound actor, after
-- the caller's permission, self and dominance checks, under the company lock. Recorded
-- refusal: restricted actor (p_operation names the caller). clear_protection while the target
-- is protected now: ACB04. A no-op: conflict no_change. An unprotected target is executed now
-- ('done'); a protected one gets a pending request bound to the 11.13 digest ('pending';
-- account_action.requested; security.approval_requested to active admin-equivalent users other
-- than the actor and the target, U-18 Option B for every action). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.start_account_action(p_operation text, p_target uuid, p_action text, p_change jsonb) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; tu public.users; rid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_target FOR NO KEY UPDATE;
  IF b.session_id IS NULL OR tu.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_action LIKE 'contain\_%' THEN
    RETURN app.start_containment(p_operation, tu.id, p_action);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, tu.id) THEN
    RETURN app.record_refusal(p_operation, 'restricted_actor', tu.id, NULL, NULL);
  END IF;
  IF p_action = 'clear_protection'
     AND (app.rights_protected(tu.id) OR EXISTS (SELECT 1 FROM public.role_grant_requests q WHERE q.tenant_id = b.tenant_id
                                                    AND q.target_user_id = tu.id AND q.status = 'pending')) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF (p_action = 'reactivate' AND tu.status <> 'disabled') OR (p_action = 'clear_protection' AND NOT tu.recovery_protected) THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  IF NOT app.is_protected_target(tu.id) THEN
    PERFORM app.execute_account_action(b.tenant_id, b.user_id, tu.id, p_action, NULL);
    RETURN ROW('done', NULL, tu.id)::app.action_outcome;
  END IF;
  INSERT INTO public.account_action_requests (tenant_id, actor_user_id, target_user_id, action, change, target_rights_digest)
  VALUES (b.tenant_id, b.user_id, tu.id, p_action, coalesce(p_change, '{}'::jsonb), app.account_digest(b.tenant_id, tu.id, true))
  RETURNING id INTO rid;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.requested', 'user', tu.id,
    pg_catalog.jsonb_build_object('request_id', rid, 'action', p_action));
  PERFORM app.notify_admins(b.tenant_id, 'security.approval_requested', ARRAY[b.user_id, tu.id]);
  RETURN ROW('pending', NULL, rid)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- 11.13 request (11.16 C). Order (r5 F.2): binding; the action and change shape (22023); the
-- company lock with the actor re-check; the target in the company and the action's permission
-- (ACB04; an action without an approved code: ACB02); recorded refusals: self
-- (delegation_self), dominance (not_dominant); then app.start_account_action.
-- +goose StatementBegin
CREATE FUNCTION app.admin_request_account_action(p_target_user_id uuid, p_action text, p_change jsonb) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; code text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('reactivate', 'change_email', 'reset_authenticator', 'unlink_google', 'clear_protection',
                                          'contain_disable', 'contain_revoke_sessions', 'contain_revoke_devices')
     OR (p_change IS NOT NULL AND (pg_catalog.jsonb_typeof(p_change) <> 'object'
                                   OR (p_action IN ('reactivate', 'clear_protection', 'contain_disable', 'contain_revoke_sessions',
                                                    'contain_revoke_devices') AND p_change <> '{}'::jsonb))) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  code := app.account_action_code(p_action);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_target_user_id)
     OR (code IS NOT NULL AND NOT app.current_user_has_permission(code)) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF code IS NULL THEN
    RAISE EXCEPTION 'account action is not available' USING ERRCODE = 'ACB02';
  END IF;
  IF p_target_user_id = b.user_id THEN
    RETURN app.record_refusal('admin_request_account_action', 'delegation_self', p_target_user_id, NULL, NULL);
  END IF;
  IF NOT app.current_user_dominates(p_target_user_id) THEN
    RETURN app.record_refusal('admin_request_account_action', 'not_dominant', p_target_user_id, NULL, NULL);
  END IF;
  RETURN app.start_account_action('admin_request_account_action', p_target_user_id, p_action, p_change);
END
$$;
-- +goose StatementEnd

-- 11.13 approval (11.16 D). Order: binding; company lock; the request row FOR UPDATE; the
-- action's permission (ACB04); the approver (approver_ineligible: active admin-equivalent,
-- verified session, neither the requester nor the target; restricted_actor for the target,
-- 11.17); status (conflict); the supplied digest equals the stored one (ACB06, stale view);
-- the target's current digest equals the stored one, else the request is invalidated
-- (digest_changed, committed); the requester is still active, holds the permission,
-- dominates the target and is not restricted for it, and clear_protection's target is not
-- protected now (a new pending grant request does not change the digest) (ACB04; r5 defines
-- no invalidation cause for these, IMP-021). Containment (unit D7d): refused while the
-- target has a pending
-- clearance attempt (ACB04); disabling keeps D-3 (delegation_last_admin); its requester is
-- restricted by definition. Then the action executes in the same transaction.
-- +goose StatementBegin
CREATE FUNCTION app.admin_approve_account_action(p_request_id uuid, p_target_rights_digest bytea) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; q public.account_action_requests; code text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.account_action_requests r WHERE r.tenant_id = b.tenant_id AND r.id = p_request_id FOR UPDATE;
  code := app.account_action_code(q.action);
  IF q.id IS NULL OR code IS NULL OR NOT app.current_user_has_permission(code) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.current_user_may_decide_grant(q.actor_user_id, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_account_action', 'approver_ineligible', q.target_user_id, NULL, q.id);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_account_action', 'restricted_actor', q.target_user_id, NULL, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  IF p_target_rights_digest IS DISTINCT FROM q.target_rights_digest THEN
    RAISE EXCEPTION 'stale target state' USING ERRCODE = 'ACB06';
  END IF;
  IF app.account_digest(b.tenant_id, q.target_user_id, true) IS DISTINCT FROM q.target_rights_digest THEN
    UPDATE public.account_action_requests r SET status = 'invalidated', decided_by = b.user_id, decided_at = now(), invalidation_cause = 'digest_changed'
     WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.invalidated', 'user', q.target_user_id,
      pg_catalog.jsonb_build_object('request_id', q.id, 'action', q.action, 'cause', 'digest_changed'));
    RETURN ROW('invalidated', NULL, q.id)::app.action_outcome;
  END IF;
  IF q.action LIKE 'contain\_%' THEN
    PERFORM app.expire_clearance_attempts(b.tenant_id, q.target_user_id);  -- lazy expiry (unit D7e)
  END IF;
  IF q.action LIKE 'contain\_%' AND app.has_pending_clearance(b.tenant_id, q.target_user_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF q.action = 'contain_disable' AND NOT app.active_admin_remains(b.tenant_id, q.target_user_id, NULL) THEN
    RETURN app.record_refusal('admin_approve_account_action', 'delegation_last_admin', q.target_user_id, NULL, q.id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.actor_user_id AND u.status = 'active')
     OR NOT app.user_has_use(b.tenant_id, q.actor_user_id, code)
     OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = q.target_user_id
                   AND NOT app.user_may_assign_role(b.tenant_id, q.actor_user_id, ur.role_id))
     OR (q.action NOT LIKE 'contain\_%' AND app.is_restricted(b.tenant_id, q.actor_user_id, q.target_user_id))
     OR (q.action = 'clear_protection'
         AND (app.rights_protected(q.target_user_id) OR EXISTS (SELECT 1 FROM public.role_grant_requests g WHERE g.tenant_id = b.tenant_id
                                                                 AND g.target_user_id = q.target_user_id AND g.status = 'pending'))) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.execute_account_action(b.tenant_id, q.actor_user_id, q.target_user_id, q.action, q.id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.account_action_requests r SET status = 'approved', decided_by = b.user_id, decided_at = now()
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.approved', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'action', q.action, 'requested_by', q.actor_user_id));
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.actor_user_id]);
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- 11.13 rejection: the same approver rule (approver_ineligible); a reason (U-6 default, as for
-- role changes), stored and audited.
-- +goose StatementBegin
CREATE FUNCTION app.admin_reject_account_action(p_request_id uuid, p_reason text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; q public.account_action_requests; code text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.valid_decision_reason(p_reason) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.account_action_requests r WHERE r.tenant_id = b.tenant_id AND r.id = p_request_id FOR UPDATE;
  code := app.account_action_code(q.action);
  IF q.id IS NULL OR code IS NULL OR NOT app.current_user_has_permission(code) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.current_user_may_decide_grant(q.actor_user_id, q.target_user_id) THEN
    RETURN app.record_refusal('admin_reject_account_action', 'approver_ineligible', q.target_user_id, NULL, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  UPDATE public.account_action_requests r SET status = 'rejected', decided_by = b.user_id, decided_at = now(), decision_reason = p_reason
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.rejected', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'action', q.action, 'reason', p_reason));
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.actor_user_id]);
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Cancellation by the requester only (anyone else: ACB04, not recorded; r5 F.2).
-- +goose StatementBegin
CREATE FUNCTION app.admin_cancel_account_action(p_request_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; q public.account_action_requests;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.account_action_requests r WHERE r.tenant_id = b.tenant_id AND r.id = p_request_id FOR UPDATE;
  IF q.id IS NULL OR q.actor_user_id <> b.user_id THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  UPDATE public.account_action_requests r SET status = 'cancelled', decided_by = b.user_id, decided_at = now()
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.cancelled', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'action', q.action));
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Status changes (11.1, 11.8, 11.13): as unit D2, except that reactivation goes through the
-- account-action workflow (11.13 "No other path"): executed now for an unprotected target,
-- with the actor's restriction row (11.17); a pending reactivate request for a protected one.
-- This replaces D2's interim refusal (IMP-011). A restricted actor may not disable the target
-- (11.17; unit D7c, recorded refusal restricted_actor).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_set_user_status(p_user_id uuid, p_status text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; tu record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('active', 'disabled') THEN
    RAISE EXCEPTION 'status must be active or disabled' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('users.manage') OR tu.status = 'invited' THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF tu.id = b.user_id THEN
    RETURN app.record_refusal('admin_set_user_status', 'delegation_self', tu.id, NULL, NULL);
  END IF;
  IF NOT app.current_user_dominates(tu.id) THEN
    RETURN app.record_refusal('admin_set_user_status', 'not_dominant', tu.id, NULL, NULL);
  END IF;
  IF p_status = 'disabled' AND tu.status = 'active' AND NOT app.active_admin_remains(b.tenant_id, tu.id, NULL) THEN
    RETURN app.record_refusal('admin_set_user_status', 'delegation_last_admin', tu.id, NULL, NULL);
  END IF;
  IF tu.status = p_status THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  IF p_status = 'active' THEN
    RETURN app.start_account_action('admin_set_user_status', tu.id, 'reactivate', NULL);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, tu.id) THEN
    RETURN app.record_refusal('admin_set_user_status', 'restricted_actor', tu.id, NULL, NULL);
  END IF;
  UPDATE public.users u SET status = 'disabled', disabled_at = now() WHERE u.tenant_id = b.tenant_id AND u.id = tu.id;
  UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = b.tenant_id AND x.user_id = tu.id AND x.revoked_at IS NULL;
  UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = b.tenant_id AND d.user_id = tu.id AND d.revoked_at IS NULL;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.disabled', 'user', tu.id);
  PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', NULL);
  RETURN ROW('done', NULL, tu.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.digest_field(integer, bytea), app.account_digest(uuid, uuid, boolean), app.bind_grant_request_account(),
  app.guard_account_action_request(), app.guard_recovery_restriction(), app.is_restricted(uuid, uuid, uuid),
  app.add_recovery_restriction(uuid, uuid, uuid, uuid, text), app.invalidate_requests_for_target(uuid, uuid, uuid),
  app.account_action_code(text), app.execute_account_action(uuid, uuid, uuid, text, uuid), app.start_account_action(text, uuid, text, jsonb),
  app.admin_request_account_action(uuid, text, jsonb), app.admin_approve_account_action(uuid, bytea),
  app.admin_reject_account_action(uuid, text), app.admin_cancel_account_action(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_request_account_action(uuid, text, jsonb), app.admin_approve_account_action(uuid, bytea),
  app.admin_reject_account_action(uuid, text), app.admin_cancel_account_action(uuid) TO acube_app;

-- ---------------------------------------------------------------------------
-- D7c. Restricted-actor bars (11.17; r5 F.2 restricted_actor; IMP-022)
-- ---------------------------------------------------------------------------
-- The bars themselves are in the functions they guard: admin_set_user_status (disabling),
-- admin_revoke_user_sessions, admin_grant_user_role and admin_approve_role_grant (gated
-- grants), admin_request_role_change and admin_approve_role_change (gated edits of a role a
-- restricted target holds), and the account actions (unit D7b). A requester who became
-- restricted before approval invalidates the request (requester_not_entitled).

-- The actor is restricted for some holder of the role, active or approved-but-inactive
-- (11.17 "role edits affecting the target"). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.restricted_for_role(p_tenant uuid, p_actor uuid, p_role uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
                  WHERE ur.tenant_id = p_tenant AND ur.role_id = p_role AND app.is_restricted(p_tenant, p_actor, ur.user_id))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.restricted_for_role(uuid, uuid, uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- D7d. Containment by a restricted actor (11.17; U-18 Option B, Q1-Q3 owner decisions, Q4
--      default; IMP-002a addendum; IMP-023)
-- ---------------------------------------------------------------------------

-- Clearance records (11.17 Step A). This unit creates the tables, because containment reads
-- "a pending clearance attempt"; unit D7e adds their writers. Owner-only; no runtime grant.
-- Columns follow v16 11.17's list; the authentication-event columns are IMP-023's reading.
CREATE TABLE authentication_events (
  id                      uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id               uuid NOT NULL REFERENCES tenants (id),
  user_id                 uuid NOT NULL,
  session_id              uuid NOT NULL,
  method                  text NOT NULL CHECK (method IN ('password', 'google')),
  qualifies_for_clearance boolean NOT NULL,
  occurred_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES sessions (tenant_id, id)
);
SELECT app.apply_tenant_policy('authentication_events');
COMMENT ON TABLE authentication_events IS 'Completed two-step sign-ins that matter to recovery clearance (design 11.17 Step A). Written only by owner functions; immutable.';

CREATE TABLE clearance_attempts (
  id                        uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                 uuid NOT NULL REFERENCES tenants (id),
  target_user_id            uuid NOT NULL,
  auth_event_id             uuid NOT NULL,
  session_id                uuid NOT NULL,
  restriction_ids           uuid[] NOT NULL CHECK (cardinality(restriction_ids) >= 1),
  email_changed_by_recovery boolean NOT NULL,
  credential_epoch          bigint NOT NULL CHECK (credential_epoch >= 0),
  status                    text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'invalidated', 'expired', 'cancelled')),
  created_at                timestamptz NOT NULL DEFAULT now(),
  expires_at                timestamptz NOT NULL,
  closed_at                 timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, target_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, auth_event_id) REFERENCES authentication_events (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES sessions (tenant_id, id),
  CHECK (expires_at > created_at),
  CHECK ((status = 'pending') = (closed_at IS NULL))
);
CREATE INDEX clearance_attempts_pending_idx ON clearance_attempts (tenant_id, target_user_id) WHERE status = 'pending';
SELECT app.apply_tenant_policy('clearance_attempts');
COMMENT ON TABLE clearance_attempts IS 'Recovery clearance attempts (design 11.17). Written only by owner functions; only the status and closed_at change, once, and the session when rotation replaces it.';

-- +goose StatementBegin
CREATE FUNCTION app.guard_clearance_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'authentication_events' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a clearance record changes only by closing a pending attempt' USING ERRCODE = 'ACB05';
  END IF;
  IF OLD.status = 'pending' AND NEW.status = 'pending' AND NEW.closed_at IS NULL AND NEW.session_id <> OLD.session_id
     AND (NEW.id, NEW.tenant_id, NEW.target_user_id, NEW.auth_event_id, NEW.restriction_ids, NEW.email_changed_by_recovery,
          NEW.credential_epoch, NEW.created_at, NEW.expires_at)
         IS NOT DISTINCT FROM
         (OLD.id, OLD.tenant_id, OLD.target_user_id, OLD.auth_event_id, OLD.restriction_ids, OLD.email_changed_by_recovery,
          OLD.credential_epoch, OLD.created_at, OLD.expires_at)
     AND EXISTS (SELECT 1 FROM public.sessions n JOIN public.sessions o ON o.id = OLD.session_id
                  WHERE n.id = NEW.session_id AND n.tenant_id = OLD.tenant_id AND n.user_id = OLD.target_user_id
                    AND n.revoked_at IS NULL AND n.absolute_expires_at = o.absolute_expires_at) THEN
    -- Rotation (unit D7e): the attempt follows its session to the replacement session.
    RETURN NEW;
  END IF;
  IF OLD.status <> 'pending' OR NEW.status = 'pending'
     OR (NEW.id, NEW.tenant_id, NEW.target_user_id, NEW.auth_event_id, NEW.session_id, NEW.restriction_ids,
         NEW.email_changed_by_recovery, NEW.credential_epoch, NEW.created_at, NEW.expires_at)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.target_user_id, OLD.auth_event_id, OLD.session_id, OLD.restriction_ids,
         OLD.email_changed_by_recovery, OLD.credential_epoch, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'a clearance record changes only by closing a pending attempt' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER authentication_events_guard BEFORE UPDATE OR DELETE ON authentication_events
  FOR EACH ROW EXECUTE FUNCTION app.guard_clearance_record();
CREATE TRIGGER clearance_attempts_guard BEFORE UPDATE OR DELETE ON clearance_attempts
  FOR EACH ROW EXECUTE FUNCTION app.guard_clearance_record();

-- The target has a pending clearance attempt whose window has not ended (11.17 "Pending
-- clearance"). An attempt past expires_at no longer counts, even before unit D7e's lazy
-- step marks it expired ("Expired ... attempts release the containment block"). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.has_pending_clearance(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.clearance_attempts c
                  WHERE c.tenant_id = p_tenant AND c.target_user_id = p_user AND c.status = 'pending' AND c.expires_at > now())
$$;
-- +goose StatementEnd

-- v16 11.17's single predicate, used by containment filing and approval (and by company
-- suspension requests, unit D8), under the company lock: some user is active, all-branch
-- admin-equivalent, neither the requester nor the target, and not in the target's restricted
-- set. A verified session is not part of eligibility. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.has_eligible_containment_approver(p_tenant uuid, p_target uuid, p_requester uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.users u
                  WHERE u.tenant_id = p_tenant AND u.status = 'active' AND u.id <> p_target AND u.id <> p_requester
                    AND app.is_admin_equivalent(u.id) AND NOT app.is_restricted(p_tenant, u.id, p_target))
$$;
-- +goose StatementEnd

-- Filing a containment request (11.17), from app.start_account_action, after the caller's
-- permission, self and dominance checks, under the company lock. Only a restricted actor
-- files one; anyone else acts directly (ACB04). Refused while the target has a pending
-- clearance attempt (ACB04; r5 has no code). No eligible approver: recorded refusal
-- no_eligible_approver (IMP-002a). Disabling a user who is not active: conflict no_change.
-- Always a pending request bound to the 11.13 digest; account_action.requested; the target is
-- never told (U-18 Option B). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.start_containment(p_operation text, p_target uuid, p_action text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; tu public.users; rid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_target FOR NO KEY UPDATE;
  PERFORM app.expire_clearance_attempts(b.tenant_id, tu.id);  -- lazy expiry (unit D7e)
  IF b.session_id IS NULL OR tu.id IS NULL OR NOT app.is_restricted(b.tenant_id, b.user_id, tu.id)
     OR app.has_pending_clearance(b.tenant_id, tu.id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.has_eligible_containment_approver(b.tenant_id, tu.id, b.user_id) THEN
    RETURN app.record_refusal(p_operation, 'no_eligible_approver', tu.id, NULL, NULL);
  END IF;
  IF p_action = 'contain_disable' AND tu.status <> 'active' THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  INSERT INTO public.account_action_requests (tenant_id, actor_user_id, target_user_id, action, change, target_rights_digest)
  VALUES (b.tenant_id, b.user_id, tu.id, p_action, '{}'::jsonb, app.account_digest(b.tenant_id, tu.id, true))
  RETURNING id INTO rid;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.requested', 'user', tu.id,
    pg_catalog.jsonb_build_object('request_id', rid, 'action', p_action));
  PERFORM app.notify_admins(b.tenant_id, 'security.approval_requested', ARRAY[b.user_id, tu.id]);
  RETURN ROW('pending', NULL, rid)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- U-18 Option B and IMP-002a for audit reads: the bound user never reads an
-- account_action.requested row about themselves for a containment action, nor a
-- no_eligible_approver refusal about themselves. Option B asks for this while the request is
-- pending; the rows are hidden permanently instead, so the policy reads no table and cannot
-- be used to learn whether a request is pending (IMP-023). Other readers are unaffected. The
-- expression is inline so acube_app needs no new function grant.
CREATE POLICY audit_containment_hidden ON audit_events AS RESTRICTIVE FOR SELECT TO acube_app
  USING (entity_id IS NULL OR entity_id IS DISTINCT FROM app.current_user_id()
         OR NOT ((action = 'account_action.requested' AND details ->> 'action' LIKE 'contain\_%')
                 OR (action = 'user.action_refused' AND details ->> 'reason_code' = 'no_eligible_approver')));

REVOKE EXECUTE ON FUNCTION app.guard_clearance_record(), app.has_pending_clearance(uuid, uuid),
  app.has_eligible_containment_approver(uuid, uuid, uuid), app.start_containment(text, uuid, text) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- D7e. Recovery clearance, Step A (11.17; r5 D.3 #31, #34-#36, D.8, E.2 #7-#8; IMP-024)
-- ---------------------------------------------------------------------------

-- clearance.* are database-only (r5 D.3 #31-#36); this unit writes four of them.
INSERT INTO app.database_audit_actions (action) VALUES
  ('clearance.started'), ('clearance.invalidated'), ('clearance.expired'), ('clearance.cancelled');

-- Closes one pending attempt and audits it (r5 D.8 keys). Expiry is the system's; a
-- cancellation or invalidation names the bound user when there is one, else the system.
-- The invalidation causes are r5 D.8's closed list. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.close_clearance_attempt(p_tenant uuid, p_attempt uuid, p_status text, p_actor uuid, p_cause text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE tgt uuid; kind text := CASE WHEN p_actor IS NULL THEN 'system' ELSE 'user' END;
BEGIN
  IF p_status NOT IN ('expired', 'cancelled', 'invalidated')
     OR (p_status = 'invalidated') <> coalesce(p_cause IN ('check_failed', 'recovery', 'company_suspended', 'credential_changed'), false) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  UPDATE public.clearance_attempts c SET status = p_status, closed_at = now()
   WHERE c.tenant_id = p_tenant AND c.id = p_attempt AND c.status = 'pending'
  RETURNING c.target_user_id INTO tgt;
  IF tgt IS NULL THEN
    RETURN;
  END IF;
  IF p_status = 'expired' THEN
    PERFORM app.write_audit(p_tenant, 'system', NULL, 'clearance.expired', 'user', tgt, pg_catalog.jsonb_build_object('attempt_id', p_attempt));
  ELSIF p_status = 'cancelled' THEN
    PERFORM app.write_audit(p_tenant, kind, p_actor, 'clearance.cancelled', 'user', tgt, pg_catalog.jsonb_build_object('attempt_id', p_attempt));
  ELSE
    PERFORM app.write_audit(p_tenant, kind, p_actor, 'clearance.invalidated', 'user', tgt,
      pg_catalog.jsonb_build_object('attempt_id', p_attempt, 'cause', p_cause, 'platform_admin_id', NULL));
  END IF;
END
$$;
-- +goose StatementEnd

-- Lazy expiry (11.17 "Attempts end"): a pending attempt past its window becomes expired.
-- Called under the company lock by the functions that read attempts. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.expire_clearance_attempts(p_tenant uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a record;
BEGIN
  FOR a IN SELECT c.id FROM public.clearance_attempts c
            WHERE c.tenant_id = p_tenant AND c.target_user_id = p_user AND c.status = 'pending' AND c.expires_at <= now()
            ORDER BY c.created_at, c.id LOOP
    PERFORM app.close_clearance_attempt(p_tenant, a.id, 'expired', NULL, NULL);
  END LOOP;
END
$$;
-- +goose StatementEnd

-- Invalidates the user's pending attempts (all, or only the one on p_session). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.invalidate_clearance_attempts(p_tenant uuid, p_user uuid, p_session uuid, p_cause text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a record; actor uuid;
BEGIN
  SELECT b.user_id INTO actor FROM app.current_binding() b WHERE b.tenant_id = p_tenant;
  FOR a IN SELECT c.id FROM public.clearance_attempts c
            WHERE c.tenant_id = p_tenant AND c.target_user_id = p_user AND c.status = 'pending'
              AND (p_session IS NULL OR c.session_id = p_session)
            ORDER BY c.created_at, c.id LOOP
    PERFORM app.close_clearance_attempt(p_tenant, a.id, 'invalidated', actor, p_cause);
  END LOOP;
END
$$;
-- +goose StatementEnd

-- Invalidation (11.17; U-15 default, IMP-024): the qualifying session ends (sign-out,
-- revocation, a disable): check_failed, because Step B can no longer be done from it; a
-- further recovery: recovery; any credential change: credential_changed. Internal triggers.
-- +goose StatementBegin
CREATE FUNCTION app.clearance_on_session_end() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.invalidate_clearance_attempts(NEW.tenant_id, NEW.user_id, NEW.id, 'check_failed');
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.clearance_on_credential_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.invalidate_clearance_attempts(NEW.tenant_id, NEW.id, NULL, 'credential_changed');
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.clearance_on_restriction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.invalidate_clearance_attempts(NEW.tenant_id, NEW.target_user_id, NULL, 'recovery');
  RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER sessions_end_clearance AFTER UPDATE OF revoked_at ON sessions
  FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL) EXECUTE FUNCTION app.clearance_on_session_end();
CREATE TRIGGER users_credential_clearance AFTER UPDATE OF credential_epoch ON users
  FOR EACH ROW WHEN (NEW.credential_epoch IS DISTINCT FROM OLD.credential_epoch) EXECUTE FUNCTION app.clearance_on_credential_change();
CREATE TRIGGER recovery_restrictions_clearance AFTER INSERT ON recovery_restrictions
  FOR EACH ROW EXECUTE FUNCTION app.clearance_on_restriction();

-- Step A (11.17), from auth_complete_two_step after its checks 1 and 2 passed and the session
-- exists, under the company lock. Check 3: the sign-in cv and the TOTP confirmed_epoch are at
-- most the active set's baseline. No active restriction, a failed check 3, or no approved
-- email_verification_seconds: nothing is recorded and the sign-in stands (fail closed for
-- clearance; IMP-024). Otherwise: lazy expiry; an earlier pending attempt is superseded
-- (cancelled, IMP-024); an authentication event and a pending attempt whose window ends at the
-- earlier of the session's absolute expiry and now + email_verification_seconds;
-- clearance.started; security.clearance_pending to the target and the admins; from the second
-- attempt since the active set began, security.clearance_repeated to the admins. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.start_clearance(c public.two_step_challenges, p_totp_epoch bigint, p_session_token text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE ids uuid[]; base bigint; email_rec boolean; since timestamptz; secs integer; s public.sessions; prev record;
        epoch bigint; eid uuid; aid uuid; n bigint;
BEGIN
  -- Unit D8a: under the company lock (re-entrant; the caller holds it), nothing starts in a
  -- company that is not active (v16 11.17, suspension and clearance cannot race).
  PERFORM app.lock_company(c.tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = c.tenant_id AND t.status = 'active') THEN
    RETURN;
  END IF;
  SELECT pg_catalog.array_agg(r.id ORDER BY r.created_at, r.id), pg_catalog.min(r.baseline_epoch),
         pg_catalog.bool_or(r.action = 'change_email'), pg_catalog.min(r.created_at)
    INTO ids, base, email_rec, since
    FROM public.recovery_restrictions r WHERE r.tenant_id = c.tenant_id AND r.target_user_id = c.user_id AND r.cleared_at IS NULL;
  IF ids IS NULL OR c.sign_in_cv > base OR p_totp_epoch > base THEN
    RETURN;
  END IF;
  SELECT p.value INTO secs FROM app.security_parameters p WHERE p.key = 'email_verification_seconds';
  SELECT * INTO s FROM public.sessions x WHERE x.tenant_id = c.tenant_id AND x.token_hash = app.token_hash(p_session_token);
  IF secs IS NULL OR s.id IS NULL THEN
    RETURN;
  END IF;
  PERFORM app.expire_clearance_attempts(c.tenant_id, c.user_id);
  FOR prev IN SELECT a.id FROM public.clearance_attempts a
               WHERE a.tenant_id = c.tenant_id AND a.target_user_id = c.user_id AND a.status = 'pending' ORDER BY a.created_at, a.id LOOP
    PERFORM app.close_clearance_attempt(c.tenant_id, prev.id, 'cancelled', c.user_id, NULL);
  END LOOP;
  SELECT u.credential_epoch INTO epoch FROM public.users u WHERE u.tenant_id = c.tenant_id AND u.id = c.user_id;
  INSERT INTO public.authentication_events (tenant_id, user_id, session_id, method, qualifies_for_clearance)
  VALUES (c.tenant_id, c.user_id, s.id, c.sign_in_amr, true) RETURNING id INTO eid;
  INSERT INTO public.clearance_attempts (tenant_id, target_user_id, auth_event_id, session_id, restriction_ids,
                                         email_changed_by_recovery, credential_epoch, expires_at)
  VALUES (c.tenant_id, c.user_id, eid, s.id, ids, email_rec, epoch,
          LEAST(s.absolute_expires_at, now() + pg_catalog.make_interval(secs => secs)))
  RETURNING id INTO aid;
  PERFORM app.write_audit(c.tenant_id, 'user', c.user_id, 'clearance.started', 'user', c.user_id,
    pg_catalog.jsonb_build_object('attempt_id', aid, 'restriction_count', pg_catalog.cardinality(ids), 'email_changed_by_recovery', email_rec));
  PERFORM app.notify_users(c.tenant_id, 'security.clearance_pending', ARRAY[c.user_id]);
  PERFORM app.notify_admins(c.tenant_id, 'security.clearance_pending', ARRAY[c.user_id]);
  SELECT pg_catalog.count(*) INTO n FROM public.clearance_attempts a
   WHERE a.tenant_id = c.tenant_id AND a.target_user_id = c.user_id AND a.created_at >= since;
  IF n > 1 THEN
    PERFORM app.notify_admins(c.tenant_id, 'security.clearance_repeated', ARRAY[c.user_id]);
  END IF;
END
$$;
-- +goose StatementEnd

-- The bound user cancels their pending clearance attempt (11.17). done with the attempt, or
-- conflict no_change when none is pending (after lazy expiry). acube_app.
-- +goose StatementBegin
CREATE FUNCTION app.app_cancel_clearance_attempt() RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; aid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  PERFORM app.expire_clearance_attempts(b.tenant_id, b.user_id);
  SELECT a.id INTO aid FROM public.clearance_attempts a
   WHERE a.tenant_id = b.tenant_id AND a.target_user_id = b.user_id AND a.status = 'pending'
   ORDER BY a.created_at DESC, a.id DESC LIMIT 1;
  IF aid IS NULL THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  PERFORM app.close_clearance_attempt(b.tenant_id, aid, 'cancelled', b.user_id, NULL);
  RETURN ROW('done', NULL, aid)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- auth_complete_two_step (00008) gains Step A after the session is created.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_complete_two_step(p_challenge_token text, p_assertion app.assertion, p_trust_device boolean,
                                           p_ip inet, p_user_agent text)
RETURNS TABLE (session_token text, trusted_device_token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE c public.two_step_challenges; f public.mfa_totp_factors%ROWTYPE; v record; cur bigint; r record;
BEGIN
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  PERFORM app.lock_company(c.tenant_id);
  -- Re-read under the company lock.
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.user_id = c.user_id AND m.confirmed_at IS NOT NULL FOR UPDATE;
  IF f.user_id IS NULL OR (f.locked_until IS NOT NULL AND f.locked_until > now()) THEN RETURN; END IF;
  -- Step A (11.17): the stored sign-in cv must still be current, and the TOTP cv must
  -- equal the factor's confirmed_epoch.
  IF c.sign_in_amr = 'password' THEN
    SELECT p.set_epoch INTO cur FROM public.password_credentials p WHERE p.user_id = c.user_id;
  ELSE
    SELECT x.linked_epoch INTO cur FROM public.external_identities x WHERE x.user_id = c.user_id AND x.linked_epoch = c.sign_in_cv;
  END IF;
  IF cur IS DISTINCT FROM c.sign_in_cv OR p_assertion.cv IS DISTINCT FROM f.confirmed_epoch::text THEN RETURN; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'two_step', c.user_id, c.id::text, true);
  IF NOT v.ok OR v.step <= coalesce(f.last_totp_step, -1) THEN RETURN; END IF;
  UPDATE public.mfa_totp_factors m SET last_totp_step = v.step WHERE m.user_id = c.user_id;
  SELECT * INTO r FROM app.finish_challenge(c, p_trust_device, p_ip, p_user_agent);
  -- Step A (11.17, unit D7e): a qualifying sign-in by a restricted user starts clearance.
  PERFORM app.start_clearance(c, f.confirmed_epoch, r.session_token);
  RETURN QUERY SELECT r.session_token, r.trusted_device_token;
END
$$;
-- +goose StatementEnd

-- app_rotate_session (00008): the new session is created first, a pending clearance attempt
-- moves to it (11.17 "Clearance-window stability": the absolute expiry and the window are
-- kept), and only then is the old session revoked, so rotation does not end the attempt.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.app_rotate_session() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; old public.sessions%ROWTYPE; ns record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO old FROM public.sessions x
   WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id AND x.revoked_at IS NULL FOR UPDATE;
  IF old.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO ns FROM app.create_session(old.tenant_id, old.user_id, old.keep_signed_in, old.mfa_verified_at,
                                           old.ip, old.user_agent, old.absolute_expires_at);
  UPDATE public.clearance_attempts c SET session_id = ns.session_id
   WHERE c.tenant_id = old.tenant_id AND c.session_id = old.id AND c.status = 'pending';
  UPDATE public.sessions x SET revoked_at = now() WHERE x.id = old.id;
  RETURN ns.token;
END
$$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.close_clearance_attempt(uuid, uuid, text, uuid, text), app.expire_clearance_attempts(uuid, uuid),
  app.invalidate_clearance_attempts(uuid, uuid, uuid, text), app.clearance_on_session_end(), app.clearance_on_credential_change(),
  app.clearance_on_restriction(), app.start_clearance(public.two_step_challenges, bigint, text), app.app_cancel_clearance_attempt() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_cancel_clearance_attempt() TO acube_app;

-- ---------------------------------------------------------------------------
-- D7f. Recovery clearance, Step B (11.17; r5 D.3 #16, #32, #33, D.8, E.2 #9, E.3 #4-#5; IMP-025)
-- ---------------------------------------------------------------------------

-- r5 D.3 #16, #32 and #33 are database-only.
INSERT INTO app.database_audit_actions (action) VALUES ('clearance.email_requested'), ('clearance.completed'), ('user.email_changed');

-- Step B tokens (11.17; "hashed, single use"). email is the address the token went to: the
-- current address, or the requested new one. Owner-only; only used_at or revoked_at is set,
-- once.
CREATE TABLE email_verification_tokens (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  user_id    uuid NOT NULL,
  attempt_id uuid NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('email_confirmation', 'email_change_confirmation')),
  token_hash bytea NOT NULL UNIQUE,
  email      text NOT NULL CHECK (email LIKE '%_@_%' AND length(email) <= 320),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  revoked_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, attempt_id) REFERENCES clearance_attempts (tenant_id, id),
  CHECK (expires_at > created_at),
  CHECK (used_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX email_verification_tokens_attempt_idx ON email_verification_tokens (tenant_id, attempt_id) WHERE used_at IS NULL AND revoked_at IS NULL;
SELECT app.apply_tenant_policy('email_verification_tokens');
COMMENT ON TABLE email_verification_tokens IS 'Single-use Step B tokens (design 11.17); only a hash is stored and the raw token goes only to the encrypted outbox. Written only by owner functions.';

-- +goose StatementBegin
CREATE FUNCTION app.guard_email_verification_token() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.used_at IS NOT NULL OR OLD.revoked_at IS NOT NULL
     OR (NEW.used_at IS NULL AND NEW.revoked_at IS NULL)
     OR (NEW.id, NEW.tenant_id, NEW.user_id, NEW.attempt_id, NEW.kind, NEW.token_hash, NEW.email, NEW.created_at, NEW.expires_at)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.user_id, OLD.attempt_id, OLD.kind, OLD.token_hash, OLD.email, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'a verification token changes only by being used or revoked, once' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER email_verification_tokens_guard BEFORE UPDATE OR DELETE ON email_verification_tokens
  FOR EACH ROW EXECUTE FUNCTION app.guard_email_verification_token();

-- The bound session's pending clearance attempt (11.17 "Only the qualifying session can do
-- this"), under the company lock and after lazy expiry. ACB04 when there is none, or when the
-- user's credential version or active restriction set no longer matches the attempt (the
-- D7e triggers close the attempt in those cases; this is the second line). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.bound_clearance_attempt() RETURNS public.clearance_attempts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; a public.clearance_attempts;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  PERFORM app.expire_clearance_attempts(b.tenant_id, b.user_id);
  SELECT * INTO a FROM public.clearance_attempts c
   WHERE c.tenant_id = b.tenant_id AND c.target_user_id = b.user_id AND c.session_id = b.session_id AND c.status = 'pending'
   FOR UPDATE;
  IF a.id IS NULL
     OR a.credential_epoch IS DISTINCT FROM (SELECT u.credential_epoch FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = b.user_id)
     OR a.restriction_ids IS DISTINCT FROM (SELECT pg_catalog.array_agg(r.id ORDER BY r.created_at, r.id) FROM public.recovery_restrictions r
                                             WHERE r.tenant_id = b.tenant_id AND r.target_user_id = b.user_id AND r.cleared_at IS NULL) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN a;
END
$$;
-- +goose StatementEnd

-- Issues a token for the attempt: earlier unused tokens are revoked; the raw token goes only
-- to the encrypted outbox (r5 E.3 #4-#5); clearance.email_requested. The change payload names
-- the new address, because the mailer cannot read it from users. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.issue_clearance_token(a public.clearance_attempts, p_kind text, p_email text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE secs integer := app.require_parameter('email_verification_seconds'); tok text := app.new_token();
BEGIN
  UPDATE public.email_verification_tokens k SET revoked_at = now()
   WHERE k.tenant_id = a.tenant_id AND k.attempt_id = a.id AND k.used_at IS NULL AND k.revoked_at IS NULL;
  INSERT INTO public.email_verification_tokens (tenant_id, user_id, attempt_id, kind, token_hash, email, expires_at)
  VALUES (a.tenant_id, a.target_user_id, a.id, p_kind, app.token_hash(tok), p_email, now() + pg_catalog.make_interval(secs => secs));
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (a.tenant_id, a.target_user_id, p_kind,
          app.mailer_encrypt(CASE WHEN p_kind = 'email_change_confirmation'
                                  THEN pg_catalog.jsonb_build_object('token', tok, 'email', p_email)::text ELSE tok END));
  PERFORM app.write_audit(a.tenant_id, 'user', a.target_user_id, 'clearance.email_requested', 'user', a.target_user_id,
    pg_catalog.jsonb_build_object('attempt_id', a.id, 'kind', p_kind));
END
$$;
-- +goose StatementEnd

-- Uses a token of the given kind for the attempt; ACB04 for anything else (unknown, used,
-- revoked, expired, another attempt or kind) without saying which. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.use_clearance_token(a public.clearance_attempts, p_kind text, p_token text) RETURNS public.email_verification_tokens
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE k public.email_verification_tokens;
BEGIN
  SELECT * INTO k FROM public.email_verification_tokens t
   WHERE t.token_hash = app.token_hash(coalesce(p_token, '')) AND t.tenant_id = a.tenant_id AND t.attempt_id = a.id AND t.kind = p_kind
     AND t.used_at IS NULL AND t.revoked_at IS NULL AND t.expires_at > now()
   FOR UPDATE;
  IF k.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.email_verification_tokens t SET used_at = now() WHERE t.id = k.id;
  RETURN k;
END
$$;
-- +goose StatementEnd

-- Clearance (11.17): every restriction in the attempt's set is cleared, naming the qualifying
-- authentication event; the attempt is completed; live tokens are revoked;
-- clearance.completed; security.clearance_completed to the target and the admins. All or
-- nothing (CX-D7f-1): unless every restriction in the set was still active and the attempt
-- still pending, it refuses (ACB04) and the transaction rolls back. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.complete_clearance(a public.clearance_attempts) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer; m integer;
BEGIN
  UPDATE public.recovery_restrictions r SET cleared_at = now(), cleared_by_auth_event_id = a.auth_event_id
   WHERE r.tenant_id = a.tenant_id AND r.id = ANY (a.restriction_ids) AND r.cleared_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.clearance_attempts c SET status = 'completed', closed_at = now() WHERE c.tenant_id = a.tenant_id AND c.id = a.id AND c.status = 'pending';
  GET DIAGNOSTICS m = ROW_COUNT;
  IF n <> pg_catalog.cardinality(a.restriction_ids) OR m <> 1 THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.email_verification_tokens k SET revoked_at = now()
   WHERE k.tenant_id = a.tenant_id AND k.attempt_id = a.id AND k.used_at IS NULL AND k.revoked_at IS NULL;
  PERFORM app.write_audit(a.tenant_id, 'user', a.target_user_id, 'clearance.completed', 'user', a.target_user_id,
    pg_catalog.jsonb_build_object('attempt_id', a.id, 'cleared_restriction_ids', pg_catalog.to_jsonb(a.restriction_ids)));
  PERFORM app.notify_users(a.tenant_id, 'security.clearance_completed', ARRAY[a.target_user_id]);
  PERFORM app.notify_admins(a.tenant_id, 'security.clearance_completed', ARRAY[a.target_user_id]);
END
$$;
-- +goose StatementEnd

-- Step B without a recovery email change: a token to the current email. Refused (ACB04) when
-- a recovery changed the email. ACB02 without email_verification_seconds. acube_app.
-- +goose StatementBegin
CREATE FUNCTION app.app_request_email_confirmation() RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a public.clearance_attempts := app.bound_clearance_attempt();
BEGIN
  IF a.email_changed_by_recovery THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.issue_clearance_token(a, 'email_confirmation',
    (SELECT u.email FROM public.users u WHERE u.tenant_id = a.tenant_id AND u.id = a.target_user_id));
  RETURN ROW('done', NULL, a.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Completes Step B with a token for the current email; the address must not have changed
-- since the token was sent. acube_app.
-- +goose StatementBegin
CREATE FUNCTION app.app_confirm_email(p_token text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a public.clearance_attempts := app.bound_clearance_attempt(); k public.email_verification_tokens;
BEGIN
  k := app.use_clearance_token(a, 'email_confirmation', p_token);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = a.tenant_id AND u.id = a.target_user_id
                    AND pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(pg_catalog.btrim(k.email))) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.complete_clearance(a);
  RETURN ROW('done', NULL, a.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- The new address is valid and free: not the current address, not any address a recovery
-- set for this attempt's restrictions (the change of their approved change_email requests),
-- and held by no user, compared trimmed and lower-cased (CX-D7f-2). One generic error (22023)
-- for every failure. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.clearance_email_ok(a public.clearance_attempts, p_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_email IS NOT NULL AND p_email LIKE '%_@_%' AND p_email !~ '\s' AND length(p_email) <= 320
     AND NOT EXISTS (SELECT 1 FROM public.users u WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(pg_catalog.btrim(p_email)))
     AND NOT EXISTS (SELECT 1 FROM public.recovery_restrictions r
                       JOIN public.account_action_requests q ON q.tenant_id = r.tenant_id AND q.id = r.account_action_request_id
                      WHERE r.tenant_id = a.tenant_id AND r.id = ANY (a.restriction_ids) AND q.action = 'change_email' AND q.status = 'approved'
                        AND pg_catalog.lower(pg_catalog.btrim(q.change ->> 'email')) = pg_catalog.lower(pg_catalog.btrim(p_email)))
$$;
-- +goose StatementEnd

-- Step B after a recovery email change: a token to the new address (11.17). Refused (ACB04)
-- when no recovery changed the email. ACB02 without email_verification_seconds. acube_app.
-- +goose StatementBegin
CREATE FUNCTION app.app_request_email_change(p_new_email text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a public.clearance_attempts := app.bound_clearance_attempt(); e text := pg_catalog.btrim(p_new_email);
BEGIN
  IF NOT a.email_changed_by_recovery THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.clearance_email_ok(a, e) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  PERFORM app.issue_clearance_token(a, 'email_change_confirmation', e);
  RETURN ROW('done', NULL, a.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Completes Step B with a change token: the address is checked again, set, audited
-- (user.email_changed, no address, r5 D.8) and clearance follows. acube_app.
-- +goose StatementBegin
CREATE FUNCTION app.app_confirm_email_change(p_token text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a public.clearance_attempts := app.bound_clearance_attempt(); k public.email_verification_tokens;
BEGIN
  k := app.use_clearance_token(a, 'email_change_confirmation', p_token);
  IF NOT app.clearance_email_ok(a, k.email) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  UPDATE public.users u SET email = k.email WHERE u.tenant_id = a.tenant_id AND u.id = a.target_user_id;
  PERFORM app.write_audit(a.tenant_id, 'user', a.target_user_id, 'user.email_changed', 'user', a.target_user_id,
    pg_catalog.jsonb_build_object('request_id', NULL));
  PERFORM app.complete_clearance(a);
  RETURN ROW('done', NULL, a.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.guard_email_verification_token(), app.bound_clearance_attempt(),
  app.issue_clearance_token(public.clearance_attempts, text, text), app.use_clearance_token(public.clearance_attempts, text, text),
  app.complete_clearance(public.clearance_attempts), app.clearance_email_ok(public.clearance_attempts, text),
  app.app_request_email_confirmation(), app.app_confirm_email(text), app.app_request_email_change(text), app.app_confirm_email_change(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_request_email_confirmation(), app.app_confirm_email(text), app.app_request_email_change(text),
  app.app_confirm_email_change(text) TO acube_app;

-- ===========================================================================
-- D8a. Company suspension and reactivation (design v16 section 11.17 "Company suspension";
-- contract suspendTenant and reactivateTenant; r5 D.3 #34, the platform log pairs, E.2 #10;
-- decision IMP-026).
-- ===========================================================================

-- Closing an attempt, for any reason, revokes its live Step B tokens (11.17: no token from an
-- invalidated attempt is ever reused).
-- +goose StatementBegin
CREATE FUNCTION app.clearance_close_tokens() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.email_verification_tokens k SET revoked_at = now()
   WHERE k.tenant_id = NEW.tenant_id AND k.attempt_id = NEW.id AND k.used_at IS NULL AND k.revoked_at IS NULL;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER clearance_attempts_close_tokens AFTER UPDATE OF status ON clearance_attempts
  FOR EACH ROW WHEN (OLD.status = 'pending' AND NEW.status <> 'pending') EXECUTE FUNCTION app.clearance_close_tokens();

-- A platform status change: a verified platform session (ACB04); a trimmed reason of 1-500
-- characters (22023, the contract's TenantStatusChange); the company lock; an unknown company
-- (ACB04). Returns the company, locked, or NULL. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.platform_status_change_start(p_token text, p_tenant_id uuid, p_reason text,
                                                 OUT s public.platform_sessions, OUT t public.tenants, OUT why text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  why := pg_catalog.btrim(p_reason);
  IF why IS NULL OR pg_catalog.length(why) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company(p_tenant_id);
  SELECT * INTO t FROM public.tenants x WHERE x.id = p_tenant_id;
  IF t.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd

-- The suspension behaviour (11.17), for a company the caller has locked and found active: the
-- company is suspended; each pending clearance attempt past its window is expired, every other
-- one invalidated with cause company_suspended and actor P (its tokens revoked by the trigger
-- above); every session of the company is revoked; restrictions stay.
-- platform.tenant_suspended records p_details plus the invalidated attempt IDs and the
-- outcome; no tenant user. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.suspend_company(p_tenant uuid, p_admin uuid, p_details jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE a record; ids uuid[] := '{}';
BEGIN
  UPDATE public.tenants x SET status = 'suspended', suspended_at = now() WHERE x.id = p_tenant;
  FOR a IN SELECT c.id, c.target_user_id, c.expires_at FROM public.clearance_attempts c
            WHERE c.tenant_id = p_tenant AND c.status = 'pending' ORDER BY c.created_at, c.id FOR UPDATE LOOP
    IF a.expires_at <= now() THEN
      PERFORM app.close_clearance_attempt(p_tenant, a.id, 'expired', NULL, NULL);
    ELSE
      UPDATE public.clearance_attempts c SET status = 'invalidated', closed_at = now() WHERE c.tenant_id = p_tenant AND c.id = a.id;
      PERFORM app.write_audit(p_tenant, 'platform', NULL, 'clearance.invalidated', 'user', a.target_user_id,
        pg_catalog.jsonb_build_object('attempt_id', a.id, 'cause', 'company_suspended', 'platform_admin_id', p_admin));
      ids := ids || a.id;
    END IF;
  END LOOP;
  UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = p_tenant AND x.revoked_at IS NULL;
  PERFORM app.write_platform_audit(p_admin, 'platform.tenant_suspended', p_tenant,
    p_details || pg_catalog.jsonb_build_object('invalidated_attempt_ids', pg_catalog.to_jsonb(ids), 'outcome', 'suspended'));
END
$$;
-- +goose StatementEnd

-- Suspends a company (PLAT-002; 11.17). Already suspended: conflict no_change, nothing written.
-- Otherwise, in one transaction: the company is suspended; each pending clearance attempt past
-- its window is expired, every other one invalidated with cause company_suspended and actor P
-- (its tokens revoked by the trigger above); every session of the company is revoked;
-- restrictions stay. platform.tenant_suspended records the reason, the invalidated attempt
-- IDs and the outcome; no tenant user. Nobody is notified now: the restart notice goes out on
-- reactivation (r5 E.2 #10).
-- +goose StatementBegin
CREATE FUNCTION app.platform_suspend_tenant(p_token text, p_tenant_id uuid, p_reason text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE st record;
BEGIN
  SELECT * INTO st FROM app.platform_status_change_start(p_token, p_tenant_id, p_reason);
  IF (st.t).status = 'suspended' THEN
    RETURN ROW('conflict', 'no_change', (st.t).id)::app.action_outcome;
  END IF;
  PERFORM app.suspend_company((st.t).id, (st.s).platform_user_id, pg_catalog.jsonb_build_object('reason', st.why));
  RETURN ROW('done', NULL, (st.t).id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Reactivates a company. Already active: conflict no_change, nothing written. Restores nothing
-- (11.17). The users whose attempts this suspension invalidated (closed in the suspending
-- transaction, so closed_at equals suspended_at) and who are still restricted get
-- security.clearance_restart_required, as do the active admins (r5 E.2 #10).
-- platform.tenant_reactivated records the reason and the outcome.
-- +goose StatementBegin
CREATE FUNCTION app.platform_reactivate_tenant(p_token text, p_tenant_id uuid, p_reason text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE st record; hit uuid[];
BEGIN
  SELECT * INTO st FROM app.platform_status_change_start(p_token, p_tenant_id, p_reason);
  IF (st.t).status = 'active' THEN
    RETURN ROW('conflict', 'no_change', (st.t).id)::app.action_outcome;
  END IF;
  SELECT pg_catalog.array_agg(DISTINCT c.target_user_id) INTO hit FROM public.clearance_attempts c
   WHERE c.tenant_id = (st.t).id AND c.status = 'invalidated' AND c.closed_at = (st.t).suspended_at
     AND EXISTS (SELECT 1 FROM public.recovery_restrictions r
                  WHERE r.tenant_id = c.tenant_id AND r.target_user_id = c.target_user_id AND r.cleared_at IS NULL);
  UPDATE public.tenants x SET status = 'active', suspended_at = NULL WHERE x.id = (st.t).id;
  IF hit IS NOT NULL THEN
    PERFORM app.notify_users((st.t).id, 'security.clearance_restart_required', hit);
    PERFORM app.notify_admins((st.t).id, 'security.clearance_restart_required', hit);
  END IF;
  PERFORM app.write_platform_audit((st.s).platform_user_id, 'platform.tenant_reactivated', (st.t).id,
    pg_catalog.jsonb_build_object('reason', st.why, 'outcome', 'reactivated'));
  RETURN ROW('done', NULL, (st.t).id)::app.action_outcome;
END
$$;
-- +goose StatementEnd
GRANT USAGE ON TYPE app.action_outcome TO acube_platform;
GRANT EXECUTE ON FUNCTION app.platform_suspend_tenant(text, uuid, text), app.platform_reactivate_tenant(text, uuid, text) TO acube_platform;

-- ===========================================================================
-- D8b. Company suspension requests (design v16 section 11.17 "Company suspension requests",
-- owner decision 2026-12-07; r5 D.3 #37-#40, platform log #3-#4 and pairs, D.8, E.2 #11;
-- decision IMP-027).
-- ===========================================================================

CREATE TABLE company_suspension_requests (
  id                       uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                uuid NOT NULL REFERENCES tenants (id),
  requested_by             uuid NOT NULL,
  target_user_id           uuid NOT NULL,
  reason_code              text NOT NULL CHECK (reason_code IN ('hostile_or_compromised_account', 'other')),
  status                   text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed', 'cancelled')),
  created_at               timestamptz NOT NULL DEFAULT now(),
  decided_at               timestamptz,
  decided_by_platform_user uuid REFERENCES platform_users (id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, target_user_id) REFERENCES users (tenant_id, id),
  CHECK ((status = 'open') = (decided_at IS NULL)),
  -- Actioned always names the platform admin; dismissed names one unless it is the system
  -- outcome no_longer_eligible; open and cancelled never do.
  CHECK (status <> 'actioned' OR decided_by_platform_user IS NOT NULL),
  CHECK (status NOT IN ('open', 'cancelled') OR decided_by_platform_user IS NULL)
);
CREATE UNIQUE INDEX company_suspension_requests_one_open ON company_suspension_requests (tenant_id) WHERE status = 'open';
SELECT app.apply_tenant_policy('company_suspension_requests');
COMMENT ON TABLE company_suspension_requests IS 'Exceptional containment requests to the platform (design 11.17). No application role reads it: there is no tenant listing, and the target never sees a request. Written only by owner functions.';

-- Rows are immutable apart from the one transition out of open (11.17). The transition is
-- stamped with the transaction time, and a named platform admin must be active (CX-D8b-1); the
-- CHECK constraints fix which statuses name one. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.guard_company_suspension_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'company suspension requests are immutable' USING ERRCODE = 'ACB05';
  END IF;
  IF OLD.status <> 'open' OR NEW.status NOT IN ('actioned', 'dismissed', 'cancelled')
     OR NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.requested_by <> OLD.requested_by
     OR NEW.target_user_id <> OLD.target_user_id OR NEW.reason_code <> OLD.reason_code OR NEW.created_at <> OLD.created_at
     OR NEW.decided_at IS DISTINCT FROM now()
     OR (NEW.decided_by_platform_user IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.platform_users p WHERE p.id = NEW.decided_by_platform_user AND p.status = 'active')) THEN
    RAISE EXCEPTION 'company suspension requests are immutable' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER company_suspension_requests_guard BEFORE UPDATE OR DELETE ON company_suspension_requests
  FOR EACH ROW EXECUTE FUNCTION app.guard_company_suspension_request();

INSERT INTO app.database_audit_actions (action) VALUES
  ('company_suspension.requested'), ('company_suspension.cancelled'), ('company_suspension.actioned'), ('company_suspension.dismissed');

-- The target never reads a request's audit rows (11.17). Added to the D7d policy; the
-- expression stays inline, so acube_app needs no new grant.
DROP POLICY audit_containment_hidden ON audit_events;
CREATE POLICY audit_containment_hidden ON audit_events AS RESTRICTIVE FOR SELECT TO acube_app
  USING (entity_id IS NULL OR entity_id IS DISTINCT FROM app.current_user_id()
         OR NOT ((action = 'account_action.requested' AND details ->> 'action' LIKE 'contain\_%')
                 OR (action = 'user.action_refused' AND details ->> 'reason_code' = 'no_eligible_approver')
                 OR action LIKE 'company\_suspension.%'));

-- Files a request (11.17). Order: binding (ACB04); the reason code (22023); the company lock
-- with the actor re-check; then, ACB04 with no detail: the company is active, the target exists
-- here, the session is two-step verified, the requester is admin-equivalent and in the target's
-- restricted set, no eligible containment approver exists, and no request is open. Audited
-- (requester, target, reason code); every active admin except the target is notified.
-- +goose StatementBegin
CREATE FUNCTION app.admin_request_company_suspension(p_target_user_id uuid, p_reason_code text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); tu public.users; rid uuid;
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_reason_code IS NULL OR p_reason_code NOT IN ('hostile_or_compromised_account', 'other') THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(t);
  SELECT * INTO tu FROM public.users x WHERE x.tenant_id = t AND x.id = p_target_user_id FOR NO KEY UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.tenants y WHERE y.id = t AND y.status = 'active')
     OR tu.id IS NULL OR NOT app.current_session_verified() OR NOT app.is_admin_equivalent(u)
     OR NOT app.is_restricted(t, u, tu.id) OR app.has_eligible_containment_approver(t, tu.id, u)
     OR EXISTS (SELECT 1 FROM public.company_suspension_requests r WHERE r.tenant_id = t AND r.status = 'open') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  INSERT INTO public.company_suspension_requests (tenant_id, requested_by, target_user_id, reason_code)
  VALUES (t, u, tu.id, p_reason_code) RETURNING id INTO rid;
  PERFORM app.write_audit(t, 'user', u, 'company_suspension.requested', 'user', tu.id,
    pg_catalog.jsonb_build_object('request_id', rid, 'reason_code', p_reason_code));
  PERFORM app.notify_admins(t, 'security.suspension_requested', ARRAY[tu.id]);
  RETURN ROW('pending', NULL, rid)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Cancels an open request (11.17): the requester or another member of the target's restricted
-- set, never the target. An unknown request or anyone else: ACB04. Already decided: conflict
-- already_decided, nothing written. Audited; nobody is notified (r5 has no notice for it).
-- +goose StatementBegin
CREATE FUNCTION app.admin_cancel_company_suspension_request(p_request_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); r public.company_suspension_requests;
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(t);
  SELECT * INTO r FROM public.company_suspension_requests x WHERE x.tenant_id = t AND x.id = p_request_id FOR UPDATE;
  IF r.id IS NULL OR u = r.target_user_id OR NOT (u = r.requested_by OR app.is_restricted(t, u, r.target_user_id)) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF r.status <> 'open' THEN
    RETURN ROW('conflict', 'already_decided', r.id)::app.action_outcome;
  END IF;
  UPDATE public.company_suspension_requests x SET status = 'cancelled', decided_at = now() WHERE x.id = r.id;
  PERFORM app.write_audit(t, 'user', u, 'company_suspension.cancelled', 'user', r.target_user_id, pg_catalog.jsonb_build_object('request_id', r.id));
  RETURN ROW('done', NULL, r.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- What the platform sees (11.17): company ID and name, reason code, request time and status;
-- never the requester or the target. A verified platform session; otherwise nothing.
-- +goose StatementBegin
CREATE FUNCTION app.platform_list_suspension_requests(p_token text, p_after_id uuid, p_page_size integer)
RETURNS TABLE (request_id uuid, tenant_id uuid, tenant_name text, reason_code text, created_at timestamptz, status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL OR p_page_size IS NULL OR p_page_size NOT BETWEEN 1 AND 100 THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT r.id, r.tenant_id, t.name, r.reason_code, r.created_at, r.status
    FROM public.company_suspension_requests r JOIN public.tenants t ON t.id = r.tenant_id
   WHERE (p_after_id IS NULL OR r.id > p_after_id)
   ORDER BY r.id LIMIT p_page_size;
END
$$;
-- +goose StatementEnd

-- A platform decision (11.17): a verified platform session and a known request (ACB04); the
-- company row, then the request row, locked. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.platform_suspension_decision_start(p_token text, p_request_id uuid,
                                                       OUT s public.platform_sessions, OUT r public.company_suspension_requests)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE tid uuid;
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT x.tenant_id INTO tid FROM public.company_suspension_requests x WHERE x.id = p_request_id;
  IF tid IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company(tid);
  SELECT * INTO r FROM public.company_suspension_requests x WHERE x.id = p_request_id FOR UPDATE;
END
$$;
-- +goose StatementEnd

-- Actions a request (11.17). Not open: conflict already_decided, nothing written. Re-checked
-- under the lock: the requester is active and still restricted for the target, no eligible
-- containment approver exists, and the company is active. If not, the request is dismissed with
-- the system outcome no_longer_eligible (no platform admin on the tenant row or the request)
-- and the result is conflict no_longer_eligible. Otherwise the company is suspended with the
-- suspension behaviour (app.suspend_company) and the request is actioned. Tenant and platform
-- rows are paired (r5).
-- +goose StatementBegin
CREATE FUNCTION app.platform_action_suspension_request(p_token text, p_request_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE d record; tid uuid; adm uuid;
BEGIN
  SELECT * INTO d FROM app.platform_suspension_decision_start(p_token, p_request_id);
  tid := (d.r).tenant_id;
  adm := (d.s).platform_user_id;
  IF (d.r).status <> 'open' THEN
    RETURN ROW('conflict', 'already_decided', (d.r).id)::app.action_outcome;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = tid AND u.id = (d.r).requested_by AND u.status = 'active')
     OR NOT app.is_restricted(tid, (d.r).requested_by, (d.r).target_user_id)
     OR app.has_eligible_containment_approver(tid, (d.r).target_user_id, (d.r).requested_by)
     OR NOT EXISTS (SELECT 1 FROM public.tenants y WHERE y.id = tid AND y.status = 'active') THEN
    UPDATE public.company_suspension_requests x SET status = 'dismissed', decided_at = now() WHERE x.id = (d.r).id;
    PERFORM app.write_audit(tid, 'platform', NULL, 'company_suspension.dismissed', 'user', (d.r).target_user_id,
      pg_catalog.jsonb_build_object('request_id', (d.r).id, 'outcome', 'no_longer_eligible', 'platform_admin_id', NULL));
    PERFORM app.write_platform_audit(adm, 'platform.suspension_request_dismissed', tid,
      pg_catalog.jsonb_build_object('request_id', (d.r).id, 'reason_code', (d.r).reason_code, 'outcome', 'no_longer_eligible'));
    RETURN ROW('conflict', 'no_longer_eligible', (d.r).id)::app.action_outcome;
  END IF;
  PERFORM app.suspend_company(tid, adm, pg_catalog.jsonb_build_object('reason', 'company suspension request', 'request_id', (d.r).id));
  UPDATE public.company_suspension_requests x SET status = 'actioned', decided_at = now(), decided_by_platform_user = adm WHERE x.id = (d.r).id;
  PERFORM app.write_audit(tid, 'platform', NULL, 'company_suspension.actioned', 'user', (d.r).target_user_id,
    pg_catalog.jsonb_build_object('request_id', (d.r).id, 'platform_admin_id', adm));
  PERFORM app.write_platform_audit(adm, 'platform.suspension_request_actioned', tid,
    pg_catalog.jsonb_build_object('request_id', (d.r).id, 'reason_code', (d.r).reason_code, 'outcome', 'actioned'));
  RETURN ROW('done', NULL, (d.r).id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Dismisses a request (11.17), recording the platform admin; no free text. Not open: conflict
-- already_decided, nothing written. Tenant and platform rows are paired.
-- +goose StatementBegin
CREATE FUNCTION app.platform_dismiss_suspension_request(p_token text, p_request_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE d record; adm uuid;
BEGIN
  SELECT * INTO d FROM app.platform_suspension_decision_start(p_token, p_request_id);
  adm := (d.s).platform_user_id;
  IF (d.r).status <> 'open' THEN
    RETURN ROW('conflict', 'already_decided', (d.r).id)::app.action_outcome;
  END IF;
  UPDATE public.company_suspension_requests x SET status = 'dismissed', decided_at = now(), decided_by_platform_user = adm WHERE x.id = (d.r).id;
  PERFORM app.write_audit((d.r).tenant_id, 'platform', NULL, 'company_suspension.dismissed', 'user', (d.r).target_user_id,
    pg_catalog.jsonb_build_object('request_id', (d.r).id, 'outcome', 'dismissed', 'platform_admin_id', adm));
  PERFORM app.write_platform_audit(adm, 'platform.suspension_request_dismissed', (d.r).tenant_id,
    pg_catalog.jsonb_build_object('request_id', (d.r).id, 'reason_code', (d.r).reason_code, 'outcome', 'dismissed'));
  RETURN ROW('done', NULL, (d.r).id)::app.action_outcome;
END
$$;
-- +goose StatementEnd
GRANT EXECUTE ON FUNCTION app.admin_request_company_suspension(uuid, text), app.admin_cancel_company_suspension_request(uuid) TO acube_app;
GRANT EXECUTE ON FUNCTION app.platform_list_suspension_requests(text, uuid, integer), app.platform_action_suspension_request(text, uuid),
  app.platform_dismiss_suspension_request(text, uuid) TO acube_platform;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00009 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd

-- D8b teardown.
DROP FUNCTION app.platform_dismiss_suspension_request(text, uuid);
DROP FUNCTION app.platform_action_suspension_request(text, uuid);
DROP FUNCTION app.platform_suspension_decision_start(text, uuid);
DROP FUNCTION app.platform_list_suspension_requests(text, uuid, integer);
DROP FUNCTION app.admin_cancel_company_suspension_request(uuid);
DROP FUNCTION app.admin_request_company_suspension(uuid, text);
DROP POLICY audit_containment_hidden ON audit_events;
CREATE POLICY audit_containment_hidden ON audit_events AS RESTRICTIVE FOR SELECT TO acube_app
  USING (entity_id IS NULL OR entity_id IS DISTINCT FROM app.current_user_id()
         OR NOT ((action = 'account_action.requested' AND details ->> 'action' LIKE 'contain\_%')
                 OR (action = 'user.action_refused' AND details ->> 'reason_code' = 'no_eligible_approver')));
DELETE FROM app.database_audit_actions WHERE action IN ('company_suspension.requested', 'company_suspension.cancelled',
  'company_suspension.actioned', 'company_suspension.dismissed');
DROP TABLE company_suspension_requests;
DROP FUNCTION app.guard_company_suspension_request();

-- D8a teardown.
REVOKE USAGE ON TYPE app.action_outcome FROM acube_platform;
DROP FUNCTION app.platform_reactivate_tenant(text, uuid, text);
DROP FUNCTION app.platform_suspend_tenant(text, uuid, text);
DROP FUNCTION app.platform_status_change_start(text, uuid, text);
DROP FUNCTION app.suspend_company(uuid, uuid, jsonb);
DROP TRIGGER clearance_attempts_close_tokens ON clearance_attempts;
DROP FUNCTION app.clearance_close_tokens();

-- D7f teardown.
DROP FUNCTION app.app_confirm_email_change(text);
DROP FUNCTION app.app_request_email_change(text);
DROP FUNCTION app.clearance_email_ok(public.clearance_attempts, text);
DROP FUNCTION app.app_confirm_email(text);
DROP FUNCTION app.app_request_email_confirmation();
DROP FUNCTION app.complete_clearance(public.clearance_attempts);
DROP FUNCTION app.use_clearance_token(public.clearance_attempts, text, text);
DROP FUNCTION app.issue_clearance_token(public.clearance_attempts, text, text);
DROP FUNCTION app.bound_clearance_attempt();
DROP TABLE email_verification_tokens;
DROP FUNCTION app.guard_email_verification_token();
DELETE FROM app.database_audit_actions WHERE action IN ('clearance.email_requested', 'clearance.completed', 'user.email_changed');

-- D7e teardown. The 00008 bodies of auth_complete_two_step and app_rotate_session return.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_complete_two_step(p_challenge_token text, p_assertion app.assertion, p_trust_device boolean,
                                           p_ip inet, p_user_agent text)
RETURNS TABLE (session_token text, trusted_device_token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE c public.two_step_challenges; f public.mfa_totp_factors%ROWTYPE; v record; cur bigint;
BEGIN
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  PERFORM app.lock_company(c.tenant_id);
  -- Re-read under the company lock.
  c := app.find_challenge(p_challenge_token);
  IF c.id IS NULL THEN RETURN; END IF;
  SELECT * INTO f FROM public.mfa_totp_factors m WHERE m.user_id = c.user_id AND m.confirmed_at IS NOT NULL FOR UPDATE;
  IF f.user_id IS NULL OR (f.locked_until IS NOT NULL AND f.locked_until > now()) THEN RETURN; END IF;
  -- Step A (11.17): the stored sign-in cv must still be current, and the TOTP cv must
  -- equal the factor's confirmed_epoch.
  IF c.sign_in_amr = 'password' THEN
    SELECT p.set_epoch INTO cur FROM public.password_credentials p WHERE p.user_id = c.user_id;
  ELSE
    SELECT x.linked_epoch INTO cur FROM public.external_identities x WHERE x.user_id = c.user_id AND x.linked_epoch = c.sign_in_cv;
  END IF;
  IF cur IS DISTINCT FROM c.sign_in_cv OR p_assertion.cv IS DISTINCT FROM f.confirmed_epoch::text THEN RETURN; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'two_step', c.user_id, c.id::text, true);
  IF NOT v.ok OR v.step <= coalesce(f.last_totp_step, -1) THEN RETURN; END IF;
  UPDATE public.mfa_totp_factors m SET last_totp_step = v.step WHERE m.user_id = c.user_id;
  RETURN QUERY SELECT * FROM app.finish_challenge(c, p_trust_device, p_ip, p_user_agent);
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.app_rotate_session() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; old public.sessions%ROWTYPE; ns record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN RETURN NULL; END IF;
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.id = b.session_id AND x.tenant_id = b.tenant_id AND x.revoked_at IS NULL
  RETURNING * INTO old;
  IF old.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO ns FROM app.create_session(old.tenant_id, old.user_id, old.keep_signed_in, old.mfa_verified_at,
                                           old.ip, old.user_agent, old.absolute_expires_at);
  RETURN ns.token;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.app_cancel_clearance_attempt();
DROP FUNCTION app.start_clearance(public.two_step_challenges, bigint, text);
DROP TRIGGER recovery_restrictions_clearance ON recovery_restrictions;
DROP TRIGGER users_credential_clearance ON users;
DROP TRIGGER sessions_end_clearance ON sessions;
DROP FUNCTION app.clearance_on_restriction();
DROP FUNCTION app.clearance_on_credential_change();
DROP FUNCTION app.clearance_on_session_end();
DROP FUNCTION app.invalidate_clearance_attempts(uuid, uuid, uuid, text);
DROP FUNCTION app.expire_clearance_attempts(uuid, uuid);
DROP FUNCTION app.close_clearance_attempt(uuid, uuid, text, uuid, text);
DELETE FROM app.database_audit_actions WHERE action IN ('clearance.started', 'clearance.invalidated', 'clearance.expired', 'clearance.cancelled');

-- D7d teardown.
DROP POLICY audit_containment_hidden ON audit_events;
DROP FUNCTION app.start_containment(text, uuid, text);
DROP FUNCTION app.has_eligible_containment_approver(uuid, uuid, uuid);
DROP FUNCTION app.has_pending_clearance(uuid, uuid);
DROP TABLE clearance_attempts;
DROP TABLE authentication_events;
DROP FUNCTION app.guard_clearance_record();

-- D7c teardown.
DROP FUNCTION app.restricted_for_role(uuid, uuid, uuid);

-- D7b teardown, in reverse order. admin_set_user_status keeps its D7b body here; the D2
-- teardown drops it.
DROP FUNCTION app.admin_cancel_account_action(uuid);
DROP FUNCTION app.admin_reject_account_action(uuid, text);
DROP FUNCTION app.admin_approve_account_action(uuid, bytea);
DROP FUNCTION app.admin_request_account_action(uuid, text, jsonb);
DROP FUNCTION app.start_account_action(text, uuid, text, jsonb);
DROP FUNCTION app.execute_account_action(uuid, uuid, uuid, text, uuid);
DROP FUNCTION app.account_action_code(text);
DROP FUNCTION app.invalidate_requests_for_target(uuid, uuid, uuid);
DROP FUNCTION app.add_recovery_restriction(uuid, uuid, uuid, uuid, text);
DROP FUNCTION app.is_restricted(uuid, uuid, uuid);
DROP TABLE recovery_restrictions;
DROP FUNCTION app.guard_recovery_restriction();
DROP TABLE account_action_requests;
DROP FUNCTION app.guard_account_action_request();
DROP TRIGGER b_bind_grant_request_account ON role_grant_requests;
DROP FUNCTION app.bind_grant_request_account();
ALTER TABLE role_grant_requests DROP COLUMN account_digest;
DROP FUNCTION app.account_digest(uuid, uuid, boolean);
DROP FUNCTION app.digest_field(integer, bytea);
DELETE FROM app.database_audit_actions WHERE action IN ('account_action.requested', 'account_action.approved', 'account_action.rejected',
  'account_action.cancelled', 'account_action.invalidated', 'user.recovery_restricted',
  'user.protection_cleared', 'user.trusted_devices_revoked');

-- D7a teardown (reverse order): the D3 body of is_protected_target, then the flag.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.is_protected_target(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.is_admin_equivalent(p_user) OR EXISTS (
    SELECT 1 FROM public.users us
      JOIN public.user_roles ur ON ur.tenant_id = us.tenant_id AND ur.user_id = us.id
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
      JOIN app.permission_codes pc ON pc.code = rp.permission_code
     WHERE us.id = p_user AND pc.sensitive)
  OR EXISTS (SELECT 1 FROM public.role_grant_requests q WHERE q.target_user_id = p_user AND q.status = 'pending')
$$;
-- +goose StatementEnd
DROP TRIGGER permission_codes_mark_protected ON app.permission_codes;
DROP TRIGGER role_permissions_mark_protected_upd ON role_permissions;
DROP TRIGGER role_permissions_mark_protected_ins ON role_permissions;
DROP TRIGGER user_roles_mark_protected_upd ON user_roles;
DROP TRIGGER user_roles_mark_protected_ins ON user_roles;
DROP TRIGGER users_recovery_protected_guard ON users;
DROP FUNCTION app.mark_protected_after_permission_codes();
DROP FUNCTION app.mark_protected_after_role_permissions();
DROP FUNCTION app.mark_protected_after_user_roles();
DROP FUNCTION app.mark_recovery_protected(uuid[]);
DROP FUNCTION app.rights_protected(uuid);
DROP FUNCTION app.guard_recovery_protected();
DROP TABLE app.protection_clearings;
ALTER TABLE users DROP COLUMN recovery_protected;

-- D6c teardown.
DROP FUNCTION app.platform_fulfil_second_admin_request(text, uuid);
DROP FUNCTION app.platform_list_second_admin_requests(text, uuid, integer);
DROP FUNCTION app.admin_cancel_second_admin_request();
DROP FUNCTION app.admin_request_second_admin(text, text);
DROP FUNCTION app.expire_second_admin_requests(uuid);
DROP FUNCTION app.void_second_admin_request(uuid, text);
DROP FUNCTION app.second_admin_pending_account_ok(uuid, uuid, text);
DROP FUNCTION app.active_admins(uuid);
DROP FUNCTION app.role_matches_default(uuid, uuid, text);
DROP TABLE app.bootstrap_authorizations;
DROP FUNCTION app.guard_bootstrap_authorization();
DROP TABLE second_admin_requests;
DROP FUNCTION app.guard_second_admin_request();
DELETE FROM app.database_audit_actions WHERE action IN ('second_admin.requested', 'second_admin.cancelled', 'second_admin.expired',
  'second_admin.fulfilled', 'second_admin.completed', 'second_admin.voided');

-- D6b teardown.
DROP FUNCTION app.platform_reissue_first_admin_invitation(text, uuid);
DELETE FROM app.database_audit_actions WHERE action IN ('first_admin.invitation_reissued');

-- D6a teardown.
DROP FUNCTION app.platform_create_tenant(text, text, text, text, text, text, text, text);
ALTER TABLE tenants
  DROP CONSTRAINT tenants_first_admin_pair,
  DROP CONSTRAINT tenants_first_admin_fk,
  DROP COLUMN first_admin_last_reissued_at,
  DROP COLUMN first_admin_email,
  DROP COLUMN first_admin_user_id;
DROP TABLE app.default_role_permissions;
DROP TABLE app.default_roles;

-- D5c teardown: restore the 00008 acceptance functions.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_accept_invitation(p_token text, p_password_hash text, p_ip inet, p_user_agent text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE i public.invitations; ns record;
BEGIN
  IF NOT app.valid_password_hash(p_password_hash) THEN RETURN NULL; END IF;
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(i.tenant_id);
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL
     OR EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = i.user_id AND m.confirmed_at IS NOT NULL) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.password_credentials (user_id, tenant_id, password_hash) VALUES (i.user_id, i.tenant_id, p_password_hash)
  ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, changed_at = now();
  UPDATE public.users u SET status = 'active' WHERE u.tenant_id = i.tenant_id AND u.id = i.user_id;
  UPDATE public.invitations x SET accepted_at = now() WHERE x.id = i.id;
  SELECT * INTO ns FROM app.create_session(i.tenant_id, i.user_id, false, NULL, p_ip, p_user_agent);
  PERFORM app.write_audit(i.tenant_id, 'user', i.user_id, 'auth.invitation_accepted', 'user', i.user_id);
  RETURN ns.token;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_accept_invitation_google(p_token text, p_issuer text, p_subject text, p_assertion app.assertion,
                                                  p_ip inet, p_user_agent text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE i public.invitations; v record; ns record;
BEGIN
  IF p_issuer IS NULL OR p_issuer !~ '^https://[^\s|]{1,250}$' OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255 THEN
    RETURN NULL;
  END IF;
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL THEN RETURN NULL; END IF;
  PERFORM app.lock_company(i.tenant_id);
  i := app.find_open_invitation(p_token);
  IF i.id IS NULL
     OR EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = i.user_id AND m.confirmed_at IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.external_identities x WHERE x.issuer = p_issuer AND x.subject = p_subject) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'link_google', i.user_id, app.google_ctx(p_issuer, p_subject), false);
  IF NOT v.ok THEN RETURN NULL; END IF;
  INSERT INTO public.external_identities (tenant_id, user_id, issuer, subject) VALUES (i.tenant_id, i.user_id, p_issuer, p_subject);
  UPDATE public.users u SET status = 'active' WHERE u.tenant_id = i.tenant_id AND u.id = i.user_id;
  UPDATE public.invitations x SET accepted_at = now() WHERE x.id = i.id;
  SELECT * INTO ns FROM app.create_session(i.tenant_id, i.user_id, false, NULL, p_ip, p_user_agent);
  PERFORM app.write_audit(i.tenant_id, 'user', i.user_id, 'auth.invitation_accepted', 'user', i.user_id, '{"method": "google"}');
  RETURN ns.token;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.recheck_invitee_grants(uuid, uuid, uuid);

-- D5b teardown.
DROP FUNCTION app.admin_issue_invitation(uuid, text, text, timestamptz);
DROP FUNCTION app.mailer_encrypt(text);
DROP FUNCTION app.retire_mailer_key(text);
DROP FUNCTION app.install_mailer_key(text, text);
DROP TABLE app.mailer_keys;
DELETE FROM app.database_audit_actions WHERE action IN ('user.invited');
INSERT INTO app.application_audit_actions (action) VALUES ('user.invited');

-- D5a teardown.
DROP FUNCTION app.admin_revoke_invitation(uuid);
DROP FUNCTION app.current_user_code_covers(text, uuid);
DROP FUNCTION app.user_employee_branch(uuid, uuid);
DROP INDEX invitations_one_open_idx;
DELETE FROM app.database_audit_actions WHERE action IN ('user.invitation_revoked');

-- D4 teardown: drop the role-change objects and restore the D3 trigger functions and names.
DROP FUNCTION app.admin_cancel_role_change(uuid);
DROP FUNCTION app.admin_reject_role_change(uuid, text);
DROP FUNCTION app.admin_approve_role_change(uuid, bigint);
DROP FUNCTION app.admin_request_role_change(uuid, bigint, jsonb);
DROP FUNCTION app.invalidate_change_request(uuid, uuid, uuid, uuid, text);
DROP FUNCTION app.apply_role_change(uuid, uuid, jsonb, uuid, uuid);
DROP FUNCTION app.current_user_may_decide_change(uuid, uuid);
DROP FUNCTION app.user_may_assign_code(uuid, uuid, text);
DROP FUNCTION app.role_change_triggers(uuid, uuid, jsonb, jsonb);
DROP FUNCTION app.active_admin_remains_after_edit(uuid, uuid, jsonb);
DROP FUNCTION app.normalize_role_set(jsonb);
DROP FUNCTION app.pairs_minus(jsonb, jsonb);
DROP FUNCTION app.role_pairs(uuid, uuid);
ALTER TRIGGER y_invalidate_requests_upd ON role_permissions RENAME TO y_invalidate_grant_requests_upd;
ALTER TRIGGER y_invalidate_requests_del ON role_permissions RENAME TO y_invalidate_grant_requests_del;
ALTER TRIGGER y_invalidate_requests_ins ON role_permissions RENAME TO y_invalidate_grant_requests_ins;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.invalidate_grant_requests_new() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.invalidate_grant_requests(ARRAY(SELECT DISTINCT ARRAY[n.tenant_id, n.role_id] FROM changed_new n));
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.invalidate_grant_requests_old() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.invalidate_grant_requests(ARRAY(SELECT DISTINCT ARRAY[o.tenant_id, o.role_id] FROM changed_old o));
  RETURN NULL;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.invalidate_grant_requests_both() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.invalidate_grant_requests(ARRAY(SELECT ARRAY[n.tenant_id, n.role_id] FROM changed_new n UNION SELECT ARRAY[o.tenant_id, o.role_id] FROM changed_old o));
  RETURN NULL;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.invalidate_change_requests(uuid[]);
DROP TABLE role_change_requests;
DROP FUNCTION app.guard_role_change_request();
DELETE FROM app.database_audit_actions WHERE action IN ('role_change.requested', 'role_change.applied', 'role_change.rejected',
  'role_change.cancelled', 'role_change.invalidated');

-- D3 teardown.
DROP FUNCTION app.admin_cancel_role_grant(uuid);
DROP FUNCTION app.admin_reject_role_grant(uuid, text);
DROP FUNCTION app.admin_approve_role_grant(uuid, bigint);
DROP FUNCTION app.admin_grant_user_role(uuid, uuid, boolean, uuid[]);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.is_protected_target(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.is_admin_equivalent(p_user) OR EXISTS (
    SELECT 1 FROM public.users us
      JOIN public.user_roles ur ON ur.tenant_id = us.tenant_id AND ur.user_id = us.id
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
      JOIN app.permission_codes pc ON pc.code = rp.permission_code
     WHERE us.id = p_user AND pc.sensitive)
$$;
-- +goose StatementEnd
DROP FUNCTION app.current_user_may_decide_grant(uuid, uuid);
DROP FUNCTION app.current_session_verified();
DROP FUNCTION app.valid_decision_reason(text);
DROP FUNCTION app.notify_users(uuid, text, uuid[]);
DROP FUNCTION app.grant_audit_details(uuid, uuid);
DROP FUNCTION app.create_grant(uuid, uuid, uuid, boolean, uuid[], uuid, uuid, bigint);
DROP FUNCTION app.grant_approval_triggers(uuid, uuid, boolean, uuid[], uuid);
DROP FUNCTION app.grant_gains_sensitive(uuid, uuid, boolean, uuid[], text, uuid);
DROP FUNCTION app.user_assignment_covers(uuid, uuid, boolean, uuid[]);
DROP FUNCTION app.user_may_assign_role(uuid, uuid, uuid);
DROP FUNCTION app.user_has_use(uuid, uuid, text);
DROP TRIGGER y_invalidate_grant_requests_upd ON role_permissions;
DROP TRIGGER y_invalidate_grant_requests_del ON role_permissions;
DROP TRIGGER y_invalidate_grant_requests_ins ON role_permissions;
DROP FUNCTION app.invalidate_grant_requests_both();
DROP FUNCTION app.invalidate_grant_requests_old();
DROP FUNCTION app.invalidate_grant_requests_new();
DROP FUNCTION app.invalidate_grant_requests(uuid[]);
DROP TABLE role_grant_requests;
DROP FUNCTION app.guard_role_grant_request();
DELETE FROM app.database_audit_actions WHERE action IN ('user.role_granted', 'role_grant.requested', 'role_grant.approved',
  'role_grant.rejected', 'role_grant.cancelled', 'role_grant.invalidated');
INSERT INTO app.application_audit_actions (action) VALUES ('user.role_granted');

-- D2 teardown: restore the 00008 admin_revoke_user_sessions and the audit lists.
DROP FUNCTION app.admin_revoke_user_sessions(uuid);
-- +goose StatementBegin
CREATE FUNCTION app.admin_revoke_user_sessions(p_user_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; n integer;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('users.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.sessions x SET revoked_at = now()
   WHERE x.tenant_id = b.tenant_id AND x.user_id = p_user_id AND x.revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.sessions_revoked', 'user', p_user_id, jsonb_build_object('count', n));
  RETURN n;
END
$$;
-- +goose StatementEnd
GRANT EXECUTE ON FUNCTION app.admin_revoke_user_sessions(uuid) TO acube_app;
DROP FUNCTION app.admin_set_user_status(uuid, text);
DROP FUNCTION app.admin_revoke_user_role(uuid);
DROP FUNCTION app.record_refusal(text, text, uuid, uuid, uuid);
DROP FUNCTION app.notify_admins(uuid, text, uuid[]);
DROP FUNCTION app.is_protected_target(uuid);
DROP FUNCTION app.active_admin_remains(uuid, uuid, uuid);
DROP FUNCTION app.current_user_dominates(uuid);
DROP FUNCTION app.current_user_may_assign_role(uuid, uuid);
DROP FUNCTION app.lock_company_for_change(uuid);
DROP TABLE app.security_notification_types;
DELETE FROM app.database_audit_actions WHERE action IN ('user.role_revoked', 'user.disabled', 'user.enabled', 'user.action_refused');
INSERT INTO app.application_audit_actions (action) VALUES ('user.role_revoked'), ('user.disabled'), ('user.enabled');
DROP TYPE app.action_outcome;

-- D1 teardown: restore the 00008 definitions of the readers.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.structure_manage_all() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_has_permission('organization.structure.manage') AND EXISTS (
    SELECT 1 FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
     WHERE ur.tenant_id = app.current_tenant_id() AND ur.user_id = app.current_user_id() AND ur.all_branches
       AND rp.permission_code = 'organization.structure.manage')
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.records_manage_covers(p_branch_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_has_permission('employees.records.manage') AND EXISTS (
    SELECT 1 FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
     WHERE ur.tenant_id = app.current_tenant_id() AND ur.user_id = app.current_user_id()
       AND rp.permission_code = 'employees.records.manage'
       AND (ur.all_branches OR EXISTS (SELECT 1 FROM public.user_role_branches urb
                                        WHERE urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
                                          AND urb.branch_id = p_branch_id)))
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.current_user_has_permission(p_code text) RETURNS boolean
LANGUAGE plpgsql STABLE PARALLEL RESTRICTED SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); b record;
BEGIN
  IF p_code IS NULL OR p_code !~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$' OR t IS NULL THEN
    RETURN false;
  END IF;
  -- 11.5 "Effect on two-step": a privileged user (a role with requires_two_step) holds no
  -- permission until the bound session is two-step verified.
  IF app.user_is_privileged(t, u) THEN
    SELECT * INTO b FROM app.current_binding();
    IF NOT EXISTS (SELECT 1 FROM public.sessions s
                    WHERE s.id = b.session_id AND s.tenant_id = t AND s.mfa_verified_at IS NOT NULL) THEN
      RETURN false;
    END IF;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.user_roles ur
                   JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                  WHERE ur.tenant_id = t AND ur.user_id = u AND rp.permission_code = p_code);
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.current_user_may_assign(text);
DROP FUNCTION app.is_admin_equivalent(uuid);
DROP FUNCTION app.admin_equivalent_change(uuid, uuid, uuid, boolean, uuid, jsonb);
DROP TRIGGER a_guard_granted_by ON user_roles;
DROP FUNCTION app.guard_granted_by();
DROP TABLE app.tenant_creations;
ALTER TABLE user_roles
  DROP CONSTRAINT user_roles_approval_pair,
  DROP CONSTRAINT user_roles_provenance_check,
  DROP CONSTRAINT user_roles_approved_by_fkey,
  DROP CONSTRAINT user_roles_granted_by_fkey,
  DROP COLUMN provenance,
  DROP COLUMN approved_role_version,
  DROP COLUMN approved_by,
  DROP COLUMN granted_at,
  DROP COLUMN granted_by;
DROP TRIGGER z_permission_version_upd ON role_permissions;
DROP TRIGGER z_permission_version_del ON role_permissions;
DROP TRIGGER z_permission_version_ins ON role_permissions;
DROP FUNCTION app.bump_permission_version_upd();
DROP FUNCTION app.bump_permission_version_del();
DROP FUNCTION app.bump_permission_version_ins();
DROP TRIGGER a_guard_permission_version ON roles;
DROP FUNCTION app.guard_permission_version();
ALTER TABLE roles DROP COLUMN permission_version;
DROP INDEX role_permissions_tenant_role_kind_idx;
CREATE INDEX role_permissions_tenant_role_idx ON role_permissions (tenant_id, role_id);
ALTER TABLE role_permissions DROP CONSTRAINT role_permissions_code_fkey;
ALTER TABLE role_permissions DROP CONSTRAINT role_permissions_scope_check;
ALTER TABLE role_permissions DROP COLUMN scope;
-- (Test teardown only: a 'may_assign' row would collide with its 'use' twin under the old key.)
DELETE FROM role_permissions WHERE grant_kind = 'may_assign';
ALTER TABLE role_permissions DROP CONSTRAINT role_permissions_pkey;
ALTER TABLE role_permissions ADD PRIMARY KEY (role_id, permission_code);
ALTER TABLE role_permissions DROP CONSTRAINT role_permissions_grant_kind_check;
ALTER TABLE role_permissions DROP COLUMN grant_kind;
