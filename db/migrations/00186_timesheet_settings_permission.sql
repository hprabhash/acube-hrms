-- +goose Up
-- Z-34b (owner decision D-23 (4); KL-134): a permission of its own for the timesheet settings,
-- timesheets.settings.manage ("Manage timesheet settings"), held by Organization admin and HR by
-- default and usable in custom roles. It replaces the earlier rule (an all-branch holder of
-- organization.settings.manage or leave.manage) for reading and changing the settings, and owns the
-- timesheets policy area (lock, unlock and history on Policy settings stay with org admins).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('timesheets.settings.manage', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'timesheets.settings.manage', 'use'), ('org_admin', 'timesheets.settings.manage', 'use'), ('org_admin', 'timesheets.settings.manage', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'timesheets.settings.manage'
ON CONFLICT DO NOTHING;

DROP POLICY timesheet_settings_update ON timesheet_settings;
CREATE POLICY timesheet_settings_update ON timesheet_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('timesheets.settings.manage'))
  WITH CHECK (app.bound_user_all_scope('timesheets.settings.manage'));
UPDATE app.policy_setting_areas SET owner_permission = 'timesheets.settings.manage' WHERE key = 'timesheets';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00186 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
UPDATE app.policy_setting_areas SET owner_permission = 'organization.settings.manage' WHERE key = 'timesheets';
DROP POLICY timesheet_settings_update ON timesheet_settings;
CREATE POLICY timesheet_settings_update ON timesheet_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage') OR app.bound_user_all_scope('leave.manage'))
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage') OR app.bound_user_all_scope('leave.manage'));
DELETE FROM public.role_permissions WHERE permission_code = 'timesheets.settings.manage';
DELETE FROM app.default_role_permissions WHERE permission_code = 'timesheets.settings.manage';
DELETE FROM app.permission_codes WHERE code = 'timesheets.settings.manage';
