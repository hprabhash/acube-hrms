-- Migration 00056 (IMP-119): file uploads and employee documents. A bound user registers a file as
-- its uploader, pending, with its checksum and a key built from IDs only; only the uploader
-- completes it, once, to ready or to rejected with a reason; nothing is deleted. A file is read by
-- its uploader and by whoever may read the record it is attached to. Employee documents: the
-- employee attaches their own ready upload (pending_review); a documents manager covering the
-- employee attaches one verified at once, or reviews a pending one, never their own. Readers are
-- the employee and holders of employees.documents.view or .manage covering the employee's branch;
-- other companies see nothing. Red first: before 00056 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set cbe '''00000000-0000-7000-8000-0000000081b1'''
\set uHr '''00000000-0000-7000-8000-0000000081a1'''
\set uRavi '''00000000-0000-7000-8000-0000000081a2'''
\set uView '''00000000-0000-7000-8000-0000000081a3'''
\set uLim '''00000000-0000-7000-8000-0000000081a4'''
\set uNone '''00000000-0000-7000-8000-0000000081a5'''
\set eHr '''00000000-0000-7000-8000-0000000081c1'''
\set eRavi '''00000000-0000-7000-8000-0000000081c2'''

-- The audit names (rule 6) and the permission codes it uses (since 00008, unchanged).
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'file.%' OR action LIKE 'employee.document_%'),
  'employee.document_attached,employee.document_rejected,employee.document_verified,file.download_link_issued,file.scan_pending,file.upload_completed,file.upload_rejected,file.upload_started',
  'every outcome of an upload and every review is audited');
SELECT pg_temp.assert_eq((SELECT string_agg(code || ' ' || sensitive, ',' ORDER BY code) FROM app.permission_codes WHERE code LIKE 'employees.documents.%'),
  'employees.documents.manage true,employees.documents.view true', 'the documents codes are sensitive');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || permission_code || ':' || grant_kind, ',' ORDER BY role_key, permission_code) FROM app.default_role_permissions
  WHERE permission_code LIKE 'employees.documents.%' AND role_key IN ('hr', 'org_admin')),
  'hr:employees.documents.manage:use,hr:employees.documents.view:use,org_admin:employees.documents.manage:may_assign,org_admin:employees.documents.view:may_assign',
  'HR holds both; org_admin may assign them');

