-- Migration 00083 (IMP-174; owner decision 2026-12-16 item 28, BR-ORG-002): the company's legal details.
-- One row per company, every field null until the org admin enters it; only formats are checked (a wrong
-- shape is refused, never shortened); read by organization settings viewers and managers, changed by
-- all-branch settings managers only, never by another company; the legal_details area versions each change
-- and an org admin's lock stops it; app.legal_details_at gives any bound user the details as of a moment,
-- which is how an approved run's payslips keep the version they were issued under. Red first: before
-- 00083 none of this exists. Synthetic data only; every identifier below is made up.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uAdm '''00000000-0000-7000-8000-0000001074c1'''
\set uView '''00000000-0000-7000-8000-0000001074c2'''
\set uBranch '''00000000-0000-7000-8000-0000001074c3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAdm, :A, 'ld-admin@tenant-a.example', 'Arun Admin', 'active'),
  (:uView, :A, 'ld-view@tenant-a.example', 'Vani Viewer', 'active'),
  (:uBranch, :A, 'ld-branch@tenant-a.example', 'Bala Branch', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000001074d1', :A, 'ld_admin_test', 'Legal details admin test', false, false),
  ('00000000-0000-7000-8000-0000001074d2', :A, 'ld_view_test', 'Legal details viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000001074d1', 'organization.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000001074d1', 'organization.settings.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000001074d2', 'organization.settings.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000001074e1', :A, :uAdm, '00000000-0000-7000-8000-0000001074d1', true, :uAdm),
  ('00000000-0000-7000-8000-0000001074e2', :A, :uView, '00000000-0000-7000-8000-0000001074d2', true, :uAdm),
  ('00000000-0000-7000-8000-0000001074e3', :A, :uBranch, '00000000-0000-7000-8000-0000001074d1', false, :uAdm);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-0000001074e3', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAdm, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBranch, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set adm '''1111111111111111111111111111111111111111111111111111111111111111'''
\set view '''2222222222222222222222222222222222222222222222222222222222222222'''
\set branch '''3333333333333333333333333333333333333333333333333333333333333333'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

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
-- Sets one field for the bound company (%1 column, %2 value): the rows changed.
\set put '$q$WITH u AS (UPDATE organization_legal_details SET %1$I = %2$L RETURNING 1) SELECT count(*)::text FROM u$q$'

-- 1. Per company, every field null until entered; the legal_details area with a baseline; the audit name.
SELECT pg_temp.assert_eq((SELECT count(*) FROM organization_legal_details WHERE tenant_id IN (:A, :B)
  AND num_nulls(legal_name, registered_address, pan, tan, gstin, epf_establishment_code, esi_employer_code, pt_registration,
                lwf_registration, shops_act_registration, signatory_name, signatory_designation) = 12), 2::bigint, 'each company has a row, all fields not set');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', owner_permission, period_kind, statutory::text, screen_path, array_to_string(lock_tables, ',')) FROM app.policy_setting_areas WHERE key = 'legal_details'),
  'organization.settings.manage none false /admin/settings/organisation organization_legal_details', 'the legal_details area: the org admin''s, not period-based, not statutory');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'legal_details' AND version = 1 AND effective_from IS NULL AND value ? 'pan'),
  1::bigint, 'a baseline version from the start');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action = 'organization.legal_details_updated'), 1::bigint, 'a change is audited by the API');
INSERT INTO tenants (id, name, slug, employee_id_prefix, status, timezone) VALUES ('00000000-0000-7000-8000-0000001074f1', 'New Co', 'new-co-107', 'NCO', 'active', 'Asia/Kolkata');
SELECT pg_temp.assert_eq((SELECT count(*) FROM organization_legal_details WHERE tenant_id = '00000000-0000-7000-8000-0000001074f1'), 1::bigint, 'a new company gets its row');

