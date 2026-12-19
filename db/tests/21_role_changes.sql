-- Prompt 06 migration 00009, unit D4: editing a role through role-change requests (design
-- v16 sections 11.5 D-2, D-3, D-5, D-8; 11.7 "After activation"; 11.9 D-12; 11.12 A, B, H;
-- 11.13; Stage D proposal r5 Part A (A1-A8), D.8, E.2, F; decisions IMP-012, IMP-013).
-- * admin_request_role_change(role, expected_version, proposed): use of access.roles.assign
--   through an all-branch grant (A2, D-12); not a holder of the role (D-2); may_assign for
--   every changed pair's code (D-8); an active admin-equivalent user remains (D-3); the
--   expected version is the role's current one (ACB06); a set equal to the current one is a
--   conflict. Triggers A (a holder becomes admin-equivalent), B (adds a sensitive
--   may_assign) and C (adds a sensitive use) make it pending; otherwise it applies at once.
-- * admin_approve_role_change(request, base_version): approver rules (r5 A4-2); version
--   binding (ACB06; the A8 safety net invalidates and commits); requester re-checks; the
--   change applies atomically and invalidates every other open request for the role.
-- * admin_reject_role_change (same eligibility, reason 1-500) and admin_cancel_role_change
--   (the requester only, else ACB04).
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set radm '''00000000-0000-7000-8000-000000000201'''
\set rop '''00000000-0000-7000-8000-000000000202'''
\set rnar '''00000000-0000-7000-8000-000000000203'''
\set rdir '''00000000-0000-7000-8000-000000000204'''
\set rpart '''00000000-0000-7000-8000-000000000205'''
\set rempty '''00000000-0000-7000-8000-000000000206'''
\set radm3 '''00000000-0000-7000-8000-000000000207'''
\set rb '''00000000-0000-7000-8000-000000000208'''
\set adm1 '''00000000-0000-7000-8000-000000000211'''
\set adm2 '''00000000-0000-7000-8000-000000000212'''
\set adm3 '''00000000-0000-7000-8000-000000000213'''
\set brop '''00000000-0000-7000-8000-000000000214'''
\set nar '''00000000-0000-7000-8000-000000000215'''
\set t1 '''00000000-0000-7000-8000-000000000216'''
\set t2 '''00000000-0000-7000-8000-000000000217'''

