-- Gate 1 final branch correction R3-F1 (owner decision, 2026-12-07). acube_app cannot
-- change or delete branches directly. Branch changes go through app.app_update_branch (the
-- contract operation updateBranch: name, city, state and status, with If-Match). It checks
-- the binding and organization.structure.manage in the database (the 11.5 two-step rule
-- included), keeps the branch inside the bound company, allows only the contract statuses
-- (active and inactive, in either direction), locks the branch and writes branch.updated
-- through the protected audit path. Reads are kept. Gate 1 F3 (owner decision,
-- 2026-12-07): creation (createBranch) also goes through a function, app.app_create_branch;
-- acube_app has no INSERT on branches.
-- Fixtures are committed by db/scripts/test.sh.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set bhq '''00000000-0000-7000-8000-0000000000b2'''
\set o1 '''00000000-0000-7000-8000-000000000a61'''
\set upd 'app.app_update_branch(uuid,timestamptz,text,text,text,text)'
\set crt 'app.app_create_branch(text,text,text,text)'

-- Company A: organization admin o1 (structure.manage), HR h1 (records.manage only),
-- privileged admin p4 (structure.manage in a role that requires two-step), and the
-- fixture employee a1 without a role. Company B: organization admin ob.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:o1, :A, 'orgadmin@tenant-a.example', 'Org admin A', 'active'),
  ('00000000-0000-7000-8000-000000000a62', :A, 'hr@tenant-a.example', 'HR A', 'active'),
  ('00000000-0000-7000-8000-000000000a64', :A, 'privileged@tenant-a.example', 'Privileged A', 'active'),
  ('00000000-0000-7000-8000-000000000b61', :B, 'orgadmin@tenant-b.example', 'Org admin B', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000a65', :A, 'structure', 'Structure', false, false),
  ('00000000-0000-7000-8000-000000000a66', :A, 'hr', 'HR', false, false),
  ('00000000-0000-7000-8000-000000000a67', :A, 'org_admin_mfa', 'Org admin', false, true),
  ('00000000-0000-7000-8000-000000000b65', :B, 'structure', 'Structure', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000a65', 'organization.structure.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000a66', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000a66', 'organization.structure.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000000a67', 'organization.structure.manage', 'use'),
  (:B, '00000000-0000-7000-8000-000000000b65', 'organization.structure.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :o1, '00000000-0000-7000-8000-000000000a65', true, :o1),
  (:A, '00000000-0000-7000-8000-000000000a62', '00000000-0000-7000-8000-000000000a66', true, '00000000-0000-7000-8000-000000000a62'),
  (:A, '00000000-0000-7000-8000-000000000a64', '00000000-0000-7000-8000-000000000a67', true, '00000000-0000-7000-8000-000000000a64'),
  (:B, '00000000-0000-7000-8000-000000000b61', '00000000-0000-7000-8000-000000000b65', true, '00000000-0000-7000-8000-000000000b61');
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, ip) VALUES
  ('00000000-0000-7000-8000-000000000a71', :A, :o1, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', '198.51.100.61'),
  ('00000000-0000-7000-8000-000000000a72', :A, '00000000-0000-7000-8000-000000000a62', sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL),
  ('00000000-0000-7000-8000-000000000a74', :A, '00000000-0000-7000-8000-000000000a64', sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL),
  ('00000000-0000-7000-8000-000000000b71', :B, '00000000-0000-7000-8000-000000000b61', sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL);

SELECT pg_temp.assert_true(to_regprocedure(:'upd') IS NOT NULL, 'branch update function exists');
CREATE FUNCTION pg_temp.bver(br uuid) RETURNS timestamptz LANGUAGE sql AS $$ SELECT updated_at FROM public.branches WHERE id = br $$;
-- Set a branch's status as the bound user, keeping its other fields.
CREATE FUNCTION pg_temp.set_status(br uuid, st text) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM (SELECT * FROM public.branches WHERE id = br) x,
    LATERAL app.app_update_branch(br, x.updated_at, x.name, x.city, x.state, st) $$;
-- Refusal probe with fixed values, so the call happens even when the row is invisible.
CREATE FUNCTION pg_temp.try_status(br uuid, st text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.assert_fails(format($q$SELECT count(*) FROM app.app_update_branch(%L, now(), 'Name', NULL, NULL, %L)$q$, br, st), 'ACB04', why);
END $$;

-- Privileges: acube_app only reads branches; it cannot create, change or delete them
-- directly. Both functions are granted to acube_app alone.
SELECT pg_temp.assert_true(to_regprocedure(:'crt') IS NOT NULL, 'branch create function exists');
SELECT pg_temp.assert_true(has_table_privilege('acube_app', 'branches', 'SELECT')
  AND NOT has_table_privilege('acube_app', 'branches', 'INSERT, UPDATE, DELETE, TRUNCATE')
  AND NOT has_any_column_privilege('acube_app', 'branches', 'INSERT, UPDATE'), 'acube_app cannot create, change or delete branches directly');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform']) r
    WHERE has_function_privilege(r, :'upd', 'EXECUTE')), 'acube_app', 'roles that can call the branch update');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform']) r
    WHERE has_function_privilege(r, :'crt', 'EXECUTE')), 'acube_app', 'roles that can call the branch create');
