-- Z-12, owner decision D-02b (KL-78): custom roles.
-- * The sensitive permissions of D-02b: managing users and roles, and company settings, are
--   sensitive, as salary, payroll runs, bank details and erasure already were.
-- * A custom role requires two-step when it is set to, or while it holds a sensitive permission
--   for use (app.role_requires_two_step; app.user_is_privileged reads it). The default roles keep
--   their approved settings (D-02).
-- * app.admin_create_role(name, description, base role, requires two-step): an organization
--   administrator only (by permissions: admin-equivalent, two-step verified). The new role is
--   custom (never is_system, a key that can never be a default role's) and starts empty; the
--   base role's permissions are then proposed through the role-change request rules, so a set
--   with a sensitive permission waits for a second administrator.
-- * app.admin_update_role(role, name, description, requires two-step): a custom role's name and
--   description; two-step on any role, but never off while it holds a sensitive permission.
-- * app.admin_retire_role(role): a custom role that no one holds and has no open request; kept for
--   history, never granted or changed again.
-- Every creation, change and retirement is audited.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set radm '''00000000-0000-7000-8000-000000001421'''
\set rnar '''00000000-0000-7000-8000-000000001422'''
\set rdir '''00000000-0000-7000-8000-000000001423'''
\set rsens '''00000000-0000-7000-8000-000000001424'''
\set rb '''00000000-0000-7000-8000-000000001425'''
\set adm1 '''00000000-0000-7000-8000-000000001431'''
\set adm2 '''00000000-0000-7000-8000-000000001432'''
\set nar '''00000000-0000-7000-8000-000000001433'''
\set t1 '''00000000-0000-7000-8000-000000001434'''

-- adm1, adm2: admin-equivalent through radm. nar: use of users.manage and access.roles.assign for
-- all branches, but no may_assign, so not admin-equivalent. t1 holds rdir (directory only).
-- rsens holds a sensitive code (records view). rb is company B's.
INSERT INTO roles (id, tenant_id, key, name) VALUES
  (:radm, :A, 'admin_like', 'Admin like'), (:rnar, :A, 'narrow_admin', 'Narrow admin'),
  (:rdir, :A, 'directory', 'Directory'), (:rsens, :A, 'records_reader', 'Records reader'), (:rb, :B, 'b_role', 'B role');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :A::uuid, :radm::uuid, pc.code, 'may_assign' FROM app.permission_codes pc WHERE pc.scope = 'tenant'
  UNION ALL SELECT :A::uuid, r.id, c.code, 'use' FROM (VALUES (:radm::uuid), (:rnar::uuid)) r (id), (VALUES ('users.manage'), ('access.roles.assign')) c (code)
  UNION ALL VALUES (:A::uuid, :rdir::uuid, 'employees.directory.view', 'use'), (:A::uuid, :rsens::uuid, 'employees.records.view', 'use'),
                   (:A::uuid, :rsens::uuid, 'employees.directory.view', 'use'), (:B::uuid, :rb::uuid, 'employees.directory.view', 'use');
-- Two default roles copied as company creation copies them (app.platform_create_tenant).
INSERT INTO roles (tenant_id, key, name, is_system, requires_two_step)
  SELECT :A::uuid, d.key, d.name, true, d.requires_two_step FROM app.default_roles d WHERE d.key IN ('employee', 'finance_viewer');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind FROM roles r JOIN app.default_role_permissions d ON d.role_key = r.key WHERE r.tenant_id = :A AND r.is_system;
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:adm1, :A, 'adm1@tenant-a.example', 'Admin one', 'active'), (:adm2, :A, 'adm2@tenant-a.example', 'Admin two', 'active'),
  (:nar, :A, 'nar@tenant-a.example', 'Narrow', 'active'), (:t1, :A, 't1@tenant-a.example', 'Target one', 'active');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000001441', :A, :adm1, :radm, true, :adm1), ('00000000-0000-7000-8000-000000001442', :A, :adm2, :radm, true, :adm1),
  ('00000000-0000-7000-8000-000000001443', :A, :nar, :rnar, true, :adm1), ('00000000-0000-7000-8000-000000001444', :A, :t1, :rdir, true, :adm1);
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT s.id::uuid, :A, s.u::uuid, sha256(convert_to(repeat(s.tok, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours',
       CASE WHEN s.verified THEN now() END
  FROM (VALUES ('00000000-0000-7000-8000-000000001451', :adm1, 'd1', true), ('00000000-0000-7000-8000-000000001452', :adm1, 'd2', false),
               ('00000000-0000-7000-8000-000000001453', :adm2, 'd3', true), ('00000000-0000-7000-8000-000000001454', :nar, 'd4', true),
               ('00000000-0000-7000-8000-000000001455', :t1, 'd5', true)) s (id, u, tok, verified);

CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-')
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;
CREATE FUNCTION pg_temp.codes(p_role uuid) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(permission_code || ':' || grant_kind, ',' ORDER BY permission_code COLLATE "C", grant_kind COLLATE "C"), '')
    FROM public.role_permissions WHERE role_id = p_role
$$;

-- ---------------------------------------------------------------------------
-- The sensitive permissions and the two-step rule
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT string_agg(code, ',' ORDER BY code) FROM app.permission_codes
  WHERE code IN ('access.roles.assign', 'users.manage', 'organization.settings.manage') AND sensitive), 'access.roles.assign,organization.settings.manage,users.manage',
  'managing users and roles, and company settings, are sensitive (D-02b)');