-- adm1, adm2: admin-equivalent through radm. adm3: admin-equivalent through radm3 and also
-- holds rdir. brop: radm's codes for head office only (A2). nar: use of users.manage and
-- access.roles.assign for all branches, may_assign of the directory code and users.manage
-- only. t1 holds rdir; t2 holds rpart (every may_assign and use of users.manage, but no use
-- of access.roles.assign: adding it makes t2 admin-equivalent, Trigger A). rempty has no
-- rows and no holders. rb is company B's.
INSERT INTO roles (id, tenant_id, key, name) VALUES
  (:radm, :A, 'admin_like', 'Admin like'), (:rop, :A, 'branch_operator', 'Branch operator'),
  (:rnar, :A, 'narrow_admin', 'Narrow admin'), (:rdir, :A, 'directory', 'Directory'),
  (:rpart, :A, 'partial_admin', 'Partial admin'), (:rempty, :A, 'empty_role', 'Empty role'),
  (:radm3, :A, 'admin_three', 'Admin three'), (:rb, :B, 'b_role', 'B role');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :A::uuid, r.id, pc.code, 'may_assign' FROM app.permission_codes pc, (VALUES (:radm::uuid), (:rop::uuid), (:rpart::uuid), (:radm3::uuid)) r (id) WHERE pc.scope = 'tenant'
  UNION ALL SELECT :A::uuid, r.id, c.code, 'use' FROM (VALUES (:radm::uuid), (:rop::uuid), (:rnar::uuid), (:radm3::uuid)) r (id), (VALUES ('users.manage'), ('access.roles.assign')) c (code)
  UNION ALL VALUES (:A::uuid, :rnar::uuid, 'employees.directory.view', 'may_assign'), (:A::uuid, :rnar::uuid, 'users.manage', 'may_assign'),
                   (:A::uuid, :rdir::uuid, 'employees.directory.view', 'use'), (:A::uuid, :rpart::uuid, 'users.manage', 'use'),
                   (:B::uuid, :rb::uuid, 'employees.directory.view', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:adm1, :A, 'adm1@tenant-a.example', 'Admin one', 'active'), (:adm2, :A, 'adm2@tenant-a.example', 'Admin two', 'active'),
  (:adm3, :A, 'adm3@tenant-a.example', 'Admin three', 'active'), (:brop, :A, 'brop@tenant-a.example', 'Branch operator', 'active'),
  (:nar, :A, 'nar@tenant-a.example', 'Narrow', 'active'), (:t1, :A, 't1@tenant-a.example', 'Target one', 'active'),
  (:t2, :A, 't2@tenant-a.example', 'Target two', 'active');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000221', :A, :adm1, :radm, true, :adm1), ('00000000-0000-7000-8000-000000000222', :A, :adm2, :radm, true, :adm1),
  ('00000000-0000-7000-8000-000000000223', :A, :adm3, :radm3, true, :adm1), ('00000000-0000-7000-8000-000000000224', :A, :adm3, :rdir, true, :adm1),
  ('00000000-0000-7000-8000-000000000225', :A, :brop, :rop, false, :adm1), ('00000000-0000-7000-8000-000000000226', :A, :nar, :rnar, true, :adm1),
  ('00000000-0000-7000-8000-000000000227', :A, :t1, :rdir, true, :adm1), ('00000000-0000-7000-8000-000000000228', :A, :t2, :rpart, true, :adm1);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000225', :hq);
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT s.id::uuid, :A, s.u::uuid, sha256(convert_to(repeat(s.tok, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours',
       CASE WHEN s.verified THEN now() END
  FROM (VALUES ('00000000-0000-7000-8000-000000000231', :adm1, 'c1', true), ('00000000-0000-7000-8000-000000000232', :adm1, 'c2', false),
               ('00000000-0000-7000-8000-000000000233', :adm2, 'c3', true), ('00000000-0000-7000-8000-000000000234', :adm3, 'c4', true),
               ('00000000-0000-7000-8000-000000000235', :brop, 'c5', true), ('00000000-0000-7000-8000-000000000236', :nar, 'c6', true),
               ('00000000-0000-7000-8000-000000000237', :t1, 'c7', true), ('00000000-0000-7000-8000-000000000238', :adm2, 'c8', false)) s (id, u, tok, verified);

CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-') || '/' || CASE WHEN o.result_id IS NULL THEN '-' ELSE 'id' END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;
CREATE FUNCTION pg_temp.recipients(p_type text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(n.recipient_user_id::text, ',' ORDER BY n.recipient_user_id), '') FROM public.notifications n WHERE n.notification_type = p_type
$$;
CREATE FUNCTION pg_temp.ids(p uuid[]) RETURNS text LANGUAGE sql AS $$
  SELECT array_to_string(ARRAY(SELECT x FROM unnest(p) x ORDER BY x), ',')
$$;
CREATE FUNCTION pg_temp.last_details(p_action text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT details FROM public.audit_events WHERE action = p_action ORDER BY id DESC LIMIT 1
$$;
CREATE FUNCTION pg_temp.ver(p_role uuid) RETURNS bigint LANGUAGE sql AS $$ SELECT permission_version FROM public.roles WHERE id = p_role $$;
CREATE FUNCTION pg_temp.pairs(p_role uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('code', permission_code, 'kind', grant_kind) ORDER BY permission_code COLLATE "C", grant_kind COLLATE "C"), '[]')
    FROM public.role_permissions WHERE role_id = p_role
$$;

\set dir_use '{"code": "employees.directory.view", "kind": "use"}'
\set dir_may '{"code": "employees.directory.view", "kind": "may_assign"}'
\set rec_use '{"code": "employees.records.view", "kind": "use"}'
\set rec_may '{"code": "employees.records.view", "kind": "may_assign"}'
\set ara_use '{"code": "access.roles.assign", "kind": "use"}'
\set um_use '{"code": "users.manage", "kind": "use"}'

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT string_agg(column_name || ' ' || data_type || ' ' || is_nullable, ',' ORDER BY ordinal_position)
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'role_change_requests'),
  'id uuid NO,tenant_id uuid NO,role_id uuid NO,base_permission_version bigint NO,proposed jsonb NO,added jsonb NO,removed jsonb NO,'
  'triggers ARRAY NO,requested_by uuid NO,requested_at timestamp with time zone NO,status text NO,decided_by uuid YES,'
  'decided_at timestamp with time zone YES,decision_reason text YES,invalidation_cause text YES',
  'role_change_requests columns');
SELECT pg_temp.assert_true((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.role_change_requests'::regclass), 'role_change_requests has row-level security');
SELECT pg_temp.assert_eq((SELECT string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants
  WHERE table_name = 'role_change_requests' AND grantee IN ('acube_app', 'acube_auth', 'acube_platform')), 'SELECT', 'runtime privileges on role_change_requests');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.database_audit_actions WHERE action IN ('role_change.requested', 'role_change.applied',
  'role_change.rejected', 'role_change.cancelled', 'role_change.invalidated')), 5::bigint, 'role change event names are reserved');

-- ---------------------------------------------------------------------------
-- Parameters (22023), scope (ACB04) and version (ACB06)
-- ---------------------------------------------------------------------------
SELECT pg_temp.ver(:rdir) AS vdir \gset
SELECT jsonb_build_array(jsonb_build_object('code', code, 'kind', 'use'))::text AS platform_set FROM app.permission_codes WHERE scope = 'platform' ORDER BY code LIMIT 1 \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rdir, :vdir, '{"code": "users.manage"}'), '22023', 'proposed is not an array');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rdir, :vdir, '[{"code": "users.manage"}]'), '22023', 'a pair without kind');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rdir, :vdir, '[{"code": "users.manage", "kind": "use", "scope": "all"}]'), '22023', 'a pair with another key');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rdir, :vdir, '[{"code": "users.manage", "kind": "own"}]'), '22023', 'an unknown kind');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rdir, :vdir, '[{"code": "users.nothing", "kind": "use"}]'), '22023', 'an unknown code');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rdir, :vdir, :'platform_set'), '22023', 'a platform code');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rdir, :vdir, '[' || :'dir_use' || ',' || :'dir_use' || ']'), '22023', 'a duplicate pair');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, NULL)', :rdir, :vdir), '22023', 'a null set');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rb, 1, '[]'), 'ACB04', 'a role of another company');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rdir, :vdir + 1, '[' || :'dir_use' || ',' || :'dir_may' || ']'), 'ACB06', 'a stale expected version');
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, NULL, %L)', :rdir, '[]'), 'ACB06', 'a missing expected version');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c7', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rdir, :vdir, '[]'), 'ACB04', 'a caller without access.roles.assign');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action LIKE 'role_change.%' OR action = 'user.action_refused'), 0::bigint, 'failed calls write nothing');