-- The create function takes only the contract's BranchCreate fields: no company, status,
-- actor or audit input; owner, definer and fixed search_path as every definer function.
SELECT pg_temp.assert_eq((SELECT array_to_string(proargnames, ',') FROM pg_proc WHERE oid = :'crt'::regprocedure), 'p_code,p_name,p_city,p_state', 'branch create inputs');
SELECT pg_temp.assert_true((SELECT prosecdef AND pg_get_userbyid(proowner) = 'acube_owner' AND proconfig = '{"search_path=pg_catalog, pg_temp"}'
    AND prosrc !~* '\mexecute\M' FROM pg_proc WHERE oid = :'crt'::regprocedure), 'branch create: owner, definer, fixed search path, no dynamic SQL');
SELECT pg_temp.assert_eq((SELECT string_agg(a, ',' ORDER BY a) FROM pg_proc p, unnest(p.proargnames, p.proargmodes) AS x(a, m)
    WHERE p.oid = :'upd'::regprocedure AND m = 'i' AND a ~ 'tenant|user|code|actor'), NULL::text, 'branch update inputs naming a company, user, code or actor');
SELECT pg_temp.assert_eq((SELECT string_agg(proname, ',') FROM pg_proc WHERE oid = :'upd'::regprocedure
    AND (prosrc ~* '\mexecute\M' OR prosrc ~* '\mformat\s*\(')), NULL::text, 'dynamic SQL in the branch update');

-- Direct write paths, as an employee without a role and as an organization admin alike.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.assert_blocked(format($$UPDATE branches SET status = 'inactive' WHERE id = %L$$, :hq), 'employee without a role closes a branch with UPDATE');
SELECT pg_temp.assert_blocked(format($$MERGE INTO branches b USING (SELECT %L::uuid AS id) s ON b.id = s.id WHEN MATCHED THEN UPDATE SET status = 'inactive'$$, :hq), 'close a branch with MERGE');
SELECT pg_temp.assert_blocked(format($$MERGE INTO branches b USING (SELECT %L::uuid AS id) s ON b.id = s.id WHEN MATCHED THEN DELETE$$, :hq), 'delete a branch with MERGE');
SELECT pg_temp.assert_blocked(format($$WITH c AS (UPDATE branches SET status = 'inactive' WHERE id = %L RETURNING 1) SELECT count(*) FROM c$$, :hq), 'close a branch with a writable CTE');
SELECT pg_temp.assert_blocked(format($$INSERT INTO branches (tenant_id, code, name) VALUES (%L, 'HQ', 'x') ON CONFLICT (tenant_id, code) DO UPDATE SET status = 'inactive'$$, :A), 'close a branch with INSERT ON CONFLICT');
SELECT pg_temp.assert_blocked(format($$DELETE FROM branches WHERE id = %L$$, :hq), 'delete a branch');
SELECT pg_temp.assert_blocked('TRUNCATE branches CASCADE', 'truncate branches');
SELECT pg_temp.assert_blocked(format($$INSERT INTO branches (tenant_id, code, name, status) VALUES (%L, 'NEWX', 'Closed on arrival', 'inactive')$$, :A), 'create a branch with a chosen status');
SELECT pg_temp.assert_blocked(format($$INSERT INTO branches (tenant_id, code, name) VALUES (%L, 'NEWX', 'Direct insert')$$, :A), 'create a branch with INSERT');
SELECT pg_temp.assert_blocked(format($$WITH c AS (INSERT INTO branches (tenant_id, code, name) VALUES (%L, 'NEWX', 'CTE') RETURNING 1) SELECT count(*) FROM c$$, :A), 'create a branch with a writable CTE');
SELECT pg_temp.assert_blocked(format($$MERGE INTO branches b USING (SELECT 'NEWX' AS code) s ON b.code = s.code WHEN NOT MATCHED THEN INSERT (tenant_id, code, name) VALUES (%L, 'NEWX', 'Merge')$$, :A), 'create a branch with MERGE');
-- COPY FROM STDIN cannot run inside PL/pgSQL; db/tests/two-connection.sh streams one as acube_app.
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT pg_temp.assert_blocked(format($$UPDATE branches SET status = 'inactive' WHERE id = %L$$, :hq), 'organization admin closes a branch with UPDATE');
SELECT pg_temp.assert_blocked(format($$UPDATE branches SET name = 'Renamed' WHERE id = %L$$, :hq), 'organization admin renames a branch with UPDATE');
SELECT pg_temp.assert_blocked(format($$INSERT INTO branches (tenant_id, code, name) VALUES (%L, 'NEWX', 'Direct insert')$$, :A), 'organization admin creates a branch with INSERT');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM branches WHERE code = 'NEWX'), 0::bigint, 'refused direct inserts created nothing');
SELECT pg_temp.assert_eq((SELECT name || ' ' || status FROM branches WHERE id = :hq), 'Head office A active', 'refused direct writes changed nothing');

