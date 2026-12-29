-- Migration 00289 (D-84, 2026-12-28; amends D-48): a provisional privacy notice supplied with the
-- product. Every company that has not supplied its own privacy text gets it, and a new company
-- starts with it; the org admin edits or replaces it in Settings › Privacy and acceptable use, as
-- before (versioned, lockable). The acceptable use text is still the company's to supply. Red
-- first: before 00289 a company's privacy text is null. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''

-- The fixtures' companies were created after the migrations, as a new company is.
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM legal_texts WHERE privacy_text LIKE 'Privacy notice%'), (SELECT count(*)::text FROM tenants),
  'every company starts with the provisional privacy notice');
SELECT pg_temp.assert_eq((SELECT count(acceptable_use_text)::text FROM legal_texts), '0', 'the acceptable use text is still to be supplied');
SELECT pg_temp.assert_eq((SELECT count(DISTINCT privacy_text)::text FROM legal_texts), '1', 'one notice, the same for every company');
SELECT pg_temp.assert_eq((SELECT (privacy_text LIKE '%provisional notice supplied with ACUBE HRMS%')::text FROM legal_texts WHERE tenant_id = :A), 'true',
  'it says it is provisional, for the company to review');
SELECT pg_temp.assert_eq((SELECT (privacy_text LIKE '%[%]%')::text FROM legal_texts WHERE tenant_id = :A), 'true',
  'the company''s own details are left in square brackets');
SELECT pg_temp.assert_eq((SELECT (length(privacy_text) BETWEEN 1 AND 20000)::text FROM legal_texts WHERE tenant_id = :A), 'true', 'within the 20,000-character limit');
SELECT pg_temp.assert_eq((SELECT (privacy_text NOT LIKE '%' || chr(13) || '%' AND privacy_text = btrim(privacy_text))::text FROM legal_texts WHERE tenant_id = :A), 'true',
  'stored as the API stores a text: trimmed, with plain line feeds');

-- The settings screen names where the text came from.
SELECT pg_temp.assert_eq((SELECT (default_source LIKE 'Provisional privacy notice supplied with ACUBE HRMS (D-84%')::text FROM app.policy_setting_areas WHERE key = 'legal'), 'true',
  'the area''s default source names the provisional notice');
SELECT pg_temp.assert_eq((SELECT source FROM policy_setting_versions WHERE tenant_id = :A AND area = 'legal' ORDER BY version DESC LIMIT 1),
  (SELECT default_source FROM app.policy_setting_areas WHERE key = 'legal'), 'the company''s first version carries that source');
SELECT pg_temp.assert_eq((SELECT (value::text LIKE '%Privacy notice%')::text FROM policy_setting_versions WHERE tenant_id = :A AND area = 'legal' ORDER BY version DESC LIMIT 1),
  'true', 'and the notice');

-- A company created now starts with the same notice.
BEGIN;
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone)
  VALUES ('00000000-0000-7000-8000-0000000297c1', 'Provisional', 'provisional', 'PRV', 'active', 'Asia/Kolkata');
SELECT pg_temp.assert_eq((SELECT (privacy_text = (SELECT privacy_text FROM legal_texts WHERE tenant_id = :A))::text FROM legal_texts WHERE tenant_id = '00000000-0000-7000-8000-0000000297c1'),
  'true', 'a new company gets the notice');
SELECT pg_temp.assert_eq((SELECT coalesce(acceptable_use_text, 'null') FROM legal_texts WHERE tenant_id = '00000000-0000-7000-8000-0000000297c1'), 'null',
  'and no acceptable use text');
ROLLBACK;

-- The org admin still replaces or clears it; another company keeps its own.
\set uAdm '''00000000-0000-7000-8000-0000000297a1'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:uAdm, :A, 'pp-adm@tenant-a.example', 'Ada Admin', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-0000000297d1', :A, 'pp_adm', 'Legal admin', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000297d1', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000297e1', :A, :uAdm, '00000000-0000-7000-8000-0000000297d1', true, :uAdm);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:A, :uAdm, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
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
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('1', 64), $q$UPDATE legal_texts SET privacy_text = 'Our own notice' RETURNING privacy_text$q$), 'Our own notice',
  'the org admin replaces it');
SELECT pg_temp.assert_eq((SELECT source FROM policy_setting_versions WHERE tenant_id = :A AND area = 'legal' ORDER BY version DESC LIMIT 1), 'Company setting',
  'as a company setting');
SELECT pg_temp.assert_eq((SELECT (privacy_text LIKE 'Privacy notice%')::text FROM legal_texts WHERE tenant_id = :B), 'true', 'another company keeps its own');
SELECT pg_temp.assert_eq(pg_temp.as_app(repeat('1', 64), $q$UPDATE legal_texts SET privacy_text = NULL RETURNING coalesce(privacy_text, 'cleared')$q$), 'cleared',
  'and may clear it');
