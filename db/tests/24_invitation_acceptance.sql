-- Prompt 06 migration 00009, unit D5c: acceptance re-checks every latent grant (design v16
-- D-4, D-9, D-12, sections 11.7 "Invited targets", 11.12 A, C, D; Stage D proposal r5 E.2 #1
-- and #4, D.8; U-12; decision IMP-016).
-- * Under the company lock, before activation, each grant of the invitee (bootstrap grants
--   excepted: unit D6) is checked against the granter's current rights (active, use of
--   access.roles.assign, D-12 scope, may_assign of every code, not the invitee) and
--   against 11.12 A: the approval triggers the grant would raise now.
-- * An approved (gated) grant also needs its approval to hold: the role version equals the
--   approved version, the approver is still an active admin-equivalent user, and the
--   recipient, email, role and branch scope match the approved request (11.12 C).
-- * A failed ordinary grant is deleted, audited (user.role_revoked) and the admins are
--   notified (security.grant_removed_at_acceptance). A failed grant that needs approval
--   now becomes a new pending request (role_grant.requested; security.approval_requested).
--   The account is activated either way; events written here name the invitee (U-12).
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set brx '''00000000-0000-7000-8000-000000000509'''
\set radm '''00000000-0000-7000-8000-000000000501'''
\set rgr '''00000000-0000-7000-8000-000000000502'''
\set rdir '''00000000-0000-7000-8000-000000000503'''
\set rdir2 '''00000000-0000-7000-8000-000000000504'''
\set rsen '''00000000-0000-7000-8000-000000000505'''
\set rsen2 '''00000000-0000-7000-8000-000000000506'''
\set adm1 '''00000000-0000-7000-8000-000000000511'''
\set adm2 '''00000000-0000-7000-8000-000000000512'''
\set adm3 '''00000000-0000-7000-8000-000000000513'''
\set gr1 '''00000000-0000-7000-8000-000000000514'''
\set gr2 '''00000000-0000-7000-8000-000000000515'''
\set gr3 '''00000000-0000-7000-8000-000000000516'''
\set i1 '''00000000-0000-7000-8000-000000000521'''
\set i2 '''00000000-0000-7000-8000-000000000522'''
\set i3 '''00000000-0000-7000-8000-000000000523'''
\set i4 '''00000000-0000-7000-8000-000000000524'''
\set i5 '''00000000-0000-7000-8000-000000000525'''
\set i6 '''00000000-0000-7000-8000-000000000526'''
\set i7 '''00000000-0000-7000-8000-000000000527'''
\set i8 '''00000000-0000-7000-8000-000000000528'''
\set i9 '''00000000-0000-7000-8000-000000000529'''
\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''

SELECT min(code) AS sen FROM app.permission_codes WHERE scope = 'tenant' AND sensitive \gset