-- Legitimate creation (createBranch, through the function) and reads: a new branch
-- starts active, in the bound company.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT id AS br9 FROM app.app_create_branch('BR9', 'Branch nine A', 'Pune', 'MH') \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM branches), 2::bigint, 'organization admin reads its company''s branches');
COMMIT;
SELECT pg_temp.assert_eq((SELECT status FROM branches WHERE id = :'br9'), 'active', 'a created branch starts active');

-- Unauthorized branch updates through the function: no binding, no role, an unrelated
-- permission (HR with records.manage and structure.view), a privileged user without
-- two-step, another company's administrator, another company's branch identifier.
SELECT pg_temp.try_status(:hq, 'inactive', 'branch update without a binding');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.try_status(:hq, 'inactive', 'employee without a role deactivates a branch');
COMMIT;
UPDATE branches SET status = 'inactive' WHERE id = :'br9';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.try_status(:'br9', 'active', 'employee without a role reactivates a branch');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.try_status(:'br9', 'active', 'HR without structure.manage reopens a branch');
SELECT pg_temp.try_status(:hq, 'inactive', 'HR without structure.manage closes a branch');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('7', 64)) \gset
SELECT pg_temp.try_status(:hq, 'inactive', 'privileged admin without two-step closes a branch');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('8', 64)) \gset
SELECT pg_temp.try_status(:hq, 'inactive', 'another company''s admin closes a branch');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT pg_temp.try_status(:bhq, 'inactive', 'admin closes another company''s branch by its identifier');
SELECT pg_temp.try_status('00000000-0000-7000-8000-00000000ffff', 'inactive', 'admin updates a branch that does not exist');
COMMIT;
SELECT pg_temp.assert_eq((SELECT string_agg(code || ':' || status, ',' ORDER BY tenant_id, code) FROM branches),
  'BR9:inactive,HQ:active,HQ:active', 'refused updates changed no branch');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'branch.updated'), 0::bigint, 'refused updates wrote no audit event');

-- Legitimate updates by the organization admin: rename, close and reopen, with the
-- current version; stale versions and unknown statuses are refused.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT code AS c, name AS n, city AS ct FROM app.app_update_branch(:hq, pg_temp.bver(:hq), 'Head office', 'Chennai', 'TN', 'active') \gset
COMMIT;
SELECT pg_temp.assert_eq(:'c' || ' ' || :'n' || ' ' || :'ct', 'HQ Head office Chennai', 'admin renames a branch; the code is unchanged');
SELECT pg_temp.assert_eq((SELECT e.actor_type || ' ' || e.actor_user_id || ' ' || e.entity_type || ' ' || e.entity_id || ' ' || host(e.ip) || ' ' || (e.details->'fields')::text || ' ' || (e.details ? 'status_from')::text
    FROM audit_events e WHERE e.action = 'branch.updated'),
  'user ' || :o1 || ' branch ' || :hq || ' 198.51.100.61 ["name", "city", "state"] false', 'branch.updated: bound actor, session address, changed fields');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT pg_temp.bver(:hq) AS v1 \gset
