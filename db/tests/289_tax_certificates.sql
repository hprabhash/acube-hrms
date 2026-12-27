-- Migration 00279 (UX-D-014; owner decision D-81 (4)): an employee's issued Form 16 / Form 130. Red
-- first: before 00279 there is no certificate. Payroll for all branches attaches the portal's signed
-- PDF a part at a time (A and B; C from 2026-27, Form 130); append-only, the latest in force; the
-- employee reads their own and the file read rule knows the purpose; issuing is audited and the
-- employee is told without any attachment. Who may issue and read through the API is tested in Go
-- (TestTaxCertificates). Synthetic.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set f1 '''00000000-0000-7000-8000-000000028901'''
\set f2 '''00000000-0000-7000-8000-000000028902'''

SELECT pg_temp.assert_eq(to_regclass('public.tax_certificates') IS NOT NULL, true, 'the table');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'tax_certificates', 'file_id', 'INSERT'), true, 'payroll attaches a file');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'tax_certificates', 'issued_by', 'INSERT'), false, 'who issued it is the database''s');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'tax_certificates', 'issued_at', 'INSERT'), false, 'and when');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'tax_certificates', 'UPDATE'), false, 'never changed');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'tax_certificates', 'DELETE'), false, 'never removed (a tax record, F7)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_trigger WHERE tgrelid = 'tax_certificates'::regclass
  AND tgname IN ('tax_certificates_guard', 'tax_certificates_no_update', 'tax_certificates_no_delete', 'tax_certificates_no_truncate'))::int, 4, 'guarded and append-only');
SELECT pg_temp.assert_eq((SELECT string_agg(policyname || ' ' || permissive, ', ' ORDER BY policyname) FROM pg_policies
  WHERE tablename = 'tax_certificates' AND policyname <> 'tenant_isolation'), 'tax_certificates_insert RESTRICTIVE, tax_certificates_select RESTRICTIVE', 'read and issue policies');
SELECT pg_temp.assert_eq((SELECT qual ~ 'bound_user_is_employee\(employee_id\)' AND qual ~ 'payroll.filings.export' FROM pg_policies WHERE policyname = 'tax_certificates_select'), true, 'the employee and payroll read');
SELECT pg_temp.assert_eq((SELECT with_check ~ 'payroll.filings.export' FROM pg_policies WHERE policyname = 'tax_certificates_insert'), true, 'payroll for all branches issues');
SELECT pg_temp.assert_eq(position('''tax_certificate''' IN pg_get_functiondef('app.bound_user_reads_file(text, uuid)'::regprocedure)) > 0, true, 'the file read rule knows certificates');
SELECT pg_temp.assert_eq(position('''ticket_attachment''' IN pg_get_functiondef('app.bound_user_reads_file(text, uuid)'::regprocedure)) > 0, true, 'and still ticket attachments');
SELECT pg_temp.assert_eq(EXISTS (SELECT 1 FROM app.application_audit_actions WHERE action = 'payroll.tax_certificate_issued'), true, 'audited');
SELECT pg_temp.assert_eq((SELECT concat_ws(' | ', link_path, email, mandatory) FROM app.notification_types WHERE notification_type = 'payroll.tax_certificate_issued'),
  '/me/payroll | t | f', 'the employee is told, by email too, and may switch it off');

-- The shape: parts A and B; C is Form 130's, from 2026-27; append-only.
INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, status, uploaded_by_user_id) VALUES
  (:f1, :A, 'tenants/' || :A || '/tax_certificate/' || :f1, 'tax_certificate', 'PartA.pdf', 'application/pdf', 10, sha256('a'), 'ready', :ashaUser),
  (:f2, :A, 'tenants/' || :A || '/tax_certificate/' || :f2, 'tax_certificate', 'PartC.pdf', 'application/pdf', 10, sha256('c'), 'ready', :ashaUser);
INSERT INTO tax_certificates (tenant_id, employee_id, tax_year, part, file_id, issued_by)
  SELECT :A, e.id, 2025, 'A', :f1, :ashaUser FROM employees e WHERE e.tenant_id = :A ORDER BY e.id LIMIT 1;
SELECT pg_temp.assert_fails($$INSERT INTO tax_certificates (tenant_id, employee_id, tax_year, part, file_id, issued_by)
  SELECT '00000000-0000-7000-8000-00000000000a', e.id, 2025, 'C', '00000000-0000-7000-8000-000000028902', '00000000-0000-7000-8000-0000000000a1'
    FROM employees e WHERE e.tenant_id = '00000000-0000-7000-8000-00000000000a' ORDER BY e.id LIMIT 1$$, '23514', 'no Part C in Form 16');
SELECT pg_temp.assert_fails($$INSERT INTO tax_certificates (tenant_id, employee_id, tax_year, part, file_id, issued_by)
  SELECT '00000000-0000-7000-8000-00000000000a', e.id, 2026, 'D', '00000000-0000-7000-8000-000000028902', '00000000-0000-7000-8000-0000000000a1'
    FROM employees e WHERE e.tenant_id = '00000000-0000-7000-8000-00000000000a' ORDER BY e.id LIMIT 1$$, '23514', 'parts A to C only');
SELECT pg_temp.assert_fails($$UPDATE tax_certificates SET tax_year = 2024$$, 'P0001', 'append-only');
SELECT pg_temp.assert_fails($$DELETE FROM tax_certificates$$, 'P0001', 'never removed');