-- 2. Formats only: the right shape is accepted, anything else refused (never shortened), even for the owner.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'pan', 'AAACA1234F')), '1', 'a PAN');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'pan', 'aaaca1234f')), 'error 23514', 'a lower-case PAN is refused (the API upper-cases)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'pan', 'AAACA1234FX')), 'error 23514', 'a PAN too long is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'pan', 'AAAC 1234F')), 'error 23514', 'a PAN with a space is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'tan', 'BLRA12345B')), '1', 'a TAN');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'tan', 'BLR123456B')), 'error 23514', 'a TAN of the wrong shape');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'gstin', '29AAACA1234F1Z5')), '1', 'a GSTIN');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'gstin', '29AAACA1234F1X5')), 'error 23514', 'a GSTIN without the Z');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'gstin', '29AAACA1234F0Z5')), 'error 23514', 'a GSTIN with entity 0');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'epf_establishment_code', 'KNBNG0012345000')), '1', 'an EPF establishment code');
-- Z-28a2 (00160, D-28 (3)): these five numbers' formats are the statutory rule family id_formats, which
-- the API checks; the database keeps a safe envelope (a letter or digit, then up to 39 of A-Z, 0-9, / and -),
-- so the edges below are the envelope's, not the old fixed shapes.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'epf_establishment_code', 'KN BNG 0012345')), 'error 23514', 'with spaces (the API drops them)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'esi_employer_code', '53000123450001001')), '1', 'an ESI employer code');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'esi_employer_code', '5300012345000100')), '1', 'an ESI code of 16 digits: the format in force decides, in the API');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'esi_employer_code', '-5300012345000100')), 'error 23514', 'a separator first');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'esi_employer_code', U&'\0665300012345000100')), 'error 23514', 'non-ASCII digits');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'pt_registration', 'PTEC/BLR/000123')), '1', 'a PT registration');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'pt_registration', '/PT')), 'error 23514', 'a separator first');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'lwf_registration', 'pt ec 1')), 'error 23514', 'lower case and spaces');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'shops_act_registration', repeat('A', 41))), 'error 23514', 'too long');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'legal_name', ' Fictional Pvt Ltd')), 'error 23514', 'a name not trimmed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'legal_name', E'Fictional\tPvt Ltd')), 'error 23514', 'a control character');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'legal_name', repeat('x', 301))), 'error 23514', 'over 300 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'registered_address', E'No. 1, Example Road\nBengaluru 560001')), '1', 'an address on two lines');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'registered_address', E'No. 1\rExample Road')), 'error 23514', 'a carriage return');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'signatory_name', '')), 'error 23514', 'an empty name (the API sends null)');
SELECT pg_temp.assert_fails($q$UPDATE organization_legal_details SET pan = 'NOTAPAN' WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$q$,
  '23514', 'the owner cannot store a malformed PAN either');

-- 3. Who reads and who changes: settings viewers read, all-branch settings managers change; an employee, a
--    branch-scoped manager and another company do not; nobody deletes the row.
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT pan FROM organization_legal_details$q$), 'AAACA1234F', 'a settings viewer reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:put, 'pan', 'AAACB1234F')), '0', 'viewing is not changing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:branch, format(:put, 'pan', 'AAACB1234F')), '0', 'a branch-scoped settings manager changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM organization_legal_details$q$), '0', 'an employee reads no row directly');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM organization_legal_details WHERE pan IS NOT NULL$q$), '0', 'another company reads nothing of A''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format(:put, 'pan', 'BBBCB1234F')), '0', 'nor changes it');
SELECT pg_temp.assert_eq((SELECT count(*) FROM organization_legal_details WHERE tenant_id = :B AND pan IS NOT NULL), 0::bigint, 'B''s own row is untouched');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$WITH d AS (DELETE FROM organization_legal_details RETURNING 1) SELECT count(*)::text FROM d$q$), 'error 42501', 'the app deletes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$WITH u AS (UPDATE organization_legal_details SET tenant_id = '00000000-0000-7000-8000-00000000000b' RETURNING 1) SELECT count(*)::text FROM u$q$),
  'error 42501', 'nor moves the row to another company');

