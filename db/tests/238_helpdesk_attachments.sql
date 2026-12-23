-- Migration 00223 (Z-44b; KL-109; IMP-358): a help desk ticket's attachments. Append-only, the
-- application adds only the ticket, the file and the tenant, the file read rule knows
-- ticket_attachment, the action is audited, and the retention purge removes a ticket with its
-- attachments and their files, queuing the stored objects. Red first: before 00223 none of it exists.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set tk '''00000000-0000-7000-8000-000000023811'''
\set f '''00000000-0000-7000-8000-000000023821'''

SELECT pg_temp.assert_eq(to_regclass('public.helpdesk_ticket_files') IS NOT NULL, true, 'the table');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'helpdesk_ticket_files', 'file_id', 'INSERT'), true, 'the caller adds a file');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'helpdesk_ticket_files', 'added_by', 'INSERT'), false, 'who added it is the database''s');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'helpdesk_ticket_files', 'created_at', 'INSERT'), false, 'and when');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'helpdesk_ticket_files', 'UPDATE'), false, 'never changed');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'helpdesk_ticket_files', 'DELETE'), false, 'never removed');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'helpdesk_ticket_files'::regclass AND tgname IN ('helpdesk_ticket_files_guard', 'helpdesk_ticket_files_no_update', 'helpdesk_ticket_files_no_delete', 'helpdesk_ticket_files_no_truncate', 'helpdesk_ticket_files_purged'))::int, 5, 'guarded, append-only and removed only by the purge, file and all');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_policies WHERE tablename = 'helpdesk_ticket_files')::int >= 3, true, 'tenant, read and insert policies');
SELECT pg_temp.assert_eq(position('''ticket_attachment''' IN pg_get_functiondef('app.bound_user_reads_file(text, uuid)'::regprocedure)) > 0, true, 'the file read rule knows ticket attachments');
SELECT pg_temp.assert_eq(position('''leave_document''' IN pg_get_functiondef('app.bound_user_reads_file(text, uuid)'::regprocedure)) > 0, true, 'and still leave documents');
SELECT pg_temp.assert_eq(EXISTS (SELECT 1 FROM app.application_audit_actions WHERE action = 'helpdesk.attachment_added'), true, 'audited');

-- The purge: the ticket, its attachment row and its file go; the object is queued for deletion.
INSERT INTO helpdesk_tickets (id, tenant_id, category, priority, subject, details, requester_user_id, status) VALUES
  (:tk, :A, 'it', 'normal', 'Screen', 'Flickers', :ashaUser, 'open');
INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, status, uploaded_by_user_id) VALUES
  (:f, :A, 'tenants/' || :A || '/ticket_attachment/' || :f, 'ticket_attachment', 'screen.png', 'image/png', 10, sha256('x'), 'ready', :ashaUser);
INSERT INTO helpdesk_ticket_files (tenant_id, ticket_id, file_id, added_by) VALUES (:A, :tk, :f, :ashaUser);
SELECT pg_temp.assert_fails($$DELETE FROM helpdesk_ticket_files$$, 'P0001', 'not removed outside the purge');
SELECT pg_temp.assert_eq(app.delete_helpdesk_tickets(:A, ARRAY[:tk]::uuid[]), 1, 'the purge removes the ticket');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM files WHERE id = :f), 0, 'with its file');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM file_object_purges WHERE object_key = 'tenants/' || :A || '/ticket_attachment/' || :f), 1, 'and queues the stored object');
