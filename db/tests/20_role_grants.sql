-- Prompt 06 migration 00009, unit D3: granting roles, with sensitive-role approval (design
-- v16 sections 11.1, 11.5 D-1, D-2, D-5, D-6; 11.7; 11.9 D-12; 11.12 A, E, F; 11.13; 11.14;
-- Stage D proposal r5 Part F, D.8, E.2; decisions IMP-010, IMP-012).
-- * admin_grant_user_role: access.roles.assign; not self (D-2); may_assign for every code
--   (D-1); branch scope (D-12); a role the target already holds is a conflict (11.12 F).
--   Triggers A (becomes admin-equivalent), B (gains sensitive may_assign) and C (gains
--   sensitive use) make it a pending role_grant_requests row instead of a grant.
-- * admin_approve_role_grant / admin_reject_role_grant: an active admin-equivalent user with
--   a verified session, neither the requester nor the target (U-9 default for reject); the
--   requester and target are re-checked at approval; version binding (ACB06 for a stale
--   caller version; the request is invalidated when the role changed).
-- * admin_cancel_role_grant: the requester only (ACB04 for anyone else).
-- * A change to a role's permissions invalidates its pending requests (trigger, actor system).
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

-- Inserting a role's permissions raises its version (D1), so versions are read, not assumed.
SELECT permission_version AS vsen FROM roles WHERE id = :rsen \gset
-- One call as a bound user, committed; the result is "outcome/reason/result".
CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-') || '/' || CASE WHEN o.result_id IS NULL THEN '-' ELSE 'id' END
$$;
CREATE FUNCTION pg_temp.recipients(p_type text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(n.recipient_user_id::text, ',' ORDER BY n.recipient_user_id), '') FROM public.notifications n WHERE n.notification_type = p_type
$$;
CREATE FUNCTION pg_temp.last_details(p_action text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT details FROM public.audit_events WHERE action = p_action ORDER BY id DESC LIMIT 1
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT string_agg(column_name || ' ' || data_type || ' ' || is_nullable, ',' ORDER BY ordinal_position)
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'role_grant_requests'),
  'id uuid NO,tenant_id uuid NO,target_user_id uuid NO,target_email text NO,role_id uuid NO,all_branches boolean NO,branch_ids ARRAY NO,'
  'role_version bigint NO,use_codes ARRAY NO,triggers ARRAY NO,requested_by uuid NO,requested_at timestamp with time zone NO,status text NO,'
  'decided_by uuid YES,decided_at timestamp with time zone YES,decision_reason text YES,invalidation_cause text YES,user_role_id uuid YES,account_digest bytea NO',
  'role_grant_requests columns');
SELECT pg_temp.assert_true((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.role_grant_requests'::regclass), 'role_grant_requests has row-level security');
SELECT pg_temp.assert_eq((SELECT string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants
  WHERE table_name = 'role_grant_requests' AND grantee IN ('acube_app', 'acube_auth', 'acube_platform')), 'SELECT', 'runtime privileges on role_grant_requests');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.database_audit_actions WHERE action IN ('user.role_granted', 'role_grant.requested', 'role_grant.approved',
  'role_grant.rejected', 'role_grant.cancelled', 'role_grant.invalidated')), 6::bigint, 'grant event names are reserved');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action = 'user.role_granted'), 0::bigint, 'user.role_granted left the application list');

