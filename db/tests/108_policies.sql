-- Migration 00084 (IMP-176; owner decision 2026-12-16 item 27; PORT-004): the Policies page. HR
-- (all-branch policies.manage) keeps policy documents and publishes them in versions, each a scanned
-- PDF it uploaded; the company reads them; each employee acknowledges the latest version once, for
-- themselves only; a new version asks everyone again; HR sees who has not acknowledged; another
-- company sees nothing. Each document's acknowledgement setting is versioned and lockable with the
-- policies area. Red first: before 00084 none of this exists. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000018c1'''
\set uBr '''00000000-0000-7000-8000-0000000018c2'''
\set uAdm '''00000000-0000-7000-8000-0000000018c3'''
\set uRavi '''00000000-0000-7000-8000-0000000018c4'''
\set uNew '''00000000-0000-7000-8000-0000000018c5'''
\set ravi '''00000000-0000-7000-8000-0000000018f1'''
\set joiner '''00000000-0000-7000-8000-0000000018f2'''
\set gone '''00000000-0000-7000-8000-0000000018f3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'pol-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uBr, :A, 'pol-branch@tenant-a.example', 'Bindu Branch', 'active'),
  (:uAdm, :A, 'pol-admin@tenant-a.example', 'Arun Admin', 'active'),
  (:uRavi, :A, 'pol-ravi@tenant-a.example', 'Ravi K', 'active'),
  (:uNew, :A, 'pol-new@tenant-a.example', 'Nila New', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status, exit_date) VALUES
  (:ravi, :A, :uRavi, 'ATS-000181', 'Ravi', 'K', '2025-01-06', 'active', NULL),
  (:joiner, :A, :uNew, 'ATS-000182', 'Nila', 'New', current_date + 20, 'onboarding', NULL),
  (:gone, :A, NULL, 'ATS-000183', 'Gita', 'Gone', '2023-01-02', 'exited', '2024-06-30');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000018d1', :A, 'pol_hr_test', 'Policies HR test', false, false),
  ('00000000-0000-7000-8000-0000000018d3', :A, 'pol_admin_test', 'Policies admin test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000018d1', 'policies.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000018d3', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000018e1', :A, :uHr, '00000000-0000-7000-8000-0000000018d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000018e3', :A, :uAdm, '00000000-0000-7000-8000-0000000018d3', true, :uHr);
-- Bindu holds policies.manage for one branch only.
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by)
VALUES ('00000000-0000-7000-8000-0000000018e2', :A, :uBr, '00000000-0000-7000-8000-0000000018d1', false, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id)
SELECT :A, '00000000-0000-7000-8000-0000000018e2', b.id FROM branches b WHERE b.tenant_id = :A ORDER BY b.id LIMIT 1;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRavi, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set br '''2222222222222222222222222222222222222222222222222222222222222222'''
\set adm '''3333333333333333333333333333333333333333333333333333333333333333'''
\set raviT '''4444444444444444444444444444444444444444444444444444444444444444'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

CREATE FUNCTION pg_temp.as_app(tok text, query text, query2 text DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  IF query2 IS NOT NULL THEN
    EXECUTE query2 INTO v;
  END IF;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
-- Registers a file (%1 id, %2 purpose) as the bound user; ready marks it scanned clean (as the owner would after the scan).
\set reg '$q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256) VALUES (%1$L, ''00000000-0000-7000-8000-00000000000a'', ''tenants/00000000-0000-7000-8000-00000000000a/'' || %2$L || ''/'' || %1$L, %2$L, ''handbook.pdf'', ''application/pdf'', 2048, sha256(''x'')) RETURNING status$q$'
\set ready '$q$UPDATE files SET status = ''ready'' WHERE id = %L$q$'
-- Publishes a version (%1 document, %2 file): its number.
\set pub '$q$INSERT INTO policy_document_versions (tenant_id, document_id, file_id, effective_from, change_summary) VALUES (''00000000-0000-7000-8000-00000000000a'', %1$L, %2$L, current_date, ''Fictional summary'') RETURNING version_number::text$q$'
-- Acknowledges (%1 version, %2 document, %3 employee).
\set ack '$q$INSERT INTO policy_acknowledgements (tenant_id, version_id, document_id, employee_id) VALUES (''00000000-0000-7000-8000-00000000000a'', %1$L, %2$L, %3$L) RETURNING (acknowledged_at IS NOT NULL)::text$q$'

-- 1. The permission, the area, the audit actions and the notification types.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', scope, delegation_policy, sensitive::text) FROM app.permission_codes WHERE code = 'policies.manage'),
  'tenant admin_assignable false', 'policies.manage, assignable by an org admin');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key) FROM app.default_role_permissions WHERE permission_code = 'policies.manage'),
  'hr:use,org_admin:may_assign', 'HR uses it; an org admin assigns it');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', owner_permission, period_kind, statutory::text, screen_path, array_to_string(lock_tables, ',')) FROM app.policy_setting_areas WHERE key = 'policies'),
  'policies.manage none false /hr/policies policy_settings,policy_documents', 'the policies area: HR''s, not period-based, covering the documents');
SELECT pg_temp.assert_eq((SELECT (default_source LIKE '%item 27%')::text FROM app.policy_setting_areas WHERE key = 'policies'), 'true', 'its source is the owner''s item 27');
SELECT pg_temp.assert_eq((SELECT acknowledgement_default::text FROM policy_settings WHERE tenant_id = :A), 'true', 'new documents ask for acknowledgement by default');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_settings WHERE tenant_id = :B), 1::bigint, 'Tenant B has its own settings');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'policies' AND version = 1 AND effective_from IS NULL
                            AND value ? 'acknowledgement_default' AND value ? 'policy_documents'), 1::bigint, 'a baseline version from the start');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'policy.%'),
  -- 00250 (D-66) adds policy.draft_discarded and policy.draft_saved.
  'policy.acknowledged,policy.created,policy.draft_discarded,policy.draft_saved,policy.reminded,policy.settings_updated,policy.updated,policy.version_published', 'the API audits each change');
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', notification_type, category, link_path, email::text), ',' ORDER BY notification_type)
                            FROM app.notification_types WHERE notification_type LIKE 'policy.%'),
  -- 00146 (Z-45, D-29 (5)) changed this rule: new versions and reminders are emailed too.
  -- 00197 (Z-38a, D-29 (2)) added the automatic reminder and the two overdue notices.
  'policy.due_soon announcements /policies true,policy.overdue announcements /hr/policies true,policy.overdue_team announcements /policies true,'
  || 'policy.published announcements /policies true,policy.reminder announcements /policies true', 'in-app notices, and email under the usual switches');

-- 2. Documents: written by all-branch policies.manage only; read by the company, never another.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$INSERT INTO policy_documents (tenant_id, title, category, acknowledgement_required) VALUES (%L, 'Handbook', 'handbook', true) RETURNING 1$q$, :A)),
  'error 42501', 'an employee writes no document');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format($q$INSERT INTO policy_documents (tenant_id, title, category, acknowledgement_required) VALUES (%L, 'Handbook', 'handbook', true) RETURNING 1$q$, :A)),
  'error 42501', 'a one-branch holder writes no document');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$INSERT INTO policy_documents (tenant_id, title, category, acknowledgement_required) VALUES ('00000000-0000-7000-8000-00000000000a', 'Bad', 'payroll', true) RETURNING 1$q$),
  'error 23514', 'categories are fixed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$INSERT INTO policy_documents (tenant_id, title, category, acknowledgement_required) VALUES ('00000000-0000-7000-8000-00000000000a', '   ', 'policy', true) RETURNING 1$q$),
  'error 23514', 'a title is needed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO policy_documents (tenant_id, title, category, acknowledgement_required) VALUES (%L, 'Employee handbook', 'handbook', true) RETURNING concat_ws(' ', version, (created_by IS NOT NULL)::text)$q$, :A)),
  '1 true', 'HR adds the handbook; who added it is stamped');
-- acube_app never chooses an id (no INSERT privilege on it); the rest of the file uses the one given.
SELECT quote_literal(id::text) AS doc FROM policy_documents WHERE title = 'Employee handbook' \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO policy_documents (tenant_id, title, category, acknowledgement_required) VALUES (%L, 'EMPLOYEE HANDBOOK', 'handbook', true) RETURNING 1$q$, :A)),
  'error 23505', 'titles are unique in the company, whatever the case');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO policy_documents (tenant_id, title, category, acknowledgement_required) VALUES (%L, 'Travel guideline', 'guideline', false) RETURNING 1$q$, :A)),
  '1', 'and a guideline that asks for no acknowledgement');
SELECT quote_literal(id::text) AS doc2 FROM policy_documents WHERE title = 'Travel guideline' \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM policy_documents$q$), '2', 'the company reads its documents');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM policy_documents$q$), '0', 'another company reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$WITH u AS (UPDATE policy_documents SET title = 'Mine' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :doc)), '0', 'an employee changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$DELETE FROM policy_documents WHERE id = %L RETURNING 1$q$, :doc)), 'error 42501', 'documents are never deleted');

-- 3. Versions: a ready policy_document file the publisher uploaded; numbered by the database; append-only.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:reg, '00000000-0000-7000-8000-0000000018b1', 'policy_document')), 'pending', 'HR uploads the handbook PDF');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:pub, :doc, '00000000-0000-7000-8000-0000000018b1')), 'error 23514', 'a file not yet scanned is not published');
SELECT format(:ready, '00000000-0000-7000-8000-0000000018b1') \gexec
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:pub, :doc, '00000000-0000-7000-8000-0000000018b1')), 'error 42501', 'an employee publishes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format(:pub, :doc, '00000000-0000-7000-8000-0000000018b1')), 'error 42501', 'nor a one-branch holder');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:reg, '00000000-0000-7000-8000-0000000018b9', 'employee_document')), 'pending', 'an employee document file');
SELECT format(:ready, '00000000-0000-7000-8000-0000000018b9') \gexec
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:pub, :doc, '00000000-0000-7000-8000-0000000018b9')), 'error 23514', 'only a policy_document file is published');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:pub, :doc, '00000000-0000-7000-8000-0000000018b1')), '1', 'version 1 of the handbook');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:pub, :doc2, '00000000-0000-7000-8000-0000000018b1')), 'error 23505', 'a file is published once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE policy_document_versions SET change_summary = 'Edited' RETURNING 1$q$), 'error 42501', 'versions are append-only');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_document_versions WHERE published_by = :uHr AND version_number = 1), 1::bigint, 'the publisher is stamped');

-- 4. The file: the company reads a published version's file; another company and unattached files never.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT app.bound_user_reads_file('policy_document', '00000000-0000-7000-8000-0000000018b1')::text$q$), 'true', 'Asha reads the handbook');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM files WHERE id = '00000000-0000-7000-8000-0000000018b1'$q$), '1', 'and sees its file');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT app.bound_user_reads_file('policy_document', '00000000-0000-7000-8000-0000000018b1')::text$q$), 'false', 'another company never');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:reg, '00000000-0000-7000-8000-0000000018b2', 'policy_document')), 'pending', 'a second PDF');
SELECT format(:ready, '00000000-0000-7000-8000-0000000018b2') \gexec
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT app.bound_user_reads_file('policy_document', '00000000-0000-7000-8000-0000000018b2')::text$q$), 'false', 'an unpublished file is not read');

-- 5. Acknowledgements: the employee's own, once per version, of the latest version only.
SELECT format(:ack, id, :doc, :ravi) AS q FROM policy_document_versions WHERE document_id = :doc AND version_number = 1 \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, :'q'), 'error 42501', 'Asha acknowledges for nobody else');
SELECT format(:ack, id, :doc, :asha) AS q FROM policy_document_versions WHERE document_id = :doc AND version_number = 1 \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :'q'), 'error 42501', 'HR acknowledges for nobody');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, :'q'), 'true', 'Asha acknowledges version 1');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, :'q'), 'error 23505', 'once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE policy_acknowledgements SET acknowledged_at = now() - interval '9 days' RETURNING 1$q$), 'error 42501', 'acknowledgements are append-only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, $q$SELECT count(*)::text FROM policy_acknowledgements$q$), '0', 'Ravi does not see Asha''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT count(*)::text FROM policy_acknowledgements$q$), '1', 'HR does');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, $q$SELECT count(*)::text FROM policy_acknowledgements$q$), '0', 'a one-branch holder does not');

-- 6. HR's view: everyone in post with an account, not joiners or leavers; not acknowledged first.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT string_agg(concat_ws(':', employee_code, (acknowledged_at IS NOT NULL)::text, coalesce(last_version, 0)), ',' ORDER BY employee_code) FROM app.policy_acknowledgement_status(%L)$q$, :doc)),
  'ATS-000001:true:1,ATS-000181:false:0', 'Asha has acknowledged; Ravi has not; the joiner and the leaver are not asked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT employee_code FROM app.policy_acknowledgement_status(%L) LIMIT 1$q$, :doc)), 'ATS-000181', 'the people not yet acknowledged come first');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT count(*)::text FROM app.policy_acknowledgement_status(%L)$q$, :doc)), 'error 42501', 'an employee does not see who acknowledged');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format($q$SELECT count(*)::text FROM app.policy_acknowledgement_status(%L)$q$, :doc)), 'error 42501', 'nor a one-branch holder');

-- 7. A new version asks everyone again; the old version can no longer be acknowledged.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:pub, :doc, '00000000-0000-7000-8000-0000000018b2')), '2', 'version 2');
SELECT format(:ack, id, :doc, :ravi) AS q FROM policy_document_versions WHERE document_id = :doc AND version_number = 1 \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, :'q'), 'error 23514', 'Ravi cannot acknowledge the old version');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT string_agg(concat_ws(':', employee_code, (acknowledged_at IS NOT NULL)::text, coalesce(last_version, 0)), ',' ORDER BY employee_code) FROM app.policy_acknowledgement_status(%L)$q$, :doc)),
  'ATS-000001:false:1,ATS-000181:false:0', 'Asha is asked again; her version 1 is kept');
SELECT format(:ack, id, :doc, :asha) AS q FROM policy_document_versions WHERE document_id = :doc AND version_number = 2 \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, :'q'), 'true', 'Asha acknowledges version 2');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_acknowledgements WHERE employee_id = :asha), 2::bigint, 'one acknowledgement per version');

-- 8. A document that asks for none, and an archived one, take no acknowledgement; an archived one is hidden.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:reg, '00000000-0000-7000-8000-0000000018b3', 'policy_document')), 'pending', 'the guideline PDF');
SELECT format(:ready, '00000000-0000-7000-8000-0000000018b3') \gexec
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:pub, :doc2, '00000000-0000-7000-8000-0000000018b3')), '1', 'the guideline, version 1');
SELECT format(:ack, id, :doc2, :asha) AS q FROM policy_document_versions WHERE document_id = :doc2 \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, :'q'), 'error 23514', 'the guideline asks for no acknowledgement');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE policy_documents SET archived = true WHERE id = %L RETURNING version::text$q$, :doc2)), '2', 'HR archives the guideline');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT app.bound_user_reads_file('policy_document', '00000000-0000-7000-8000-0000000018b3')::text$q$), 'false', 'its file is hidden from employees');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT app.bound_user_reads_file('policy_document', '00000000-0000-7000-8000-0000000018b3')::text$q$), 'true', 'HR still reads it');
-- Codex (Medium): the archived document and its versions are hidden from a direct read, not only from the API.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT (SELECT count(*) FROM policy_documents WHERE id = %1$L) || ' ' || (SELECT count(*) FROM policy_document_versions WHERE document_id = %1$L)$q$, :doc2)),
  '0 0', 'an employee reads neither the archived document nor its versions');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format($q$SELECT (SELECT count(*) FROM policy_documents WHERE id = %1$L) || ' ' || (SELECT count(*) FROM policy_document_versions WHERE document_id = %1$L)$q$, :doc2)),
  '0 0', 'nor does a one-branch holder');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT (SELECT count(*) FROM policy_documents WHERE id = %1$L) || ' ' || (SELECT count(*) FROM policy_document_versions WHERE document_id = %1$L)$q$, :doc2)),
  '1 1', 'HR reads both');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT count(*)::text FROM policy_documents WHERE id = %L$q$, :doc)), '1', 'the handbook in use stays readable');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:reg, '00000000-0000-7000-8000-0000000018b4', 'policy_document')), 'pending', 'another PDF');
SELECT format(:ready, '00000000-0000-7000-8000-0000000018b4') \gexec
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:pub, :doc2, '00000000-0000-7000-8000-0000000018b4')), 'error 23514', 'an archived document takes no new version');

-- 9. Reminders: all-branch policies.manage only; stamped.
SELECT format($q$INSERT INTO policy_reminders (tenant_id, version_id, document_id, recipients) VALUES (%L, %L, %L, 1) RETURNING (sent_by IS NOT NULL)::text$q$, :A, id, :doc) AS q
  FROM policy_document_versions WHERE document_id = :doc AND version_number = 2 \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, :'q'), 'error 42501', 'an employee reminds nobody');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :'q'), 'true', 'HR reminds; who reminded is stamped');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM policy_reminders$q$), '0', 'employees do not read reminders');

-- 10. The settings: versioned with the area; an org admin locks them, and then documents are read-only.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$WITH u AS (UPDATE policy_settings SET acknowledgement_default = false RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'an employee changes no setting');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE policy_settings SET acknowledgement_default = false RETURNING acknowledgement_default::text$q$), 'false', 'HR changes the default');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'policies' AND value->>'acknowledgement_default' = 'false'), 1::bigint, 'the change is a new version');
SELECT pg_temp.assert_true((SELECT bool_or(x->>'title' = 'Employee handbook' AND (x->>'acknowledgement_required')::boolean)
                              FROM policy_setting_versions v, jsonb_array_elements(v.value->'policy_documents') x WHERE v.tenant_id = :A AND v.area = 'policies'),
  'each document''s acknowledgement setting is versioned with the area');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('policies', 'Handbook under legal review')$q$), 'locked', 'an org admin locks the policies');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE policy_documents SET acknowledgement_required = false WHERE id = %L RETURNING 1$q$, :doc)), 'error ACB11', 'a locked document setting is not changed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE policy_settings SET acknowledgement_default = true RETURNING 1$q$), 'error ACB11', 'nor the default');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('policies', 'Review done')$q$), 'unlocked', 'unlocked again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE policy_documents SET acknowledgement_required = true WHERE id = %L RETURNING version::text$q$, :doc)), '2', 'then HR changes it');

-- 11. The tables, by row security: only their company's rows.
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT (SELECT count(*) FROM policy_document_versions) + (SELECT count(*) FROM policy_acknowledgements) || ''$q$), '0', 'another company sees no version or acknowledgement');
