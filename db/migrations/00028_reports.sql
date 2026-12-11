-- S14 migration 00028 (IMP-070): reports on provisional rules (RPT-001). One permission code,
-- reports.view (role matrix row "Reports", "V X b" for hr): hr uses it, org_admin may assign
-- it (matrix 5a). It opens the Reports page; each report also needs the module's own read
-- code, and reads only rows that the module's policies and the reports.view scope both cover.
-- Reports are computed on request from the module tables: no new table. One function,
-- app.bound_user_covers_branch, lets a report also require the reader's scope over the branch a
-- person was in on the report's day (CL-S14-1 #1); it reveals only the caller's own grants.
-- Payroll, finance, governance and asset reports, a manager's team scope, saved and scheduled
-- reports wait (RPT-002, RPT-003; KL-96). Existing companies' system roles get the same.

-- +goose Up
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('reports.view', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'reports.view', 'use'), ('org_admin', 'reports.view', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'reports.view'
ON CONFLICT DO NOTHING;

-- +goose StatementBegin
CREATE FUNCTION app.bound_user_covers_branch(p_code text, p_branch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_user_id() IS NULL THEN false
              ELSE app.current_user_code_covers(p_code, p_branch) END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_covers_branch(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_covers_branch(text, uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00028 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.bound_user_covers_branch(text, uuid);
DELETE FROM public.role_permissions WHERE permission_code = 'reports.view';
DELETE FROM app.default_role_permissions WHERE permission_code = 'reports.view';
DELETE FROM app.permission_codes WHERE code = 'reports.view';
