-- Migration 00151 (Z-27e; owner decision D-14 (4)): the company logo and the signatory's signature image
-- on the legal details, who reads them, the key the server draws from, and the exit letter templates.
-- Red first: before 00151 the columns and the function do not exist. Synthetic data.
\i db/tests/_assertions.sql
\set A '''00000000-0000-7000-8000-00000000000a'''
\set uAdm '''00000000-0000-7000-8000-0000000171a1'''
\set uOther '''00000000-0000-7000-8000-0000000171a2'''
\set uPlain '''00000000-0000-7000-8000-0000000171a3'''
\set logo '''00000000-0000-7000-8000-0000000171b1'''
\set sig '''00000000-0000-7000-8000-0000000171b2'''
\set foreign '''00000000-0000-7000-8000-0000000171b3'''
\set doc '''00000000-0000-7000-8000-0000000171b4'''
\set logo2 '''00000000-0000-7000-8000-0000000171b5'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAdm, :A, 'lh-admin@tenant-a.example', 'Org admin 171', 'active'),
  (:uOther, :A, 'lh-other@tenant-a.example', 'Other admin 171', 'active'),
  (:uPlain, :A, 'lh-plain@tenant-a.example', 'Plain 171', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000171c1', :A, 'lh_admin', 'Org settings 171', false, false),
  ('00000000-0000-7000-8000-0000000171c2', :A, 'lh_exits', 'Exits 171', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000171c1', 'organization.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000171c2', 'exits.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000171d1', :A, :uAdm, '00000000-0000-7000-8000-0000000171c1', true, :uAdm),
  ('00000000-0000-7000-8000-0000000171d2', :A, :uOther, '00000000-0000-7000-8000-0000000171c1', true, :uAdm),
  ('00000000-0000-7000-8000-0000000171d3', :A, :uAdm, '00000000-0000-7000-8000-0000000171c2', true, :uAdm);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAdm, sha256(convert_to(repeat('71', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOther, sha256(convert_to(repeat('72', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPlain, sha256(convert_to(repeat('73', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, status, uploaded_by_user_id) VALUES
  (:logo, :A, 'tenants/00000000-0000-7000-8000-00000000000a/letterhead_image/00000000-0000-7000-8000-0000000171b1', 'letterhead_image', 'logo.png', 'image/png', 900, 'ready', :uAdm),
  (:sig, :A, 'tenants/00000000-0000-7000-8000-00000000000a/letterhead_image/00000000-0000-7000-8000-0000000171b2', 'letterhead_image', 'sign.jpg', 'image/jpeg', 900, 'ready', :uAdm),
  (:foreign, :A, 'tenants/00000000-0000-7000-8000-00000000000a/letterhead_image/00000000-0000-7000-8000-0000000171b3', 'letterhead_image', 'x.png', 'image/png', 900, 'ready', :uOther),
  (:doc, :A, 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000171b4', 'employee_document', 'x.png', 'image/png', 900, 'ready', :uAdm),
  (:logo2, :A, 'tenants/00000000-0000-7000-8000-00000000000a/letterhead_image/00000000-0000-7000-8000-0000000171b5', 'letterhead_image', 'logo2.png', 'image/png', 900, 'ready', :uAdm);

CREATE FUNCTION pg_temp.as_user(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'NULL');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set adm '''7171717171717171717171717171717171717171717171717171717171717171'''
\set other '''7272727272727272727272727272727272727272727272727272727272727272'''
\set plain '''7373737373737373737373737373737373737373737373737373737373737373'''

-- 1. Attaching: a ready letterhead image the admin uploaded; not another's, not another purpose.
SELECT pg_temp.assert_eq(pg_temp.as_user(:adm, format($q$UPDATE organization_legal_details SET logo_file_id = %L, signature_file_id = %L RETURNING 'ok'$q$, :logo, :sig)), 'ok', 'the admin attaches their logo and signature');
SELECT pg_temp.assert_eq(pg_temp.as_user(:adm, format($q$UPDATE organization_legal_details SET logo_file_id = %L RETURNING 'ok'$q$, :foreign)), 'error 23514', 'not a file another person uploaded');
SELECT pg_temp.assert_eq(pg_temp.as_user(:adm, format($q$UPDATE organization_legal_details SET logo_file_id = %L RETURNING 'ok'$q$, :doc)), 'error 23514', 'not a file of another purpose');
SELECT pg_temp.assert_eq(pg_temp.as_user(:plain, format($q$UPDATE organization_legal_details SET logo_file_id = NULL RETURNING 'ok'$q$)), 'NULL', 'a user without the settings permission changes nothing');
SELECT pg_temp.assert_eq((SELECT logo_file_id::text || ' ' || signature_file_id::text FROM organization_legal_details WHERE tenant_id = :A),
  '00000000-0000-7000-8000-0000000171b1 00000000-0000-7000-8000-0000000171b2', 'both attached');
SELECT pg_temp.assert_eq((SELECT (value ->> 'logo_file_id') FROM policy_setting_versions WHERE tenant_id = :A AND area = 'legal_details' ORDER BY version DESC LIMIT 1),
  '00000000-0000-7000-8000-0000000171b1', 'the version records the logo');

-- 2. Reading the file.
SELECT pg_temp.assert_eq(pg_temp.as_user(:other, format($q$SELECT app.bound_user_reads_file('letterhead_image', %L)::text$q$, :sig)), 'true', 'another settings admin reads the attached signature');
SELECT pg_temp.assert_eq(pg_temp.as_user(:plain, format($q$SELECT app.bound_user_reads_file('letterhead_image', %L)::text$q$, :sig)), 'false', 'a plain user does not');
SELECT pg_temp.assert_eq(pg_temp.as_user(:other, format($q$SELECT app.bound_user_reads_file('letterhead_image', %L)::text$q$, :logo2)), 'false', 'nor anyone an unattached image of another');
SELECT pg_temp.assert_eq(pg_temp.as_user(:adm, format($q$SELECT app.bound_user_reads_file('letterhead_image', %L)::text$q$, :logo2)), 'true', 'the uploader reads their own');

-- 3. The key the server draws from: the current images, and one a recorded version held.
SELECT pg_temp.assert_eq(pg_temp.as_user(:plain, format($q$SELECT app.letterhead_image_key(%L)$q$, :sig)), 'tenants/00000000-0000-7000-8000-00000000000a/letterhead_image/00000000-0000-7000-8000-0000000171b2', 'any bound user gets the signature''s key');
SELECT pg_temp.assert_eq(pg_temp.as_user(:plain, format($q$SELECT app.letterhead_image_key(%L)$q$, :foreign)), 'NULL', 'never an image that was not the company''s');
SELECT pg_temp.assert_eq(pg_temp.as_user(:plain, format($q$SELECT app.letterhead_image_key(%L)$q$, :doc)), 'NULL', 'never a file of another purpose');
SELECT pg_temp.assert_eq(pg_temp.as_user(:adm, format($q$UPDATE organization_legal_details SET logo_file_id = %L RETURNING 'ok'$q$, :logo2)), 'ok', 'the logo is replaced');
SELECT pg_temp.assert_eq(pg_temp.as_user(:plain, format($q$SELECT app.letterhead_image_key(%L)$q$, :logo)), 'tenants/00000000-0000-7000-8000-00000000000a/letterhead_image/00000000-0000-7000-8000-0000000171b1', 'the old logo still draws on letters issued under its version');

-- 4. The letter templates.
SELECT pg_temp.assert_eq(pg_temp.as_user(:adm, $q$INSERT INTO exit_settings (tenant_id, notice_days_probation, notice_days_confirmed, relieving_letter, service_certificate)
  VALUES (app.current_tenant_id(), 15, 30, E'Dear {name},\n\nYou are relieved on {lwd}.', NULL) RETURNING 'ok'$q$), 'ok', 'HR saves a relieving letter template');
SELECT pg_temp.assert_eq(pg_temp.as_user(:adm, $q$UPDATE exit_settings SET service_certificate = E'To whom\tit may concern' RETURNING 'ok'$q$), 'error 23514', 'no control character but the line break');
SELECT pg_temp.assert_eq(pg_temp.as_user(:adm, $q$UPDATE exit_settings SET service_certificate = repeat('x', 4001) RETURNING 'ok'$q$), 'error 23514', 'at most 4,000 characters');
SELECT pg_temp.assert_eq(pg_temp.as_user(:plain, $q$UPDATE exit_settings SET relieving_letter = NULL RETURNING 'ok'$q$), 'NULL', 'only exits.manage changes them');
