-- Prompt 06 migration 00009, unit D1: the delegation catalogue (design v16 section 11.5,
-- section 11.7 "Roles carry a version", section 11.12, section 12).
-- * role_permissions.grant_kind ('use' | 'may_assign'), no default; primary key widened.
-- * role_permissions.scope = 'tenant' with a foreign key (permission_code, scope) to
--   app.permission_codes ON DELETE RESTRICT; index (tenant_id, role_id, grant_kind).
-- * may_assign never authorizes: every reader of role_permissions filters grant_kind = 'use'.
-- * user_roles.granted_by (composite FK to users), granted_at, approved_by,
--   approved_role_version, provenance; granted_by NULL only during platform_create_tenant.
-- * roles.permission_version bigint NOT NULL DEFAULT 1, raised by an owner-only trigger on
--   every change to the role's permissions.
-- * app.is_admin_equivalent(user_id) and app.current_user_may_assign(code): internal, no
--   runtime grant; admin-equivalence is defined by effective rights only.
-- Fixtures are loaded and committed by db/scripts/test.sh into this file's own database copy.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''
\set adm '''00000000-0000-7000-8000-000000000d01'''
\set brl '''00000000-0000-7000-8000-000000000d02'''
\set prt '''00000000-0000-7000-8000-000000000d03'''
\set may '''00000000-0000-7000-8000-000000000d04'''
\set radm '''00000000-0000-7000-8000-000000000d11'''
\set rprt '''00000000-0000-7000-8000-000000000d12'''
\set rmay '''00000000-0000-7000-8000-000000000d13'''

-- ---------------------------------------------------------------------------
-- Schema shape
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq(
  (SELECT a.attnotnull::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), 'no-default')
     FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = 'role_permissions'::regclass AND a.attname = 'grant_kind'),
  'true no-default', 'grant_kind is NOT NULL with no default');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(a.attname, ',' ORDER BY array_position(i.indkey, a.attnum))
     FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
    WHERE i.indrelid = 'role_permissions'::regclass AND i.indisprimary),
  'role_id,permission_code,grant_kind', 'role_permissions primary key');
SELECT pg_temp.assert_true(EXISTS (
  SELECT 1 FROM pg_index i WHERE i.indrelid = 'role_permissions'::regclass
     AND (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(i.indkey) WITH ORDINALITY k(attnum, ord)
            JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) = 'tenant_id,role_id,grant_kind'),
  'index (tenant_id, role_id, grant_kind)');
SELECT pg_temp.assert_eq(
  (SELECT confdeltype::text || ' ' || confrelid::regclass::text FROM pg_constraint
    WHERE conrelid = 'role_permissions'::regclass AND contype = 'f' AND confrelid = 'app.permission_codes'::regclass),
  'r app.permission_codes', 'role_permissions references the permission catalogue ON DELETE RESTRICT');
SELECT pg_temp.assert_eq(
  (SELECT coalesce(pg_get_expr(d.adbin, d.adrelid), '-') FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = 'roles'::regclass AND a.attname = 'permission_version'),
  '1', 'roles.permission_version defaults to 1');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(a.attname, ',' ORDER BY a.attname) FROM pg_attribute a
    WHERE a.attrelid = 'user_roles'::regclass AND a.attname IN ('granted_by', 'granted_at', 'approved_by', 'approved_role_version', 'provenance')),
  'approved_by,approved_role_version,granted_at,granted_by,provenance', 'user_roles provenance columns');
SELECT pg_temp.assert_true(EXISTS (
  SELECT 1 FROM pg_constraint WHERE conrelid = 'user_roles'::regclass AND contype = 'f' AND confrelid = 'users'::regclass
     AND (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(conkey) WITH ORDINALITY k(attnum, ord)
            JOIN pg_attribute a ON a.attrelid = conrelid AND a.attnum = k.attnum) = 'tenant_id,granted_by'),
  'user_roles.granted_by is a composite foreign key to users');

-- ---------------------------------------------------------------------------
-- Constraint behaviour
-- ---------------------------------------------------------------------------
INSERT INTO roles (id, tenant_id, key, name) VALUES
  (:radm, :A, 'full_admin', 'Full admin'),
  (:rprt, :A, 'partial_admin', 'Partial admin'),
  (:rmay, :A, 'may_only', 'May assign only');