-- adm1, adm2, adm3: admin-equivalent. gr1, gr2: granters for all branches (use of
-- access.roles.assign; may_assign of the directory code and of one sensitive code). gr3:
-- the same role for branch X only. Invitees i1-i9, each with an open invitation.
INSERT INTO branches (id, tenant_id, code, name) VALUES (:brx, :A, 'BRX', 'Branch X');
INSERT INTO roles (id, tenant_id, key, name) VALUES
  (:radm, :A, 'admin_like', 'Admin like'), (:rgr, :A, 'granter', 'Granter'), (:rdir, :A, 'directory', 'Directory'),
  (:rdir2, :A, 'directory_two', 'Directory two'), (:rsen, :A, 'sensitive', 'Sensitive'), (:rsen2, :A, 'sensitive_two', 'Sensitive two');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :A::uuid, :radm::uuid, pc.code, 'may_assign' FROM app.permission_codes pc WHERE pc.scope = 'tenant'
  UNION ALL SELECT :A::uuid, :radm::uuid, c, 'use' FROM unnest(ARRAY['users.manage', 'access.roles.assign']) c
  UNION ALL VALUES (:A::uuid, :rgr::uuid, 'access.roles.assign', 'use'), (:A::uuid, :rgr::uuid, 'employees.directory.view', 'may_assign'),
                   (:A::uuid, :rgr::uuid, :'sen', 'may_assign'),
                   (:A::uuid, :rdir::uuid, 'employees.directory.view', 'use'), (:A::uuid, :rdir2::uuid, 'employees.directory.view', 'use'),
                   (:A::uuid, :rsen::uuid, :'sen', 'use'), (:A::uuid, :rsen2::uuid, :'sen', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status)
  SELECT u.id::uuid, :A::uuid, u.e || '@tenant-a.example', u.e, u.s
    FROM (VALUES (:adm1, 'adm1', 'active'), (:adm2, 'adm2', 'active'), (:adm3, 'adm3', 'active'), (:gr1, 'gr1', 'active'),
                 (:gr2, 'gr2', 'active'), (:gr3, 'gr3', 'active'), (:i1, 'i1', 'invited'), (:i2, 'i2', 'invited'), (:i3, 'i3', 'invited'),
                 (:i4, 'i4', 'invited'), (:i5, 'i5', 'invited'), (:i6, 'i6', 'invited'), (:i7, 'i7', 'invited'), (:i8, 'i8', 'invited'),
                 (:i9, 'i9', 'invited')) u (id, e, s);
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000531', :A, :adm1, :radm, true, :adm1), ('00000000-0000-7000-8000-000000000532', :A, :adm2, :radm, true, :adm1),
  ('00000000-0000-7000-8000-000000000533', :A, :adm3, :radm, true, :adm1), ('00000000-0000-7000-8000-000000000534', :A, :gr1, :rgr, true, :adm1),
  ('00000000-0000-7000-8000-000000000535', :A, :gr2, :rgr, true, :adm1), ('00000000-0000-7000-8000-000000000536', :A, :gr3, :rgr, false, :adm1);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000536', :brx);
INSERT INTO invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  SELECT :A, u, sha256(convert_to(repeat(t, 32), 'UTF8')), :adm1, now() + interval '1 day'
    FROM (VALUES (:i1::uuid, 'f1'), (:i2::uuid, 'f2'), (:i3::uuid, 'f3'), (:i4::uuid, 'f4'), (:i5::uuid, 'f5'), (:i6::uuid, 'f6'),
                 (:i7::uuid, 'f7'), (:i8::uuid, 'f8'), (:i9::uuid, 'f9')) v (u, t);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :A, s.u::uuid, sha256(convert_to(repeat(s.tok, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:adm2, 'a2'), (:adm3, 'a3'), (:gr1, 'a4'), (:gr2, 'a5'), (:gr3, 'a6')) s (u, tok);

-- ---------------------------------------------------------------------------
-- Latent grants, made through the real functions
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a4', 32)) \gset
SELECT (app.admin_grant_user_role(:i1, :rdir, true, '{}')).outcome AS g1 \gset
SELECT (app.admin_grant_user_role(:i8, :rdir2, true, '{}')).outcome AS g8 \gset
SELECT (o).outcome AS g5, (o).result_id AS q5 FROM (SELECT app.admin_grant_user_role(:i5, :rsen, true, '{}') AS o OFFSET 0) r \gset
SELECT (o).outcome AS g6, (o).result_id AS q6 FROM (SELECT app.admin_grant_user_role(:i6, :rsen, true, '{}') AS o OFFSET 0) r \gset
SELECT (o).outcome AS g7, (o).result_id AS q7 FROM (SELECT app.admin_grant_user_role(:i7, :rsen, true, '{}') AS o OFFSET 0) r \gset
SELECT (o).outcome AS g9, (o).result_id AS q9 FROM (SELECT app.admin_grant_user_role(:i9, :rsen2, true, '{}') AS o OFFSET 0) r \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a5', 32)) \gset
SELECT (app.admin_grant_user_role(:i2, :rdir, true, '{}')).outcome AS g2 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a6', 32)) \gset
SELECT (app.admin_grant_user_role(:i3, :rdir, false, ARRAY[:brx::uuid])).outcome AS g3 \gset
COMMIT;
SELECT pg_temp.assert_eq(concat_ws(' ', :'g1', :'g2', :'g3', :'g5', :'g6', :'g7', :'g8', :'g9'), 'done done done pending pending pending done pending', 'setup grants');
SELECT permission_version AS vsen FROM roles WHERE id = :rsen \gset
SELECT permission_version AS vsen2 FROM roles WHERE id = :rsen2 \gset
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a2', 32)) \gset
SELECT (app.admin_approve_role_grant(:'q5', :vsen)).outcome || (app.admin_approve_role_grant(:'q7', :vsen)).outcome
       || (app.admin_approve_role_grant(:'q9', :vsen2)).outcome AS ap1 \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a3', 32)) \gset
SELECT (app.admin_approve_role_grant(:'q6', :vsen)).outcome AS ap2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'ap1'::text || :'ap2', 'donedonedonedone', 'setup approvals');
-- i4: a grant recorded as made by the invitee itself (direct data; no function allows it).
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:A, :i4, :rdir, true, :i4);

