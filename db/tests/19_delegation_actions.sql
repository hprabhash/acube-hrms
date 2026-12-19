-- Prompt 06 migration 00009, unit D2: refusal recording and the immediate actions that
-- remove access (design v16 sections 11.5 D-2, D-3, D-5, D-6; 11.8; 11.13 "Immediate
-- actions"; Stage D proposal r5 Part F, section D.2 and D.8; decisions IMP-010, IMP-011).
-- * app.action_outcome (outcome, reason_code, result_id) is returned, never raised, for a
--   recorded refusal; the refusal commits one user.action_refused row and the
--   security.action_refused notifications, and nothing else.
-- * admin_revoke_user_role: access.roles.assign; not self (D-2); may_assign for every code
--   in the role (11.8, not_dominant); last active admin-equivalent user kept (D-3).
-- * admin_set_user_status: users.manage; not self; dominance; D-3 for disabling; disabling
--   revokes sessions and trusted devices; invited users cannot be changed; reactivating a
--   protected target needs the 11.13 workflow (interim ACB04 until unit D7).
-- * admin_revoke_user_sessions: now also not self and dominance, with a typed result.
-- * user.role_revoked, user.disabled and user.enabled are reserved for database functions
--   (r5 D.2; user.role_granted moves in D3, user.invited in D5); user.action_refused is a
--   database-only name.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set radm '''00000000-0000-7000-8000-000000000e01'''
\set rop '''00000000-0000-7000-8000-000000000e02'''
\set rnar '''00000000-0000-7000-8000-000000000e03'''
\set remp '''00000000-0000-7000-8000-000000000e04'''
\set rsen '''00000000-0000-7000-8000-000000000e05'''
\set adm1 '''00000000-0000-7000-8000-000000000e11'''
\set adm2 '''00000000-0000-7000-8000-000000000e12'''
\set op '''00000000-0000-7000-8000-000000000e13'''
\set nar '''00000000-0000-7000-8000-000000000e14'''
\set emp '''00000000-0000-7000-8000-000000000e15'''
\set sen '''00000000-0000-7000-8000-000000000e16'''
\set inv '''00000000-0000-7000-8000-000000000e17'''
\set gadm1 '''00000000-0000-7000-8000-000000000e21'''
\set gadm2 '''00000000-0000-7000-8000-000000000e22'''
\set gop '''00000000-0000-7000-8000-000000000e23'''
\set gnar '''00000000-0000-7000-8000-000000000e24'''
\set gemp '''00000000-0000-7000-8000-000000000e25'''
\set gsen '''00000000-0000-7000-8000-000000000e26'''
\set ginv '''00000000-0000-7000-8000-000000000e27'''

-- Company A. adm1 and adm2 are admin-equivalent (all-branch radm). op holds the same codes
-- as radm but only for head office, so op dominates everyone yet is never admin-equivalent
-- (11.14). nar may assign only employees.directory.view. emp holds that code; sen holds a
-- sensitive code and is disabled; inv is invited.
INSERT INTO roles (id, tenant_id, key, name) VALUES
  (:radm, :A, 'admin_like', 'Admin like'), (:rop, :A, 'branch_operator', 'Branch operator'),
  (:rnar, :A, 'narrow_admin', 'Narrow admin'), (:remp, :A, 'directory', 'Directory'),
  (:rsen, :A, 'records_viewer', 'Records viewer');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :A::uuid, r.id, pc.code, 'may_assign' FROM app.permission_codes pc, (VALUES (:radm::uuid), (:rop::uuid)) r (id) WHERE pc.scope = 'tenant'
  UNION ALL SELECT :A::uuid, r.id, c.code, 'use' FROM (VALUES (:radm::uuid), (:rop::uuid), (:rnar::uuid)) r (id), (VALUES ('users.manage'), ('access.roles.assign')) c (code)
  UNION ALL VALUES (:A::uuid, :rnar::uuid, 'employees.directory.view', 'may_assign'), (:A::uuid, :remp::uuid, 'employees.directory.view', 'use'),
                   (:A::uuid, :rsen::uuid, 'employees.records.view', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:adm1, :A, 'adm1@tenant-a.example', 'Admin one', 'active'), (:adm2, :A, 'adm2@tenant-a.example', 'Admin two', 'active'),
  (:op, :A, 'op@tenant-a.example', 'Operator', 'active'), (:nar, :A, 'nar@tenant-a.example', 'Narrow', 'active'),
  (:emp, :A, 'emp@tenant-a.example', 'Employee', 'active'), (:inv, :A, 'inv@tenant-a.example', 'Invited', 'invited');
INSERT INTO users (id, tenant_id, email, display_name, status, disabled_at) VALUES (:sen, :A, 'sen@tenant-a.example', 'Sensitive', 'disabled', now());
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:gadm1, :A, :adm1, :radm, true, :adm1), (:gadm2, :A, :adm2, :radm, true, :adm1),
  (:gop, :A, :op, :rop, false, :adm1), (:gnar, :A, :nar, :rnar, true, :adm1),
  (:gemp, :A, :emp, :remp, true, :adm1), (:gsen, :A, :sen, :rsen, true, :adm1), (:ginv, :A, :inv, :remp, true, :adm1);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, :gop, :hq);
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000000e31', :A, :adm1, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000e32', :A, :adm2, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000e33', :A, :op, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000e34', :A, :nar, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000e35', :A, :emp, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  ('00000000-0000-7000-8000-000000000e36', :A, :emp, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO trusted_devices (id, tenant_id, user_id, token_hash, expires_at) VALUES
  ('00000000-0000-7000-8000-000000000e41', :A, :emp, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '30 days');