SELECT pg_temp.assert_fails(format($$INSERT INTO role_permissions (tenant_id, role_id, permission_code) VALUES (%L, %L, 'users.manage')$$, :A, :radm),
  '23502', 'a role permission without grant_kind');
SELECT pg_temp.assert_fails(format($$INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (%L, %L, 'users.manage', 'own')$$, :A, :radm),
  '23514', 'an unknown grant_kind');
SELECT pg_temp.assert_fails(format($$INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (%L, %L, 'platform.tenants.manage', 'use')$$, :A, :radm),
  '23503', 'a platform code in a tenant role');
SELECT pg_temp.assert_fails(format($$INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (%L, %L, 'no.such_code', 'use')$$, :A, :radm),
  '23503', 'a code outside the catalogue');
SELECT pg_temp.assert_fails(format($$INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind, scope) VALUES (%L, %L, 'users.manage', 'use', 'platform')$$, :A, :radm),
  '23514', 'a role permission with platform scope');

-- Full admin: all-branch use of users.manage and access.roles.assign, may_assign of every tenant code.
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :A::uuid, :radm::uuid, code, 'may_assign' FROM app.permission_codes WHERE scope = 'tenant'
  UNION ALL SELECT :A, :radm, 'users.manage', 'use'
  UNION ALL SELECT :A, :radm, 'access.roles.assign', 'use';
-- Partial admin: the same, but missing may_assign of one tenant code.
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :A::uuid, :rprt::uuid, code, 'may_assign' FROM app.permission_codes WHERE scope = 'tenant' AND code <> 'audit.export'
  UNION ALL SELECT :A, :rprt, 'users.manage', 'use'
  UNION ALL SELECT :A, :rprt, 'access.roles.assign', 'use';
-- May-only: may_assign of users.manage, no use rows.
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :rmay, 'users.manage', 'may_assign');

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:adm, :A, 'adm@tenant-a.example', 'Adm', 'active'),
  (:brl, :A, 'brl@tenant-a.example', 'Branch limited', 'active'),
  (:prt, :A, 'prt@tenant-a.example', 'Partial', 'active');
INSERT INTO users (id, tenant_id, email, display_name, status, disabled_at) VALUES
  (:may, :A, 'may@tenant-a.example', 'Disabled admin', 'disabled', now());

-- granted_by NULL is refused outside platform_create_tenant, also for the owner role.
SELECT pg_temp.assert_fails(format($$INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches) VALUES (%L, %L, %L, true)$$, :A, :adm, :radm),
  'ACB04', 'a grant without granted_by (superuser)');
SET ROLE acube_owner;
SELECT pg_temp.assert_fails(format($$INSERT INTO public.user_roles (tenant_id, user_id, role_id, all_branches) VALUES (%L, %L, %L, true)$$, :A, :adm, :radm),
  'ACB04', 'a grant without granted_by (owner)');
RESET ROLE;
SELECT pg_temp.assert_fails(format($$INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (%L, %L, %L, true, %L)$$, :A, :adm, :radm,
  '00000000-0000-7000-8000-0000000000b1'), '23503', 'granted_by from another company');
SELECT pg_temp.assert_fails(format($$INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by, provenance) VALUES (%L, %L, %L, true, %L, 'invented')$$, :A, :adm, :radm, :a1),
  '23514', 'an unknown provenance');

INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :adm, :radm, true, :a1),
  (:A, :brl, :radm, false, :a1),
  (:A, :prt, :rprt, true, :a1),
  (:A, :may, :radm, true, :a1);
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:A, :a1, :rmay, true, :adm);
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_roles WHERE tenant_id = :A AND granted_at IS NULL), 0::bigint, 'granted_at is always set');