-- ---------------------------------------------------------------------------
-- Recorded refusals (r5 F.2): role-level, so target_user_id is null
-- ---------------------------------------------------------------------------
SELECT pg_temp.ver(:radm) AS vadm \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT pg_temp.res(app.admin_request_role_change(:radm, :vadm, pg_temp.pairs(:radm) - 0)) AS f1 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c5', 32)) \gset
SELECT pg_temp.res(app.admin_request_role_change(:rdir, :vdir, ('[' || :'dir_use' || ',' || :'dir_may' || ']')::jsonb)) AS f2 \gset
COMMIT;
-- adm3 is disabled for these two calls, so radm's holders are the only admin-equivalent users.
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :adm3;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c6', 32)) \gset
SELECT pg_temp.res(app.admin_request_role_change(:rdir, :vdir, ('[' || :'dir_use' || ',' || :'rec_use' || ']')::jsonb)) AS f3 \gset
-- nar may assign users.manage and does not hold radm, but removing its use from radm leaves
-- no active admin-equivalent user (D-3).
SELECT pg_temp.res(app.admin_request_role_change(:radm, :vadm,
  (SELECT jsonb_agg(e) FROM jsonb_array_elements(pg_temp.pairs(:radm)) e WHERE e <> :'um_use'::jsonb))) AS f4 \gset