-- ---------------------------------------------------------------------------
-- Out-of-scope failures raise and record nothing
-- ---------------------------------------------------------------------------
SELECT count(*) AS nref FROM audit_events WHERE action = 'user.action_refused' \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_grant_user_role(%L, %L, true, NULL)', '00000000-0000-7000-8000-0000000000b1', :rdir), 'ACB04', 'grant to another company''s user');
SELECT pg_temp.assert_fails(format('SELECT app.admin_grant_user_role(%L, %L, true, NULL)', :t1, '00000000-0000-7000-8000-0000000000b7'), 'ACB04', 'grant another company''s role');
SELECT pg_temp.assert_fails(format('SELECT app.admin_grant_user_role(%L, %L, false, ARRAY[%L]::uuid[])', :t1, :rdir, '00000000-0000-7000-8000-0000000000b2'), 'ACB04', 'grant in another company''s branch');
SELECT pg_temp.assert_fails(format('SELECT app.admin_grant_user_role(%L, %L, true, ARRAY[%L]::uuid[])', :t1, :rdir, :hq), '22023', 'all branches with a branch list');
SELECT pg_temp.assert_fails(format('SELECT app.admin_grant_user_role(%L, %L, false, ARRAY[]::uuid[])', :t1, :rdir), '22023', 'limited grant without branches');
SELECT pg_temp.assert_fails(format('SELECT app.admin_grant_user_role(%L, %L, false, ARRAY[%L, %L]::uuid[])', :t1, :rdir, :hq, :hq), '22023', 'duplicate branches');
SELECT pg_temp.assert_fails(format('SELECT app.admin_grant_user_role(%L, %L, NULL, NULL)', :t1, :rdir), '22023', 'missing all_branches');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_grant_user_role(%L, %L, true, NULL)', :t3, :rdir), 'ACB04', 'grant without access.roles.assign');
COMMIT;
-- A gated request needs a two-step-verified session (11.7 table).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('d', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_grant_user_role(%L, %L, true, NULL)', :t1, :rsen), 'ACB04', 'gated request from an unverified session');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'user.action_refused'), :'nref'::bigint, 'out-of-scope failures record no refusal');
SELECT pg_temp.assert_eq((SELECT count(*) FROM role_grant_requests) + (SELECT count(*) FROM user_roles WHERE user_id IN (:t1, :t2, :t3, :t4)), 0::bigint, 'nothing granted or requested');

-- ---------------------------------------------------------------------------
-- Immediate grants and recorded refusals
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t1, :rdir, true, NULL)) AS r1 \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t1, :rdir, false, ARRAY[:hq]::uuid[])) AS r2 \gset
SELECT pg_temp.res(app.admin_grant_user_role(:adm1, :rdir, true, NULL)) AS r3 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'r1'::text, 'done/-/id', 'a non-sensitive role is granted at once');
SELECT pg_temp.assert_eq(:'r2'::text, 'conflict/no_change/-', 'a role the target already holds is a conflict (11.12 F)');
SELECT pg_temp.assert_eq(:'r3'::text, 'refused/delegation_self/-', 'granting oneself a role is refused');
SELECT pg_temp.assert_eq((SELECT granted_by || ' ' || all_branches || ' ' || coalesce(approved_by::text, '-') FROM user_roles WHERE user_id = :t1 AND role_id = :rdir),
  :adm1 || ' true -', 'the grant records its granter');
SELECT id AS g1 FROM user_roles WHERE user_id = :t1 AND role_id = :rdir \gset
SELECT pg_temp.assert_eq(pg_temp.last_details('user.role_granted'),
  jsonb_build_object('user_role_id', :'g1', 'role_id', :rdir, 'codes', jsonb_build_array(jsonb_build_object('code', 'employees.directory.view', 'kind', 'use')),
                     'all_branches', true, 'branch_ids', '[]'::jsonb, 'request_id', NULL), 'user.role_granted carries the D-6 fields');