SELECT pg_temp.assert_eq((SELECT string_agg(column_name || ' ' || data_type || ' ' || is_nullable, ',' ORDER BY column_name)
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'roles' AND column_name IN ('description', 'status', 'retired_at', 'created_by')),
  'created_by uuid YES,description text YES,retired_at timestamp with time zone YES,status text NO', 'the roles columns for custom roles');
SELECT pg_temp.assert_true(NOT app.role_requires_two_step(:A, :rdir), 'a directory-only role does not require two-step');
SELECT pg_temp.assert_true(NOT app.user_is_privileged(:A, :t1), 'nor is its holder privileged');
SELECT pg_temp.assert_true((SELECT NOT bool_or(app.role_requires_two_step(r.tenant_id, r.id)) FROM roles r WHERE r.key = 'finance_viewer'),
  'a default role keeps its approved setting (D-02): Finance viewer has two-step off');

-- ---------------------------------------------------------------------------
-- Creating: an organization administrator only
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d4', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_create_role(%L, NULL, NULL, false)', 'Branch HR'), 'ACB04', 'a narrow admin (not admin-equivalent) may not create a role');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d5', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_create_role(%L, NULL, NULL, false)', 'Branch HR'), 'ACB04', 'a person without access.roles.assign may not');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d2', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_create_role(%L, NULL, NULL, false)', 'Branch HR'), 'ACB04', 'an administrator without a two-step-verified session may not');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM roles WHERE NOT is_system AND key LIKE 'custom\_%'), 0::bigint, 'refused calls create nothing');

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_create_role(%L, NULL, NULL, false)', '  '), '22023', 'a blank name');
SELECT pg_temp.assert_fails(format('SELECT app.admin_create_role(%L, NULL, NULL, false)', repeat('x', 101)), '22023', 'a name over 100 characters');
SELECT pg_temp.assert_fails(format('SELECT app.admin_create_role(%L, %L, NULL, false)', 'Branch HR', repeat('x', 501)), '22023', 'a description over 500 characters');
SELECT pg_temp.assert_fails(format('SELECT app.admin_create_role(%L, NULL, %L, false)', 'Branch HR', :rb), 'ACB04', 'a base role of another company');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_create_role('directory', NULL, NULL, false)), 'conflict/name_taken', 'a name another active role has, in any case');
-- From a role with no sensitive permission: applies at once.
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_create_role('  Branch HR, Bengaluru ', 'People questions for the Bengaluru office', :rdir, false)), 'done/-', 'created from Directory');
COMMIT;
SELECT id AS rnew, key AS knew FROM roles WHERE name = 'Branch HR, Bengaluru' \gset
SELECT pg_temp.assert_true(:'knew' ~ '^custom_[a-z]{8,}$', 'a custom key, never a default role''s');
SELECT pg_temp.assert_eq((SELECT is_system::text || '|' || status || '|' || description || '|' || requires_two_step::text || '|' || (created_by = :adm1)::text FROM roles WHERE id = :'rnew'),
  'false|active|People questions for the Bengaluru office|false|true', 'custom, active, its description, two-step off, created by the administrator');
