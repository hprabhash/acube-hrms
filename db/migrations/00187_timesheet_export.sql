-- +goose Up
-- Z-34c (owner decisions D-23 (5), D-08): timesheet hours are exported under the export rules.
-- * Its own permission, timesheets.export: admin-assignable, held by HR and the Project manager role
--   by default; reading timesheets (timesheets.view) never implies it.
-- * The API makes the CSV in its request: the entries of a date range (at most 93 days) for the
--   people the caller's timesheets.view grant covers or, with a project, every entry booked to a
--   project the caller manages (or any project for an all-branch timesheets.view holder), kept
--   through app.record_export as a private export file of the caller's (kind 'timesheet_hours').
--   Audited as timesheet.hours_exported, never with the content.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('timesheets.export', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'timesheets.export', 'use'), ('project_manager', 'timesheets.export', 'use'), ('org_admin', 'timesheets.export', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'timesheets.export'
ON CONFLICT DO NOTHING;

INSERT INTO app.application_audit_actions (action) VALUES ('timesheet.hours_exported');

ALTER TABLE export_jobs DROP CONSTRAINT export_jobs_kind_check;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_kind_check
  CHECK (kind IN ('audit_export', 'saved_report', 'report', 'payroll_report', 'bank_advice', 'statutory_file', 'attendance_register', 'timesheet_hours'));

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
    WHEN 'csv' THEN 'text/csv' WHEN 'txt' THEN 'text/plain' WHEN 'pdf' THEN 'application/pdf' END;
  IF p_file IS NULL OR p_size IS NULL OR p_size < 1 OR p_checksum IS NULL OR octet_length(p_checksum) <> 32
     OR p_rows IS NULL OR p_rows < 0 OR p_name IS NULL OR p_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(csv|txt|pdf)$'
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
    RAISE EXCEPTION '00187 Down is for local test databases only';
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
    ELSE false END;
  IF NOT coalesce(allowed, false) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- The content type the name's extension names (a CASE cannot sit in an IF's condition).
  want_type := CASE pg_catalog.substring(p_name, '\.([a-z]+)$')
    WHEN 'csv' THEN 'text/csv' WHEN 'txt' THEN 'text/plain' WHEN 'pdf' THEN 'application/pdf' END;
  IF p_file IS NULL OR p_size IS NULL OR p_size < 1 OR p_checksum IS NULL OR octet_length(p_checksum) <> 32
     OR p_rows IS NULL OR p_rows < 0 OR p_name IS NULL OR p_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(csv|txt|pdf)$'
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
DELETE FROM export_jobs WHERE kind = 'timesheet_hours';
ALTER TABLE export_jobs DROP CONSTRAINT export_jobs_kind_check;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_kind_check
  CHECK (kind IN ('audit_export', 'saved_report', 'report', 'payroll_report', 'bank_advice', 'statutory_file', 'attendance_register'));
DELETE FROM app.application_audit_actions WHERE action = 'timesheet.hours_exported';
DELETE FROM public.role_permissions WHERE permission_code = 'timesheets.export';
DELETE FROM app.default_role_permissions WHERE permission_code = 'timesheets.export';
DELETE FROM app.permission_codes WHERE code = 'timesheets.export';
