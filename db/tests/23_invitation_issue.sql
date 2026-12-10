-- Prompt 06 migration 00009, unit D5b: issuing and re-issuing an invitation (design v16
-- sections 11.2, 11.6, 11.10, 11.12 C, E; Stage D proposal r5 E.3 #1, D.8; owner decision
-- of 2026-12-07 on app.mailer_keys; decision IMP-015).
-- * app.mailer_keys holds the mailer's public key. It ships empty and has no runtime
--   privilege; token writers fail closed (ACB02) while no key is active. Owner-only
--   install and retire.
-- * admin_issue_invitation(user_id, email, display_name, expires_at): use of
--   employees.invitations.create; expiry within invitation_max_seconds (ACB02 until the
--   owner sets it); a new account (user_id null) only for a caller with all-branch scope;
--   an email taken in this company or another gives the same generic error; a re-issue
--   only to an invited user in scope, to the same email, with dominance, never to a
--   bootstrap user (ACB04 for each: not a recorded refusal, r5 F.2). Earlier unaccepted, unrevoked invitations, expired ones included, are
--   revoked (cause reissue). The token goes only to the encrypted outbox; the result
--   carries the invitation ID.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set brx '''00000000-0000-7000-8000-000000000409'''
\set radm '''00000000-0000-7000-8000-000000000401'''
\set rinv '''00000000-0000-7000-8000-000000000402'''
\set adm1 '''00000000-0000-7000-8000-000000000411'''
\set nar '''00000000-0000-7000-8000-000000000412'''
\set brinv '''00000000-0000-7000-8000-000000000413'''
\set t1 '''00000000-0000-7000-8000-000000000414'''
\set inv1 '''00000000-0000-7000-8000-000000000415'''
\set inv2 '''00000000-0000-7000-8000-000000000416'''
\set inv3 '''00000000-0000-7000-8000-000000000417'''
\set inv5 '''00000000-0000-7000-8000-000000000418'''
\set b1 '''00000000-0000-7000-8000-0000000000b1'''

-- adm1: admin-equivalent. nar: use of employees.invitations.create for all branches,
-- may_assign of the directory code only. brinv: the same role for branch X only. t1: no
-- rights. inv1: invited, employee in head office, an expired invitation only. inv2:
-- invited, a latent admin grant. inv3: invited, a bootstrap grant. inv5: invited, employee
-- in branch X, an open invitation.
INSERT INTO branches (id, tenant_id, code, name) VALUES (:brx, :A, 'BRX', 'Branch X');
INSERT INTO roles (id, tenant_id, key, name) VALUES (:radm, :A, 'admin_like', 'Admin like'), (:rinv, :A, 'inviter', 'Inviter');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT :A::uuid, :radm::uuid, pc.code, 'may_assign' FROM app.permission_codes pc WHERE pc.scope = 'tenant'
  UNION ALL SELECT :A::uuid, :radm::uuid, c, 'use' FROM unnest(ARRAY['users.manage', 'access.roles.assign', 'employees.invitations.create']) c
  UNION ALL VALUES (:A::uuid, :rinv::uuid, 'employees.invitations.create', 'use'), (:A::uuid, :rinv::uuid, 'employees.directory.view', 'may_assign');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:adm1, :A, 'adm1@tenant-a.example', 'Admin one', 'active'), (:nar, :A, 'nar@tenant-a.example', 'Narrow', 'active'),
  (:brinv, :A, 'brinv@tenant-a.example', 'Branch inviter', 'active'), (:t1, :A, 't1@tenant-a.example', 'Target one', 'active'),
  (:inv1, :A, 'inv1@tenant-a.example', 'Invitee one', 'invited'), (:inv2, :A, 'inv2@tenant-a.example', 'Invitee two', 'invited'),
  (:inv3, :A, 'inv3@tenant-a.example', 'Invitee three', 'invited'), (:inv5, :A, 'inv5@tenant-a.example', 'Invitee five', 'invited');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by, provenance) VALUES
  ('00000000-0000-7000-8000-000000000421', :A, :adm1, :radm, true, :adm1, NULL), ('00000000-0000-7000-8000-000000000422', :A, :nar, :rinv, true, :adm1, NULL),
  ('00000000-0000-7000-8000-000000000423', :A, :brinv, :rinv, false, :adm1, NULL),
  ('00000000-0000-7000-8000-000000000425', :A, :inv2, :radm, true, :adm1, NULL), ('00000000-0000-7000-8000-000000000426', :A, :inv3, :radm, true, :adm1, 'bootstrap_second_admin');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000000423', :brx);
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  ('00000000-0000-7000-8000-000000000431', :A, :inv1, 'ATS-000401', 'Invitee', 'One', 'inv1@tenant-a.example', '2026-01-05', 'active'),
  ('00000000-0000-7000-8000-000000000432', :A, :inv5, 'ATS-000402', 'Invitee', 'Five', 'inv5@tenant-a.example', '2026-01-05', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, '00000000-0000-7000-8000-000000000431', '2026-01-05', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'),
  (:A, '00000000-0000-7000-8000-000000000432', '2026-01-05', :brx, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO invitations (id, tenant_id, user_id, token_hash, invited_by_user_id, created_at, expires_at) VALUES
  ('00000000-0000-7000-8000-000000000441', :A, :inv1, sha256(convert_to(repeat('d1', 32), 'UTF8')), :adm1, now() - interval '3 days', now() - interval '1 day'),
  ('00000000-0000-7000-8000-000000000445', :A, :inv5, sha256(convert_to(repeat('d5', 32), 'UTF8')), :adm1, now(), now() + interval '2 days');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at)
SELECT :A, s.u::uuid, sha256(convert_to(repeat(s.tok, 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()
  FROM (VALUES (:adm1, 'a1'), (:nar, 'a2'), (:brinv, 'a3'), (:t1, 'a4')) s (u, tok);

-- ---------------------------------------------------------------------------
-- The mailer key store (owner decision 2026-12-07)
-- ---------------------------------------------------------------------------
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.mailer_keys), 0::bigint, 'app.mailer_keys ships empty');
SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'app' AND table_name = 'mailer_keys'
  AND grantee IN ('acube_app', 'acube_auth', 'acube_platform', 'PUBLIC')), 0::bigint, 'no runtime privilege on app.mailer_keys');
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname || ':' || has_function_privilege('acube_app', p.oid, 'EXECUTE'), ',' ORDER BY p.proname)
  FROM pg_proc p WHERE p.pronamespace = 'app'::regnamespace AND p.proname IN ('install_mailer_key', 'retire_mailer_key', 'mailer_encrypt')),
  'install_mailer_key:false,mailer_encrypt:false,retire_mailer_key:false', 'key management and encryption are not runtime functions');
