-- Prompt 06 migration 00009, unit D5a: revoking an invitation and one open invitation per
-- user (design v16 sections 11.8, 11.10, 11.12 C, E; Stage D proposal r5 Part B (B1-B6, B8),
-- D.8, F; decision IMP-014).
-- * admin_revoke_invitation(user_id): under the company lock, the user in the company, use
--   of employees.invitations.create, and the invitee's employee record inside the caller's
--   branch scope for that code (ACB04 otherwise, indistinguishable); not self
--   (delegation_self) and dominance over effective and latent rights (not_dominant), both
--   before any invitation state is read; a bootstrap-provenance grant is conflict
--   bootstrap_invitation; no open invitation is conflict invitation_not_open; otherwise
--   every open invitation is revoked and user.invitation_revoked (cause admin_revoke) written.
-- * A partial unique index allows one unaccepted, unrevoked invitation per user (11.10).
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set brx '''00000000-0000-7000-8000-000000000309'''
\set radm '''00000000-0000-7000-8000-000000000301'''
\set rinv '''00000000-0000-7000-8000-000000000302'''
\set rdir '''00000000-0000-7000-8000-000000000303'''
\set adm1 '''00000000-0000-7000-8000-000000000311'''
\set nar '''00000000-0000-7000-8000-000000000312'''
\set brinv '''00000000-0000-7000-8000-000000000313'''
\set t1 '''00000000-0000-7000-8000-000000000314'''
\set inv1 '''00000000-0000-7000-8000-000000000315'''
\set inv2 '''00000000-0000-7000-8000-000000000316'''
\set inv3 '''00000000-0000-7000-8000-000000000317'''
\set inv4 '''00000000-0000-7000-8000-000000000318'''
\set act1 '''00000000-0000-7000-8000-000000000319'''
\set b1 '''00000000-0000-7000-8000-0000000000b1'''

