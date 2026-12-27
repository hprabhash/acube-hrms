-- +goose Up
-- UX-E-414 (D-81, owner 2026-12-27): "Missing a report? Request" raises a help desk ticket in a
-- fifth queue, Reports, tracked with the existing queue, notifications and statuses. Its handling
-- code is the organisation admin's by default (use, and theirs to assign), as reports are theirs to
-- set up; like every queue, a ticket is read by its requester and the queue's handlers only.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('helpdesk.reports.handle', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('org_admin', 'helpdesk.reports.handle', 'use'), ('org_admin', 'helpdesk.reports.handle', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'helpdesk.reports.handle'
ON CONFLICT DO NOTHING;

ALTER TABLE helpdesk_tickets DROP CONSTRAINT helpdesk_tickets_category_check;
ALTER TABLE helpdesk_tickets ADD CONSTRAINT helpdesk_tickets_category_check
  CHECK (category IN ('it', 'hr', 'payroll', 'facilities', 'reports'));

-- The queue rule of 00053, with the fifth queue.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_handles_ticket(p_category text, p_branch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_user_id() IS NULL OR p_category IS NULL OR p_category NOT IN ('it', 'hr', 'payroll', 'facilities', 'reports') THEN false
    ELSE app.current_user_has_permission('helpdesk.' || p_category || '.handle')
         AND app.current_user_code_covers('helpdesk.' || p_category || '.handle', p_branch) END
$$;
-- +goose StatementEnd

-- The routing list of 00067 (Organisation › Help desk routing), with the fifth queue.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.helpdesk_queue_handlers() RETURNS TABLE (queue text, user_id uuid, display_name text, all_branches boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT split_part(rp.permission_code, '.', 2), u.id, u.display_name, bool_or(ur.all_branches)
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id AND rp.grant_kind = 'use'
     AND rp.permission_code IN ('helpdesk.it.handle', 'helpdesk.hr.handle', 'helpdesk.payroll.handle', 'helpdesk.facilities.handle', 'helpdesk.reports.handle')
    JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
   WHERE ur.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
     AND app.current_user_has_permission('organization.structure.view')
   GROUP BY 1, u.id, u.display_name
   ORDER BY 1, lower(u.display_name), u.id
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00263 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_handles_ticket(p_category text, p_branch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_user_id() IS NULL OR p_category IS NULL OR p_category NOT IN ('it', 'hr', 'payroll', 'facilities') THEN false
    ELSE app.current_user_has_permission('helpdesk.' || p_category || '.handle')
         AND app.current_user_code_covers('helpdesk.' || p_category || '.handle', p_branch) END
$$;
-- +goose StatementEnd
DELETE FROM helpdesk_tickets WHERE category = 'reports';
ALTER TABLE helpdesk_tickets DROP CONSTRAINT helpdesk_tickets_category_check;
ALTER TABLE helpdesk_tickets ADD CONSTRAINT helpdesk_tickets_category_check CHECK (category IN ('it', 'hr', 'payroll', 'facilities'));
DELETE FROM public.role_permissions WHERE permission_code = 'helpdesk.reports.handle';
DELETE FROM app.default_role_permissions WHERE permission_code = 'helpdesk.reports.handle';
DELETE FROM app.permission_codes WHERE code = 'helpdesk.reports.handle';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.helpdesk_queue_handlers() RETURNS TABLE (queue text, user_id uuid, display_name text, all_branches boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT split_part(rp.permission_code, '.', 2), u.id, u.display_name, bool_or(ur.all_branches)
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id AND rp.grant_kind = 'use'
     AND rp.permission_code IN ('helpdesk.it.handle', 'helpdesk.hr.handle', 'helpdesk.payroll.handle', 'helpdesk.facilities.handle')
    JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
   WHERE ur.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
     AND app.current_user_has_permission('organization.structure.view')
   GROUP BY 1, u.id, u.display_name
   ORDER BY 1, lower(u.display_name), u.id
$$;
-- +goose StatementEnd