-- ---------------------------------------------------------------------------
-- Admin-equivalence: effective rights only (11.5, 11.14)
-- ---------------------------------------------------------------------------
SET ROLE acube_owner;
SELECT pg_temp.assert_eq(app.is_admin_equivalent(:adm), true, 'full rights, all branches');
SELECT pg_temp.assert_eq(app.is_admin_equivalent(:brl), false, 'branch-limited holder is never admin-equivalent');
SELECT pg_temp.assert_eq(app.is_admin_equivalent(:prt), false, 'missing may_assign of one tenant code');
SELECT pg_temp.assert_eq(app.is_admin_equivalent(:may), true, 'definition ignores account status');
SELECT pg_temp.assert_eq(app.is_admin_equivalent(:a1), false, 'may_assign rows alone are not admin-equivalence');
SELECT pg_temp.assert_eq(app.is_admin_equivalent(NULL), false, 'null user');
RESET ROLE;
-- A new tenant code leaves the definition automatically (no wildcard, D-7).
BEGIN;
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES ('zz.test_code', 'tenant', 'admin_assignable', false);
SET LOCAL ROLE acube_owner;
SELECT pg_temp.assert_eq(app.is_admin_equivalent(:adm), false, 'a future code is never implicitly assignable');
ROLLBACK;
-- Union over roles: a second role adds the missing may_assign.
BEGIN;
INSERT INTO roles (id, tenant_id, key, name) VALUES ('00000000-0000-7000-8000-000000000d14', :A, 'export_assigner', 'Export assigner');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-000000000d14', 'audit.export', 'may_assign');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:A, :prt, '00000000-0000-7000-8000-000000000d14', false, :adm);
SET LOCAL ROLE acube_owner;
SELECT pg_temp.assert_eq(app.is_admin_equivalent(:prt), true, 'effective rights are the union over roles');
ROLLBACK;

-- ---------------------------------------------------------------------------
-- may_assign never authorizes; current_user_may_assign
-- ---------------------------------------------------------------------------
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000000d21', :A, :adm, sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.assert_eq(app.current_user_has_permission('users.manage'), false, 'may_assign does not authorize use');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.assert_eq(app.current_user_has_permission('users.manage'), true, 'use authorizes');
SELECT pg_temp.assert_eq(app.current_user_has_permission('audit.export'), false, 'may_assign of audit.export does not authorize it');
RESET ROLE;
SET LOCAL ROLE acube_owner;
SELECT pg_temp.assert_eq(app.current_user_may_assign('audit.export'), true, 'bound user may assign a code');
SELECT pg_temp.assert_eq(app.current_user_may_assign('platform.tenants.manage'), false, 'platform code');
SELECT pg_temp.assert_eq(app.current_user_may_assign('bad code'), false, 'malformed code');
ROLLBACK;
-- A privileged user without a two-step-verified session may assign nothing (11.5).
UPDATE roles SET requires_two_step = true WHERE id = :radm;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
RESET ROLE;
SET LOCAL ROLE acube_owner;
SELECT pg_temp.assert_eq(app.current_user_may_assign('audit.export'), false, 'privileged, unverified session');
ROLLBACK;
UPDATE sessions SET mfa_verified_at = now() WHERE id = '00000000-0000-7000-8000-000000000d21';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
RESET ROLE;
SET LOCAL ROLE acube_owner;
SELECT pg_temp.assert_eq(app.current_user_may_assign('audit.export'), true, 'privileged, verified session');
ROLLBACK;
-- Internal functions: no runtime grant.
SELECT pg_temp.assert_eq((SELECT string_agg(r || ':' || f, ', ') FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform']) r,
  unnest(ARRAY['app.is_admin_equivalent(uuid)', 'app.current_user_may_assign(text)']) f WHERE has_function_privilege(r, f, 'EXECUTE')),
  NULL::text, 'runtime roles that can call the delegation internals');

-- Every app function that reads role_permissions filters grant_kind (catalog check, 11.5).
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND p.prosrc ~ '\mrole_permissions\M' AND p.prosrc !~ '\mgrant_kind\M'
      -- Reviewed delegation checks (00009 D2) that deliberately read both kinds: 11.8
      -- dominance and D-1/11.8 role coverage count codes "of either kind"; 11.13 protection
      -- counts use or may_assign. None answers an authorization question for data, and
      -- none has a runtime grant (the next assertion). 00009 D7a moves the 11.13 rights test into
      -- rights_protected (use or may_assign, 11.16 A).
      AND p.proname NOT IN ('current_user_dominates', 'current_user_may_assign_role', 'is_protected_target', 'rights_protected')),
  NULL::text, 'functions reading role_permissions without a grant_kind filter');
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'app' AND p.proname IN ('current_user_dominates', 'current_user_may_assign_role', 'is_protected_target', 'rights_protected')
    AND (has_function_privilege('acube_app', p.oid, 'EXECUTE') OR has_function_privilege('acube_auth', p.oid, 'EXECUTE')
         OR has_function_privilege('acube_platform', p.oid, 'EXECUTE'))), NULL::text, 'both-kind delegation checks callable by a runtime role');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(c.relname, ', ') FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'v' AND n.nspname IN ('public', 'app') AND pg_get_viewdef(c.oid) ~ '\mrole_permissions\M'
      AND pg_get_viewdef(c.oid) !~ '\mgrant_kind\M'),
  NULL::text, 'views reading role_permissions without a grant_kind filter');

