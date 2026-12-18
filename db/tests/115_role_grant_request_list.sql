-- IMP-198 (KL-75; design 04-04): app.list_role_grant_requests, the read behind Users & roles >
-- Security requests. Needs access.roles.assign (ACB04); the bound company only; pending or all;
-- the viewer facts may_decide (approver rules: admin-equivalent, verified session, neither requester
-- nor target), may_cancel (requester, pending) and viewer_role. Fixture as in 20_role_grants.sql.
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

-- Two gated requests by adm1: records_viewer for t1 (Trigger C) on head office, and records_viewer for adm2.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT (app.admin_grant_user_role(:t1, :rsen, false, ARRAY[:hq]::uuid[])).outcome AS o1 \gset
SELECT (app.admin_grant_user_role(:adm2, :rsen, true, NULL)).outcome AS o2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'o1' || ' ' || :'o2', 'pending pending', 'two gated requests');
SELECT id AS q_t1 FROM role_grant_requests WHERE target_user_id = :t1 \gset
SELECT id AS q_adm2 FROM role_grant_requests WHERE target_user_id = :adm2 \gset

-- A request in another company, written directly (its triggers skipped): never listed.
INSERT INTO roles (id, tenant_id, key, name) VALUES ('00000000-0000-7000-8000-0000000001b7', '00000000-0000-7000-8000-00000000000b', 'b_role', 'B role');
SET session_replication_role = replica;
INSERT INTO role_grant_requests (tenant_id, target_user_id, target_email, role_id, all_branches, branch_ids, role_version, use_codes, triggers, requested_by, account_digest)
VALUES ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1', 'bala@tenant-b.example', '00000000-0000-7000-8000-0000000001b7',
        true, '{}', 1, '{}', '{C}', '00000000-0000-7000-8000-0000000000b1', sha256('x'));
SET session_replication_role = origin;

CREATE FUNCTION pg_temp.listed(p_token text, p_status text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE out text;
BEGIN
  PERFORM app.bind_session(p_token);
  SELECT string_agg(l.target_name || ':' || l.role_name || ':' || l.status || ':' || l.may_decide || ':' || l.may_cancel || ':' || l.viewer_role
                    || ':' || array_to_string(l.branch_names, '+') || ':' || l.requested_by_name || ':' || coalesce(l.decided_by_name, '-')
                    || ':' || coalesce(l.decision_reason, '-') || ':' || (l.role_version = l.role_version_now),
                    ',' ORDER BY l.target_name)
    INTO out FROM app.list_role_grant_requests(p_status) l;
  RETURN coalesce(out, '');
END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.listed(text, text) TO acube_app;

-- Catalogue.
SELECT pg_temp.assert_eq((SELECT prosecdef::text || ' ' || provolatile::text FROM pg_proc WHERE oid = 'app.list_role_grant_requests(text)'::regprocedure), 'true s', 'security definer, stable');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.list_role_grant_requests(text)', 'EXECUTE'), false, 'not for the platform role');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.list_role_grant_requests(text)', 'EXECUTE'), true, 'for the app role');

-- The requester: may cancel, may not decide.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('c', 64), 'pending') AS l_adm1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_adm1'::text,
  'Admin two:Records viewer:pending:false:true:requester::Admin one:-:-:true,Target one:Records viewer:pending:false:true:requester:Head office A:Admin one:-:-:true',
  'the requester sees both, may cancel and may not decide; branch names; this company only');

-- Another admin-equivalent with a verified session: may decide t1's, not their own.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('e', 64), 'pending') AS l_adm2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_adm2'::text,
  'Admin two:Records viewer:pending:false:false:target::Admin one:-:-:true,Target one:Records viewer:pending:true:false:other:Head office A:Admin one:-:-:true',
  'a second administrator may decide, except a request about themselves');

-- The same administrator without two-step in this session: may not decide.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('2', 64), 'pending') AS l_adm2u \gset
COMMIT;
SELECT pg_temp.assert_true(:'l_adm2u' NOT LIKE '%:pending:true:%' AND :'l_adm2u' LIKE '%Target one%', 'no decision from an unverified session');

-- A branch-limited holder of access.roles.assign: branch scope as for the user reads.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('f', 64), NULL) AS l_brop \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_brop'::text, '', 'a branch-limited holder sees no request about people outside their branches (the targets have no employee record in head office)');

-- Without access.roles.assign: not permitted. A wrong status: 22023.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.assert_fails('SELECT * FROM app.list_role_grant_requests(NULL)', 'ACB04', 'a user without access.roles.assign');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.assert_fails('SELECT * FROM app.list_role_grant_requests(''approved'')', '22023', 'status is pending or null');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails('SELECT * FROM app.list_role_grant_requests(NULL)', 'ACB04', 'nobody bound');
COMMIT;

-- After a rejection: gone from pending, in all with its decider and reason.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT (app.admin_reject_role_grant(:'q_t1', 'Not needed for this job')).outcome AS rj \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rj'::text, 'done', 'adm2 rejects t1''s request');
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('c', 64), 'pending') AS l_p \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('c', 64), NULL) AS l_all \gset
COMMIT;
SELECT pg_temp.assert_true(:'l_p' NOT LIKE '%Target one%', 'a decided request leaves the pending list');
SELECT pg_temp.assert_true(:'l_all' LIKE '%Target one:Records viewer:rejected:false:false:requester:Head office A:Admin one:Admin two:Not needed for this job:true%', 'all shows the decision');

-- A role changed after the request: the version now differs.
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :rsen, 'employees.directory.view', 'use');
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('c', 64), NULL) AS l_v \gset
COMMIT;
SELECT pg_temp.assert_true(:'l_v' LIKE '%Admin two:Records viewer:invalidated:%:false%', 'the role change invalidated the pending request, and the versions differ');