-- ---------------------------------------------------------------------------
-- The world changes before acceptance
-- ---------------------------------------------------------------------------
UPDATE users SET status = 'disabled', disabled_at = now() WHERE id IN (:gr2, :adm3);                     -- i2: granter disabled; i6: approver disabled
UPDATE user_role_branches SET branch_id = :hq WHERE user_role_id = '00000000-0000-7000-8000-000000000536';  -- i3: granter's scope moved
UPDATE users SET email = 'i7-changed@tenant-a.example' WHERE id = :i7;              -- i7: recipient email differs from the approval
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :rdir2, :'sen', 'use');           -- i8: now sensitive
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :rsen2, 'employees.directory.view', 'use');  -- i9: new version
DELETE FROM notifications;
SELECT id AS mark FROM audit_events ORDER BY id DESC LIMIT 1 \gset

-- ---------------------------------------------------------------------------
-- Acceptance
-- ---------------------------------------------------------------------------
-- 00106 (D-36b): Google needs the company's own domain on its list.
UPDATE organization_settings SET google_sign_in_domains = '{tenant-a.example}' WHERE tenant_id = :A;
SET ROLE acube_auth;
SELECT string_agg((app.auth_accept_invitation(repeat(t, 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$')::text, ',' ORDER BY t) AS acc
  FROM unnest(ARRAY['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8']) t \gset
SELECT app.auth_accept_invitation_google(repeat('f9', 32), 'https://accounts.google.com', 'google-subject-i9', 'i9@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt(:i9, 'google', '-', 'link_google', pg_temp.gctx('https://accounts.google.com', 'google-subject-i9')), NULL, NULL) ~ '^[0-9a-f]{64}$' AS acc9 \gset
SELECT pg_temp.assert_eq(app.auth_accept_invitation(repeat('f1', 32), :hash1, NULL, NULL), NULL::text, 'a second acceptance fails');
RESET ROLE;
SELECT pg_temp.assert_eq(:'acc'::text || ',' || :'acc9', 'true,true,true,true,true,true,true,true,t', 'every account is activated (password and Google)');
SELECT pg_temp.assert_eq((SELECT string_agg(status, ',') FROM (SELECT DISTINCT status FROM users WHERE id IN (:i1, :i2, :i3, :i4, :i5, :i6, :i7, :i8, :i9)) s), 'active', 'all active');

SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name || ':' || r.key, ',' ORDER BY u.display_name) FROM user_roles ur
    JOIN users u ON u.id = ur.user_id JOIN roles r ON r.id = ur.role_id WHERE ur.user_id IN (:i1, :i2, :i3, :i4, :i5, :i6, :i7, :i8, :i9)),
  'i1:directory,i5:sensitive', 'only grants that pass every check activate');

-- Failed grants are audited by the invitee, with the reason (U-12; naming proposal 2.2).
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name || ':' || (e.actor_user_id = e.entity_id) || ':' || (e.details->>'reason')
                                            || ':' || (e.details->>'request_id' IS NOT NULL), ',' ORDER BY u.display_name)
    FROM audit_events e JOIN users u ON u.id = e.entity_id WHERE e.action = 'user.role_revoked' AND e.id > :'mark'::uuid),
  'i2:true:acceptance_check_failed:false,i3:true:acceptance_check_failed:false,i4:true:acceptance_check_failed:false,'
  'i6:true:acceptance_check_failed:true,i7:true:acceptance_check_failed:true,i8:true:acceptance_check_failed:false,i9:true:acceptance_check_failed:true',
  'user.role_revoked for each failed grant; gated ones name their approved request');

