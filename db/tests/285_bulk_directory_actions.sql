-- Migration 00275 (UX-B-013; owner decisions D-79, D-80 (13)): what the directory's bulk actions
-- need: announcements to selected people (their recipients kept with the managers, the post read
-- by the recipients), and document requests (one open a person and type, fulfilled by the
-- database). Red first: before 00275 none of it exists. Who does what, and the fulfilment, are
-- tested through the API (Go TestBulkDirectoryActions). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) LIKE '%people%' FROM pg_constraint WHERE conname = 'announcements_audience_kind_check'), true, 'a post to selected people');
SELECT pg_temp.assert_eq((SELECT relrowsecurity FROM pg_class WHERE relname = 'announcement_recipients'), true, 'recipients: row security');
SELECT pg_temp.assert_eq((SELECT string_agg(polname, ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'public.announcement_recipients'::regclass),
  'announcement_recipients_insert,announcement_recipients_select,tenant_isolation', 'kept with the announcement managers');
SELECT pg_temp.assert_eq(concat_ws(' ', has_table_privilege('acube_app', 'public.announcement_recipients', 'UPDATE'), has_table_privilege('acube_app', 'public.announcement_recipients', 'DELETE')),
  'f f', 'never changed or removed by the app');
SELECT pg_temp.assert_eq((SELECT pg_get_expr(polqual, polrelid) LIKE '%bound_user_is_recipient(id)%' FROM pg_policy WHERE polname = 'announcements_select'), true, 'a recipient reads the post');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE proname = 'bound_user_is_recipient'), true, 'without reading the list');
SELECT pg_temp.assert_eq((SELECT prosrc LIKE '%WHEN ''people''%' FROM pg_proc WHERE proname = 'announcement_audience_size'), true, 'the audience size counts them');

SELECT pg_temp.assert_eq((SELECT relrowsecurity FROM pg_class WHERE relname = 'employee_document_requests'), true, 'document requests: row security');
SELECT pg_temp.assert_eq((SELECT string_agg(polname, ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'public.employee_document_requests'::regclass),
  'employee_document_requests_insert,employee_document_requests_select,tenant_isolation', 'a documents manager covering the person, and the person');
SELECT pg_temp.assert_eq(concat_ws(' ', has_column_privilege('acube_app', 'public.employee_document_requests', 'fulfilled_at', 'UPDATE'),
  has_column_privilege('acube_app', 'public.employee_document_requests', 'fulfilled_at', 'INSERT'), has_table_privilege('acube_app', 'public.employee_document_requests', 'DELETE')),
  'f f f', 'fulfilled by the database only, never removed');
SELECT pg_temp.assert_eq((SELECT tgfoid::regproc::text FROM pg_trigger WHERE tgname = 'employee_documents_fulfil_request'), 'app.fulfil_document_request', 'a document of the type fulfils it');

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set u '''00000000-0000-7000-8000-0000000000a1'''
CREATE TEMP TABLE z AS SELECT :A::uuid AS t, :asha::uuid AS e, :u::uuid AS u;
SELECT pg_temp.assert_fails($$INSERT INTO employee_document_requests (tenant_id, employee_id, document_type, requested_by) SELECT t, e, 'aadhaar_card', u FROM z$$, '23514', 'not the Aadhaar card');
SELECT pg_temp.assert_fails($$INSERT INTO employee_document_requests (tenant_id, employee_id, document_type, note, requested_by) SELECT t, e, 'address_proof', ' padded', u FROM z$$, '23514', 'a trimmed note');
INSERT INTO employee_document_requests (tenant_id, employee_id, document_type, note, requested_by) SELECT t, e, 'address_proof', 'Your current address', u FROM z;
SELECT pg_temp.assert_fails($$INSERT INTO employee_document_requests (tenant_id, employee_id, document_type, requested_by) SELECT t, e, 'address_proof', u FROM z$$, '23505', 'one open request a person and type');
SELECT pg_temp.assert_fails($$UPDATE employee_document_requests SET fulfilled_at = now() WHERE employee_id = (SELECT e FROM z)$$, '23514', 'fulfilled with its document');

-- A document of another type leaves it open; one of the type fulfils it.
\set f1 '''00000000-0000-7000-8000-0000002850f1'''
\set f2 '''00000000-0000-7000-8000-0000002850f2'''
INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, status)
SELECT f, :A, 'tenants/' || :A || '/employee_document/' || f, 'employee_document', 'proof.pdf', 'application/pdf', 1024, sha256('x'), 'ready'
  FROM unnest(ARRAY[:f1, :f2]::uuid[]) f;
INSERT INTO employee_documents (tenant_id, employee_id, file_id, document_type) VALUES (:A, :asha, :f1, 'pan_card');
SELECT pg_temp.assert_eq((SELECT fulfilled_at IS NULL FROM employee_document_requests WHERE employee_id = :asha), true, 'another type leaves it open');
INSERT INTO employee_documents (tenant_id, employee_id, file_id, document_type) VALUES (:A, :asha, :f2, 'address_proof');
SELECT pg_temp.assert_eq((SELECT fulfilled_document_id = (SELECT id FROM employee_documents WHERE file_id = :f2) FROM employee_document_requests WHERE employee_id = :asha), true, 'fulfilled by the document');
INSERT INTO employee_document_requests (tenant_id, employee_id, document_type, requested_by) SELECT t, e, 'address_proof', u FROM z;
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM employee_document_requests WHERE employee_id = :asha), 2, 'asked again once fulfilled');

SELECT pg_temp.assert_eq((SELECT concat_ws(' ', category, link_path, email) FROM app.notification_types WHERE notification_type = 'document.requested'), 'system /me/profile/documents t', 'the person is told');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action = 'employee.bulk_action'), 1, 'each person audited');