-- D-1 and D-12.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('0', 64)) \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t3, :rsen, true, NULL)) AS r4 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('f', 64)) \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t3, :rdir, true, NULL)) AS r5 \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t3, :rdir, false, ARRAY[:brx]::uuid[])) AS r6 \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t3, :rdir, false, ARRAY[:hq]::uuid[])) AS r7 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'r4'::text, 'refused/delegation_missing_may_assign/-', 'D-1: a missing may_assign refuses the whole grant');
SELECT pg_temp.assert_eq(:'r5'::text, 'refused/delegation_branch_scope/-', 'D-12: an all-branches grant needs an all-branches assigner');
SELECT pg_temp.assert_eq(:'r6'::text, 'refused/delegation_branch_scope/-', 'D-12: a branch outside the assigner''s scope');
SELECT pg_temp.assert_eq(:'r7'::text, 'done/-/id', 'D-12: a branch inside the assigner''s scope');
SELECT pg_temp.assert_eq((SELECT string_agg(urb.branch_id::text, ',') FROM user_roles ur JOIN user_role_branches urb ON urb.user_role_id = ur.id
  WHERE ur.user_id = :t3 AND ur.role_id = :rdir), trim(both '''' from :'hq'), 'the branch-limited grant names its branch');
SELECT pg_temp.assert_eq((SELECT details->>'reason_code' FROM audit_events WHERE action = 'user.action_refused' ORDER BY id DESC LIMIT 1 OFFSET 2),
  'delegation_missing_may_assign', 'D-1 refusal recorded');

-- ---------------------------------------------------------------------------
-- Gated grants become requests (11.7, 11.12 A)
-- ---------------------------------------------------------------------------
DELETE FROM notifications;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t1, :rsen, true, NULL)) AS rq1 \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t1, :rmsen, true, NULL)) AS rq2 \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t1, :radm, true, NULL)) AS rq3 \gset
SELECT pg_temp.res(app.admin_grant_user_role(:adm2, :rsen, true, NULL)) AS rq4 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'rq1'::text || ' ' || :'rq2' || ' ' || :'rq3' || ' ' || :'rq4', 'pending/-/id pending/-/id pending/-/id pending/-/id', 'gated grants are pending');
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_roles WHERE user_id = :t1 AND role_id IN (:rsen, :rmsen, :radm)), 0::bigint, 'a pending request grants nothing');
SELECT pg_temp.assert_eq((SELECT string_agg(r.key || ':' || array_to_string(q.triggers, '') || ':' || array_to_string(q.use_codes, '+'), ',' ORDER BY r.key)
  FROM role_grant_requests q JOIN roles r ON r.id = q.role_id WHERE q.target_user_id = :t1),
  'admin_like:ABC:access.roles.assign+users.manage,records_assigner:B:,records_viewer:C:employees.records.view', 'triggers and use-code snapshots');
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT status || ' ' || requested_by || ' ' || role_version || ' ' || target_email, ',') FROM role_grant_requests WHERE target_user_id = :t1 AND role_id = :rsen),
  'pending ' || :adm1 || ' ' || :vsen || ' t1@tenant-a.example', 'request snapshot');
SELECT id AS q_sen FROM role_grant_requests WHERE target_user_id = :t1 AND role_id = :rsen \gset
SELECT id AS q_msen FROM role_grant_requests WHERE target_user_id = :t1 AND role_id = :rmsen \gset
SELECT id AS q_adm FROM role_grant_requests WHERE target_user_id = :t1 AND role_id = :radm \gset
SELECT id AS q_tgt FROM role_grant_requests WHERE target_user_id = :adm2 \gset
SELECT pg_temp.assert_eq((SELECT details FROM audit_events WHERE action = 'role_grant.requested' AND details->>'request_id' = :'q_sen'),
  jsonb_build_object('request_id', :'q_sen', 'role_id', :rsen, 'role_version', :vsen, 'use_codes', jsonb_build_array('employees.records.view'),
                     'all_branches', true, 'branch_ids', '[]'::jsonb, 'triggers', jsonb_build_array('C')), 'role_grant.requested details');
-- security.approval_requested: active admin-equivalent users other than the requester.
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE notification_type = 'security.approval_requested' AND recipient_user_id = :adm2), 4::bigint, 'adm2 told of each request');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :adm1), 0::bigint, 'the requester is not told');
-- 11.13: a pending gated request makes its target protected.
SELECT pg_temp.assert_eq(app.is_protected_target(:t1), true, 'a target with a pending sensitive request is protected');

-- ---------------------------------------------------------------------------
-- Decisions
-- ---------------------------------------------------------------------------
-- Approver rules (approver_ineligible) and the version binding.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'q_sen', :vsen)) AS d1 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('0', 64)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'q_sen', :vsen)) AS d2 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'q_tgt', :vsen)) AS d3 \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_approve_role_grant(%L, %s)', :'q_sen', :vsen + 1), 'ACB06', 'approval with a stale role version');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_approve_role_grant(%L, %s)', :'q_sen', :vsen), 'ACB04', 'approval without access.roles.assign');
SELECT pg_temp.assert_fails(format('SELECT app.admin_cancel_role_grant(%L)', :'q_sen'), 'ACB04', 'cancel by someone other than the requester');
COMMIT;
SELECT pg_temp.assert_eq(:'d1'::text || ' ' || :'d2' || ' ' || :'d3', 'refused/approver_ineligible/- refused/approver_ineligible/- refused/approver_ineligible/-',
  'the requester, a non-admin and the target cannot approve');
SELECT pg_temp.assert_eq((SELECT details FROM audit_events WHERE action = 'user.action_refused' ORDER BY id DESC LIMIT 1),
  jsonb_build_object('operation', 'admin_approve_role_grant', 'reason_code', 'approver_ineligible', 'target_user_id', :adm2, 'role_id', :rsen, 'request_id', :'q_tgt'),
  'approver refusal names the request');
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT status, ',') FROM role_grant_requests), 'pending', 'refusals decide nothing');
-- Approval.
DELETE FROM notifications;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'q_sen', :vsen)) AS a1 \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'q_sen', :vsen)) AS a2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'a1'::text || ' ' || :'a2', 'done/-/id conflict/already_decided/-', 'approval, then already decided');
SELECT pg_temp.assert_eq((SELECT granted_by || ' ' || approved_by || ' ' || approved_role_version FROM user_roles WHERE user_id = :t1 AND role_id = :rsen),
  :adm1 || ' ' || :adm2 || ' ' || :vsen, 'the approved grant records requester, approver and version');
SELECT pg_temp.assert_eq((SELECT status || ' ' || decided_by || ' ' || (user_role_id IS NOT NULL) FROM role_grant_requests WHERE id = :'q_sen'),
  'approved ' || :adm2 || ' true', 'the request records its decision');
SELECT pg_temp.assert_eq(pg_temp.last_details('role_grant.approved') - 'user_role_id',
  jsonb_build_object('request_id', :'q_sen', 'role_id', :rsen, 'role_version', :vsen, 'requested_by', :adm1), 'role_grant.approved details');
SELECT pg_temp.assert_eq(pg_temp.last_details('user.role_granted')->>'request_id', :'q_sen'::text, 'user.role_granted names the request');
SELECT pg_temp.assert_eq((SELECT actor_user_id FROM audit_events WHERE action = 'user.role_granted' ORDER BY id DESC LIMIT 1), :adm2::uuid, 'the approver is the actor of the grant');
-- security.approval_decided: the requester and the target (v16 11.7 also names the admins;
-- the approver, as actor, is not told of their own decision; IMP-012).
SELECT pg_temp.assert_eq(pg_temp.recipients('security.approval_decided'), trim(both '''' from :'adm1') || ',' || trim(both '''' from :'t1'), 'approval recipients');
-- Rejection (reason 1-500, U-6 default) and cancel.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_reject_role_grant(%L, %L)', :'q_msen', '   '), '22023', 'a blank reason');
SELECT pg_temp.assert_fails(format('SELECT app.admin_reject_role_grant(%L, %L)', :'q_msen', repeat('x', 501)), '22023', 'a reason over 500 characters');
SELECT pg_temp.assert_fails(format('SELECT app.admin_reject_role_grant(%L, %L)', :'q_msen', 'bad' || chr(27)), '22023', 'a control character (r5 A5-5)');
SELECT pg_temp.res(app.admin_reject_role_grant(:'q_msen', 'Not needed for this job')) AS j1 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.res(app.admin_reject_role_grant(:'q_adm', 'Self rejection')) AS j2 \gset
SELECT pg_temp.res(app.admin_cancel_role_grant(:'q_adm')) AS c1 \gset
SELECT pg_temp.res(app.admin_cancel_role_grant(:'q_adm')) AS c2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'j1'::text || ' ' || :'j2' || ' ' || :'c1' || ' ' || :'c2',
  'done/-/id refused/approver_ineligible/- done/-/id conflict/already_decided/-', 'reject, requester cannot reject, cancel, cancel again');
SELECT pg_temp.assert_eq((SELECT status || ':' || decision_reason FROM role_grant_requests WHERE id = :'q_msen'), 'rejected:Not needed for this job', 'rejection stored');
SELECT pg_temp.assert_eq(pg_temp.last_details('role_grant.rejected'), jsonb_build_object('request_id', :'q_msen', 'role_id', :rmsen, 'reason', 'Not needed for this job'), 'role_grant.rejected details');
SELECT pg_temp.assert_eq(pg_temp.last_details('role_grant.cancelled'), jsonb_build_object('request_id', :'q_adm', 'role_id', :radm), 'role_grant.cancelled details');
-- Requests are immutable apart from their decision.
SELECT pg_temp.assert_fails(format('UPDATE role_grant_requests SET role_version = 9 WHERE id = %L', :'q_tgt'), 'ACB05', 'change a request''s snapshot');
SELECT pg_temp.assert_fails(format('UPDATE role_grant_requests SET status = %L WHERE id = %L', 'pending', :'q_sen'), 'ACB05', 'reopen a decided request');

-- ---------------------------------------------------------------------------
-- Invalidation
-- ---------------------------------------------------------------------------
-- A change to the role's permissions invalidates its pending requests at once (trigger).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t3, :rmsen, true, NULL)) AS rq5 \gset
COMMIT;
SELECT id AS q_ch FROM role_grant_requests WHERE target_user_id = :t3 AND role_id = :rmsen \gset
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :rmsen, 'employees.directory.view', 'use');
SELECT pg_temp.assert_eq((SELECT status || ':' || invalidation_cause FROM role_grant_requests WHERE id = :'q_ch'), 'invalidated:role_changed', 'a role change invalidates the request');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || (details = jsonb_build_object('request_id', :'q_ch', 'role_id', :rmsen, 'cause', 'role_changed'))::text
  FROM audit_events WHERE action = 'role_grant.invalidated' ORDER BY id DESC LIMIT 1), 'system true', 'role_grant.invalidated by the system');
SELECT pg_temp.assert_eq((SELECT status FROM role_grant_requests WHERE id = :'q_tgt'), 'pending', 'requests for other roles stay pending');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'q_ch', 1)) AS i1 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'i1'::text, 'conflict/request_invalidated/-', 'approving an invalidated request is a conflict');
-- The requester is re-checked at approval: once the requester is disabled, approval
-- invalidates the request and commits that (r5 F.3 invalidated, U-10 default).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t4, :rsen, true, NULL)) AS rq6 \gset
COMMIT;
SELECT id AS q_req FROM role_grant_requests WHERE target_user_id = :t4 \gset
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :adm1;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'q_req', :vsen)) AS i2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'i2'::text, 'invalidated/-/id', 'approval with a requester who is no longer entitled invalidates');
SELECT pg_temp.assert_eq((SELECT status || ':' || invalidation_cause FROM role_grant_requests WHERE id = :'q_req'), 'invalidated:requester_not_entitled', 'invalidation committed');
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_roles WHERE user_id = :t4), 0::bigint, 'nothing granted');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || actor_user_id FROM audit_events WHERE action = 'role_grant.invalidated' ORDER BY id DESC LIMIT 1), 'user ' || :adm2, 'invalidation at approval is the approver''s event');
-- The target is re-checked too: a disabled target invalidates (target_removed).
UPDATE users SET status = 'active', disabled_at = NULL WHERE id = :adm1;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t4, :rsen, true, NULL)) AS rq7 \gset
COMMIT;
SELECT id AS q_tg2 FROM role_grant_requests WHERE target_user_id = :t4 AND status = 'pending' \gset
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :t4;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'q_tg2', :vsen)) AS i3 \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT status || ':' || invalidation_cause FROM role_grant_requests WHERE id = :'q_tg2'), 'invalidated:target_removed', 'a disabled target invalidates');
-- An invited target: the approved grant waits for acceptance (D5 re-checks it then).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t2, :rsen, true, NULL)) AS rq8 \gset
COMMIT;
SELECT id AS q_inv FROM role_grant_requests WHERE target_user_id = :t2 \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'q_inv', :vsen)) AS i4 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'i4'::text, 'done/-/id', 'an invited target''s grant is approved');
SELECT pg_temp.assert_eq((SELECT u.status || ' ' || count(ur.*) FROM users u LEFT JOIN user_roles ur ON ur.user_id = u.id WHERE u.id = :t2 GROUP BY u.status), 'invited 1', 'approved-but-inactive grant');

-- 11.14: Trigger C counts a branch widening as a gain; a scope the target already holds is
-- not one (Codex CX-D3-1 asked for this test). t5, t6 and t7 hold rsen for head office.
\set rsen2 '''00000000-0000-7000-8000-000000000107'''
\set t5 '''00000000-0000-7000-8000-000000000119'''
\set t6 '''00000000-0000-7000-8000-00000000011a'''
\set t7 '''00000000-0000-7000-8000-00000000011b'''
\set adm3 '''00000000-0000-7000-8000-00000000011c'''
INSERT INTO roles (id, tenant_id, key, name) VALUES (:rsen2, :A, 'records_viewer_two', 'Records viewer two');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :rsen2, 'employees.records.view', 'use');
SELECT permission_version AS vsen2 FROM roles WHERE id = :rsen2 \gset
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:t5, :A, 't5@tenant-a.example', 'Target five', 'active'), (:t6, :A, 't6@tenant-a.example', 'Target six', 'active'),
  (:t7, :A, 't7@tenant-a.example', 'Target seven', 'active'), (:adm3, :A, 'adm3@tenant-a.example', 'Admin three', 'active');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000141', :A, :t5, :rsen, false, :adm1), ('00000000-0000-7000-8000-000000000142', :A, :t6, :rsen, false, :adm1),
  ('00000000-0000-7000-8000-000000000143', :A, :t7, :rsen, false, :adm1), ('00000000-0000-7000-8000-000000000144', :A, :adm3, :radm, true, :adm1);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-000000000141', :hq), (:A, '00000000-0000-7000-8000-000000000142', :hq), (:A, '00000000-0000-7000-8000-000000000143', :hq);
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('c', 64)) \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t5, :rsen2, false, ARRAY[:hq]::uuid[])) AS w1 \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t6, :rsen2, false, ARRAY[:hq, :brx]::uuid[])) AS w2 \gset
SELECT pg_temp.res(app.admin_grant_user_role(:t7, :rsen2, true, NULL)) AS w3 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'w1'::text || ' ' || :'w2' || ' ' || :'w3', 'done/-/id pending/-/id pending/-/id',
  'a covered scope applies at once; widening to another branch or to all branches is gated');
SELECT pg_temp.assert_eq((SELECT string_agg(array_to_string(triggers, ''), ' ' ORDER BY target_user_id) FROM role_grant_requests
  WHERE target_user_id IN (:t6, :t7)), 'C C', 'a widening is Trigger C');

-- 11.7 approval notifies the requester, the target and the admin-equivalent users (adm3);
-- the approver is not told of their own decision. Rejection tells only the requester and
-- the target (r5 E.2 #2). IMP-012 records the v16 / r5 difference.
SELECT id AS q_w7 FROM role_grant_requests WHERE target_user_id = :t7 \gset
SELECT id AS q_w6 FROM role_grant_requests WHERE target_user_id = :t6 \gset
DELETE FROM notifications WHERE notification_type = 'security.approval_decided';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.res(app.admin_approve_role_grant(:'q_w7', :vsen2)) AS w4 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'w4'::text || ' ' || pg_temp.recipients('security.approval_decided'),
  'done/-/id ' || array_to_string(ARRAY(SELECT x FROM unnest(ARRAY[:adm1, :t7, :adm3]::uuid[]) x ORDER BY x), ','),
  'approval: requester, target and the other admin-equivalent users');
DELETE FROM notifications WHERE notification_type = 'security.approval_decided';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.res(app.admin_reject_role_grant(:'q_w6', 'Not needed')) AS w5 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'w5'::text || ' ' || pg_temp.recipients('security.approval_decided'),
  'done/-/id ' || array_to_string(ARRAY(SELECT x FROM unnest(ARRAY[:adm1, :t6]::uuid[]) x ORDER BY x), ','),
  'rejection: requester and target only');
