-- Owner decision D-75 (2026-12-26; D-08): the Export the design draws on seven lists, each a private
-- CSV export file of the caller's made through app.record_export, as the other exports are:
--   the employee directory (employees.export), one's own month of attendance (attendance.own_export),
--   one's own hours by project (projects.own_export), the tax year's declarations for TDS
--   (payroll.declarations.export), the payroll reimbursement claims (payroll.reimbursements.export),
--   the loan recovery schedule (payroll.loans.export) and the asset requests (assets.requests.export).
-- * Each is its own permission, admin-assignable, and held by NO role by default (the owner's
--   choice): an organisation administrator may assign it. Reading the list never implies it.
-- * The API builds the file from the list as it reads it for the caller, so the file holds the
--   rows the list shows and nothing more; the payroll kinds need an all-branch grant here too.
-- * Each kind keeps the export limits of app.record_export; audited without the content.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('employees.export', 'tenant', 'admin_assignable', false),
  ('attendance.own_export', 'tenant', 'admin_assignable', false),
  ('projects.own_export', 'tenant', 'admin_assignable', false),
  ('payroll.declarations.export', 'tenant', 'admin_assignable', true),
  ('payroll.reimbursements.export', 'tenant', 'admin_assignable', true),
  ('payroll.loans.export', 'tenant', 'admin_assignable', true),
  ('assets.requests.export', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('org_admin', 'employees.export', 'may_assign'),
  ('org_admin', 'attendance.own_export', 'may_assign'),
  ('org_admin', 'projects.own_export', 'may_assign'),
  ('org_admin', 'payroll.declarations.export', 'may_assign'),
  ('org_admin', 'payroll.reimbursements.export', 'may_assign'),
  ('org_admin', 'payroll.loans.export', 'may_assign'),
  ('org_admin', 'assets.requests.export', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code IN ('employees.export', 'attendance.own_export', 'projects.own_export', 'payroll.declarations.export', 'payroll.reimbursements.export', 'payroll.loans.export', 'assets.requests.export')
ON CONFLICT DO NOTHING;

INSERT INTO app.application_audit_actions (action) VALUES
  ('employees.directory_exported'),
  ('attendance.own_exported'),
  ('projects.own_hours_exported'),
  ('payroll.declarations_exported'),
  ('payroll.reimbursements_exported'),
  ('payroll.loans_exported'),
  ('assets.requests_exported');

ALTER TABLE export_jobs DROP CONSTRAINT export_jobs_kind_check;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_kind_check
  CHECK (kind IN ('audit_export', 'saved_report', 'report', 'payroll_report', 'bank_advice', 'statutory_file', 'attendance_register', 'timesheet_hours', 'employee_directory', 'own_attendance', 'own_project_hours', 'tax_declarations', 'payroll_reimbursements', 'loan_schedule', 'asset_requests'));

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.record_export(p_kind text, p_file uuid, p_name text, p_content_type text, p_size bigint, p_checksum bytea, p_rows integer, p_params jsonb)
 RETURNS TABLE(outcome text, export_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; allowed boolean; want_type text; tz text; day_start timestamptz; n integer; eid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- Each kind's own export permission; the payroll files need it for the whole company.
  allowed := CASE p_kind
    WHEN 'saved_report' THEN app.current_user_has_permission('reports.export')
    WHEN 'report' THEN app.current_user_has_permission('reports.export')
    WHEN 'payroll_report' THEN app.current_user_has_permission('payroll.reports.export')
    WHEN 'bank_advice' THEN app.bound_user_all_scope('payroll.bank_advice.export')
    WHEN 'statutory_file' THEN app.bound_user_all_scope('payroll.filings.export')
    WHEN 'attendance_register' THEN app.current_user_has_permission('attendance.export')
    WHEN 'timesheet_hours' THEN app.current_user_has_permission('timesheets.export')
    -- D-75: the list exports, each with its own permission; the payroll lists need it for the whole company.
    WHEN 'employee_directory' THEN app.current_user_has_permission('employees.export')
    WHEN 'own_attendance' THEN app.current_user_has_permission('attendance.own_export')
    WHEN 'own_project_hours' THEN app.current_user_has_permission('projects.own_export')
    WHEN 'tax_declarations' THEN app.bound_user_all_scope('payroll.declarations.export')
    WHEN 'payroll_reimbursements' THEN app.bound_user_all_scope('payroll.reimbursements.export')
    WHEN 'loan_schedule' THEN app.bound_user_all_scope('payroll.loans.export')
    WHEN 'asset_requests' THEN app.current_user_has_permission('assets.requests.export')
    ELSE false END;
  IF NOT coalesce(allowed, false) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- The content type the name's extension names (a CASE cannot sit in an IF's condition).
  want_type := CASE pg_catalog.substring(p_name, '\.([a-z]+)$')
    WHEN 'csv' THEN 'text/csv' WHEN 'txt' THEN 'text/plain' WHEN 'pdf' THEN 'application/pdf'
    WHEN 'xlsx' THEN 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' END;
  IF p_file IS NULL OR p_size IS NULL OR p_size < 1 OR p_checksum IS NULL OR octet_length(p_checksum) <> 32
     OR p_rows IS NULL OR p_rows < 0 OR p_name IS NULL OR p_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(csv|txt|pdf|xlsx)$'
     OR p_content_type IS DISTINCT FROM want_type
     OR p_params IS NULL OR jsonb_typeof(p_params) <> 'object' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  IF p_rows > app.require_parameter('export_max_rows') THEN
    RETURN QUERY SELECT 'too_many_rows'::text, NULL::uuid;
    RETURN;
  END IF;
  PERFORM 1 FROM public.tenants x WHERE x.id = b.tenant_id FOR NO KEY UPDATE;
  PERFORM app.export_close_stale(b.tenant_id);
  IF EXISTS (SELECT 1 FROM public.export_jobs e WHERE e.tenant_id = b.tenant_id AND e.status IN ('queued', 'running')) THEN
    RETURN QUERY SELECT 'export_running'::text, NULL::uuid;
    RETURN;
  END IF;
  SELECT x.timezone INTO tz FROM public.tenants x WHERE x.id = b.tenant_id;
  day_start := (app.company_today(b.tenant_id)::timestamp AT TIME ZONE tz);
  SELECT pg_catalog.count(*) INTO n FROM public.export_jobs e
   WHERE e.tenant_id = b.tenant_id AND e.requested_by = b.user_id AND e.created_at >= day_start;
  IF n >= app.require_parameter('export_daily_starts') THEN
    RETURN QUERY SELECT 'export_limit'::text, NULL::uuid;
    RETURN;
  END IF;
  -- A bound user's file starts pending (files_check) and is then completed by its uploader.
  INSERT INTO public.files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, status)
  VALUES (p_file, b.tenant_id, 'tenants/' || b.tenant_id || '/export/' || p_file, 'export', p_name, p_content_type, p_size, p_checksum, 'pending');
  UPDATE public.files f SET status = 'ready' WHERE f.tenant_id = b.tenant_id AND f.id = p_file;
  INSERT INTO public.export_jobs (tenant_id, kind, requested_by, params, status, row_count, file_id, started_at, completed_at, expires_at)
  VALUES (b.tenant_id, p_kind, b.user_id, p_params, 'succeeded', p_rows, p_file, now(), now(),
          now() + pg_catalog.make_interval(secs => app.require_parameter('export_file_seconds')))
  RETURNING id INTO eid;
  RETURN QUERY SELECT 'ok'::text, eid;
END
$function$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00258 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.record_export(p_kind text, p_file uuid, p_name text, p_content_type text, p_size bigint, p_checksum bytea, p_rows integer, p_params jsonb)
 RETURNS TABLE(outcome text, export_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; allowed boolean; want_type text; tz text; day_start timestamptz; n integer; eid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- Each kind's own export permission; the payroll files need it for the whole company.
  allowed := CASE p_kind
    WHEN 'saved_report' THEN app.current_user_has_permission('reports.export')
    WHEN 'report' THEN app.current_user_has_permission('reports.export')
    WHEN 'payroll_report' THEN app.current_user_has_permission('payroll.reports.export')
    WHEN 'bank_advice' THEN app.bound_user_all_scope('payroll.bank_advice.export')
    WHEN 'statutory_file' THEN app.bound_user_all_scope('payroll.filings.export')
    WHEN 'attendance_register' THEN app.current_user_has_permission('attendance.export')
    WHEN 'timesheet_hours' THEN app.current_user_has_permission('timesheets.export')
    ELSE false END;
  IF NOT coalesce(allowed, false) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- The content type the name's extension names (a CASE cannot sit in an IF's condition).
  want_type := CASE pg_catalog.substring(p_name, '\.([a-z]+)$')
    WHEN 'csv' THEN 'text/csv' WHEN 'txt' THEN 'text/plain' WHEN 'pdf' THEN 'application/pdf'
    WHEN 'xlsx' THEN 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' END;
  IF p_file IS NULL OR p_size IS NULL OR p_size < 1 OR p_checksum IS NULL OR octet_length(p_checksum) <> 32
     OR p_rows IS NULL OR p_rows < 0 OR p_name IS NULL OR p_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(csv|txt|pdf|xlsx)$'
     OR p_content_type IS DISTINCT FROM want_type
     OR p_params IS NULL OR jsonb_typeof(p_params) <> 'object' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  IF p_rows > app.require_parameter('export_max_rows') THEN
    RETURN QUERY SELECT 'too_many_rows'::text, NULL::uuid;
    RETURN;
  END IF;
  PERFORM 1 FROM public.tenants x WHERE x.id = b.tenant_id FOR NO KEY UPDATE;
  PERFORM app.export_close_stale(b.tenant_id);
  IF EXISTS (SELECT 1 FROM public.export_jobs e WHERE e.tenant_id = b.tenant_id AND e.status IN ('queued', 'running')) THEN
    RETURN QUERY SELECT 'export_running'::text, NULL::uuid;
    RETURN;
  END IF;
  SELECT x.timezone INTO tz FROM public.tenants x WHERE x.id = b.tenant_id;
  day_start := (app.company_today(b.tenant_id)::timestamp AT TIME ZONE tz);
  SELECT pg_catalog.count(*) INTO n FROM public.export_jobs e
   WHERE e.tenant_id = b.tenant_id AND e.requested_by = b.user_id AND e.created_at >= day_start;
  IF n >= app.require_parameter('export_daily_starts') THEN
    RETURN QUERY SELECT 'export_limit'::text, NULL::uuid;
    RETURN;
  END IF;
  -- A bound user's file starts pending (files_check) and is then completed by its uploader.
  INSERT INTO public.files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, status)
  VALUES (p_file, b.tenant_id, 'tenants/' || b.tenant_id || '/export/' || p_file, 'export', p_name, p_content_type, p_size, p_checksum, 'pending');
  UPDATE public.files f SET status = 'ready' WHERE f.tenant_id = b.tenant_id AND f.id = p_file;
  INSERT INTO public.export_jobs (tenant_id, kind, requested_by, params, status, row_count, file_id, started_at, completed_at, expires_at)
  VALUES (b.tenant_id, p_kind, b.user_id, p_params, 'succeeded', p_rows, p_file, now(), now(),
          now() + pg_catalog.make_interval(secs => app.require_parameter('export_file_seconds')))
  RETURNING id INTO eid;
  RETURN QUERY SELECT 'ok'::text, eid;