SET ROLE acube_owner;
SELECT pg_temp.assert_fails($$SELECT app.install_mailer_key('bad', 'not a key')$$, '22023', 'a value that is not an armored public key');
SELECT pg_temp.assert_fails($$SELECT app.install_mailer_key('bad', E'-----BEGIN PGP PRIVATE KEY BLOCK-----\n\nxx\n-----END PGP PRIVATE KEY BLOCK-----')$$,
  '22023', 'a private key is never stored');
RESET ROLE;

-- No active key: a token writer fails closed.
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a1', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(NULL, 'new1@tenant-a.example', 'New one', now() + interval '1 day')$$),
  'ACB02', 'no active mailer key');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM users WHERE email = 'new1@tenant-a.example'), 0::bigint, 'nothing is written without a key');

\i db/tests/_mailer_key.sql
SELECT pg_temp.assert_eq((SELECT kid || ' ' || status || ' ' || ext.pgp_key_id(public_key) FROM app.mailer_keys), 'test1 active 791825CA6FE1AC75',
  'the synthetic key is active and stored in binary form');

-- No approved lifetime: fails closed too (G10).
DELETE FROM app.security_parameters WHERE key = 'invitation_max_seconds';
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a1', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(NULL, 'new1@tenant-a.example', 'New one', now() + interval '1 day')$$),
  'ACB02', 'invitation_max_seconds not configured');
COMMIT;
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');