-- adm1: admin-equivalent. nar: use of employees.invitations.create for all branches and
-- may_assign of the directory code only. brinv: the same role for branch X only. t1: no
-- rights. inv1: invited, an employee in head office, a latent directory grant. inv2:
-- invited, a latent admin grant (nar cannot dominate it). inv3: invited, a bootstrap
-- second-admin grant. inv4: invited, an expired invitation only. act1: active, invitation
-- accepted.
INSERT INTO branches (id, tenant_id, code, name) VALUES (:brx, :A, 'BRX', 'Branch X');
INSERT INTO roles (id, tenant_id, key, name) VALUES
  (:radm, :A, 'admin_like', 'Admin like'), (:rinv, :A, 'inviter', 'Inviter'), (:rdir, :A, 'directory', 'Directory');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :A::uuid, :radm::uuid, pc.code, 'may_assign' FROM app.permission_codes pc WHERE pc.scope = 'tenant'
  UNION ALL SELECT :A::uuid, :radm::uuid, c, 'use' FROM unnest(ARRAY['users.manage', 'access.roles.assign', 'employees.invitations.create']) c
  UNION ALL VALUES (:A::uuid, :rinv::uuid, 'employees.invitations.create', 'use'), (:A::uuid, :rinv::uuid, 'employees.directory.view', 'may_assign'),
                   (:A::uuid, :rdir::uuid, 'employees.directory.view', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:adm1, :A, 'adm1@tenant-a.example', 'Admin one', 'active'), (:nar, :A, 'nar@tenant-a.example', 'Narrow', 'active'),
  (:brinv, :A, 'brinv@tenant-a.example', 'Branch inviter', 'active'), (:t1, :A, 't1@tenant-a.example', 'Target one', 'active'),
  (:inv1, :A, 'inv1@tenant-a.example', 'Invitee one', 'invited'), (:inv2, :A, 'inv2@tenant-a.example', 'Invitee two', 'invited'),
  (:inv3, :A, 'inv3@tenant-a.example', 'Invitee three', 'invited'), (:inv4, :A, 'inv4@tenant-a.example', 'Invitee four', 'invited'),
  (:act1, :A, 'act1@tenant-a.example', 'Active one', 'active');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by, provenance) VALUES
  ('00000000-0000-7000-8000-000000000321', :A, :adm1, :radm, true, :adm1, NULL), ('00000000-0000-7000-8000-000000000322', :A, :nar, :rinv, true, :adm1, NULL),
  ('00000000-0000-7000-8000-000000000323', :A, :brinv, :rinv, false, :adm1, NULL), ('00000000-0000-7000-8000-000000000324', :A, :inv1, :rdir, true, :adm1, NULL),
  ('00000000-0000-7000-8000-000000000325', :A, :inv2, :radm, true, :adm1, NULL), ('00000000-0000-7000-8000-000000000326', :A, :inv3, :radm, true, :adm1, 'bootstrap_second_admin');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000323', :brx);
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  ('00000000-0000-7000-8000-000000000331', :A, :inv1, 'ATS-000301', 'Invitee', 'One', 'inv1@tenant-a.example', '2026-01-05', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  ('00000000-0000-7000-8000-000000000332', :A, :inv4, 'ATS-000302', 'Invitee', 'Four', 'inv4@tenant-a.example', '2026-01-05', 'active');
-- inv1's position is in effect; inv4's starts only in the future, so inv4 has no current branch.
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, '00000000-0000-7000-8000-000000000331', '2026-01-05', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'),
  (:A, '00000000-0000-7000-8000-000000000332', current_date + 60, :brx, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO invitations (id, tenant_id, user_id, token_hash, invited_by_user_id, created_at, expires_at, accepted_at) VALUES
  ('00000000-0000-7000-8000-000000000341', :A, :inv1, sha256(convert_to(repeat('b1', 32), 'UTF8')), :adm1, now(), now() + interval '2 days', NULL),
  ('00000000-0000-7000-8000-000000000342', :A, :inv2, sha256(convert_to(repeat('b2', 32), 'UTF8')), :adm1, now(), now() + interval '2 days', NULL),
  ('00000000-0000-7000-8000-000000000343', :A, :inv3, sha256(convert_to(repeat('b3', 32), 'UTF8')), :adm1, now(), now() + interval '2 days', NULL),
  ('00000000-0000-7000-8000-000000000344', :A, :inv4, sha256(convert_to(repeat('b4', 32), 'UTF8')), :adm1, now() - interval '3 days', now() - interval '1 day', NULL),
  ('00000000-0000-7000-8000-000000000345', :A, :act1, sha256(convert_to(repeat('b5', 32), 'UTF8')), :adm1, now() - interval '3 days', now() + interval '1 day', now() - interval '2 days');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :A, s.u::uuid, sha256(convert_to(repeat(s.tok, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:adm1, 'a1'), (:nar, 'a2'), (:brinv, 'a3'), (:t1, 'a4')) s (u, tok);

CREATE FUNCTION pg_temp.res(o app.action_outcome) RETURNS text LANGUAGE sql AS $$
  SELECT o.outcome || '/' || coalesce(o.reason_code, '-') || '/' || CASE WHEN o.result_id IS NULL THEN '-' ELSE 'id' END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.res(app.action_outcome) TO acube_app;

-- ---------------------------------------------------------------------------
-- One open invitation per user (11.10)
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'invitations_one_open_idx'),
  'CREATE UNIQUE INDEX invitations_one_open_idx ON public.invitations USING btree (tenant_id, user_id) WHERE ((accepted_at IS NULL) AND (revoked_at IS NULL))',
  'one unaccepted, unrevoked invitation per user');
SELECT pg_temp.assert_fails(format($$INSERT INTO invitations (tenant_id, user_id, token_hash, expires_at) VALUES (%L, %L, sha256('x'::bytea), now() + interval '1 day')$$, :A, :inv1),
  '23505', 'a second open invitation for the same user');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.database_audit_actions WHERE action = 'user.invitation_revoked'), 1::bigint, 'user.invitation_revoked is reserved');

-- ---------------------------------------------------------------------------
-- Scope failures (ACB04), indistinguishable and unrecorded
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a1', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_invitation(%L)', :b1), 'ACB04', 'a user of another company');
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_invitation(%L)', '00000000-0000-7000-8000-0000000003ff'), 'ACB04', 'an unknown user');
SELECT pg_temp.assert_fails('SELECT app.admin_revoke_invitation(NULL)', 'ACB04', 'a null user');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a4', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_invitation(%L)', :inv1), 'ACB04', 'a caller without employees.invitations.create');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a3', 32)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_invitation(%L)', :inv1), 'ACB04', 'an invitee outside the caller''s branch scope');
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_invitation(%L)', :inv2), 'ACB04', 'an invitee with no employee record, for a branch-limited caller');
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_invitation(%L)', :inv4), 'ACB04', 'an invitee with no current position, for a branch-limited caller (CX-D5a)');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action IN ('user.invitation_revoked', 'user.action_refused')), 0::bigint, 'scope failures write nothing');