SELECT pg_temp.assert_eq(pg_temp.codes(:'rnew'), 'employees.directory.view:use', 'the base role''s permissions');
SELECT pg_temp.assert_eq((SELECT details ->> 'name' || '|' || (details ->> 'base_role_id') FROM audit_events WHERE action = 'role.created' AND entity_id = :'rnew'),
  'Branch HR, Bengaluru|' || :rdir, 'role.created is audited with the name and the base role');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'role_change.applied' AND entity_id = :'rnew'), 1::bigint, 'the permissions are applied as a role change');

-- From a role with a sensitive permission: the role exists, empty, and its permissions wait.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_create_role('Records clerk', NULL, :rsens, false)), 'pending/-', 'a sensitive base waits for a second administrator');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_create_role('Blank role', NULL, NULL, true)), 'done/-', 'an empty role with two-step on');
COMMIT;
SELECT id AS rclerk FROM roles WHERE name = 'Records clerk' \gset
SELECT pg_temp.assert_eq(pg_temp.codes(:'rclerk'), '', 'no permission until it is approved');
SELECT id AS req, base_permission_version AS reqv FROM role_change_requests WHERE role_id = :'rclerk' AND status = 'pending' \gset
SELECT pg_temp.assert_eq((SELECT array_to_string(triggers, ',') FROM role_change_requests WHERE id = :'req'), 'C', 'trigger C: a sensitive use');
SELECT pg_temp.assert_true((SELECT requires_two_step FROM roles WHERE name = 'Blank role'), 'the chosen two-step setting is kept');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d3', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_approve_role_change(:'req', :'reqv')), 'done/-', 'the second administrator approves');
COMMIT;
SELECT pg_temp.assert_eq(pg_temp.codes(:'rclerk'), 'employees.directory.view:use,employees.records.view:use', 'the permissions apply on approval');
SELECT pg_temp.assert_true(app.role_requires_two_step(:A, :'rclerk'), 'and the custom role now requires two-step: it holds a sensitive permission');
SELECT pg_temp.assert_true(NOT (SELECT requires_two_step FROM roles WHERE id = :'rclerk'), 'though its own setting is off');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:A, :t1, :'rclerk', true, :adm1);
SELECT pg_temp.assert_true(app.user_is_privileged(:A, :t1), 'so its holder is privileged');
DELETE FROM user_roles WHERE user_id = :t1 AND role_id = :'rclerk';

