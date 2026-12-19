-- IMP-218 (KL-75; RBAC-003; design 04-04; v16 11.12): app.list_role_change_requests, the read behind
-- Users & roles > Security requests for role changes. Needs access.roles.assign (ACB04); the bound
-- company only; pending or all; what is added and removed; the role's current version; the viewer
-- facts may_decide (admin-equivalent, verified session, not the requester, not a holder of the
-- role), may_cancel (requester, pending) and viewer_role (requester, holder, other). Fixture as in
-- 115_role_grant_request_list.sql.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set brx '''00000000-0000-7000-8000-000000000109'''
\set radm '''00000000-0000-7000-8000-000000000101'''
\set rop '''00000000-0000-7000-8000-000000000102'''
\set rnar '''00000000-0000-7000-8000-000000000103'''
\set rdir '''00000000-0000-7000-8000-000000000104'''
\set rsen '''00000000-0000-7000-8000-000000000105'''
\set rmsen '''00000000-0000-7000-8000-000000000106'''
\set adm1 '''00000000-0000-7000-8000-000000000111'''
\set adm2 '''00000000-0000-7000-8000-000000000112'''
\set brop '''00000000-0000-7000-8000-000000000113'''
\set nar '''00000000-0000-7000-8000-000000000114'''
\set t1 '''00000000-0000-7000-8000-000000000115'''
\set t2 '''00000000-0000-7000-8000-000000000116'''
\set t3 '''00000000-0000-7000-8000-000000000117'''
\set t4 '''00000000-0000-7000-8000-000000000118'''