COMMIT;
UPDATE users SET status = 'active', disabled_at = NULL WHERE id = :adm3;
SELECT pg_temp.assert_eq(:'f1'::text || ' ' || :'f2' || ' ' || :'f3' || ' ' || :'f4',
  'refused/delegation_self/- refused/delegation_branch_scope/- refused/delegation_missing_may_assign/- refused/delegation_last_admin/-',
  'D-2, D-12 (A2), D-8, D-3');
SELECT pg_temp.assert_eq((SELECT string_agg(details::text, ' ' ORDER BY id) FROM audit_events WHERE action = 'user.action_refused'),
  (SELECT string_agg(jsonb_build_object('operation', 'admin_request_role_change', 'reason_code', r.reason, 'target_user_id', NULL,
     'role_id', r.role, 'request_id', NULL)::text, ' ' ORDER BY r.n)
     FROM (VALUES (1, 'delegation_self', :radm::uuid), (2, 'delegation_branch_scope', :rdir::uuid), (3, 'delegation_missing_may_assign', :rdir::uuid),
                  (4, 'delegation_last_admin', :radm::uuid)) r (n, reason, role)),
  'refusal details name the role, not a target');
SELECT pg_temp.assert_eq((SELECT count(DISTINCT entity_type || ':' || entity_id) FROM audit_events WHERE action = 'user.action_refused' AND entity_type = 'role'), 2::bigint,
  'refusals are recorded against the role');
SELECT pg_temp.assert_eq(pg_temp.ver(:radm) || ' ' || pg_temp.ver(:rdir), :vadm || ' ' || :vdir, 'refused requests change no role');

-- ---------------------------------------------------------------------------
-- Applied at once: non-sensitive additions and removals (r5 A3)
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT pg_temp.res(app.admin_request_role_change(:rdir, :vdir, pg_temp.pairs(:rdir))) AS c1 \gset
SELECT pg_temp.res(app.admin_request_role_change(:rdir, :vdir, ('[' || :'dir_may' || ',' || :'dir_use' || ']')::jsonb)) AS a1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'c1'::text || ' ' || :'a1', 'conflict/no_change/- done/-/id', 'an unchanged set is a conflict; a non-sensitive addition applies at once');
SELECT pg_temp.assert_eq(pg_temp.pairs(:rdir), ('[' || :'dir_may' || ',' || :'dir_use' || ']')::jsonb, 'the new set is in force');
SELECT pg_temp.ver(:rdir) AS vdir2 \gset
SELECT pg_temp.assert_true(:vdir2 > :vdir, 'the version rose');
SELECT pg_temp.assert_eq(pg_temp.last_details('role_change.applied'),
  jsonb_build_object('request_id', NULL, 'approved_by', NULL, 'old_version', :vdir, 'new_version', :vdir2,
    'codes_before', ('[' || :'dir_use' || ']')::jsonb, 'codes_after', ('[' || :'dir_may' || ',' || :'dir_use' || ']')::jsonb,
    'invalidated_request_ids', '[]'::jsonb), 'role_change.applied details (applied at once)');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || actor_user_id || ' ' || entity_type || ' ' || entity_id FROM audit_events
  WHERE action = 'role_change.applied' ORDER BY id DESC LIMIT 1), 'user ' || :adm1 || ' role ' || :rdir, 'applied by the bound user, against the role');
SELECT pg_temp.assert_eq(pg_temp.recipients('security.access_removed'), '', 'an addition removes no access');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT pg_temp.res(app.admin_request_role_change(:rdir, :vdir2, ('[' || :'dir_use' || ']')::jsonb)) AS a2 \gset
COMMIT;
SELECT pg_temp.ver(:rdir) AS vdir3 \gset
SELECT pg_temp.assert_eq(:'a2'::text || ' ' || pg_temp.pairs(:rdir)::text, 'done/-/id ' || ('[' || :'dir_use' || ']')::jsonb::text, 'a removal applies at once');
SELECT pg_temp.assert_eq(pg_temp.recipients('security.access_removed'), pg_temp.ids(ARRAY[:adm1, :adm2, :adm3]::uuid[]), 'rights removed: the admins are told (r5 E.2 #3)');