SELECT pg_temp.set_status(:hq, 'inactive') AS n \gset
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_update_branch(%L, %L, 'Head office', NULL, NULL, 'active')$$, :hq, :'v1'), 'ACB06', 'branch update with a stale version');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_update_branch(%L, NULL, 'Head office', NULL, NULL, 'active')$$, :hq), 'ACB06', 'branch update without a version');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_update_branch(%L, pg_temp.bver(%L), 'Head office', NULL, NULL, 'closed')$$, :hq, :hq), '22023', 'unknown branch status');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_update_branch(%L, pg_temp.bver(%L), 'Head office', NULL, NULL, NULL)$$, :hq, :hq), '22023', 'missing branch status');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_update_branch(%L, pg_temp.bver(%L), ' ', NULL, NULL, 'inactive')$$, :hq, :hq), '23514', 'blank branch name');
COMMIT;
SELECT pg_temp.assert_eq((SELECT status FROM branches WHERE id = :hq), 'inactive', 'admin deactivates a branch');
SELECT pg_temp.assert_eq((SELECT (details->>'status_from') || '->' || (details->>'status_to') FROM audit_events WHERE action = 'branch.updated' AND details ? 'status_from'),
  'active->inactive', 'deactivation audited with the status change');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT pg_temp.set_status(:hq, 'active') AS n \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status FROM branches WHERE id = :hq), 'active', 'admin reactivates a branch');
-- A privileged admin with a two-step verified session may update.
UPDATE sessions SET mfa_verified_at = now() WHERE id = '00000000-0000-7000-8000-000000000a74';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('7', 64)) \gset
SELECT pg_temp.set_status(:'br9', 'active') AS n \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status FROM branches WHERE id = :'br9'), 'active', 'privileged admin with two-step reactivates a branch');
SELECT pg_temp.assert_eq((SELECT string_agg(actor_user_id::text, ',' ORDER BY occurred_at, id) FROM audit_events WHERE action = 'branch.updated' AND entity_id = :'br9'),
  '00000000-0000-7000-8000-000000000a64', 'each update audited under its own actor');

-- The application cannot write branch.updated itself (the name is reserved).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT pg_temp.assert_fails(format($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id) VALUES (%L, 'user', %L, 'branch.updated', 'branch', %L)$$, :A, :o1, :hq),
  '42501', 'application writes branch.updated');
COMMIT;

-- Independent review F1: the contract grants organization.structure.manage with scope
-- "all" only (openapi/src/paths/organization.yaml, _structureManage). A grant limited to
-- branches carries no authority to change branches, not even the branch it names.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000a68', :A, 'branchadmin@tenant-a.example', 'Branch admin A', 'active');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000a69', :A, '00000000-0000-7000-8000-000000000a68', '00000000-0000-7000-8000-000000000a65', false, '00000000-0000-7000-8000-000000000a68');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000a69', :'br9');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, '00000000-0000-7000-8000-000000000a68', sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
SELECT count(*) AS n_before FROM audit_events WHERE action = 'branch.updated' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
SELECT pg_temp.try_status(:hq, 'inactive', 'branch-limited structure.manage closes another branch');
SELECT pg_temp.try_status(:'br9', CASE (SELECT status FROM branches WHERE id = :'br9') WHEN 'active' THEN 'inactive' ELSE 'active' END,
  'branch-limited structure.manage changes its own branch');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'branch.updated'), :n_before::bigint, 'branch-limited refusals write no audit event');