-- adm1 and adm2: admin-equivalent. brop: the same codes for head office only (D-12). nar:
-- may assign only the directory code. rsen holds a sensitive use code (Trigger C); rmsen
-- holds may_assign of a sensitive code (Trigger B); radm makes its holder admin-equivalent
-- and holds sensitive may_assign (Triggers A and B).
INSERT INTO branches (id, tenant_id, code, name) VALUES (:brx, :A, 'BRX', 'Branch X');
INSERT INTO roles (id, tenant_id, key, name) VALUES
  (:radm, :A, 'admin_like', 'Admin like'), (:rop, :A, 'branch_operator', 'Branch operator'),
  (:rnar, :A, 'narrow_admin', 'Narrow admin'), (:rdir, :A, 'directory', 'Directory'),
  (:rsen, :A, 'records_viewer', 'Records viewer'), (:rmsen, :A, 'records_assigner', 'Records assigner');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :A::uuid, r.id, pc.code, 'may_assign' FROM app.permission_codes pc, (VALUES (:radm::uuid), (:rop::uuid)) r (id) WHERE pc.scope = 'tenant'
  UNION ALL SELECT :A::uuid, r.id, c.code, 'use' FROM (VALUES (:radm::uuid), (:rop::uuid), (:rnar::uuid)) r (id), (VALUES ('users.manage'), ('access.roles.assign')) c (code)
  UNION ALL VALUES (:A::uuid, :rnar::uuid, 'employees.directory.view', 'may_assign'), (:A::uuid, :rdir::uuid, 'employees.directory.view', 'use'),
                   (:A::uuid, :rsen::uuid, 'employees.records.view', 'use'), (:A::uuid, :rmsen::uuid, 'employees.records.view', 'may_assign');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:adm1, :A, 'adm1@tenant-a.example', 'Admin one', 'active'), (:adm2, :A, 'adm2@tenant-a.example', 'Admin two', 'active'),
  (:brop, :A, 'brop@tenant-a.example', 'Branch operator', 'active'), (:nar, :A, 'nar@tenant-a.example', 'Narrow', 'active'),
  (:t1, :A, 't1@tenant-a.example', 'Target one', 'active'), (:t2, :A, 't2@tenant-a.example', 'Target two', 'invited'),
  (:t3, :A, 't3@tenant-a.example', 'Target three', 'active'), (:t4, :A, 't4@tenant-a.example', 'Target four', 'active');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000121', :A, :adm1, :radm, true, :adm1), ('00000000-0000-7000-8000-000000000122', :A, :adm2, :radm, true, :adm1),
  ('00000000-0000-7000-8000-000000000123', :A, :brop, :rop, false, :adm1), ('00000000-0000-7000-8000-000000000124', :A, :nar, :rnar, true, :adm1);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000123', :hq);
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000131', :A, :adm1, sha256(convert_to(repeat('c', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  ('00000000-0000-7000-8000-000000000132', :A, :adm1, sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL),
  ('00000000-0000-7000-8000-000000000133', :A, :adm2, sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  ('00000000-0000-7000-8000-000000000134', :A, :brop, sha256(convert_to(repeat('f', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  ('00000000-0000-7000-8000-000000000135', :A, :nar, sha256(convert_to(repeat('0', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  ('00000000-0000-7000-8000-000000000136', :A, :t1, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
-- adm2 also has an unverified session, and nar (no admin-equivalence) holds access.roles.assign.
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000000137', :A, :adm2, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL);


-- Requests written directly (the request functions are tested in 2x_role_change*): adm1 asks to give
-- the Directory role records viewing, and to drop users.manage from Admin like (which adm2 holds); a
-- rejected one; one in another company.
INSERT INTO role_change_requests (id, tenant_id, role_id, base_permission_version, proposed, added, removed, triggers, requested_by, requested_at) VALUES
  ('00000000-0000-7000-8000-000000000151', :A, :rdir, 2, '[]', '[{"code": "employees.records.view", "kind": "use"}]', '[]', '{C}', :adm1, now() - interval '3 hours'),
  ('00000000-0000-7000-8000-000000000152', :A, :radm, 2, '[]', '[]', '[{"code": "users.manage", "kind": "use"}]', '{A}', :adm1, now() - interval '2 hours'),
  ('00000000-0000-7000-8000-000000000153', :A, :rdir, 2, '[]', '[{"code": "employees.records.view", "kind": "may_assign"}]', '[]', '{B}', :adm2, now() - interval '1 hour');
UPDATE role_change_requests SET status = 'rejected', decided_by = :adm1, decided_at = now(), decision_reason = 'Not now.'
 WHERE id = '00000000-0000-7000-8000-000000000153';
INSERT INTO roles (id, tenant_id, key, name) VALUES ('00000000-0000-7000-8000-0000000001b8', '00000000-0000-7000-8000-00000000000b', 'b_role', 'B role');
INSERT INTO role_change_requests (tenant_id, role_id, base_permission_version, proposed, added, removed, triggers, requested_by) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000001b8', 1, '[]', '[{"code": "users.view", "kind": "use"}]', '[]', '{C}', '00000000-0000-7000-8000-0000000000b1');

CREATE FUNCTION pg_temp.listed(p_token text, p_status text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE out text;
BEGIN
  PERFORM app.bind_session(p_token);
  SELECT string_agg(l.role_name || ':' || l.status || ':' || l.may_decide || ':' || l.may_cancel || ':' || l.viewer_role
                    || ':' || jsonb_array_length(l.added) || '+' || jsonb_array_length(l.removed) || '-:' || array_to_string(l.triggers, '')
                    || ':' || l.requested_by_name || ':' || coalesce(l.decided_by_name, '-') || ':' || coalesce(l.decision_reason, '-')
                    || ':' || l.base_version || '/' || l.version_now,
                    ',' ORDER BY l.requested_at DESC)
    INTO out FROM app.list_role_change_requests(p_status) l;
  RETURN coalesce(out, '');
END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.listed(text, text) TO acube_app;

-- Catalogue.
SELECT pg_temp.assert_eq((SELECT prosecdef::text || ' ' || provolatile::text FROM pg_proc WHERE oid = 'app.list_role_change_requests(text)'::regprocedure), 'true s', 'security definer, stable');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.list_role_change_requests(text)', 'EXECUTE'), false, 'not for the platform role');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.list_role_change_requests(text)', 'EXECUTE'), true, 'for the app role');

-- The requester: both pending, may cancel, may not decide; the versions; this company only.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('c', 64), 'pending') AS l_adm1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_adm1'::text,
  'Admin like:pending:false:true:requester:0+1-:A:Admin one:-:-:2/2,Directory:pending:false:true:requester:1+0-:C:Admin one:-:-:2/2',
  'the requester sees what they asked, may cancel and may not decide');

-- adm2 (verified) holds Admin like: may decide the Directory change, not the change to their own role.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('e', 64), 'pending') AS l_adm2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_adm2'::text,
  'Admin like:pending:false:false:holder:0+1-:A:Admin one:-:-:2/2,Directory:pending:true:false:other:1+0-:C:Admin one:-:-:2/2',
  'a second administrator decides, except a change to a role they hold');
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('e', 64), NULL) AS l_all \gset
COMMIT;
SELECT pg_temp.assert_true(:'l_all' LIKE 'Directory:rejected:false:false:requester:1+0-:B:Admin two:Admin one:Not now.:2/2,%', 'all statuses: the decision, its decider and reason');

-- Without a verified session: no decision. nar (not admin-equivalent): no decision.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('2', 64), 'pending') AS l_unv \gset
COMMIT;
SELECT pg_temp.assert_true(:'l_unv' NOT LIKE '%:true:false:other:%', 'no decision without a verified session');
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('0', 64), 'pending') AS l_nar \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_nar'::text,
  'Admin like:pending:false:false:other:0+1-:A:Admin one:-:-:2/2,Directory:pending:false:false:other:1+0-:C:Admin one:-:-:2/2',
  'a holder of access.roles.assign who is not admin-equivalent sees them and decides none');

-- Without access.roles.assign: not permitted. A wrong status: 22023. Unbound: not permitted.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.assert_fails('SELECT * FROM app.list_role_change_requests(NULL)', 'ACB04', 'a user without access.roles.assign');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.assert_fails('SELECT * FROM app.list_role_change_requests(''approved'')', '22023', 'status is pending or null');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails('SELECT * FROM app.list_role_change_requests(NULL)', 'ACB04', 'nobody bound');
COMMIT;