END
$function$;
-- +goose StatementEnd
DELETE FROM public.export_jobs WHERE kind IN ('employee_directory', 'own_attendance', 'own_project_hours', 'tax_declarations', 'payroll_reimbursements', 'loan_schedule', 'asset_requests');
ALTER TABLE export_jobs DROP CONSTRAINT export_jobs_kind_check;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_kind_check
  CHECK (kind IN ('audit_export', 'saved_report', 'report', 'payroll_report', 'bank_advice', 'statutory_file', 'attendance_register', 'timesheet_hours'));
DELETE FROM app.application_audit_actions WHERE action IN ('employees.directory_exported', 'attendance.own_exported', 'projects.own_hours_exported', 'payroll.declarations_exported', 'payroll.reimbursements_exported', 'payroll.loans_exported', 'assets.requests_exported');
DELETE FROM public.role_permissions WHERE permission_code IN ('employees.export', 'attendance.own_export', 'projects.own_export', 'payroll.declarations.export', 'payroll.reimbursements.export', 'payroll.loans.export', 'assets.requests.export');
DELETE FROM app.default_role_permissions WHERE permission_code IN ('employees.export', 'attendance.own_export', 'projects.own_export', 'payroll.declarations.export', 'payroll.reimbursements.export', 'payroll.loans.export', 'assets.requests.export');
DELETE FROM app.permission_codes WHERE code IN ('employees.export', 'attendance.own_export', 'projects.own_export', 'payroll.declarations.export', 'payroll.reimbursements.export', 'payroll.loans.export', 'assets.requests.export');