-- ---------------------------------------------------------------------------
-- Gated: Triggers A, B, C; the old set stays in force while pending
-- ---------------------------------------------------------------------------
SELECT pg_temp.ver(:rpart) AS vpart \gset
SELECT pg_temp.ver(:rempty) AS vempty \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c2', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_request_role_change(%L, %s, %L)', :rdir, :vdir3, '[' || :'dir_use' || ',' || :'rec_use' || ']'),
  'ACB04', 'a gated request from an unverified session');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
-- C, mixed: adds sensitive use and removes the directory use; one all-or-nothing request.
SELECT pg_temp.res(app.admin_request_role_change(:rdir, :vdir3, ('[' || :'rec_use' || ']')::jsonb)) AS p1 \gset
-- B, on a role with no holders.
SELECT pg_temp.res(app.admin_request_role_change(:rempty, :vempty, ('[' || :'rec_may' || ']')::jsonb)) AS p2 \gset
-- A: t2 becomes admin-equivalent (access.roles.assign is not sensitive).
SELECT pg_temp.res(app.admin_request_role_change(:rpart, :vpart, pg_temp.pairs(:rpart) || :'ara_use'::jsonb)) AS p3 \gset
-- A second open request for rdir is allowed (r5 A8).
SELECT pg_temp.res(app.admin_request_role_change(:rdir, :vdir3, ('[' || :'dir_use' || ',' || :'rec_use' || ']')::jsonb)) AS p4 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'p1'::text || ' ' || :'p2' || ' ' || :'p3' || ' ' || :'p4', 'pending/-/id pending/-/id pending/-/id pending/-/id', 'gated edits are pending');
SELECT id AS q1 FROM role_change_requests WHERE role_id = :rdir AND proposed = ('[' || :'rec_use' || ']')::jsonb \gset
SELECT id AS q2 FROM role_change_requests WHERE role_id = :rempty \gset
SELECT id AS q3 FROM role_change_requests WHERE role_id = :rpart \gset
SELECT id AS q4 FROM role_change_requests WHERE role_id = :rdir AND id <> :'q1' \gset
SELECT pg_temp.assert_eq((SELECT string_agg(array_to_string(triggers, ''), ' ' ORDER BY x.n) FROM role_change_requests r
  JOIN (VALUES (1, :'q1'::uuid), (2, :'q2'::uuid), (3, :'q3'::uuid)) x (n, id) ON x.id = r.id), 'C B AC', 'Triggers C, B (no holders), A and C (users and role management are sensitive, D-02b)');
SELECT pg_temp.assert_eq(pg_temp.pairs(:rdir)::text || ' ' || pg_temp.ver(:rdir), ('[' || :'dir_use' || ']')::jsonb::text || ' ' || :vdir3,
  'the old set stays in force while the request is pending');
SELECT pg_temp.assert_eq((SELECT proposed::text || ' ' || added::text || ' ' || removed::text || ' ' || base_permission_version || ' ' || status
  FROM role_change_requests WHERE id = :'q1'),
  ('[' || :'rec_use' || ']')::jsonb::text || ' ' || ('[' || :'rec_use' || ']')::jsonb::text || ' ' || ('[' || :'dir_use' || ']')::jsonb::text || ' ' || :vdir3 || ' pending',
  'request snapshot');
SELECT pg_temp.assert_eq((SELECT details FROM audit_events WHERE action = 'role_change.requested' AND details->>'request_id' = :'q1'),
  jsonb_build_object('request_id', :'q1'::uuid, 'base_permission_version', :vdir3, 'added', ('[' || :'rec_use' || ']')::jsonb,
    'removed', ('[' || :'dir_use' || ']')::jsonb, 'triggers', '["C"]'::jsonb, 'affected_user_count', 2), 'role_change.requested details (holders t1 and adm3)');
