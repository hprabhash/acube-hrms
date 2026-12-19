-- IMP-217 (KL-75, KL-21; design 04-04; v16 11.13, 11.16, U-18): app.list_account_action_requests,
-- the read behind Users & roles > Security requests for account actions (re-enabling a protected
-- account is the one the app can start today). Needs users.manage (ACB04); the bound company only;
-- pending or all; scope as the user list (a branch-limited holder sees what they asked, what is about
-- themselves and what is about people in their branches); the viewer facts may_decide (the approver
-- rules of current_user_may_decide_grant, not restricted towards the target), may_cancel (the
-- requester, while pending) and viewer_role; and U-18: the target of a pending containment request
-- never sees it. Fixture as in 115_role_grant_request_list.sql.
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


-- Requests written directly (the request functions are tested in 20_*): adm1 asks to reactivate t3
-- and to contain adm2 (pending); a rejected reactivate for t4; one in another company.
INSERT INTO account_action_requests (id, tenant_id, actor_user_id, target_user_id, action, target_rights_digest, requested_at) VALUES
  ('00000000-0000-7000-8000-000000000141', :A, :adm1, :t3, 'reactivate', app.account_digest(:A, :t3, true), now() - interval '3 hours'),
  ('00000000-0000-7000-8000-000000000142', :A, :adm1, :adm2, 'contain_revoke_sessions', app.account_digest(:A, :adm2, true), now() - interval '2 hours'),
  ('00000000-0000-7000-8000-000000000143', :A, :adm2, :t4, 'reactivate', app.account_digest(:A, :t4, true), now() - interval '1 hour');
UPDATE account_action_requests SET status = 'rejected', decided_by = :adm1, decided_at = now(), decision_reason = 'Still under review.'
 WHERE id = '00000000-0000-7000-8000-000000000143';
INSERT INTO account_action_requests (tenant_id, actor_user_id, target_user_id, action, target_rights_digest) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-0000000000b1', 'reactivate', sha256('x'));

CREATE FUNCTION pg_temp.listed(p_token text, p_status text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE out text;
BEGIN
  PERFORM app.bind_session(p_token);
  SELECT string_agg(l.target_name || ':' || l.action || ':' || l.status || ':' || l.may_decide || ':' || l.may_cancel || ':' || l.viewer_role
                    || ':' || l.requested_by_name || ':' || coalesce(l.decided_by_name, '-') || ':' || coalesce(l.decision_reason, '-')
                    || ':' || (length(l.target_state) = 44),
                    ',' ORDER BY l.requested_at DESC)
    INTO out FROM app.list_account_action_requests(p_status) l;
  RETURN coalesce(out, '');
END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.listed(text, text) TO acube_app;

-- Catalogue.
SELECT pg_temp.assert_eq((SELECT prosecdef::text || ' ' || provolatile::text FROM pg_proc WHERE oid = 'app.list_account_action_requests(text)'::regprocedure), 'true s', 'security definer, stable');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.list_account_action_requests(text)', 'EXECUTE'), false, 'not for the platform role');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.list_account_action_requests(text)', 'EXECUTE'), true, 'for the app role');

-- The requester: both pending requests, may cancel, may not decide; this company only.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('c', 64), 'pending') AS l_adm1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_adm1'::text,
  'Admin two:contain_revoke_sessions:pending:false:true:requester:Admin one:-:-:true,Target three:reactivate:pending:false:true:requester:Admin one:-:-:true',
  'the requester sees what they asked, may cancel and may not decide; the state to approve against');

-- U-18: adm2 is the target of a pending containment request and never sees it; may decide t3's.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('e', 64), 'pending') AS l_adm2 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('e', 64), NULL) AS l_adm2_all \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_adm2'::text, 'Target three:reactivate:pending:true:false:other:Admin one:-:-:true',
  'a second administrator may decide; the containment request about them is hidden (U-18)');
SELECT pg_temp.assert_eq(:'l_adm2_all'::text,
  'Target four:reactivate:rejected:false:false:requester:Admin two:Admin one:Still under review.:true,Target three:reactivate:pending:true:false:other:Admin one:-:-:true',
  'all statuses: the decision, its decider and reason; still no containment request about them');

-- The target state is the stored digest, as the approval compares it.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT target_state AS st3 FROM app.list_account_action_requests('pending') WHERE target_name = 'Target three' \gset
COMMIT;
SELECT pg_temp.assert_eq(:'st3'::text, (SELECT encode(target_rights_digest, 'base64') FROM account_action_requests WHERE id = '00000000-0000-7000-8000-000000000141'), 'target state is the stored digest');

-- Without a verified session adm2 may not decide.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('2', 64), 'pending') AS l_adm2u \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_adm2u'::text, 'Target three:reactivate:pending:false:false:other:Admin one:-:-:true', 'no decision without a verified session');

-- nar holds users.manage but is not admin-equivalent: sees all, decides none.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('0', 64), 'pending') AS l_nar \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_nar'::text,
  'Admin two:contain_revoke_sessions:pending:false:false:other:Admin one:-:-:true,Target three:reactivate:pending:false:false:other:Admin one:-:-:true',
  'a holder who is not admin-equivalent may not decide');

-- A branch-limited holder sees nothing about people outside their branches.
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.listed(repeat('f', 64), NULL) AS l_brop \gset
COMMIT;
SELECT pg_temp.assert_eq(:'l_brop'::text, '', 'branch scope (the targets have no employee record in head office)');

-- Without users.manage: not permitted. A wrong status: 22023. Unbound: not permitted.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.assert_fails('SELECT * FROM app.list_account_action_requests(NULL)', 'ACB04', 'a user without users.manage');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.assert_fails('SELECT * FROM app.list_account_action_requests(''approved'')', '22023', 'status is pending or null');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails('SELECT * FROM app.list_account_action_requests(NULL)', 'ACB04', 'nobody bound');
COMMIT;
