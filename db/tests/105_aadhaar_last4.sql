-- Migration 00081 (IMP-170; owner decision 2026-12-16 F6 and F7, BR-DATA-002): the Aadhaar number is
-- never stored. employee_aadhaar keeps exactly four digits (a 12-digit, masked, spaced or non-ASCII
-- value is refused, never truncated), recorded by the employee or a records manager covering them,
-- only against the purpose notice in force, with the consent stamped by the database; read by the
-- employee and records viewers, never by managers, payroll or another company. The notice is the
-- versioned, lockable aadhaar settings area. The last 4 digits are purged a year after exit. The card
-- is a document type attached and read only by HR (records and documents access), after consent.
-- No column of the schema holds anything else about Aadhaar. Red first: before 00081 none of this
-- exists. Synthetic data only; the digits below are made up.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set uHr '''00000000-0000-7000-8000-0000000017c1'''
\set uView '''00000000-0000-7000-8000-0000000017c2'''
\set uDocs '''00000000-0000-7000-8000-0000000017c3'''
\set uPay '''00000000-0000-7000-8000-0000000017c4'''
\set uAdm '''00000000-0000-7000-8000-0000000017c5'''
\set ravi '''00000000-0000-7000-8000-0000000017f1'''
\set left1 '''00000000-0000-7000-8000-0000000017f2'''
\set left2 '''00000000-0000-7000-8000-0000000017f3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'ad-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uView, :A, 'ad-view@tenant-a.example', 'Vikram Viewer', 'active'),
  (:uDocs, :A, 'ad-docs@tenant-a.example', 'Divya Documents', 'active'),
  (:uPay, :A, 'ad-pay@tenant-a.example', 'Prakash Payroll', 'active'),
  (:uAdm, :A, 'ad-admin@tenant-a.example', 'Arun Admin', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status, exit_date) VALUES
  (:ravi, :A, 'ATS-000171', 'Ravi', 'K', '2025-01-06', 'active', NULL),
  (:left1, :A, 'ATS-000172', 'Lata', 'Left', '2023-01-02', 'exited', '2024-06-30'),
  (:left2, :A, 'ATS-000173', 'Mohan', 'Recent', '2024-01-02', 'exited', current_date - 30);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000017d6', :A, 'ad_hr_test', 'Aadhaar HR test', false, false),
  ('00000000-0000-7000-8000-0000000017d7', :A, 'ad_view_test', 'Aadhaar viewer test', false, false),
  ('00000000-0000-7000-8000-0000000017d8', :A, 'ad_docs_test', 'Aadhaar documents test', false, false),
  ('00000000-0000-7000-8000-0000000017d9', :A, 'ad_pay_test', 'Aadhaar payroll test', false, false),
  ('00000000-0000-7000-8000-0000000017da', :A, 'ad_admin_test', 'Aadhaar admin test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000017d6', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d6', 'employees.records.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d6', 'employees.documents.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d7', 'employees.records.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d7', 'employees.documents.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d8', 'employees.documents.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d8', 'employees.documents.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d9', 'payroll.salary.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017d9', 'employees.bank.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000017da', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000017e6', :A, :uHr, '00000000-0000-7000-8000-0000000017d6', true, :uHr),
  ('00000000-0000-7000-8000-0000000017e7', :A, :uView, '00000000-0000-7000-8000-0000000017d7', true, :uHr),
  ('00000000-0000-7000-8000-0000000017e8', :A, :uDocs, '00000000-0000-7000-8000-0000000017d8', true, :uHr),
  ('00000000-0000-7000-8000-0000000017e9', :A, :uPay, '00000000-0000-7000-8000-0000000017d9', true, :uHr),
  ('00000000-0000-7000-8000-0000000017ea', :A, :uAdm, '00000000-0000-7000-8000-0000000017da', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uDocs, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set view '''2222222222222222222222222222222222222222222222222222222222222222'''
\set docs '''3333333333333333333333333333333333333333333333333333333333333333'''
\set pay '''4444444444444444444444444444444444444444444444444444444444444444'''
\set adm '''5555555555555555555555555555555555555555555555555555555555555555'''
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
-- Records the last 4 digits for an employee (%1 employee, %2 digits, %3 notice version): who gave the consent.
\set put '$q$INSERT INTO employee_aadhaar (tenant_id, employee_id, aadhaar_last4, consent_notice_version) VALUES (''00000000-0000-7000-8000-00000000000a'', %1$L, %2$L, %3$s) ON CONFLICT (tenant_id, employee_id) DO UPDATE SET aadhaar_last4 = EXCLUDED.aadhaar_last4, consent_notice_version = EXCLUDED.consent_notice_version RETURNING concat_ws('' '', aadhaar_last4, consent_by, consent_notice_version, (consent_recorded_by IS NOT NULL)::text)$q$'
\set reg '$q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256) VALUES (%1$L, ''00000000-0000-7000-8000-00000000000a'', ''tenants/00000000-0000-7000-8000-00000000000a/employee_document/'' || %1$L, ''employee_document'', ''card.pdf'', ''application/pdf'', 1024, sha256(''x'')) RETURNING status$q$'
\set ready '$q$UPDATE files SET status = ''ready'' WHERE id = %L RETURNING status$q$'
\set attach '$q$INSERT INTO employee_documents (tenant_id, employee_id, file_id, document_type) VALUES (''00000000-0000-7000-8000-00000000000a'', %1$L, %2$L, %3$L) RETURNING status$q$'

-- 1. The notice (F6): per company, the aadhaar area with a baseline version; the audit names.
SELECT pg_temp.assert_eq((SELECT (notice_text LIKE '%last 4 digits%' AND notice_text LIKE '%voluntary%' AND notice_text LIKE '%one year after you leave%')::text
  FROM aadhaar_settings WHERE tenant_id = :A), 'true', 'the default notice: what is kept, voluntary, until exit + 1 year');
SELECT pg_temp.assert_eq((SELECT count(*) FROM aadhaar_settings WHERE tenant_id = :B), 1::bigint, 'Tenant B has its own notice');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', owner_permission, period_kind, statutory::text, screen_path, array_to_string(lock_tables, ',')) FROM app.policy_setting_areas WHERE key = 'aadhaar'),
  'employees.records.manage none false /hr/employees/aadhaar aadhaar_settings', 'the aadhaar area: HR''s, not period-based');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'aadhaar' AND version = 1 AND effective_from IS NULL
                            AND value ? 'notice_text'), 1::bigint, 'a baseline notice version from the start');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action ~ 'aadhaar'),
  'aadhaar.settings_updated,employee.aadhaar_removed,employee.aadhaar_set,employee.aadhaar_viewed',
  'set, removed and the notice change are audited by the API, and since 00273 a view of the last four too');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.database_audit_actions WHERE action = 'employee.aadhaar_purged'), 1::bigint, 'the purge audits itself');

-- 2. Any bound user reads the notice in force; never another company's; the owner-only function is not the app's.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT concat_ws(' ', r->>'version', (r->>'text' LIKE 'Why we ask%')::text, (r->>'source' LIKE '%F6%')::text) FROM app.aadhaar_notice() r$q$),
  '1 true true', 'Asha reads the notice, version 1, and its source');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT app.aadhaar_notice_of(%L, current_date)::text$q$, :B)), 'error 42501', 'never another company''s notice');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT app.aadhaar_notice()->>'version'$q$), '1', 'Tenant B reads its own');

-- 3. Only four ASCII digits, ever: a full, masked, spaced, short or non-ASCII value is refused (never truncated), even by the owner.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, '234567890123', 1)), 'error 23514', 'a 12-digit number is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, 'XXXX XXXX 1234', 1)), 'error 23514', 'a masked number is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, '12 34', 1)), 'error 23514', 'spaces are refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, '123', 1)), 'error 23514', 'three digits are refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, E'1234\n5678', 1)), 'error 23514', 'a second line is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, U&'\0661\0662\0663\0664', 1)), 'error 23514', 'non-ASCII digits are refused');
SELECT pg_temp.assert_fails($q$INSERT INTO employee_aadhaar (tenant_id, employee_id, aadhaar_last4, consent_notice_version, consent_by) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '234567890123', 1, 'hr')$q$,
  '23514', 'the owner cannot store a full number either');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_aadhaar), 0::bigint, 'nothing stored');

-- 4. The employee records their own against the notice in force: consent stamped by the database.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, '1234', 2)), 'error 23514', 'consent to a notice not in force is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, '1234', 0)), 'error 23514', 'consent to no notice is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, '1234', 1)), '1234 employee 1 true', 'Asha records hers: her own consent');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', (consent_recorded_by = :ashaUser)::text, (consent_at IS NOT NULL)::text) FROM employee_aadhaar WHERE employee_id = :asha), 'true true', 'who and when');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :ravi, '5678', 1)), 'error 42501', 'never someone else''s');

-- 5. HR records an employee's consent; records viewers read; managers, payroll, documents-only and another company never.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :ravi, '5678', 1)), '5678 hr 1 true', 'HR records Ravi''s, with his consent');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :asha, '4321', 1)), '4321 hr 1 true', 'a change records the consent again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT string_agg(aadhaar_last4, ',' ORDER BY aadhaar_last4) FROM employee_aadhaar$q$), '4321,5678', 'a records viewer reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:put, :ravi, '9999', 1)), 'error 42501', 'viewing is not recording');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT string_agg(aadhaar_last4, ',') FROM employee_aadhaar$q$), '4321', 'Asha reads only her own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:docs, $q$SELECT count(*)::text FROM employee_aadhaar$q$), '0', 'documents access alone reads nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, $q$SELECT count(*)::text FROM employee_aadhaar$q$), '0', 'payroll and bank access read nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM employee_aadhaar$q$), '0', 'another company reads nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format(:put, :asha, '1111', 1)), 'error 42501', 'nor writes');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE employee_aadhaar SET consent_by = 'employee' RETURNING 1$q$), 'error 42501', 'who gave consent is not written by the app');

-- 6. The notice is HR's setting: a change is a new version, which a new consent must follow; an org admin's lock stops it.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$WITH u AS (UPDATE aadhaar_settings SET notice_text = notice_text || ' Edited.' RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'an employee does not change the notice');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH u AS (UPDATE aadhaar_settings SET notice_text = 'Why we ask: payroll identity. Voluntary. We keep the last 4 digits only, until a year after exit.' RETURNING 1) SELECT count(*)::text FROM u$q$),
  '1', 'HR changes it');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', version, (changed_by = :uHr)::text, source, (effective_from = app.company_today(:A))::text) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'aadhaar' ORDER BY version DESC LIMIT 1),
  '2 true Company setting true', 'version 2, by HR, from today');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT app.aadhaar_notice()->>'version'$q$), '2', 'the notice in force is version 2');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, '4321', 1)), 'error 23514', 'consent to the old notice is refused now');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, '4321', 2)), '4321 employee 2 true', 'consent to the new one');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE aadhaar_settings SET notice_text = '   ' RETURNING 1$q$), 'error 23514', 'a blank notice is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('aadhaar', 'Legal adviser reviewing the notice')$q$), 'locked', 'an org admin locks the notice');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE aadhaar_settings SET notice_text = notice_text || ' Edited.' RETURNING 1$q$), 'error ACB11', 'a locked notice is not changed');

-- 7. Consent withdrawn: the employee or HR removes the digits; others cannot.
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$WITH d AS (DELETE FROM employee_aadhaar RETURNING 1) SELECT count(*)::text FROM d$q$), '0', 'a viewer removes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$WITH d AS (DELETE FROM employee_aadhaar RETURNING 1) SELECT count(*)::text FROM d$q$), '1', 'Asha removes hers, and only hers');
SELECT pg_temp.assert_eq((SELECT string_agg(aadhaar_last4, ',') FROM employee_aadhaar), '5678', 'Ravi''s stays');

-- 8. The card: HR attaches it after consent, never the employee, a documents-only holder or without consent; only HR reads it.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:reg, '00000000-0000-7000-8000-0000000017b1'), format(:ready, '00000000-0000-7000-8000-0000000017b1')), 'ready', 'HR uploads a card');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:reg, '00000000-0000-7000-8000-0000000017b2'), format(:ready, '00000000-0000-7000-8000-0000000017b2')), 'ready', 'and another');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:attach, :asha, '00000000-0000-7000-8000-0000000017b1', 'aadhaar_card')), 'error 23514', 'not without the employee''s consent on file');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:attach, :ravi, '00000000-0000-7000-8000-0000000017b1', 'aadhaar_card')), 'verified', 'HR attaches Ravi''s card');
SELECT pg_temp.assert_eq(pg_temp.as_app(:docs, format(:reg, '00000000-0000-7000-8000-0000000017b3'), format(:ready, '00000000-0000-7000-8000-0000000017b3')), 'ready', 'a documents manager uploads');
SELECT pg_temp.assert_eq(pg_temp.as_app(:docs, format(:attach, :ravi, '00000000-0000-7000-8000-0000000017b3', 'aadhaar_card')), 'error 42501', 'documents access alone does not attach a card');
SELECT pg_temp.assert_eq(pg_temp.as_app(:docs, format(:attach, :ravi, '00000000-0000-7000-8000-0000000017b3', 'passport')), 'verified', 'but attaches other documents');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:reg, '00000000-0000-7000-8000-0000000017b4'), format(:ready, '00000000-0000-7000-8000-0000000017b4')), 'ready', 'Asha uploads a file');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:put, :asha, '4321', 2)), '4321 employee 2 true', 'with her consent on file again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:attach, :asha, '00000000-0000-7000-8000-0000000017b4', 'aadhaar_card')), 'error 42501', 'the employee does not attach a card');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT string_agg(document_type, ',' ORDER BY document_type) FROM employee_documents$q$), 'aadhaar_card,passport', 'HR reads the card');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT string_agg(document_type, ',' ORDER BY document_type) FROM employee_documents$q$), 'aadhaar_card,passport', 'a records and documents viewer reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:docs, $q$SELECT string_agg(document_type, ',' ORDER BY document_type) FROM employee_documents$q$), 'passport', 'documents access alone does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:docs, $q$SELECT app.bound_user_reads_file('employee_document', '00000000-0000-7000-8000-0000000017b1')::text$q$), 'false', 'nor its file');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, $q$SELECT app.bound_user_reads_file('employee_document', '00000000-0000-7000-8000-0000000017b1')::text$q$), 'true', 'HR reads its file');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM employee_documents$q$), '0', 'another company reads nothing');
-- One card per employee (Codex, IMP-170); documents and files stay undeletable by the app.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:attach, :ravi, '00000000-0000-7000-8000-0000000017b2', 'aadhaar_card')), 'error 23505', 'a second card for Ravi is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH d AS (DELETE FROM employee_documents WHERE document_type = 'aadhaar_card' RETURNING 1) SELECT count(*)::text FROM d$q$), 'error 42501', 'HR cannot delete a card directly');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT set_config('app.aadhaar_card_delete', '00000000-0000-7000-8000-0000000017b1', true); WITH d AS (DELETE FROM files WHERE id = '00000000-0000-7000-8000-0000000017b1' RETURNING 1) SELECT count(*)::text FROM d$q$), 'error 42501', 'nor its file, whatever it sets');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT pg_catalog.has_function_privilege('app.delete_aadhaar_cards(uuid, uuid)', 'EXECUTE')::text$q$), 'false', 'nor runs the card deletion');
DO $$
BEGIN
  DELETE FROM employee_documents WHERE document_type = 'passport';
  RAISE EXCEPTION 'the owner deleted a passport';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'employee_documents is append-only' THEN RAISE; END IF;
END
$$;
-- Removing Ravi's digits (consent withdrawn) deletes his card and its file, and queues the object.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH d AS (DELETE FROM employee_aadhaar WHERE employee_id = %L RETURNING 1) SELECT count(*)::text FROM d$q$, :ravi)), '1', 'HR removes Ravi''s digits');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_documents WHERE document_type = 'aadhaar_card' AND employee_id = :ravi), 0::bigint, 'his card went with them');
SELECT pg_temp.assert_eq((SELECT count(*) FROM files WHERE id = '00000000-0000-7000-8000-0000000017b1'), 0::bigint, 'and its file');
SELECT pg_temp.assert_eq((SELECT count(*) FROM file_object_purges WHERE tenant_id = :A AND object_key LIKE '%/00000000-0000-7000-8000-0000000017b1'), 1::bigint, 'its stored object is queued for the sweeper');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_documents WHERE document_type = 'passport' AND employee_id = :ravi), 1::bigint, 'his other documents stay');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:put, :ravi, '5678', 2)), '5678 hr 2 true', 'HR records Ravi''s digits again with consent');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:attach, :ravi, '00000000-0000-7000-8000-0000000017b2', 'aadhaar_card')), 'verified', 'and a new card');
-- 9. Deleted a year after exit (F7), audited without the digits; the app cannot run the purge.
INSERT INTO employee_aadhaar (tenant_id, employee_id, aadhaar_last4, consent_notice_version, consent_by) VALUES
  (:A, :left1, '1111', 1, 'hr'), (:A, :left2, '2222', 1, 'hr');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT app.purge_aadhaar_after_exit(%L)::text$q$, :A)), 'error 42501', 'the app does not run the purge');
SELECT pg_temp.assert_eq(app.purge_aadhaar_after_exit(:A), 1, 'one person left more than a year ago');
SELECT pg_temp.assert_eq((SELECT string_agg(aadhaar_last4, ',' ORDER BY aadhaar_last4) FROM employee_aadhaar), '2222,4321,5678', 'the recent leaver and the staff keep theirs');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'employee.aadhaar_purged' AND entity_id = :left1 AND actor_type = 'system' AND details = '{}'::jsonb), 1::bigint, 'audited without the digits');
SELECT pg_temp.assert_eq(app.purge_aadhaar_after_exit(:A), 0, 'a second run deletes nothing');
SELECT pg_temp.assert_eq(app.purge_aadhaar_after_exit(:B), 0, 'a company''s purge touches only its own');
-- The purge takes the card with the digits.
UPDATE employees SET status = 'exited', exit_date = DATE '2025-06-30' WHERE id = :ravi;
SELECT pg_temp.assert_eq(app.purge_aadhaar_after_exit(:A), 1, 'Ravi left long ago');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_documents WHERE document_type = 'aadhaar_card'), 0::bigint, 'his card is deleted with the digits');
SELECT pg_temp.assert_eq((SELECT count(*) FROM file_object_purges WHERE tenant_id = :A), 2::bigint, 'both card objects are queued');
-- 10. Nothing else about Aadhaar anywhere: the last 4 digits are the only Aadhaar column.
SELECT pg_temp.assert_eq((SELECT string_agg(c.relname || '.' || a.attname, ',' ORDER BY c.relname, a.attname)
  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public', 'app') AND c.relkind IN ('r', 'p', 'v', 'm') AND a.attnum > 0 AND NOT a.attisdropped AND a.attname ~* '(aadhaa?r|uidai)'),
  'employee_aadhaar.aadhaar_last4', 'the last 4 digits are the only Aadhaar column');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'employee_aadhaar_last4_only'),
  'CHECK ((aadhaar_last4 ~ ''^[0-9]{4}$''::text))', 'exactly four ASCII digits');