SELECT pg_temp.assert_eq((SELECT (details->>'affected_user_count') || ' ' || entity_type || ' ' || entity_id FROM audit_events
  WHERE action = 'role_change.requested' AND details->>'request_id' = :'q2'), '0 role ' || :rempty, 'no holders: count 0, against the role');
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT recipient_user_id::text, ',') FROM notifications WHERE notification_type = 'security.approval_requested'),
  pg_temp.ids(ARRAY[:adm2, :adm3]::uuid[]), 'approval requested: admins other than the requester');

-- ---------------------------------------------------------------------------
-- Decisions: approver rules, version binding, approval
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q1', :vdir3)) AS d1 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c6', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q1', :vdir3)) AS d2 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c4', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q1', :vdir3)) AS d3 \gset
SELECT pg_temp.res(app.admin_reject_role_change(:'q1', 'No')) AS d4 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c8', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q2', :vempty)) AS d5 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'d1'::text || ' ' || :'d2' || ' ' || :'d3' || ' ' || :'d4' || ' ' || :'d5',
  'refused/approver_ineligible/- refused/approver_ineligible/- refused/approver_ineligible/- refused/approver_ineligible/- refused/approver_ineligible/-',
  'the requester, a non-admin, a holder of the role (approve and reject), and an unverified session may not decide');
SELECT pg_temp.assert_eq(pg_temp.last_details('user.action_refused'),
  jsonb_build_object('operation', 'admin_approve_role_change', 'reason_code', 'approver_ineligible', 'target_user_id', NULL, 'role_id', :rempty::uuid, 'request_id', :'q2'::uuid),
  'approver refusal details name the request');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c3', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_approve_role_change(%L, %s)', :'q1', :vdir3 + 1), 'ACB06', 'a stale caller version');
SELECT pg_temp.assert_fails(format('SELECT app.admin_approve_role_change(%L, %s)', '00000000-0000-7000-8000-0000000002ff', :vdir3), 'ACB04', 'an unknown request');
COMMIT;
SELECT pg_temp.assert_eq((SELECT status FROM role_change_requests WHERE id = :'q1'), 'pending', 'a stale caller version leaves the request pending');
DELETE FROM notifications;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q1', :vdir3)) AS ok1 \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q1', :vdir3)) AS ok2 \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q4', :vdir3)) AS ok3 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ok1'::text || ' ' || :'ok2' || ' ' || :'ok3', 'done/-/id conflict/already_decided/- conflict/request_invalidated/-',
  'approve; approve again; approve the request invalidated by the first approval');
SELECT pg_temp.ver(:rdir) AS vdir4 \gset
SELECT pg_temp.assert_eq(pg_temp.pairs(:rdir), ('[' || :'rec_use' || ']')::jsonb, 'the approved set is in force');
SELECT pg_temp.assert_eq((SELECT status || ' ' || decided_by FROM role_change_requests WHERE id = :'q1'), 'approved ' || :adm2, 'request approved by adm2');
SELECT pg_temp.assert_eq((SELECT status || ':' || invalidation_cause || ':' || coalesce(decided_by::text, 'null') FROM role_change_requests WHERE id = :'q4'),
  'invalidated:other_request_approved:null', 'the other open request was invalidated');
SELECT pg_temp.assert_eq((SELECT details::text || ' ' || actor_type || ' ' || actor_user_id FROM audit_events WHERE action = 'role_change.invalidated'),
  jsonb_build_object('request_id', :'q4'::uuid, 'cause', 'other_request_approved')::text || ' user ' || :adm2, 'role_change.invalidated by the approving call');
SELECT pg_temp.assert_eq(pg_temp.last_details('role_change.applied'),
  jsonb_build_object('request_id', :'q1'::uuid, 'approved_by', :adm2::uuid, 'old_version', :vdir3, 'new_version', :vdir4,
    'codes_before', ('[' || :'dir_use' || ']')::jsonb, 'codes_after', ('[' || :'rec_use' || ']')::jsonb,
    'invalidated_request_ids', jsonb_build_array(:'q4'::uuid),
    -- D-07 (3), 00111: the role's holders counted at approval.
    'affected_user_count', (SELECT count(DISTINCT ur.user_id) FROM user_roles ur JOIN role_change_requests q ON q.role_id = ur.role_id WHERE q.id = :'q1')),
  'role_change.applied details (on approval)');
