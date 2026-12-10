-- Prompt 06 migration 00009, unit D6b: re-issuing the first admin's invitation (design v16
-- sections 11.10, 11.12 I; Stage D proposal r5 D.3 #30, D.8, platform log, E.3 #2 and #6,
-- E1; decision IMP-018).
-- * platform_reissue_first_admin_invitation(token, tenant_id): a verified platform session;
--   under the company lock: the company is active, the first admin is still invited with the
--   recorded email, no active admin-equivalent user exists, and first_admin_reissue_min_seconds
--   have passed since the last re-issue (ACB02 until the owner approves the value). Every
--   failure is the generic ACB04.
-- * Revokes every unaccepted, unrevoked invitation of the first admin, creates one new one
--   (expiry invitation_max_seconds), writes first_admin_invitation and first_admin_notice
--   (no token) to the outbox, records the time, and is audited in both logs.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
\set P1 '00000000-0000-7000-8000-000000000701'
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES (:'P1', 'ops1@acube.example', 'Ops one', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:'P1', sha256(convert_to(repeat('9a', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:'P1', sha256(convert_to(repeat('9b', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', NULL);
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9a', 32), 'Delta', NULL, 'delta', 'DLT', 'Asia/Kolkata', 'dev@delta.example', 'Dev D') AS td \gset
SELECT app.platform_create_tenant(repeat('9a', 32), 'Epsilon', NULL, 'epsilon', 'EPS', 'Asia/Kolkata', 'eve@epsilon.example', 'Eve E') AS te \gset
RESET ROLE;
SELECT id AS fad FROM users WHERE tenant_id = :'td' \gset
SELECT id AS fae FROM users WHERE tenant_id = :'te' \gset
SELECT id AS inv0 FROM invitations WHERE tenant_id = :'td' \gset

-- ---------------------------------------------------------------------------
-- Refusals
-- ---------------------------------------------------------------------------
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_reissue_first_admin_invitation(repeat(%L, 32), %L)', '9a', :'td'), 'ACB02',
  'first_admin_reissue_min_seconds not configured');
RESET ROLE;
INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('first_admin_reissue_min_seconds', 3600, current_date, 'synthetic test value');
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_reissue_first_admin_invitation(repeat(%L, 32), %L)', '9b', :'td'), 'ACB04', 'an unverified platform session');
SELECT pg_temp.assert_fails(format('SELECT app.platform_reissue_first_admin_invitation(repeat(%L, 32), %L)', '9a', '00000000-0000-7000-8000-0000000007ff'), 'ACB04', 'an unknown company');
SELECT pg_temp.assert_fails(format('SELECT app.platform_reissue_first_admin_invitation(repeat(%L, 32), %L)', '9a', :A), 'ACB04', 'a company with no recorded first admin');
SELECT pg_temp.assert_fails(format('SELECT app.platform_reissue_first_admin_invitation(repeat(%L, 32), NULL)', '9a'), 'ACB04', 'no company');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Re-issue
-- ---------------------------------------------------------------------------
SELECT count(*) AS outbox0 FROM app.auth_email_outbox WHERE tenant_id = :'td' \gset
SET ROLE acube_platform;
SELECT app.platform_reissue_first_admin_invitation(repeat('9a', 32), :'td') IS NULL AS r1 \gset
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT string_agg((i.id = :'inv0')::text || ':' || (i.revoked_at IS NOT NULL) || ':' || (i.invited_by_user_id IS NULL), ',' ORDER BY i.created_at, i.id)
    FROM invitations i WHERE i.tenant_id = :'td'), 'true:true:true,false:false:true', 'the open invitation is revoked; one new invitation');
SELECT pg_temp.assert_eq((SELECT string_agg(o.kind || ':' || ext.pgp_key_id(o.payload_ciphertext), ',' ORDER BY o.kind)
    FROM app.auth_email_outbox o WHERE o.tenant_id = :'td' AND o.created_at = (SELECT max(created_at) FROM app.auth_email_outbox WHERE tenant_id = :'td')),
  'first_admin_invitation:791825CA6FE1AC75,first_admin_notice:791825CA6FE1AC75', 'the invitation and the notice, both encrypted');
SELECT pg_temp.assert_eq((SELECT count(*) - :outbox0 FROM app.auth_email_outbox WHERE tenant_id = :'td'), 2::bigint, 'two outbox rows');
SELECT pg_temp.assert_eq((SELECT first_admin_last_reissued_at IS NOT NULL FROM tenants WHERE id = :'td'), true, 'the re-issue time is recorded');
SELECT id AS inv1 FROM invitations WHERE tenant_id = :'td' AND revoked_at IS NULL \gset
SELECT pg_temp.assert_eq((SELECT e.actor_type || '|' || (e.actor_user_id IS NULL) || '|' || e.entity_type || '|' || e.entity_id || '|' || e.details::text
    FROM audit_events e WHERE e.tenant_id = :'td' AND e.action = 'first_admin.invitation_reissued'),
  'platform|true|user|' || :'fad' || '|' || jsonb_build_object('previous_invitation_ids', jsonb_build_array(:'inv0'::uuid), 'new_invitation_id', :'inv1'::uuid,
                                                              'platform_admin_id', :'P1'::uuid)::text, 'tenant log (r5 D.8)');
SELECT pg_temp.assert_eq((SELECT p.platform_user_id || '|' || p.target_tenant_id || '|' || p.details::text FROM platform_audit_events p WHERE p.action = 'platform.first_admin_invitation_reissued'),
  :'P1' || '|' || :'td' || '|' || jsonb_build_object('previous_invitation_ids', jsonb_build_array(:'inv0'::uuid), 'new_invitation_id', :'inv1'::uuid)::text,
  'platform log (r5 D.8)');

-- Too soon after the last re-issue; allowed again once the interval has passed.
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_reissue_first_admin_invitation(repeat(%L, 32), %L)', '9a', :'td'), 'ACB04', 'within first_admin_reissue_min_seconds');
RESET ROLE;
UPDATE tenants SET first_admin_last_reissued_at = now() - interval '2 hours' WHERE id = :'td';
SET ROLE acube_platform;
SELECT app.platform_reissue_first_admin_invitation(repeat('9a', 32), :'td') IS NULL AS r2 \gset
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FILTER (WHERE revoked_at IS NULL) || '/' || count(*) FROM invitations WHERE tenant_id = :'td'), '1/3', 'a second re-issue');

-- Ineligible companies (te): email changed; suspended; first admin accepted; an active admin.
UPDATE users SET email = 'eve2@epsilon.example' WHERE id = :'fae';
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_reissue_first_admin_invitation(repeat(%L, 32), %L)', '9a', :'te'), 'ACB04', 'the first admin''s email changed');
RESET ROLE;
UPDATE users SET email = 'eve@epsilon.example' WHERE id = :'fae';
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = :'te';
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_reissue_first_admin_invitation(repeat(%L, 32), %L)', '9a', :'te'), 'ACB04', 'a suspended company');
RESET ROLE;
UPDATE tenants SET status = 'active', suspended_at = NULL WHERE id = :'te';
-- Another active admin-equivalent user in te.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000000711', :'te', 'adm@epsilon.example', 'Adm', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by)
  SELECT :'te', '00000000-0000-7000-8000-000000000711', r.id, true, '00000000-0000-7000-8000-000000000711' FROM roles r WHERE r.tenant_id = :'te' AND r.key = 'org_admin';
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_reissue_first_admin_invitation(repeat(%L, 32), %L)', '9a', :'te'), 'ACB04', 'an active admin-equivalent user exists');
RESET ROLE;
DELETE FROM user_roles WHERE user_id = '00000000-0000-7000-8000-000000000711';
-- The first admin of td accepts the re-issued invitation; no further re-issue.
UPDATE invitations SET token_hash = sha256(convert_to(repeat('c9', 32), 'UTF8')) WHERE tenant_id = :'td' AND revoked_at IS NULL;
SET ROLE acube_auth;
SELECT app.auth_accept_invitation(repeat('c9', 32), :hash1, NULL, NULL) ~ '^[0-9a-f]{64}$' AS acc \gset
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT u.status || ':' || r.key FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE u.id = :'fad'),
  'active:org_admin', 'the re-issued invitation activates the first admin with org_admin');
UPDATE tenants SET first_admin_last_reissued_at = now() - interval '2 hours' WHERE id = :'td';
SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_reissue_first_admin_invitation(repeat(%L, 32), %L)', '9a', :'td'), 'ACB04', 'the first admin has accepted');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :'te' AND action = 'first_admin.invitation_reissued'), 0::bigint, 'refusals write nothing');
