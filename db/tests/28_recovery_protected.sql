-- Prompt 06 migration 00009, unit D7a: the sticky recovery_protected flag (design v16
-- sections 11.16 A and 11.13; decision IMP-020).
-- * Set whenever effective rights make the user protected: active or approved-but-inactive
--   grants, never a pending request; by statement-level triggers on user_roles,
--   role_permissions and app.permission_codes; and by the 00009 backfill.
-- * Never cleared, except under the owner-only clear_protection marker (unit D7b).
-- * is_protected_target: protected by rights now, a pending gated request, or the flag.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''
\set u1 '''00000000-0000-7000-8000-000000000901'''
\set u2 '''00000000-0000-7000-8000-000000000902'''
\set u3 '''00000000-0000-7000-8000-000000000903'''
\set u4 '''00000000-0000-7000-8000-000000000904'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:u1, :A, 'u1@tenant-a.example', 'U one', 'active'),
  (:u2, :A, 'u2@tenant-a.example', 'U two', 'invited'),
  (:u3, :A, 'u3@tenant-a.example', 'U three', 'active'),
  (:u4, :A, 'u4@tenant-a.example', 'U four', 'active');
INSERT INTO roles (id, tenant_id, key, name) VALUES
  ('00000000-0000-7000-8000-000000000911', :A, 'plain', 'Plain'),
  ('00000000-0000-7000-8000-000000000912', :A, 'records', 'Records'),
  ('00000000-0000-7000-8000-000000000913', :A, 'later', 'Later');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000911', 'holidays.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000000912', 'employees.records.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000000913', 'holidays.view', 'use');

SELECT pg_temp.assert_eq((SELECT count(*) FROM users WHERE recovery_protected), 0::bigint, 'no user starts protected');

-- A non-sensitive grant does not set the flag; a sensitive one does, even if latent.
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :u1, '00000000-0000-7000-8000-000000000911', true, :a1),
  (:A, :u2, '00000000-0000-7000-8000-000000000912', true, :a1);
SELECT pg_temp.assert_eq((SELECT string_agg(display_name || ':' || recovery_protected, ',' ORDER BY display_name) FROM users WHERE id IN (:u1, :u2)),
  'U one:false,U two:true', 'a sensitive grant sets the flag, also for an invited user (approved-but-inactive)');

-- A role edit that adds a sensitive code to a held role sets the flag for its holders.
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:A, :u3, '00000000-0000-7000-8000-000000000913', true, :a1);
SELECT pg_temp.assert_eq((SELECT recovery_protected FROM users WHERE id = :u3), false, 'not yet protected');
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-000000000913', 'employees.bank.view', 'may_assign');
SELECT pg_temp.assert_eq((SELECT recovery_protected FROM users WHERE id = :u3), true, 'a sensitive may_assign added to a held role');

-- Reclassifying a code as sensitive sets the flag for its holders.
SELECT pg_temp.assert_eq((SELECT recovery_protected FROM users WHERE id = :u1), false, 'u1 not protected');
UPDATE app.permission_codes SET sensitive = true WHERE code = 'holidays.view';
SELECT pg_temp.assert_eq((SELECT recovery_protected FROM users WHERE id = :u1), true, 'a code reclassified as sensitive');
UPDATE app.permission_codes SET sensitive = false WHERE code = 'holidays.view';

-- A pending gated request protects while open but never sets the flag.
INSERT INTO role_grant_requests (tenant_id, target_user_id, target_email, role_id, all_branches, branch_ids, role_version, use_codes, triggers, requested_by)
SELECT :A, :u4, 'u4@tenant-a.example', '00000000-0000-7000-8000-000000000912', true, '{}', r.permission_version, ARRAY['employees.records.view'], ARRAY['C'], :a1
  FROM roles r WHERE r.id = '00000000-0000-7000-8000-000000000912';
SELECT pg_temp.assert_eq((SELECT recovery_protected FROM users WHERE id = :u4) || '|' || app.is_protected_target(:u4), 'false|true', 'a pending request protects, without the flag');

-- The flag stays when rights are removed, and keeps the user protected.
DELETE FROM user_roles WHERE user_id = :u2;
SELECT pg_temp.assert_eq((SELECT recovery_protected FROM users WHERE id = :u2) || '|' || app.rights_protected(:u2) || '|' || app.is_protected_target(:u2),
  'true|false|true', 'sticky after the grant is removed');

-- Never cleared outside the clear_protection marker, not even by the owner.
SELECT pg_temp.assert_fails(format('UPDATE users SET recovery_protected = false WHERE id = %L', :u2), 'ACB05', 'clearing outside clear_protection');
SET ROLE acube_owner;
SELECT pg_temp.assert_fails(format('UPDATE public.users SET recovery_protected = false WHERE id = %L', :u2), 'ACB05', 'the owner cannot clear it either');
RESET ROLE;
BEGIN;
INSERT INTO app.protection_clearings (user_id, xact_id) VALUES (:u2, pg_current_xact_id());
UPDATE users SET recovery_protected = false WHERE id = :u2;
SELECT pg_temp.assert_eq((SELECT recovery_protected FROM users WHERE id = :u2), false, 'cleared under the marker of this transaction');
ROLLBACK;
SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'app' AND table_name = 'protection_clearings'
  AND grantee IN ('acube_app', 'acube_auth', 'acube_platform', 'PUBLIC')), 0::bigint, 'no runtime privilege on the marker');
SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.column_privileges WHERE table_schema = 'public' AND table_name = 'users'
  AND column_name = 'recovery_protected' AND privilege_type IN ('INSERT', 'UPDATE') AND grantee IN ('acube_app', 'acube_auth', 'acube_platform', 'PUBLIC')),
  0::bigint, 'no runtime role writes the flag');

-- The backfill helper marks every user protected by rights.
SET session_replication_role = replica;
UPDATE users SET recovery_protected = false;
SET session_replication_role = origin;
SELECT app.mark_recovery_protected(NULL);
SELECT pg_temp.assert_eq((SELECT string_agg(display_name, ',' ORDER BY display_name) FROM users WHERE tenant_id = :A AND recovery_protected),
  (SELECT string_agg(display_name, ',' ORDER BY display_name) FROM users WHERE tenant_id = :A AND app.rights_protected(id)), 'backfill marks exactly the users protected by rights');