-- Every protected table, for the "nothing changed" checks (r5 F.5). Superuser: no RLS.
CREATE FUNCTION pg_temp.protected_state() RETURNS text LANGUAGE sql AS $$
  SELECT md5(concat_ws('|',
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM public.user_roles t),
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM public.user_role_branches t),
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM public.role_permissions t),
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM public.roles t),
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM public.users t),
    (SELECT string_agg(t.id || ':' || coalesce(t.revoked_at::text, '-'), ',' ORDER BY t.id) FROM public.sessions t),
    (SELECT string_agg(t::text, ',' ORDER BY t::text) FROM public.trusted_devices t)))
$$;
CREATE FUNCTION pg_temp.recipients(p_type text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(n.recipient_user_id::text, ',' ORDER BY n.recipient_user_id), '')
    FROM public.notifications n WHERE n.notification_type = p_type
$$;
CREATE FUNCTION pg_temp.refusals() RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM public.audit_events WHERE action = 'user.action_refused'
$$;
CREATE FUNCTION pg_temp.last_details(p_action text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT details FROM public.audit_events WHERE action = p_action ORDER BY id DESC LIMIT 1
$$;

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT string_agg(attname || ' ' || format_type(atttypid, atttypmod), ',' ORDER BY attnum)
  FROM pg_attribute WHERE attrelid = 'app.action_outcome'::regclass AND attnum > 0),
  'outcome text,reason_code text,result_id uuid', 'app.action_outcome fields');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['user.role_revoked', 'user.disabled', 'user.enabled', 'user.action_refused']) r
  WHERE NOT EXISTS (SELECT 1 FROM app.database_audit_actions d WHERE d.action = r)), NULL::text, 'names missing from the reserved list');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action IN ('user.role_revoked', 'user.disabled', 'user.enabled')),
  0::bigint, 'moved names left in the application list');