-- ---------------------------------------------------------------------------
-- permission_version (11.7)
-- ---------------------------------------------------------------------------
SELECT permission_version AS v0 FROM roles WHERE id = :rmay \gset
SELECT permission_version AS vadm FROM roles WHERE id = :radm \gset
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :rmay, 'employees.directory.view', 'use'), (:A, :rmay, 'employees.directory.view', 'may_assign');
SELECT pg_temp.assert_eq((SELECT permission_version FROM roles WHERE id = :rmay), :'v0'::bigint + 1, 'one statement raises the version once');
DELETE FROM role_permissions WHERE role_id = :rmay AND permission_code = 'employees.directory.view' AND grant_kind = 'may_assign';
SELECT pg_temp.assert_eq((SELECT permission_version FROM roles WHERE id = :rmay), :'v0'::bigint + 2, 'removing a permission raises the version');
UPDATE role_permissions SET grant_kind = 'may_assign' WHERE role_id = :rmay AND permission_code = 'employees.directory.view';
SELECT pg_temp.assert_eq((SELECT permission_version FROM roles WHERE id = :rmay), :'v0'::bigint + 3, 'changing a permission raises the version');
SELECT pg_temp.assert_eq((SELECT permission_version FROM roles WHERE id = :radm), :'vadm'::bigint, 'other roles keep their version');
-- The version cannot be set directly, not even by the owner.
SET ROLE acube_owner;
SELECT pg_temp.assert_fails(format($$UPDATE public.roles SET permission_version = 1 WHERE id = %L$$, :rmay), 'ACB04', 'owner sets permission_version directly');
-- CX-D1-1: the transaction flag alone is not enough; the change must come from the version trigger.
SELECT pg_temp.assert_fails(format($$SELECT set_config('acube.permission_version_bump', 'on', true); UPDATE public.roles SET permission_version = permission_version + 1 WHERE id = %L$$, :rmay), 'ACB04', 'owner forges the bump flag and raises the version by one');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform']) r
  WHERE has_column_privilege(r, 'roles', 'permission_version', 'UPDATE')), NULL::text, 'runtime roles that can update permission_version');

-- CX-D1-2: readers keep only use rows even when a may_assign row would widen their branch
-- coverage. cov holds use of employees.records.manage and organization.structure.manage
-- through a grant limited to a second branch, and may_assign of both through an
-- all-branches grant. Without the filter both readers would answer true for head office.
\set cov '00000000-0000-7000-8000-000000000d31'
\set brx '00000000-0000-7000-8000-000000000d32'
INSERT INTO branches (id, tenant_id, code, name) VALUES (:'brx', :A, 'BRX', 'Branch X');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:'cov', :A, 'cov@tenant-a.example', 'Coverage', 'active');
INSERT INTO roles (id, tenant_id, key, name) VALUES
  ('00000000-0000-7000-8000-000000000d33', :A, 'cov_use', 'Coverage use'),
  ('00000000-0000-7000-8000-000000000d34', :A, 'cov_assign', 'Coverage assign');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000d33', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000d33', 'organization.structure.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000d34', 'employees.records.manage', 'may_assign'),
  (:A, '00000000-0000-7000-8000-000000000d34', 'organization.structure.manage', 'may_assign');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000d35', :A, :'cov', '00000000-0000-7000-8000-000000000d33', false, :adm),
  ('00000000-0000-7000-8000-000000000d36', :A, :'cov', '00000000-0000-7000-8000-000000000d34', true, :adm);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000d35', :'brx');
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000000d37', :A, :'cov', sha256(convert_to(repeat('f', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('f', 64)) \gset
RESET ROLE; -- the readers are internal (owner-only); the binding stays for this transaction
SELECT pg_temp.assert_eq(app.records_manage_covers(:'brx'), true, 'use grant covers its own branch');
SELECT pg_temp.assert_eq(app.records_manage_covers('00000000-0000-7000-8000-0000000000a2'), false, 'an all-branches may_assign grant does not widen records coverage');
SELECT pg_temp.assert_eq(app.structure_manage_all(), false, 'an all-branches may_assign grant does not make structure management all-branch');
COMMIT;
