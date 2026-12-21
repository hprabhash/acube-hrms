-- Migration 00145 (Z-42; owner decision D-19, KL-173): the retention terms are editable per company
-- and confirmed and locked by the legal adviser (privacy.retention.confirm), as D-10's statutory
-- values are. Each category's covers text, legal basis, date basis and a recommended period (a
-- suggestion only), and the document types an erasure removes. Until confirmed: "awaiting legal
-- adviser confirmation". Once confirmed, only the adviser may change them, and each change of
-- theirs stays confirmed. Red first: before 00145 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uAdm '''00000000-0000-7000-8000-000000167a01'''
\set uAdv '''00000000-0000-7000-8000-000000167a02'''
\set uEmp '''00000000-0000-7000-8000-000000167a03'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAdm, :A, 'rt-admin@tenant-a.example', 'Retention Admin', 'active'),
  (:uAdv, :A, 'rt-adviser@tenant-a.example', 'Legal Adviser', 'active'),
  (:uEmp, :A, 'rt-emp@tenant-a.example', 'Plain Employee', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000167d01', :A, 'rt_admin_test', 'Retention admin test', false, false),
  ('00000000-0000-7000-8000-000000167d02', :A, 'rt_adviser_test', 'Legal adviser test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000167d01', 'organization.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000167d02', 'privacy.retention.confirm', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000167e01', :A, :uAdm, '00000000-0000-7000-8000-000000167d01', true, :uAdm),
  ('00000000-0000-7000-8000-000000167e02', :A, :uAdv, '00000000-0000-7000-8000-000000167d02', true, :uAdm);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:A, :uAdm, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:A, :uAdv, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:A, :uEmp, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
\set adm '''1111111111111111111111111111111111111111111111111111111111111111'''
\set adv '''2222222222222222222222222222222222222222222222222222222222222222'''
\set emp '''3333333333333333333333333333333333333333333333333333333333333333'''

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
\set outcome '$q$SELECT concat_ws('' '', (o).outcome, (o).reason_code) FROM (SELECT %s AS o) x$q$'
\set setTerms 'app.set_retention_terms(%L, %L, %L, %L, %s::smallint)'
\set status '$q$SELECT concat_ws('' '', CASE WHEN confirmed_by IS NULL THEN ''awaiting'' ELSE ''confirmed'' END, array_to_string(erasure_document_types, '','')) FROM app.company_retention_status()$q$'
\set sha '$q$SELECT terms_sha FROM app.company_retention_status()$q$'

-- The defaults.
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, $q$SELECT concat_ws('|', count(*), count(*) FILTER (WHERE customised), min(legal_basis) FILTER (WHERE key = 'attendance') LIKE 'No period is set by the owner.%') FROM app.company_retention_terms()$q$),
  '13|0|t', 'every category with its default texts, none customised');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, :status), 'awaiting pan_card,passport,degree_certificate,experience_letter,address_proof,bank_proof,other', 'awaiting the adviser; the default erasure documents');

-- Before the lock: the settings holder edits; nobody else.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:outcome, format(:'setTerms', 'attendance', 'Check-in and check-out times.', 'Kept 3 years under the Shops Act register (adviser to confirm).', 'The day worked', 36))), 'done', 'the settings holder edits a category');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:outcome, format(:'setTerms', 'attendance', 'Check-in and check-out times.', 'Kept 3 years under the Shops Act register (adviser to confirm).', 'The day worked', 36))), 'conflict no_change', 'the same again changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, $q$SELECT concat_ws('|', customised, recommended_months, legal_basis) FROM app.company_retention_terms() WHERE key = 'attendance'$q$),
  't|36|Kept 3 years under the Shops Act register (adviser to confirm).', 'everyone reads the company''s terms');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:outcome, format(:'setTerms', 'attendance', 'x', 'y', 'z', 12))), 'error ACB04', 'an employee may not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:outcome, format(:'setTerms', 'payroll', 'Salaries.', 'Statutory.', 'The pay date', 'NULL'))), 'error 22023', 'a kept category has no date basis');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:outcome, format(:'setTerms', 'payroll', 'Salaries.', 'Statutory.', NULL, 96))), 'error 22023', 'nor a recommended period');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:outcome, format(:'setTerms', 'payroll', 'Salaries, runs and payslips.', 'Statutory wage records (adviser to confirm the period).', NULL, 'NULL'))), 'done', 'but its texts are editable');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:outcome, format(:'setTerms', 'nonsense', 'x', 'y', NULL, 'NULL'))), 'error 22023', 'an unknown category');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM audit_events WHERE tenant_id = :A AND action = 'retention_terms.updated'), '2', 'each change audited');

\set docs '$q$SELECT concat_ws('' '', (o).outcome, (o).reason_code) FROM (SELECT app.set_erasure_document_types(%L::text[]) AS o) x$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:docs, '{pan_card,passport,bank_proof}')), 'done', 'the documents an erasure removes');
SELECT pg_temp.assert_eq(array_to_string(app.personal_document_types(:A::uuid), ','), 'pan_card,passport,bank_proof', 'the erasure and the documents category follow the company''s list');
SELECT pg_temp.assert_eq(array_to_string(app.personal_document_types(:B::uuid), ','), 'pan_card,passport,degree_certificate,experience_letter,address_proof,bank_proof,other', 'another company keeps the default');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:docs, '{aadhaar_card}')), 'error 22023', 'the Aadhaar card has its own rule');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:docs, '{pan_card,payslip}')), 'error 22023', 'only document types that exist');

-- The adviser confirms what they read.
SELECT pg_temp.as_app(:adv, :sha) AS read_sha \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:outcome, format('app.confirm_retention_terms(%L)', :'read_sha'))), 'error ACB04', 'the settings holder cannot confirm');

SELECT pg_temp.assert_eq(pg_temp.as_app(:adv, format(:outcome, format('app.confirm_retention_terms(%L)', repeat('0', 64)))), 'conflict changed', 'not what the adviser read');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adv, format(:outcome, format('app.confirm_retention_terms(%L)', :'read_sha'))), 'done', 'the adviser confirms');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adv, format(:outcome, format('app.confirm_retention_terms(%L)', :'read_sha'))), 'conflict already_confirmed', 'once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, :status), 'confirmed pan_card,passport,bank_proof', 'confirmed');

-- Locked: only the adviser changes them, and their change stays confirmed.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:outcome, format(:'setTerms', 'leave', 'Leave.', 'Changed.', 'The last day of leave', 'NULL'))), 'error ACB04', 'locked against the settings holder');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format(:docs, '{pan_card}')), 'error ACB04', 'the document list too');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adv, format(:outcome, format(:'setTerms', 'leave', 'Decided leave requests.', 'Leave register, 3 years (adviser).', 'The last day of leave', 36))), 'done', 'the adviser may');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, :status), 'confirmed pan_card,passport,bank_proof', 'and it stays confirmed');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM audit_events WHERE tenant_id = :A AND action = 'retention_terms.confirmed'), '2', 'the confirmation and the adviser''s change, audited');