SELECT pg_temp.assert_eq((SELECT string_agg(p.oid::regprocedure::text, ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p
  WHERE p.oid IN ('app.admin_revoke_user_role(uuid)'::regprocedure, 'app.admin_set_user_status(uuid,text,text,text)'::regprocedure, 'app.admin_revoke_user_sessions(uuid)'::regprocedure)
    AND has_function_privilege('acube_app', p.oid, 'EXECUTE') AND p.prorettype = 'app.action_outcome'::regtype),
  'app.admin_revoke_user_role(uuid),app.admin_revoke_user_sessions(uuid),app.admin_set_user_status(uuid,text,text,text)', 'acube_app functions returning app.action_outcome');
SELECT pg_temp.assert_eq((SELECT string_agg(f, ',' ORDER BY f) FROM unnest(ARRAY['app.record_refusal(text,text,uuid,uuid,uuid)', 'app.notify_admins(uuid,text,uuid[])',
    'app.current_user_dominates(uuid)', 'app.active_admin_remains(uuid,uuid,uuid)', 'app.lock_company_for_change(uuid)', 'app.is_protected_target(uuid)']) f
  WHERE has_function_privilege('acube_app', f::regprocedure, 'EXECUTE') OR has_function_privilege('acube_auth', f::regprocedure, 'EXECUTE')
     OR has_function_privilege('acube_platform', f::regprocedure, 'EXECUTE')), NULL::text, 'internal D2 helpers callable by a runtime role');
-- F.7 item 8: acube_app cannot write a refusal itself.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.assert_blocked(format($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type) VALUES (%L, 'user', %L, 'user.action_refused', 'user')$$, :A, :adm1), 'acube_app inserts user.action_refused');
SELECT pg_temp.assert_blocked(format($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type) VALUES (%L, 'user', %L, 'user.role_revoked', 'user')$$, :A, :adm1), 'acube_app inserts user.role_revoked');
ROLLBACK;

-- ---------------------------------------------------------------------------
-- Out-of-scope failures raise and record nothing (r5 F.7 items 5 and 6)
-- ---------------------------------------------------------------------------
SELECT pg_temp.protected_state() AS s0, pg_temp.refusals() AS f0 \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_user_role(%L)', :gemp), 'ACB04', 'revoke without a binding');
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, ''other'', NULL)', :emp, 'disabled'), 'ACB04', 'status without a binding');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.assert_fails('SELECT app.admin_revoke_user_role(''00000000-0000-7000-8000-0000000000ff'')', 'ACB04', 'revoke an absent grant');
SELECT pg_temp.assert_fails('SELECT app.admin_set_user_status(''00000000-0000-7000-8000-0000000000b1'', ''disabled'', ''other'', NULL)', 'ACB04', 'disable another company''s user');
SELECT pg_temp.assert_fails('SELECT app.admin_revoke_user_sessions(''00000000-0000-7000-8000-0000000000b1'')', 'ACB04', 'revoke another company''s sessions');
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, ''other'', NULL)', :emp, 'locked'), '22023', 'an unknown status');
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, ''other'', NULL)', :inv, 'disabled'), 'ACB04', 'change an invited user');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_user_role(%L)', :gadm2), 'ACB04', 'revoke without access.roles.assign');
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, ''other'', NULL)', :adm2, 'disabled'), 'ACB04', 'disable without users.manage');
COMMIT;
-- D-5: the rights-changing functions refuse any isolation but read committed.
BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_user_role(%L)', :gemp), '0A000', 'revoke under repeatable read');
ROLLBACK;
SELECT pg_temp.assert_eq(pg_temp.protected_state(), :'s0', 'out-of-scope failures change no protected table');
SELECT pg_temp.assert_eq(pg_temp.refusals(), :'f0'::bigint, 'out-of-scope failures record no refusal');

-- ---------------------------------------------------------------------------
-- Recorded refusals (r5 F.2, F.3, F.5, F.7 items 1-4)
-- ---------------------------------------------------------------------------
-- D-2: adm1 revokes their own grant.
DELETE FROM notifications;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('2', 64)) \gset
SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') || '/' || coalesce((r).result_id::text, '-') AS res FROM (SELECT app.admin_revoke_user_role(:gadm1) AS r) s \gset
COMMIT;
SELECT pg_temp.assert_eq(:'res'::text, 'refused/delegation_self/-', 'self-revoke is refused');
SELECT pg_temp.assert_eq(pg_temp.protected_state(), :'s0', 'a self-revoke refusal changes no protected table');
SELECT pg_temp.assert_eq(pg_temp.refusals(), :'f0'::bigint + 1, 'one refusal row committed');
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || actor_user_id || ' ' || entity_type || ' ' || entity_id FROM audit_events WHERE action = 'user.action_refused' ORDER BY id DESC LIMIT 1),
  'user ' || :adm1 || ' user ' || :adm1, 'refusal actor and entity');
