-- Migration 00235 (Z-92f; owner decision D-48; KL-100; IMP-377): the company's Privacy and
-- Acceptable use texts, area legal. The privacy text starts as the provisional notice (D-84, 00289;
-- test 297), the acceptable use text is null until the company supplies it; every bound user of the
-- company reads them, never another company; an org admin for all branches changes them, versioned
-- and lockable. Red first: before 00235 none of this exists. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uAdm '''00000000-0000-7000-8000-0000000249c1'''
\set uBr '''00000000-0000-7000-8000-0000000249c2'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAdm, :A, 'lt-adm@tenant-a.example', 'Ada Admin', 'active'),
  (:uBr, :A, 'lt-branch@tenant-a.example', 'Bala Branch', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000249d1', :A, 'lt_adm', 'Legal admin', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000249d1', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000249e1', :A, :uAdm, '00000000-0000-7000-8000-0000000249d1', true, :uAdm),
  ('00000000-0000-7000-8000-0000000249e2', :A, :uBr, '00000000-0000-7000-8000-0000000249d1', false, :uAdm);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-0000000249e2', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:A, :uAdm, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:A, :uBr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
\set adm '''1111111111111111111111111111111111111111111111111111111111111111'''
\set br '''2222222222222222222222222222222222222222222222222222222222222222'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set balaT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set setPrivacy '$q$UPDATE legal_texts SET privacy_text = %L RETURNING left(privacy_text, 20)$q$'

SELECT pg_temp.assert_eq((SELECT count(*)::text FROM legal_texts), (SELECT count(*)::text FROM tenants), 'a row for every company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(',', count(*), count(privacy_text), count(acceptable_use_text)) FROM legal_texts$q$), '1,1,0',
  'everyone reads their company''s row: the provisional privacy notice, no acceptable use text until supplied');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM policy_setting_versions WHERE tenant_id = :A AND area = 'legal'), '1', 'the first version');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:setPrivacy, 'Ours')), 'null', 'the employee changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format(:setPrivacy, 'Ours')), 'null', 'nor a branch-limited org admin');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:setPrivacy, '   ')), 'error 23514', 'not blank');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:setPrivacy, repeat('x', 20001))), 'error 23514', 'at most 20,000 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:setPrivacy, 'We process your data')), 'We process your data', 'the org admin supplies it');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM policy_setting_versions WHERE tenant_id = :A AND area = 'legal'), '2', 'a new version');
SELECT pg_temp.assert_eq(pg_temp.as_app(:balaT, $q$SELECT concat_ws(',', count(*), count(*) FILTER (WHERE privacy_text = 'We process your data')) FROM legal_texts$q$), '1,0',
  'another company never reads it: only its own row');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$DELETE FROM legal_texts RETURNING 1$q$), 'error 42501', 'never deleted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('legal', 'Legal review')$q$), 'locked', 'the admin locks the area');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:setPrivacy, 'Changed')), 'error ACB11', 'a locked text does not change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('legal', 'Done')$q$), 'unlocked', 'unlocked');
SELECT pg_temp.assert_eq((SELECT screen_path FROM app.policy_setting_areas WHERE key = 'legal'), '/admin/settings/legal', 'its screen');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.application_audit_actions WHERE action = 'organization.legal_texts_updated'), '1', 'the audit action');
