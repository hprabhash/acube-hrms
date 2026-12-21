-- Migration 00168 (Z-30a2; D-20 (2)): a leave request's documents. Append-only, the application adds
-- only the request, the file and the tenant, the file read rule knows leave_document, and the action
-- is audited. Red first: before 00168 none of it exists. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq(to_regclass('public.leave_request_files') IS NOT NULL, true, 'the table');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_request_files', 'file_id', 'INSERT'), true, 'the employee adds a file');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'leave_request_files', 'created_at', 'INSERT'), false, 'the time is the database''s');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'leave_request_files', 'UPDATE'), false, 'never changed');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'leave_request_files', 'DELETE'), false, 'never removed');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'leave_request_files'::regclass AND tgname IN ('leave_request_files_guard', 'leave_request_files_no_update', 'leave_request_files_no_delete', 'leave_request_files_no_truncate', 'leave_request_files_purged'))::int, 5, 'guarded, append-only and removed only by the purge, file and all');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_policies WHERE tablename = 'leave_request_files')::int >= 3, true, 'tenant, read and insert policies');
SELECT pg_temp.assert_eq(position('''leave_document''' IN pg_get_functiondef('app.bound_user_reads_file(text, uuid)'::regprocedure)) > 0, true, 'the file read rule knows leave documents');
SELECT pg_temp.assert_eq(EXISTS (SELECT 1 FROM app.application_audit_actions WHERE action = 'leave.document_attached'), true, 'audited');