SELECT pg_temp.assert_eq(pg_temp.recipients('security.approval_decided'), :adm1::text, 'approval decided: the requester (r5 E.2 #2)');
SELECT pg_temp.assert_eq(pg_temp.recipients('security.access_removed'), pg_temp.ids(ARRAY[:adm1, :adm2, :adm3]::uuid[]), 'the approved set removed a right');

-- ---------------------------------------------------------------------------
-- Reject and cancel
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c3', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_reject_role_change(%L, %L)', :'q2', '   '), '22023', 'a blank reason');
SELECT pg_temp.assert_fails(format('SELECT app.admin_reject_role_change(%L, %L)', :'q2', repeat('x', 501)), '22023', 'a reason over 500 characters');
SELECT pg_temp.assert_fails(format('SELECT app.admin_reject_role_change(%L, %L)', :'q2', 'bad' || chr(1)), '22023', 'a control character');
SELECT pg_temp.res(app.admin_reject_role_change(:'q2', 'Not needed' || chr(10) || 'yet')) AS r1 \gset
SELECT pg_temp.res(app.admin_reject_role_change(:'q2', 'Again')) AS r2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'r1'::text || ' ' || :'r2', 'done/-/id conflict/already_decided/-', 'reject (a line feed is allowed); reject again');
SELECT pg_temp.assert_eq(pg_temp.last_details('role_change.rejected'), jsonb_build_object('request_id', :'q2'::uuid, 'reason', 'Not needed' || chr(10) || 'yet'),
  'role_change.rejected details');
SELECT pg_temp.assert_eq((SELECT status || ' ' || decided_by || ' ' || decision_reason FROM role_change_requests WHERE id = :'q2'),
  'rejected ' || :adm2 || ' Not needed' || chr(10) || 'yet', 'rejected request');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c3', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_cancel_role_change(%L)', :'q3'), 'ACB04', 'only the requester may cancel');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c1', 32)) \gset
SELECT pg_temp.res(app.admin_cancel_role_change(:'q3')) AS x1 \gset
SELECT pg_temp.res(app.admin_cancel_role_change(:'q3')) AS x2 \gset
SELECT pg_temp.res(app.admin_cancel_role_change(:'q4')) AS x3 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'x1'::text || ' ' || :'x2' || ' ' || :'x3', 'done/-/id conflict/already_decided/- conflict/request_invalidated/-', 'cancel; again; an invalidated one');
SELECT pg_temp.assert_eq((SELECT status || ':' || coalesce(decided_by::text, 'null') FROM role_change_requests WHERE id = :'q3'), 'cancelled:null', 'a cancelled request has no decider');
SELECT pg_temp.assert_eq(pg_temp.last_details('role_change.cancelled'), jsonb_build_object('request_id', :'q3'::uuid), 'role_change.cancelled details');
SELECT pg_temp.assert_eq(pg_temp.ver(:rpart), :vpart::bigint, 'a cancelled request changes nothing');

-- Immutability (ACB05).
SELECT pg_temp.assert_fails(format('UPDATE role_change_requests SET proposed = %L WHERE id = %L', '[]', :'q3'), 'ACB05', 'a decided request is immutable');
SELECT pg_temp.assert_fails(format('UPDATE role_change_requests SET status = %L WHERE id = %L', 'pending', :'q2'), 'ACB05', 'a request cannot be reopened');
SELECT pg_temp.assert_fails(format('DELETE FROM role_change_requests WHERE id = %L', :'q2'), 'ACB05', 'a request cannot be deleted');

-- ---------------------------------------------------------------------------
-- Invalidation: direct role changes, the A8 safety net, requester re-checks
-- ---------------------------------------------------------------------------
SELECT pg_temp.ver(:rempty) AS vempty \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c4', 32)) \gset
SELECT pg_temp.res(app.admin_request_role_change(:rempty, :vempty, ('[' || :'rec_use' || ']')::jsonb)) AS n1 \gset
COMMIT;
SELECT id AS q5 FROM role_change_requests WHERE role_id = :rempty AND status = 'pending' \gset
-- A migration-style direct change invalidates it (11.12 H; actor system).
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :rempty, 'employees.directory.view', 'use');
SELECT pg_temp.assert_eq((SELECT status || ':' || invalidation_cause FROM role_change_requests WHERE id = :'q5'), 'invalidated:version_changed', 'a direct change invalidates');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || details::text FROM audit_events WHERE action = 'role_change.invalidated' ORDER BY id DESC LIMIT 1),
  'system ' || jsonb_build_object('request_id', :'q5'::uuid, 'cause', 'version_changed')::text, 'system invalidation');