-- Gate 1 F3 (owner decision, 2026-12-07): controlled branch creation. Refused (ACB04, no
-- branch, no audit) without a binding, without the permission, for HR with an unrelated
-- permission, for a branch-limited holder (the contract's scope is all only), and for a
-- privileged user before two-step verification.
SELECT count(*) AS c_before FROM branches \gset
SELECT count(*) AS a_before FROM audit_events WHERE action = 'branch.created' \gset
CREATE FUNCTION pg_temp.try_create(code text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.assert_fails(format($q$SELECT count(*) FROM app.app_create_branch(%L, 'New branch', NULL, NULL)$q$, code), 'ACB04', why);
END $$;
SELECT pg_temp.try_create('NEW1', 'branch create without a binding');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.try_create('NEW1', 'employee without a role creates a branch');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.try_create('NEW1', 'HR without structure.manage creates a branch');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
SELECT pg_temp.try_create('NEW1', 'branch-limited structure.manage creates a branch');
COMMIT;
UPDATE sessions SET mfa_verified_at = NULL WHERE id = '00000000-0000-7000-8000-000000000a74';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('7', 64)) \gset
SELECT pg_temp.try_create('NEW1', 'privileged admin without two-step creates a branch');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM branches), :c_before::bigint, 'refused creations created nothing');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'branch.created'), :a_before::bigint, 'refused creations audited nothing');
-- Another company: the company comes only from the binding. B's admin creating code BR9
-- creates it in company B (A's BR9 untouched); A's admin can never place one in B.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('8', 64)) \gset
SELECT tenant_id AS made_in FROM app.app_create_branch('BR9', 'Branch nine B', NULL, NULL) \gset
COMMIT;
SELECT pg_temp.assert_eq(:'made_in'::uuid, :B::uuid, 'B''s admin creates in company B only');
SELECT pg_temp.assert_eq((SELECT string_agg(t.slug, ',' ORDER BY t.slug) FROM branches b JOIN tenants t ON t.id = b.tenant_id WHERE b.code = 'BR9'),
  (SELECT string_agg(slug, ',' ORDER BY slug) FROM tenants WHERE id IN (:A, :B)), 'one BR9 per company');
-- Validation: the contract code pattern (22023), duplicate codes in the company (23505,
-- the contract's 409), blank names (constraint).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT pg_temp.assert_fails($$SELECT count(*) FROM app.app_create_branch('br-lower', 'x', NULL, NULL)$$, '22023', 'lower-case branch code');
SELECT pg_temp.assert_fails($$SELECT count(*) FROM app.app_create_branch(NULL, 'x', NULL, NULL)$$, '22023', 'missing branch code');
SELECT pg_temp.assert_fails($$SELECT count(*) FROM app.app_create_branch('HQ', 'Second head office', NULL, NULL)$$, '23505', 'duplicate branch code in the company');
SELECT pg_temp.assert_fails($$SELECT count(*) FROM app.app_create_branch('NEW2', '  ', NULL, NULL)$$, '23514', 'blank branch name');
-- A legitimate creation: active, in company A, audited under the bound actor.
SELECT id AS br10 FROM app.app_create_branch('BR10', 'Branch ten A', 'Pune', NULL) \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT tenant_id || ' ' || status FROM branches WHERE id = :'br10'), :A || ' active', 'a created branch is active and in the bound company');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || actor_user_id || ' ' || entity_type || ' ' || host(ip) || ' ' || details::text || ' ' || (occurred_at IS NOT NULL AND id IS NOT NULL)::text
    FROM audit_events WHERE action = 'branch.created' AND entity_id = :'br10'),
  'user ' || :o1 || ' branch 198.51.100.61 {} true', 'branch.created: bound actor, session address, database ID and time');
-- The application cannot write branch.created itself (database-written, reserved).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT pg_temp.assert_fails(format($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id) VALUES (%L, 'user', %L, 'branch.created', 'branch', %L)$$, :A, :o1, :hq),
  '42501', 'application writes branch.created');
COMMIT;

-- Independent review L3: the contract's name limit is 200 characters (BranchCreate and
-- BranchPatch); the 00003 constraint trims before measuring, so both functions check it.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_create_branch('LONG', %L, NULL, NULL)$$, repeat('n', 200) || '   '), '22023', 'branch name over 200 characters (create)');
SELECT pg_temp.assert_fails(format($$SELECT count(*) FROM app.app_update_branch(%L, (SELECT updated_at FROM branches WHERE id = %L), %L, NULL, NULL, 'active')$$,
  :'br10', :'br10', repeat('n', 200) || '   '), '22023', 'branch name over 200 characters (update)');
SELECT count(*) AS ok200 FROM app.app_create_branch('LONG', repeat('n', 200), NULL, NULL) \gset
COMMIT;