-- 4. Versions: each change of the values is a new version by the admin, from today.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', (changed_by = :uAdm)::text, source, (effective_from = app.company_today(:A))::text, value->>'pan') FROM policy_setting_versions
  WHERE tenant_id = :A AND area = 'legal_details' ORDER BY version DESC LIMIT 1), 'true Company setting true AAACA1234F', 'a version by the admin, from today');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'legal_name', 'Fictional Example Technologies Private Limited')), '1', 'the admin enters the legal name');
SELECT pg_temp.assert_eq((SELECT value->>'legal_name' FROM policy_setting_versions WHERE tenant_id = :A AND area = 'legal_details' ORDER BY version DESC LIMIT 1),
  'Fictional Example Technologies Private Limited', 'recorded as the latest version');

-- 5. As of a moment: any bound user reads the details in force at a time (a run's approval), or the
--    current ones; before the first entry, nothing is set; never another company's.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', r->>'legal_name', r->>'pan', r->>'tan') FROM app.legal_details_at(NULL) r$q$),
  'Fictional Example Technologies Private Limited AAACA1234F BLRA12345B', 'Asha reads the current details');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', r->>'version', coalesce(r->>'legal_name', 'unset'), coalesce(r->>'pan', 'unset')) FROM app.legal_details_at(now() - interval '1 day') r$q$),
  '0 unset unset', 'before anything was recorded, nothing is set');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', r->>'version', coalesce(r->>'legal_name', 'unset'), r->>'pan')
  FROM app.legal_details_at((SELECT v.changed_at FROM policy_setting_versions v WHERE v.area = 'legal_details' AND v.value->>'pan' = 'AAACA1234F' AND v.value->>'legal_name' IS NULL ORDER BY v.version LIMIT 1)) r$q$),
  '2 unset AAACA1234F', 'as of the PAN''s entry: the PAN, and no legal name yet');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT (r->>'legal_name') FROM app.legal_details_at(now()) r$q$),
  'Fictional Example Technologies Private Limited', 'as of now: the latest');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT coalesce(r->>'pan', 'unset') FROM app.legal_details_at(NULL) r$q$), 'unset', 'Tenant B reads its own, not set');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT app.legal_details_of(%L, NULL)::text$q$, :A)), 'error 42501', 'the owner-only function is not the app''s');
SELECT pg_temp.assert_eq((SELECT (app.legal_details_at(NULL) IS NULL)::text), 'true', 'unbound, nothing');

-- 6. An org admin's lock stops a change; the unlock lets it through again.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('legal_details', 'Auditor checking the registrations')$q$), 'locked', 'an org admin locks them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'tan', 'BLRA54321B')), 'error ACB11', 'a locked area is not changed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('legal_details', 'Audit done')$q$), 'unlocked', 'and unlocks them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:put, 'tan', 'BLRA54321B')), '1', 'then the change goes through');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action IN ('policy_setting.locked', 'policy_setting.unlocked') AND details->>'area' = 'legal_details'), 2::bigint, 'lock and unlock are audited');

-- 7. A run's payslips print the version its approval recorded (payroll_runs.legal_details_version, set
--    by the database only; Codex, Medium); app.legal_details_for_run gives nothing for a run that is not
--    the bound company's. The approval path itself is exercised in Go (TestPayslipLegalDetails).
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT coalesce(app.legal_details_for_run('00000000-0000-7000-8000-0000001074ff')::text, 'none')$q$), 'none', 'no such run, nothing');
SELECT pg_temp.assert_eq((SELECT has_column_privilege('acube_app', 'payroll_runs', 'legal_details_version', 'UPDATE')::text), 'false', 'the app cannot set the recorded version');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM pg_trigger WHERE tgrelid = 'payroll_runs'::regclass AND tgname = 'payroll_runs_zz_legal_details'), '1', 'the approval records the version');