-- Migration 00186 (Z-34b; owner decision D-23 (4); KL-134): the timesheet settings follow a permission
-- of their own, timesheets.settings.manage, held by Organization admin and HR by default and usable in
-- custom roles; leave.manage or organization.settings.manage alone no longer reach them. Red first.
-- Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT scope || ' ' || delegation_policy || ' ' || sensitive FROM app.permission_codes WHERE code = 'timesheets.settings.manage'),
  'tenant admin_assignable false', 'a tenant code an org admin may assign');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key, grant_kind) FROM app.default_role_permissions WHERE permission_code = 'timesheets.settings.manage'),
  'hr:use,org_admin:may_assign,org_admin:use', 'HR and org admins by default');
SELECT pg_temp.assert_eq((SELECT pg_get_expr(polqual, polrelid) FROM pg_policy WHERE polname = 'timesheet_settings_update'),
  -- 00255: the same check, made once per statement (a scalar subquery).
  '( SELECT app.bound_user_all_scope(''timesheets.settings.manage''::text) AS bound_user_all_scope)', 'only the new permission changes the settings');
SELECT pg_temp.assert_eq((SELECT owner_permission FROM app.policy_setting_areas WHERE key = 'timesheets'), 'timesheets.settings.manage', 'it owns the timesheets area');