-- Grants that need approval now become new pending requests from the original requester.
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name || ':' || r.key || ':' || (q.requested_by = :gr1) || ':' || array_to_string(q.triggers, '')
                                            || ':' || (q.role_version = rl.permission_version) || ':' || q.target_email, ',' ORDER BY u.display_name)
    FROM role_grant_requests q JOIN users u ON u.id = q.target_user_id JOIN roles r ON r.id = q.role_id JOIN roles rl ON rl.id = q.role_id
   WHERE q.status = 'pending'),
  'i6:sensitive:true:C:true:i6@tenant-a.example,i7:sensitive:true:C:true:i7-changed@tenant-a.example,'
  'i8:directory_two:true:C:true:i8@tenant-a.example,i9:sensitive_two:true:C:true:i9@tenant-a.example',
  'stale approvals and newly sensitive grants are replaced by pending requests');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name || ':' || (e.actor_user_id = e.entity_id) || ':' || ((e.details->>'request_id')::uuid = q.id), ',' ORDER BY u.display_name)
    FROM audit_events e JOIN users u ON u.id = e.entity_id JOIN role_grant_requests q ON q.target_user_id = e.entity_id AND q.status = 'pending'
   WHERE e.action = 'role_grant.requested' AND e.id > :'mark'::uuid), 'i6:true:true,i7:true:true,i8:true:true,i9:true:true', 'role_grant.requested by the invitee');
SELECT pg_temp.assert_eq((SELECT count(*) FROM role_grant_requests WHERE status = 'approved'), 4::bigint, 'the earlier approvals stay as history');

-- Notifications: removed grants to the admins; new requests to the admins other than the requester.
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type || ':' || n, ',' ORDER BY notification_type) FROM (
    SELECT n.notification_type, string_agg(u.display_name, '+' ORDER BY u.display_name) || '*' || count(*) AS n
      FROM notifications n JOIN users u ON u.id = n.recipient_user_id GROUP BY n.notification_type) s),
  'security.approval_requested:adm1+adm1+adm1+adm1+adm2+adm2+adm2+adm2*8,security.grant_removed_at_acceptance:adm1+adm1+adm1+adm2+adm2+adm2*6',
  'admins are told about each removed grant and each new request');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'auth.invitation_accepted' AND entity_id IN (:i1, :i2, :i3, :i4, :i5, :i6, :i7, :i8, :i9)),
  9::bigint, 'every acceptance is audited');

-- ---------------------------------------------------------------------------
-- Several grants of one invitee (CX-D5c-1, CX-D5c-2). Direct data, as a migration might
-- leave it: no function would create these ordinary grants.
-- ---------------------------------------------------------------------------
\set i10 '''00000000-0000-7000-8000-00000000052a'''
\set i11 '''00000000-0000-7000-8000-00000000052b'''
\set rsenb '''00000000-0000-7000-8000-000000000507'''
\set rhalfa '''00000000-0000-7000-8000-000000000508'''
\set rhalfb '''00000000-0000-7000-8000-00000000050a'''
INSERT INTO roles (id, tenant_id, key, name) VALUES
  (:rsenb, :A, 'sensitive_b', 'Sensitive B'), (:rhalfa, :A, 'half_a', 'Half A'), (:rhalfb, :A, 'half_b', 'Half B');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :A::uuid, :rhalfa::uuid, pc.code, 'may_assign' FROM app.permission_codes pc WHERE pc.scope = 'tenant'
  UNION ALL VALUES (:A::uuid, :rhalfa::uuid, 'users.manage', 'use'), (:A::uuid, :rhalfb::uuid, 'access.roles.assign', 'use'),
                   (:A::uuid, :rsenb::uuid, :'sen', 'use');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:i10, :A, 'i10@tenant-a.example', 'i10', 'invited'), (:i11, :A, 'i11@tenant-a.example', 'i11', 'invited');