-- ---------------------------------------------------------------------------
-- Refusals before any invitation state is read (r5 B2-2)
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a1', 32)) \gset
SELECT pg_temp.res(app.admin_revoke_invitation(:adm1)) AS f1 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a2', 32)) \gset
SELECT pg_temp.res(app.admin_revoke_invitation(:inv2)) AS f2 \gset
SELECT pg_temp.res(app.admin_revoke_invitation(:inv3)) AS f3 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'f1'::text || ' ' || :'f2' || ' ' || :'f3', 'refused/delegation_self/- refused/not_dominant/- refused/not_dominant/-',
  'not self; dominance over latent rights (an approved grant waiting for acceptance), before the bootstrap check');
SELECT pg_temp.assert_eq((SELECT string_agg(details::text, ' ' ORDER BY id) FROM audit_events WHERE action = 'user.action_refused'),
  (SELECT string_agg(jsonb_build_object('operation', 'admin_revoke_invitation', 'reason_code', r.reason, 'target_user_id', r.target,
     'role_id', NULL, 'request_id', NULL)::text, ' ' ORDER BY r.n)
     FROM (VALUES (1, 'delegation_self', :adm1::uuid), (2, 'not_dominant', :inv2::uuid), (3, 'not_dominant', :inv3::uuid)) r (n, reason, target)),
  'refusal details');
SELECT pg_temp.assert_eq((SELECT count(*) FROM invitations WHERE revoked_at IS NOT NULL), 0::bigint, 'refusals revoke nothing');

-- ---------------------------------------------------------------------------
-- Conflicts and revocation (r5 B5)
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a1', 32)) \gset
SELECT pg_temp.res(app.admin_revoke_invitation(:inv3)) AS c1 \gset
SELECT pg_temp.res(app.admin_revoke_invitation(:inv4)) AS c2 \gset
SELECT pg_temp.res(app.admin_revoke_invitation(:act1)) AS c3 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'c1'::text || ' ' || :'c2' || ' ' || :'c3', 'conflict/bootstrap_invitation/- conflict/invitation_not_open/- conflict/invitation_not_open/-',
  'bootstrap provenance; expired; accepted');
SELECT pg_temp.assert_eq((SELECT count(*) FROM invitations WHERE revoked_at IS NOT NULL), 0::bigint, 'conflicts revoke nothing');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'user.invitation_revoked'), 0::bigint, 'conflicts write no revocation row');
DELETE FROM notifications;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a2', 32)) \gset
SELECT pg_temp.res(app.admin_revoke_invitation(:inv1)) AS r1 \gset
SELECT pg_temp.res(app.admin_revoke_invitation(:inv1)) AS r2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'r1'::text || ' ' || :'r2', 'done/-/- conflict/invitation_not_open/-', 'revoke; a repeated call changes nothing');
SELECT pg_temp.assert_eq((SELECT (revoked_at IS NOT NULL) || ' ' || u.status || ' ' || (SELECT count(*) FROM user_roles ur WHERE ur.user_id = u.id)
  FROM invitations i JOIN users u ON u.id = i.user_id WHERE i.id = '00000000-0000-7000-8000-000000000341'), 'true invited 1',
  'the invitation is revoked; the account stays invited; the latent grant stays');
SELECT pg_temp.assert_eq((SELECT details::text || ' ' || actor_type || ' ' || actor_user_id || ' ' || entity_type || ' ' || entity_id
  FROM audit_events WHERE action = 'user.invitation_revoked'),
  (SELECT jsonb_build_object('invitation_ids', jsonb_build_array(i.id), 'cause', 'admin_revoke', 'expires_at', jsonb_build_array(i.expires_at))::text
     FROM invitations i WHERE i.id = '00000000-0000-7000-8000-000000000341') || ' user ' || :nar || ' user ' || :inv1,
  'user.invitation_revoked details (r5 D.8)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications), 0::bigint, 'no notification for a revocation (r5 B5)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_inspect_invitation(repeat('b1', 32))), 0::bigint, 'the revoked link no longer opens');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_inspect_invitation(repeat('b2', 32))), 1::bigint, 'another open link still opens');