-- ---------------------------------------------------------------------------
-- Changing a role's details
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d4', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_update_role(%L, %L, NULL, false)', :'rnew', 'Renamed'), 'ACB04', 'a narrow admin may not change a role');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_update_role(:'rnew', 'Branch HR', 'Bengaluru people questions', true)), 'done/-', 'rename, describe and require two-step');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_update_role(:'rclerk', 'Records clerk', NULL, false)), 'conflict/two_step_required', 'two-step stays on while the role holds a sensitive permission');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_update_role(:'rnew', 'Directory', NULL, true)), 'conflict/name_taken', 'a name another role has');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_update_role((SELECT id FROM roles WHERE tenant_id = :A AND key = 'employee'), 'Staff', NULL, false)), 'conflict/system_role', 'a default role keeps its name');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_update_role((SELECT id FROM roles WHERE tenant_id = :A AND key = 'employee'), 'Employee', NULL, true)), 'done/-', 'a default role may require two-step');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_update_role((SELECT id FROM roles WHERE tenant_id = :A AND key = 'finance_viewer'), 'Finance viewer', NULL, true)), 'done/-', 'Finance viewer too');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_update_role((SELECT id FROM roles WHERE tenant_id = :A AND key = 'finance_viewer'), 'Finance viewer', NULL, false)), 'conflict/two_step_required', 'and then not off again: it holds a sensitive permission');
SELECT pg_temp.assert_fails(format('SELECT app.admin_update_role(%L, %L, NULL, false)', :rb, 'X'), 'ACB04', 'a role of another company');
COMMIT;
SELECT pg_temp.assert_eq((SELECT name || '|' || description || '|' || requires_two_step::text FROM roles WHERE id = :'rnew'), 'Branch HR|Bengaluru people questions|true', 'the details changed');
SELECT pg_temp.assert_eq((SELECT details ->> 'name' || '|' || (details ->> 'requires_two_step') FROM audit_events WHERE action = 'role.updated' AND entity_id = :'rnew'),
  'Branch HR|true', 'role.updated is audited');

-- ---------------------------------------------------------------------------
-- Retiring
-- ---------------------------------------------------------------------------
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES ('00000000-0000-7000-8000-000000001445', :A, :t1, :'rnew', true, :adm1);
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_retire_role(:'rnew')), 'conflict/role_held', 'a role someone holds');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_retire_role(:rdir)), 'conflict/role_held', 'Directory is held too');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_retire_role((SELECT id FROM roles WHERE tenant_id = :A AND key = 'employee'))), 'conflict/system_role', 'a default role');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_request_role_change((SELECT id FROM roles WHERE name = 'Blank role'), 1,
  '[{"code": "employees.records.view", "kind": "use"}]')), 'pending/-', 'a pending change to Blank role');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_retire_role((SELECT id FROM roles WHERE name = 'Blank role'))), 'conflict/pending_requests', 'a role with an open request');
COMMIT;
DELETE FROM user_roles WHERE id = '00000000-0000-7000-8000-000000001445';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d4', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_retire_role(%L)', :'rnew'), 'ACB04', 'a narrow admin may not retire a role');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d1', 32)) \gset
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_retire_role(:'rnew')), 'done/-', 'retired when no one holds it');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_retire_role(:'rnew')), 'conflict/already_retired', 'once');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_update_role(:'rnew', 'Again', NULL, true)), 'conflict/role_retired', 'a retired role is not changed');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :'rnew', (SELECT permission_version FROM roles WHERE id = :'rnew'), '[]'), 'ACB04', 'nor its permissions');
SELECT pg_temp.assert_eq(pg_temp.res(app.admin_create_role('Branch HR', NULL, NULL, false)), 'done/-', 'its name is free again');
COMMIT;
SELECT pg_temp.assert_eq((SELECT status || '|' || (retired_at IS NOT NULL)::text FROM roles WHERE id = :'rnew'), 'retired|true', 'kept for history');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'role.retired' AND entity_id = :'rnew'), 1::bigint, 'role.retired is audited');
SELECT pg_temp.assert_fails(format($q$INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (%L, %L, %L, true, %L)$q$, :A, :t1, :'rnew', :adm1),
  '23514', 'a retired role is never granted');
SELECT pg_temp.assert_fails(format($q$UPDATE roles SET status = 'active', retired_at = NULL WHERE id = %L$q$, :'rnew'), '23514', 'retirement is final');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.database_audit_actions WHERE action IN ('role.created', 'role.updated', 'role.retired')),
  'role.created,role.retired,role.updated', 'the three audit actions are registered');