SELECT pg_temp.assert_eq(pg_temp.last_details('user.action_refused'),
  jsonb_build_object('operation', 'admin_revoke_user_role', 'reason_code', 'delegation_self', 'target_user_id', :adm1, 'role_id', :radm, 'request_id', NULL),
  'refusal details have exactly the D.8 keys');
-- Notifications: active admin-equivalent users other than the actor and the target (U-17
-- default B, IMP-004). Fixed title, empty body, no link.
SELECT pg_temp.assert_eq(pg_temp.recipients('security.action_refused'), trim(both '''' from :'adm2'), 'self-revoke refusal recipients');
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT title || '|' || coalesce(body, '-') || '|' || coalesce(link_path, '-'), ',') FROM notifications),
  'A restricted security action was refused|-|-', 'refusal notification content');

-- 11.8: nar may assign only the directory code, so cannot remove adm2's admin grant.
DELETE FROM notifications;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') AS res FROM (SELECT app.admin_revoke_user_role(:gadm2) AS r) s \gset
COMMIT;
SELECT pg_temp.assert_eq(:'res'::text, 'refused/not_dominant', 'revoking a role the actor cannot assign is refused');
SELECT pg_temp.assert_eq(pg_temp.protected_state(), :'s0', 'a not_dominant refusal changes no protected table');
SELECT pg_temp.assert_eq(pg_temp.recipients('security.action_refused'), trim(both '''' from :'adm1'), 'the target adm2 and the actor are not notified');

-- Dominance for status and sessions: nar against adm1.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') AS res1 FROM (SELECT app.admin_set_user_status(:adm1, 'disabled', 'other', NULL) AS r) s \gset
SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') AS res2 FROM (SELECT app.admin_revoke_user_sessions(:adm1) AS r) s \gset
SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') AS res3 FROM (SELECT app.admin_set_user_status(:nar, 'disabled', 'other', NULL) AS r) s \gset
SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') AS res4 FROM (SELECT app.admin_revoke_user_sessions(:nar) AS r) s \gset
COMMIT;
SELECT pg_temp.assert_eq(:'res1'::text, 'refused/not_dominant', 'disabling a broader user is refused');
SELECT pg_temp.assert_eq(:'res2'::text, 'refused/not_dominant', 'revoking a broader user''s sessions is refused');
SELECT pg_temp.assert_eq(:'res3'::text, 'refused/delegation_self', 'disabling oneself is refused');
SELECT pg_temp.assert_eq(:'res4'::text, 'refused/delegation_self', 'revoking one''s own sessions through the admin function is refused');
SELECT pg_temp.assert_eq(pg_temp.protected_state(), :'s0', 'status and session refusals change no protected table');
SELECT pg_temp.assert_eq(pg_temp.refusals(), :'f0'::bigint + 6, 'six refusals committed so far');
SELECT pg_temp.assert_eq(pg_temp.last_details('user.action_refused'),
  jsonb_build_object('operation', 'admin_revoke_user_sessions', 'reason_code', 'delegation_self', 'target_user_id', :nar, 'role_id', NULL, 'request_id', NULL),
  'session refusal details');

-- ---------------------------------------------------------------------------
-- Successful revocation, D-3, and the last admin
-- ---------------------------------------------------------------------------
DELETE FROM notifications;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') || '/' || coalesce((r).result_id::text, '-') AS res FROM (SELECT app.admin_revoke_user_role(:gemp) AS r) s \gset
COMMIT;
SELECT pg_temp.assert_eq(:'res'::text, 'done/-/-', 'nar revokes the directory role');
SELECT pg_temp.assert_eq((SELECT count(*) FROM user_roles WHERE id = :gemp), 0::bigint, 'the grant is gone');
SELECT pg_temp.assert_eq(pg_temp.last_details('user.role_revoked'),
  jsonb_build_object('user_role_id', :gemp, 'role_id', :remp, 'codes', jsonb_build_array(jsonb_build_object('code', 'employees.directory.view', 'kind', 'use')),
                     'all_branches', true, 'branch_ids', '[]'::jsonb, 'request_id', NULL), 'user.role_revoked carries the D-6 fields');
SELECT pg_temp.assert_eq((SELECT actor_user_id || ' ' || entity_id FROM audit_events WHERE action = 'user.role_revoked' ORDER BY id DESC LIMIT 1), :nar || ' ' || :emp, 'revocation actor and target');
SELECT pg_temp.assert_eq(pg_temp.recipients('security.access_removed'), trim(both '''' from :'adm1') || ',' || trim(both '''' from :'adm2'), 'admins are told access was removed');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE notification_type = 'security.action_refused'), 0::bigint, 'a success writes no refusal notification');

-- op (dominant, not admin-equivalent) removes adm2's admin grant: adm1 remains.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('4', 64)) \gset
SELECT (r).outcome AS res FROM (SELECT app.admin_revoke_user_role(:gadm2) AS r) s \gset
COMMIT;
SELECT pg_temp.assert_eq(:'res'::text, 'done', 'revoking one of two admins is allowed');
SELECT pg_temp.assert_eq(app.is_admin_equivalent(:adm2), false, 'adm2 is no longer admin-equivalent');
-- D-3: removing or disabling the last active admin-equivalent user is refused.
SELECT pg_temp.protected_state() AS s1 \gset
DELETE FROM notifications;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('4', 64)) \gset
SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') AS res1 FROM (SELECT app.admin_revoke_user_role(:gadm1) AS r) s \gset
SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') AS res2 FROM (SELECT app.admin_set_user_status(:adm1, 'disabled', 'other', NULL) AS r) s \gset
COMMIT;
SELECT pg_temp.assert_eq(:'res1'::text, 'refused/delegation_last_admin', 'revoking the last admin grant is refused');
SELECT pg_temp.assert_eq(:'res2'::text, 'refused/delegation_last_admin', 'disabling the last admin is refused');
SELECT pg_temp.assert_eq(pg_temp.protected_state(), :'s1', 'last-admin refusals change no protected table');
-- Option B edge case (r5 E.2a): the target adm1 is the only other admin, so nobody is notified.
SELECT pg_temp.assert_eq(pg_temp.recipients('security.action_refused'), '', 'no recipient when the only other admin is the target');

-- ---------------------------------------------------------------------------
-- Status changes
-- ---------------------------------------------------------------------------
DELETE FROM notifications;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('4', 64)) \gset
SELECT (r).outcome AS res FROM (SELECT app.admin_set_user_status(:emp, 'disabled', 'other', NULL) AS r) s \gset
COMMIT;
SELECT pg_temp.assert_eq(:'res'::text, 'done', 'op disables emp');
SELECT pg_temp.assert_true((SELECT status = 'disabled' AND disabled_at IS NOT NULL FROM users WHERE id = :emp), 'emp is disabled');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :emp AND revoked_at IS NULL), 0::bigint, 'disabling revokes every session');
SELECT pg_temp.assert_eq((SELECT count(*) FROM trusted_devices WHERE user_id = :emp AND revoked_at IS NULL), 0::bigint, 'disabling revokes every trusted device');
SELECT pg_temp.assert_eq((SELECT actor_user_id || ' ' || entity_id FROM audit_events WHERE action = 'user.disabled' ORDER BY id DESC LIMIT 1), :op || ' ' || :emp, 'user.disabled is audited');
SELECT pg_temp.assert_eq(pg_temp.recipients('security.access_removed'), trim(both '''' from :'adm1'), 'the active admin is told');
-- Same status again: conflict, nothing written (r5 F.3; the caller rolls back).
SELECT pg_temp.protected_state() AS s2, (SELECT count(*) FROM audit_events) AS n2 \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('4', 64)) \gset
SELECT (r).outcome || '/' || coalesce((r).reason_code, '-') AS res FROM (SELECT app.admin_set_user_status(:emp, 'disabled', 'other', NULL) AS r) s \gset
ROLLBACK;
SELECT pg_temp.assert_eq(:'res'::text, 'conflict/no_change', 'disabling a disabled user is a conflict');
SELECT pg_temp.assert_eq(pg_temp.protected_state(), :'s2', 'a conflict changes nothing');
-- Reactivating an unprotected user is immediate; old sessions stay revoked.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('4', 64)) \gset
SELECT (r).outcome AS res FROM (SELECT app.admin_set_user_status(:emp, 'active', 'returned', NULL) AS r) s \gset
COMMIT;
SELECT pg_temp.assert_eq(:'res'::text, 'done', 'op reactivates emp');
SELECT pg_temp.assert_true((SELECT status = 'active' AND disabled_at IS NULL FROM users WHERE id = :emp), 'emp is active');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :emp AND revoked_at IS NULL), 0::bigint, 'old sessions stay revoked');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'user.enabled' AND entity_id = :emp), 1::bigint, 'user.enabled is audited');
-- Since unit D7b a reactivation is a recovery (11.17): op joins emp's restricted set, and unit
-- D7c would then refuse op's later actions on emp. The row is cleared here as the owner,
-- standing in for the clearance of unit D7e, so the rest of this file tests D2 behaviour
-- (test 30 covers the bars).
SELECT pg_temp.assert_eq((SELECT count(*) FROM recovery_restrictions WHERE target_user_id = :emp AND cleared_at IS NULL), 1::bigint,
  'the reactivation added a restriction row');
UPDATE recovery_restrictions SET cleared_at = now(), cleared_by_auth_event_id = uuidv7() WHERE target_user_id = :emp;
-- 11.13: reactivating a protected target (a sensitive right) is not immediate: since unit
-- D7b it files a pending reactivate request (test 29 covers the workflow).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('4', 64)) \gset
SELECT (r).outcome AS res FROM (SELECT app.admin_set_user_status(:sen, 'active', 'returned', NULL) AS r) s \gset
ROLLBACK;
SELECT pg_temp.assert_eq(:'res'::text, 'pending', 'reactivating a protected target files a request');
SELECT pg_temp.assert_eq((SELECT status FROM users WHERE id = :sen), 'disabled', 'the protected target stays disabled');

-- ---------------------------------------------------------------------------
-- Sessions
-- ---------------------------------------------------------------------------
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-000000000e37', :A, :emp, sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
DELETE FROM notifications;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('4', 64)) \gset
SELECT (r).outcome AS res FROM (SELECT app.admin_revoke_user_sessions(:emp) AS r) s \gset
COMMIT;
SELECT pg_temp.assert_eq(:'res'::text, 'done', 'op revokes emp''s sessions');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :emp AND revoked_at IS NULL), 0::bigint, 'emp has no live session');
SELECT pg_temp.assert_eq(pg_temp.last_details('user.sessions_revoked'), '{"count": 1}'::jsonb, 'user.sessions_revoked keeps its count');
SELECT pg_temp.assert_eq(pg_temp.recipients('security.access_removed'), trim(both '''' from :'adm1'), 'admins are told sessions were revoked');

-- ---------------------------------------------------------------------------
-- D-5: after the company lock the actor is re-checked against committed state. A session
-- revoked (or an actor disabled) after binding can no longer change rights (IMP-011).
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
RESET ROLE;
UPDATE sessions SET revoked_at = now() WHERE id = '00000000-0000-7000-8000-000000000e34';
SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails(format('SELECT app.admin_set_user_status(%L, %L, ''other'', NULL)', :emp, 'disabled'), 'ACB04', 'an actor whose session was revoked after binding');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('5', 64)) \gset
RESET ROLE;
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = :nar;
SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_fails(format('SELECT app.admin_revoke_user_sessions(%L)', :emp), 'ACB04', 'an actor disabled after binding');
ROLLBACK;