INSERT INTO branches (id, tenant_id, code, name) VALUES (:cbe, :A, 'CBE', 'Coimbatore');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'docs-hr@tenant-a.example', 'HR docs', 'active'),
  (:uRavi, :A, 'ravi@tenant-a.example', 'Ravi R', 'active'),
  (:uView, :A, 'docs-view@tenant-a.example', 'Viewer', 'active'),
  (:uLim, :A, 'docs-cbe@tenant-a.example', 'Coimbatore HR', 'active'),
  (:uNone, :A, 'docs-none@tenant-a.example', 'Nobody', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  (:eHr, :A, :uHr, 'ATS-000081', 'Hema', 'H', 'docs-hr@tenant-a.example', '2026-01-05', 'active'),
  (:eRavi, :A, :uRavi, 'ATS-000082', 'Ravi', 'R', 'ravi@tenant-a.example', '2026-01-05', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :asha, '2026-01-05', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'),
  (:A, :eRavi, '2026-01-05', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'),
  (:A, :eHr, '2026-01-05', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000081d1', :A, 'docs_hr', 'Documents', false, false),
  ('00000000-0000-7000-8000-0000000081d2', :A, 'docs_view', 'Documents viewer', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000081d1', 'employees.documents.view', 'use'),
  (:A, '00000000-0000-7000-8000-0000000081d1', 'employees.documents.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000081d2', 'employees.documents.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000081e1', :A, :uHr, '00000000-0000-7000-8000-0000000081d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000081e2', :A, :uView, '00000000-0000-7000-8000-0000000081d2', true, :uHr),
  ('00000000-0000-7000-8000-0000000081e3', :A, :uLim, '00000000-0000-7000-8000-0000000081d1', false, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000081e3', :cbe);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRavi, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uLim, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uNone, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set ashaTok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set ravi '''2222222222222222222222222222222222222222222222222222222222222222'''
\set view '''3333333333333333333333333333333333333333333333333333333333333333'''
\set lim '''4444444444444444444444444444444444444444444444444444444444444444'''
\set none '''5555555555555555555555555555555555555555555555555555555555555555'''
\set other '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

-- Registering a file (rule 1). %1$s is the file ID, %2$s the name.
\set reg '$q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256) VALUES (%1$L, ''00000000-0000-7000-8000-00000000000a'', ''tenants/00000000-0000-7000-8000-00000000000a/employee_document/'' || %1$L, ''employee_document'', %2$L, ''application/pdf'', 1024, sha256(''x'')) RETURNING concat_ws('' '', status, uploaded_by_user_id)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-0000000081f1', 'pan.pdf')),
  'pending 00000000-0000-7000-8000-0000000000a1', 'Asha registers a file, pending, as its uploader');
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-0000000081f2', 'degree.pdf')) AS ignored \gset
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-0000000081f3', 'still-pending.pdf')) AS ignored \gset
SELECT pg_temp.as_app(:hr, format(:reg, '00000000-0000-7000-8000-0000000081f4', 'ravi-offer.pdf')) AS ignored \gset
SELECT pg_temp.as_app(:hr, format(:reg, '00000000-0000-7000-8000-0000000081f5', 'hema-own.pdf')) AS ignored \gset
SELECT pg_temp.as_app(:ravi, format(:reg, '00000000-0000-7000-8000-0000000081f6', 'ravi-address.pdf')) AS ignored \gset
SELECT pg_temp.as_app(:hr, format(:reg, '00000000-0000-7000-8000-0000000081f7', 'asha-letter.pdf')) AS ignored \gset
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM files WHERE id::text LIKE '00000000-0000-7000-8000-0000000081f%'), 7, 'seven files registered');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, uploaded_by_user_id)
  VALUES ('00000000-0000-7000-8000-0000000081f9', '00000000-0000-7000-8000-00000000000a', 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000081f9',
  'employee_document', 'x.pdf', 'application/pdf', 1, sha256('x'), '00000000-0000-7000-8000-0000000081a1') RETURNING id$q$),
  'error 42501', 'the uploader is not typed in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, status)
  VALUES ('00000000-0000-7000-8000-0000000081f9', '00000000-0000-7000-8000-00000000000a', 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000081f9',
  'employee_document', 'x.pdf', 'application/pdf', 1, sha256('x'), 'ready') RETURNING id$q$),
  'error 42501', 'nor the status');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes)
  VALUES ('00000000-0000-7000-8000-0000000081f9', '00000000-0000-7000-8000-00000000000a', 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000081f9',
  'employee_document', 'x.pdf', 'application/pdf', 1) RETURNING id$q$),
  'error 23514', 'a file needs its checksum');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256)
  VALUES ('00000000-0000-7000-8000-0000000081f9', '00000000-0000-7000-8000-00000000000a', 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/../../x',
  'employee_document', 'x.pdf', 'application/pdf', 1, sha256('x')) RETURNING id$q$),
  'error 23514', 'the key is built from the company, purpose and file IDs only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256)
  VALUES ('00000000-0000-7000-8000-0000000081f9', '00000000-0000-7000-8000-00000000000b', 'tenants/00000000-0000-7000-8000-00000000000b/employee_document/00000000-0000-7000-8000-0000000081f9',
  'employee_document', 'x.pdf', 'application/pdf', 1, sha256('x')) RETURNING id$q$),
  'error 42501', 'never for another company');

-- Reading a pending file (rule 2): its uploader only.
\set names '$q$SELECT coalesce(string_agg(original_name, '','' ORDER BY original_name), ''none'') FROM files$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, :names), 'degree.pdf,pan.pdf,still-pending.pdf', 'Asha reads her own uploads');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, :names), 'none', 'a documents viewer does not read unattached uploads');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :names), 'none', 'another company reads nothing');

-- Completing (rule 1): the uploader, once, pending to ready or rejected with a reason.
\set done '$q$UPDATE files SET status = %L, rejection_reason = %L WHERE id = %L RETURNING status$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:done, 'ready', NULL, '00000000-0000-7000-8000-0000000081f1')), 'ok', 'HR cannot complete Asha''s upload (no row)');
SELECT pg_temp.assert_eq((SELECT status FROM files WHERE id = '00000000-0000-7000-8000-0000000081f1'), 'pending', 'still pending');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:done, 'ready', NULL, '00000000-0000-7000-8000-0000000081f1')), 'ready', 'Asha completes hers');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:done, 'ready', NULL, '00000000-0000-7000-8000-0000000081f2')), 'ready', 'and another');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:done, 'pending', NULL, '00000000-0000-7000-8000-0000000081f1')), 'error 23514', 'a ready file stays ready');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:done, 'rejected', NULL, '00000000-0000-7000-8000-0000000081f3')), 'error 23514', 'a rejection has its reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:done, 'rejected', 'contains_macros', '00000000-0000-7000-8000-0000000081f3')), 'error 23514', 'a known reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$UPDATE files SET original_name = 'renamed.pdf' WHERE id = '00000000-0000-7000-8000-0000000081f1' RETURNING id$q$),
  'error 42501', 'what was declared never changes');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$DELETE FROM files WHERE id = '00000000-0000-7000-8000-0000000081f1' RETURNING id$q$), 'error 42501', 'nothing is deleted');
SELECT pg_temp.assert_fails($$DELETE FROM files WHERE id = '00000000-0000-7000-8000-0000000081f1'$$, 'P0001', 'not even by the owner');
SELECT pg_temp.as_app(:hr, format(:done, 'ready', NULL, '00000000-0000-7000-8000-0000000081f4')) AS ignored \gset
SELECT pg_temp.as_app(:hr, format(:done, 'ready', NULL, '00000000-0000-7000-8000-0000000081f5')) AS ignored \gset
SELECT pg_temp.as_app(:ravi, format(:done, 'ready', NULL, '00000000-0000-7000-8000-0000000081f6')) AS ignored \gset
SELECT pg_temp.as_app(:hr, format(:done, 'ready', NULL, '00000000-0000-7000-8000-0000000081f7')) AS ignored \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:done, 'rejected', 'infected', '00000000-0000-7000-8000-0000000081f3')), 'rejected', 'an infected upload is rejected');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:done, 'ready', NULL, '00000000-0000-7000-8000-0000000081f3')), 'error 23514', 'and stays rejected');

-- Attaching (rules 3 and 4). %1$s employee, %2$s file, %3$s type.
\set att '$q$INSERT INTO employee_documents (tenant_id, employee_id, file_id, document_type) VALUES (''00000000-0000-7000-8000-00000000000a'', %1$L, %2$L, %3$L) RETURNING concat_ws('' '', status, uploaded_by, verified_by)$q$'
-- 00081 (IMP-170, F6) accepts aadhaar_card from HR only, after consent: the employee's own attach is refused (db test 105).
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:att, :asha, '00000000-0000-7000-8000-0000000081f1', 'aadhaar_card')), 'error 42501', 'the employee does not attach an Aadhaar card');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:att, :asha, '00000000-0000-7000-8000-0000000081f1', 'driving_licence')), 'error 23514', 'a type outside the list is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:att, :asha, '00000000-0000-7000-8000-0000000081f1', 'pan_card')),
  'pending_review 00000000-0000-7000-8000-0000000000a1', 'Asha attaches her own upload, pending review');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:att, :asha, '00000000-0000-7000-8000-0000000081f1', 'other')), 'error 23505', 'a file is attached once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:att, :eRavi, '00000000-0000-7000-8000-0000000081f2', 'other')), 'error 42501', 'never to someone else''s record');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:att, :asha, '00000000-0000-7000-8000-0000000081f3', 'other')), 'error 23514', 'only a ready file');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:att, :asha, '00000000-0000-7000-8000-0000000081f6', 'other')), 'error 23514', 'only a file she uploaded');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO employee_documents (tenant_id, employee_id, file_id, document_type, status) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', '00000000-0000-7000-8000-0000000081f2', 'degree_certificate', 'verified') RETURNING id$q$),
  'error 42501', 'the status is not typed in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:att, :asha, '00000000-0000-7000-8000-0000000081f2', 'degree_certificate')), 'pending_review 00000000-0000-7000-8000-0000000000a1', 'a second document');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:att, :eRavi, '00000000-0000-7000-8000-0000000081f4', 'offer_letter')),
  'verified 00000000-0000-7000-8000-0000000081a1 00000000-0000-7000-8000-0000000081a1', 'HR attaches Ravi''s offer letter, verified at once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:att, :eHr, '00000000-0000-7000-8000-0000000081f5', 'passport')),
  'pending_review 00000000-0000-7000-8000-0000000081a1', 'on her own record HR''s upload waits for another reviewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ravi, format(:att, :eRavi, '00000000-0000-7000-8000-0000000081f6', 'address_proof')), 'pending_review 00000000-0000-7000-8000-0000000081a2', 'Ravi attaches his own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:att, :asha, '00000000-0000-7000-8000-0000000081f7', 'other')), 'error 42501', 'a manager of another branch does not attach');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:att, :asha, '00000000-0000-7000-8000-0000000081f7', 'appointment_letter')), 'verified 00000000-0000-7000-8000-0000000081a1 00000000-0000-7000-8000-0000000081a1', 'HR attaches Asha''s letter');

-- Reading documents and their files (rules 2 and 5).
\set docs '$q$SELECT coalesce(string_agg(document_type, '','' ORDER BY document_type), ''none'') FROM employee_documents$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, :docs), 'appointment_letter,degree_certificate,pan_card', 'Asha reads her own documents');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ravi, :docs), 'address_proof,offer_letter', 'Ravi reads his');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :docs), 'address_proof,appointment_letter,degree_certificate,offer_letter,pan_card,passport', 'HR reads every record her grant covers');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, :docs), 'address_proof,appointment_letter,degree_certificate,offer_letter,pan_card,passport', 'so does a documents viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, :docs), 'none', 'a grant for another branch reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:none, :docs), 'none', 'a user without the codes reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :docs), 'none', 'another company reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, :names), 'asha-letter.pdf,degree.pdf,pan.pdf,still-pending.pdf', 'Asha reads her uploads and the file attached to her record');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, :names), 'asha-letter.pdf,degree.pdf,hema-own.pdf,pan.pdf,ravi-address.pdf,ravi-offer.pdf', 'a viewer reads attached files only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ravi, :names), 'ravi-address.pdf,ravi-offer.pdf', 'Ravi reads his upload and the offer letter on his record');
SELECT pg_temp.assert_eq(pg_temp.as_app(:none, :names), 'none', 'nobody else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :names), 'none', 'nor another company');
SELECT pg_temp.assert_eq(app.bound_user_reads_file('employee_document', '00000000-0000-7000-8000-0000000081f1'), false, 'unbound, nothing is read');

-- Reviewing (rule 4): a manager covering the employee, pending_review only, never their own.
\set review '$q$UPDATE employee_documents SET status = %L, review_note = %L WHERE file_id = %L RETURNING concat_ws('' '', status, verified_by, review_note)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:review, 'verified', NULL, '00000000-0000-7000-8000-0000000081f1')), 'ok', 'Asha does not verify her own document (no row)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:review, 'verified', NULL, '00000000-0000-7000-8000-0000000081f1')), 'ok', 'nor does a viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:review, 'verified', NULL, '00000000-0000-7000-8000-0000000081f1')), 'ok', 'nor a manager of another branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:review, 'verified', NULL, '00000000-0000-7000-8000-0000000081f5')), 'error 42501', 'HR never verifies her own document');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:review, 'rejected', NULL, '00000000-0000-7000-8000-0000000081f2')), 'error 23514', 'a rejection has a note');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:review, 'verified', 'Looks fine', '00000000-0000-7000-8000-0000000081f1')), 'error 23514', 'a verification has none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:review, 'verified', NULL, '00000000-0000-7000-8000-0000000081f1')),
  'verified 00000000-0000-7000-8000-0000000081a1', 'HR verifies Asha''s PAN card');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:review, 'rejected', 'The scan is cut off; upload all pages.', '00000000-0000-7000-8000-0000000081f2')),
  'rejected 00000000-0000-7000-8000-0000000081a1 The scan is cut off; upload all pages.', 'and rejects the degree certificate with a note');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:review, 'verified', NULL, '00000000-0000-7000-8000-0000000081f2')), 'error 23514', 'a reviewed document is not reviewed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:review, 'pending_review', NULL, '00000000-0000-7000-8000-0000000081f1')), 'error 23514', 'nor sent back');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE employee_documents SET document_type = 'other' WHERE file_id = '00000000-0000-7000-8000-0000000081f6' RETURNING id$q$),
  'error 42501', 'the type never changes');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$DELETE FROM employee_documents WHERE file_id = '00000000-0000-7000-8000-0000000081f6' RETURNING id$q$), 'error 42501', 'documents are not deleted');
SELECT pg_temp.assert_fails($$DELETE FROM employee_documents$$, 'P0001', 'not even by the owner');
SELECT pg_temp.assert_eq((SELECT string_agg(document_type || ':' || status, ',' ORDER BY document_type) FROM employee_documents),
  'address_proof:pending_review,appointment_letter:verified,degree_certificate:rejected,offer_letter:verified,pan_card:verified,passport:pending_review', 'every document as expected');
-- The table's checks hold for the owner too.
SELECT pg_temp.assert_fails($$UPDATE employee_documents SET status = 'verified', verified_by = NULL WHERE file_id = '00000000-0000-7000-8000-0000000081f6'$$, '23514', 'a verified document names its reviewer');
SELECT pg_temp.assert_fails($$UPDATE files SET status = 'rejected' WHERE id = '00000000-0000-7000-8000-0000000081f1'$$, '23514', 'a rejected file names its reason');

-- Downloading (migration 00057, Codex review): a file is downloaded only through the record it is
-- attached to. The uploader reads a ready file of their own that is attached to nothing, but gets
-- no download link for it; once it is attached to a record they may read, they do.
\set dl '$q$SELECT app.bound_user_downloads_file(%L)::text$q$'
SELECT pg_temp.as_app(:ashaTok, format(:reg, '00000000-0000-7000-8000-0000000081f8', 'loose.pdf')) AS ignored \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:dl, '00000000-0000-7000-8000-0000000081f8')), 'false', 'a pending upload is not downloaded');
SELECT pg_temp.as_app(:ashaTok, format(:done, 'ready', NULL, '00000000-0000-7000-8000-0000000081f8')) AS ignored \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT string_agg(status, ',') FROM files WHERE id = '00000000-0000-7000-8000-0000000081f8'$q$), 'ready', 'Asha still reads her unattached upload');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:dl, '00000000-0000-7000-8000-0000000081f8')), 'false', 'but does not download it while it is attached to nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ravi, format(:dl, '00000000-0000-7000-8000-0000000081f8')), 'false', 'nor does anyone else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:att, :asha, '00000000-0000-7000-8000-0000000081f8', 'other')),
  'pending_review 00000000-0000-7000-8000-0000000000a1', 'Asha attaches it to her own record');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:dl, '00000000-0000-7000-8000-0000000081f8')), 'true', 'now she downloads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:view, format(:dl, '00000000-0000-7000-8000-0000000081f8')), 'true', 'so does a documents viewer covering her');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ravi, format(:dl, '00000000-0000-7000-8000-0000000081f8')), 'false', 'another employee does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:dl, '00000000-0000-7000-8000-0000000081f8')), 'false', 'nor a manager of another branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format(:dl, '00000000-0000-7000-8000-0000000081f8')), 'false', 'nor another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:dl, '00000000-0000-7000-8000-0000000081f3')), 'false', 'a rejected file is never downloaded');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:dl, '00000000-0000-7000-8000-0000000081f4')), 'true', 'HR downloads the offer letter she attached to Ravi''s record');
SELECT pg_temp.assert_eq(app.bound_user_downloads_file('00000000-0000-7000-8000-0000000081f8'), false, 'unbound, nothing is downloaded');
SELECT pg_temp.assert_eq((SELECT has_function_privilege('public', 'app.bound_user_downloads_file(uuid)', 'EXECUTE')), false, 'not executable by PUBLIC');