-- i10: grant 541 (sensitive, branch X, by gr1) is covered only by grant 542 (the same code
-- for all branches, by the disabled gr2). 542 fails D-4 after 541 was checked, so 541 must
-- be judged again without it.
-- i11: grants 543 and 544 are admin-equivalent only together (by adm1). Since D-02b (00120)
-- users.manage and access.roles.assign are sensitive, so each half alone is also a sensitive grant.
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000000541', :A, :i10, :rsenb, false, :gr1), ('00000000-0000-7000-8000-000000000542', :A, :i10, :rsen, true, :gr2),
  ('00000000-0000-7000-8000-000000000543', :A, :i11, :rhalfa, true, :adm1), ('00000000-0000-7000-8000-000000000544', :A, :i11, :rhalfb, true, :adm1);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000541', :brx);
INSERT INTO invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at) VALUES
  (:A, :i10, sha256(convert_to(repeat('fa', 32), 'UTF8')), :adm1, now() + interval '1 day'),
  (:A, :i11, sha256(convert_to(repeat('fb', 32), 'UTF8')), :adm1, now() + interval '1 day');
DELETE FROM notifications;
SELECT id AS mark2 FROM audit_events ORDER BY id DESC LIMIT 1 \gset
SET ROLE acube_auth;
SELECT (app.auth_accept_invitation(repeat('fa', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$')
    AND (app.auth_accept_invitation(repeat('fb', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$') AS acc2 \gset
RESET ROLE;
SELECT pg_temp.assert_eq(:'acc2'::text, 't', 'both accepted');
SELECT pg_temp.assert_eq((SELECT coalesce(string_agg(u.display_name || ':' || r.key, ',' ORDER BY u.display_name, r.key), '-') FROM user_roles ur
    JOIN users u ON u.id = ur.user_id JOIN roles r ON r.id = ur.role_id WHERE ur.user_id IN (:i10, :i11)),
  '-', 'i10 keeps nothing (its covering grant failed); i11 keeps neither half (both sensitive, D-02b)');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name || ':' || r.key || ':' || array_to_string(q.triggers, '') || ':' || q.requested_by
                                            || ':' || q.all_branches || ':' || array_to_string(q.branch_ids, ' '), ',' ORDER BY u.display_name)
    FROM role_grant_requests q JOIN users u ON u.id = q.target_user_id JOIN roles r ON r.id = q.role_id
   WHERE q.status = 'pending' AND q.target_user_id IN (:i10, :i11)),
  'i10:sensitive_b:C:' || :gr1 || ':false:' || :brx || ',i11:half_a:ABC:' || :adm1 || ':true:,i11:half_b:C:' || :adm1 || ':true:',
  'the uncovered grant, the admin-equivalent half and the sensitive half become pending requests');
SELECT pg_temp.assert_eq((SELECT string_agg(e.details->>'role_id', ',' ORDER BY e.id) FROM audit_events e
   WHERE e.action = 'user.role_revoked' AND e.id > :'mark2'::uuid),
  :rsen || ',' || :rsenb || ',' || :rhalfa || ',' || :rhalfb, 'removed in order: the failing cover, then the grant it covered, then the halves');
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type || ':' || n, ',' ORDER BY notification_type) FROM (
    SELECT n.notification_type, string_agg(u.display_name, '+' ORDER BY u.display_name) AS n
      FROM notifications n JOIN users u ON u.id = n.recipient_user_id GROUP BY n.notification_type) s),
  'security.approval_requested:adm1+adm2+adm2+adm2,security.grant_removed_at_acceptance:adm1+adm2',
  'notifications for the second-phase outcomes');