-- ---------------------------------------------------------------------------
-- Permission, input shape, scope and the generic email error
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a4', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'new1@tenant-a.example', 'New one', now() + interval '1 day')$$,
  'ACB04', 'a caller without employees.invitations.create');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a1', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'new1@tenant-a.example', 'New one', NULL)$$, '22023', 'no expiry');
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'new1@tenant-a.example', 'New one', now() - interval '1 minute')$$, '22023', 'an expiry in the past');
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'new1@tenant-a.example', 'New one', now() + interval '8 days')$$, '22023', 'an expiry beyond invitation_max_seconds');
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'not-an-email', 'New one', now() + interval '1 day')$$, '22023', 'a malformed email');
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'new 1@tenant-a.example', 'New one', now() + interval '1 day')$$, '22023', 'an email with a space');
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, NULL, 'New one', now() + interval '1 day')$$, '22023', 'a new account without an email');
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'new1@tenant-a.example', '   ', now() + interval '1 day')$$, '22023', 'a blank display name');
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'new1@tenant-a.example', E'New\tone', now() + interval '1 day')$$, '22023', 'a control character in the display name');
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'ADM1@tenant-a.example', 'Someone', now() + interval '1 day')$$, 'ACB04', 'an email taken in this company (any case)');
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'bala@tenant-b.example', 'Someone', now() + interval '1 day')$$, 'ACB04', 'an email taken in another company: the same error');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a3', 32)) \gset
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'new1@tenant-a.example', 'New one', now() + interval '1 day')$$,
  'ACB04', 'a new account needs all-branch scope (it has no employee record yet)');
SELECT pg_temp.assert_fails($$SELECT app.admin_issue_invitation(NULL, 'adm1@tenant-a.example', 'Someone', now() + interval '1 day')$$,
  'ACB04', 'a branch-limited caller cannot probe emails');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action IN ('user.invited', 'user.invitation_revoked', 'user.action_refused')), 0::bigint,
  'failures write nothing');

-- ---------------------------------------------------------------------------
-- A new account
-- ---------------------------------------------------------------------------
-- Observe what the issuing function hands to the encryption helper without keeping it
-- (CX-D5b-2): the wrapper records only the token's hash, whether the ciphertext contains
-- the plaintext, and whether the token opens an invitation at that moment. The real
-- helper is tested above (key store) and below (key id of each payload).
CREATE TABLE pg_temp.observed (token_hash bytea, plaintext_absent boolean, link_opens bigint, ciphertext bytea);
ALTER FUNCTION app.mailer_encrypt(text) RENAME TO mailer_encrypt_real;
CREATE FUNCTION app.mailer_encrypt(p_plain text) RETURNS bytea
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $f$
DECLARE c bytea := app.mailer_encrypt_real(p_plain);
BEGIN
  INSERT INTO pg_temp.observed VALUES (app.token_hash(p_plain), position(convert_to(p_plain, 'UTF8') IN c) = 0,
                                       (SELECT count(*) FROM app.auth_inspect_invitation(p_plain)), c);
  RETURN c;
END $f$;

BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a2', 32)) \gset
SELECT app.admin_issue_invitation(NULL, '  New1@Tenant-A.example ', ' New one ', now() + interval '2 days') AS n1id \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT u.email || ' ' || u.display_name || ' ' || u.status || ' ' || i.invited_by_user_id || ' ' || (i.accepted_at IS NULL AND i.revoked_at IS NULL)
  FROM invitations i JOIN users u ON u.tenant_id = i.tenant_id AND u.id = i.user_id WHERE i.id = :'n1id'),
  'New1@Tenant-A.example New one invited ' || :nar || ' true', 'the account is created invited; the email and name are trimmed; the result is the invitation id');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_temp.observed), 1::bigint, 'one token encrypted');
SELECT pg_temp.assert_eq((SELECT (i.token_hash = ob.token_hash) || ' ' || ob.plaintext_absent || ' ' || ob.link_opens FROM invitations i, pg_temp.observed ob WHERE i.id = :'n1id'),
  'true true 1', 'the encrypted token is exactly the invitation''s token, absent from the ciphertext, and its link opens');
SELECT pg_temp.assert_eq((SELECT o.kind || ' ' || ext.pgp_key_id(o.payload_ciphertext) || ' ' || (o.user_id = i.user_id) || ' ' || (o.sent_at IS NULL)
     || ' ' || (o.payload_ciphertext = ob.ciphertext)
   FROM app.auth_email_outbox o, invitations i, pg_temp.observed ob WHERE i.id = :'n1id'),
  'invitation 791825CA6FE1AC75 true true true', 'one outbox row: that ciphertext, encrypted to the active key');
SELECT pg_temp.assert_eq((SELECT details::text || ' ' || actor_user_id || ' ' || entity_type || ' ' || entity_id FROM audit_events WHERE action = 'user.invited'),
  (SELECT jsonb_build_object('invitation_id', i.id, 'expires_at', i.expires_at, 'account_created', true)::text || ' ' || :nar || ' user ' || i.user_id
     FROM invitations i WHERE i.id = :'n1id'), 'user.invited details');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications), 0::bigint, 'no notification for an invitation (r5 E.2)');