-- The A8 safety net: a version change that somehow did not invalidate (simulated by
-- disabling the trigger for one statement) is caught at approval, and the invalidation is
-- committed with the result.
SELECT pg_temp.ver(:rempty) AS vempty \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c4', 32)) \gset
SELECT pg_temp.res(app.admin_request_role_change(:rempty, :vempty, pg_temp.pairs(:rempty) || :'rec_use'::jsonb)) AS n2 \gset
COMMIT;
SELECT id AS q6 FROM role_change_requests WHERE role_id = :rempty AND status = 'pending' \gset
ALTER TABLE role_permissions DISABLE TRIGGER y_invalidate_requests_del;
DELETE FROM role_permissions WHERE role_id = :rempty;
ALTER TABLE role_permissions ENABLE TRIGGER y_invalidate_requests_del;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q6', :vempty)) AS n3 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'n3'::text || ' ' || (SELECT status || ':' || invalidation_cause FROM role_change_requests WHERE id = :'q6'),
  'invalidated/-/id invalidated:version_changed', 'the safety net invalidates and commits');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || actor_user_id FROM audit_events WHERE action = 'role_change.invalidated' ORDER BY id DESC LIMIT 1),
  'user ' || :adm2, 'written by the approving call');
SELECT pg_temp.assert_eq(pg_temp.pairs(:rempty), '[]'::jsonb, 'nothing applied');

-- Requester re-checks at approval: a requester whose grant is now branch-limited is a D-12
-- refusal; a requester without may_assign for a changed code is a D-8 refusal; a disabled
-- requester invalidates the request (requester_not_entitled). D-3 cannot fail at approval:
-- the approver is an active admin-equivalent user who does not hold the role.
SELECT pg_temp.ver(:rempty) AS vempty \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c4', 32)) \gset
SELECT pg_temp.res(app.admin_request_role_change(:rempty, :vempty, ('[' || :'rec_use' || ']')::jsonb)) AS n4 \gset
COMMIT;
SELECT id AS q7 FROM role_change_requests WHERE role_id = :rempty AND status = 'pending' \gset
UPDATE user_roles SET all_branches = false WHERE id = '00000000-0000-7000-8000-000000000223';
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000223', :hq);
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q7', :vempty)) AS n5 \gset
COMMIT;
DELETE FROM user_role_branches WHERE user_role_id = '00000000-0000-7000-8000-000000000223';
UPDATE user_roles SET all_branches = true WHERE id = '00000000-0000-7000-8000-000000000223';
-- adm3 loses may_assign of the records code (radm3 is adm3's alone); the change invalidates
-- no rempty request, because radm3 is a different role.
DELETE FROM role_permissions WHERE role_id = :radm3 AND permission_code = 'employees.records.view' AND grant_kind = 'may_assign';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q7', :vempty)) AS n6 \gset
COMMIT;
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :radm3, 'employees.records.view', 'may_assign');
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :adm3;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c3', 32)) \gset
SELECT pg_temp.res(app.admin_approve_role_change(:'q7', :vempty)) AS n7 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'n5'::text || ' ' || :'n6' || ' ' || :'n7', 'refused/delegation_branch_scope/- refused/delegation_missing_may_assign/- invalidated/-/id',
  'requester re-checks: D-12, D-8, entitlement');
SELECT pg_temp.assert_eq((SELECT status || ':' || invalidation_cause FROM role_change_requests WHERE id = :'q7'), 'invalidated:requester_not_entitled',
  'a disabled requester invalidates the request');
SELECT pg_temp.assert_eq(pg_temp.pairs(:rempty), '[]'::jsonb, 'no re-check failure applied anything');