-- ---------------------------------------------------------------------------
-- Re-issue
-- ---------------------------------------------------------------------------
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a1', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(%L, NULL, NULL, now() + interval '1 day')$$, :t1), 'ACB04', 'an active user is never re-invited');
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(%L, NULL, NULL, now() + interval '1 day')$$, :b1), 'ACB04', 'a user of another company');
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(%L, NULL, NULL, now() + interval '1 day')$$, '00000000-0000-7000-8000-0000000004ff'), 'ACB04', 'an unknown user');
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(%L, 'other@tenant-a.example', NULL, now() + interval '1 day')$$, :inv1), '22023', 'a re-issue to another email');
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(%L, NULL, 'Another name', now() + interval '1 day')$$, :inv1), '22023', 'a re-issue that renames the user');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a3', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(%L, 'other@tenant-a.example', NULL, now() + interval '1 day')$$, :inv1),
  'ACB04', 'an invitee outside the caller''s branch scope (before the email check)');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a2', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(%L, NULL, NULL, now() + interval '1 day')$$, :inv2), 'ACB04', 'no dominance over latent rights');
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(%L, NULL, NULL, now() + interval '1 day')$$, :inv3), 'ACB04', 'no dominance over a bootstrap user');
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a1', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(%L, NULL, NULL, now() + interval '1 day')$$, :inv3), 'ACB04', 'bootstrap users use only 11.10 and 11.11, even for an admin');
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action IN ('user.action_refused', 'user.invitation_revoked')), 0::bigint, 'nothing recorded; nothing revoked');
SELECT pg_temp.assert_eq((SELECT count(*) FROM invitations WHERE user_id IN (:inv2, :inv3)), 0::bigint, 'no invitation issued');

-- inv1's only invitation has expired but still holds the open-invitation slot (CX-D5a-1).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a2', 32)) \gset
SELECT app.admin_issue_invitation(:inv1, 'INV1@tenant-a.example', 'Invitee one', now() + interval '1 day') AS r1id \gset
COMMIT;
SELECT pg_temp.assert_eq('done ' || (SELECT string_agg(i.id::text || '=' || (i.revoked_at IS NOT NULL), ',' ORDER BY i.created_at) FROM invitations i WHERE i.user_id = :inv1),
  'done 00000000-0000-7000-8000-000000000441=true,' || :'r1id' || '=false', 'a re-issue revokes the expired invitation and issues one new one');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'user.invitation_revoked' AND entity_id = :inv1),
  (SELECT jsonb_build_object('invitation_ids', jsonb_build_array(i.id), 'cause', 'reissue', 'expires_at', jsonb_build_array(i.expires_at))::text
     FROM invitations i WHERE i.id = '00000000-0000-7000-8000-000000000441'), 'user.invitation_revoked, cause reissue');
SELECT pg_temp.assert_eq((SELECT details->>'account_created' FROM audit_events WHERE action = 'user.invited' AND entity_id = :inv1), 'false', 're-issue: no account created');

-- A branch-limited caller re-issues inside its scope; the open invitation is revoked.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a3', 32)) \gset
SELECT (app.admin_issue_invitation(:inv5, NULL, NULL, now() + interval '1 day') IS NOT NULL) AS r2 \gset
COMMIT;
SELECT pg_temp.assert_eq(:'r2'::text || ' ' || (SELECT count(*) FILTER (WHERE revoked_at IS NULL) || '/' || count(*) FROM invitations WHERE user_id = :inv5),
  't 1/2', 'in-scope re-issue; one open invitation remains');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_inspect_invitation(repeat('d5', 32))), 0::bigint, 'the earlier link no longer opens');
SELECT pg_temp.assert_eq((SELECT count(*) || ' ' || count(DISTINCT ext.pgp_key_id(payload_ciphertext)) FROM app.auth_email_outbox), '3 1', 'one outbox row per invitation issued');

-- Key rotation: a retired key cannot be used; with none active, writers fail closed again.
SET ROLE acube_owner;
SELECT app.retire_mailer_key('test1');
RESET ROLE;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a1', 32)) \gset
SELECT pg_temp.assert_fails(format($$SELECT app.admin_issue_invitation(%L, NULL, NULL, now() + interval '1 day')$$, :inv5), 'ACB02', 'no active key after retirement');
COMMIT;
