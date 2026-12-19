-- +goose Up
-- Z-09b2 (owner decision D-08, 2026-12-20; KL-27): the payroll files are exports.
-- * Their own permissions, sensitive, never implied by payroll.runs.manage:
--   payroll.bank_advice.export (the bank advice: account numbers) and payroll.filings.export (the
--   ECR, the ESI upload and register, the professional tax register and the Form 130 draft:
--   statutory numbers and pay). Payroll holds them by default; an org admin may assign them. Both
--   cover the whole company (a payroll file is company-wide), so a branch grant is not enough.
-- * Made in their request, under the starter's access, and kept like every export
--   (app.record_export, 00113): a private file of the starter's, the 5-minute link, deleted after
--   export_file_seconds, counted in export_daily_starts, held while another export runs.
-- * app.record_export now names the file's content type (text/csv, text/plain or
--   application/pdf, agreeing with the name's extension); the CSV-only form is dropped.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1. The permissions, their defaults and the existing companies' roles.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('payroll.bank_advice.export', 'tenant', 'admin_assignable', true),
  ('payroll.filings.export', 'tenant', 'admin_assignable', true);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('payroll', 'payroll.bank_advice.export', 'use'), ('org_admin', 'payroll.bank_advice.export', 'may_assign'),
  ('payroll', 'payroll.filings.export', 'use'), ('org_admin', 'payroll.filings.export', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code IN ('payroll.bank_advice.export', 'payroll.filings.export')
ON CONFLICT DO NOTHING;

-- 2. The kinds.
ALTER TABLE export_jobs DROP CONSTRAINT export_jobs_kind_check;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_kind_check
  CHECK (kind IN ('audit_export', 'saved_report', 'bank_advice', 'statutory_file'));

-- 3. record_export with the content type.
DROP FUNCTION app.record_export(text, uuid, text, bigint, bytea, integer, jsonb);
-- +goose StatementBegin
CREATE FUNCTION app.record_export(p_kind text, p_file uuid, p_name text, p_content_type text, p_size bigint, p_checksum bytea,
  p_rows integer, p_params jsonb)
RETURNS TABLE (outcome text, export_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; allowed boolean; want_type text; tz text; day_start timestamptz; n integer; eid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- Each kind's own export permission; the payroll files need it for the whole company.
  allowed := CASE p_kind
    WHEN 'saved_report' THEN app.current_user_has_permission('reports.export')
    WHEN 'bank_advice' THEN app.bound_user_all_scope('payroll.bank_advice.export')
    WHEN 'statutory_file' THEN app.bound_user_all_scope('payroll.filings.export')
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
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.record_export(text, uuid, text, text, bigint, bytea, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.record_export(text, uuid, text, text, bigint, bytea, integer, jsonb) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00114 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.record_export(text, uuid, text, text, bigint, bytea, integer, jsonb);
-- +goose StatementBegin
CREATE FUNCTION app.record_export(p_kind text, p_file uuid, p_name text, p_size bigint, p_checksum bytea, p_rows integer, p_params jsonb)
RETURNS TABLE (outcome text, export_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; code text; tz text; day_start timestamptz; n integer; eid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  code := CASE p_kind WHEN 'saved_report' THEN 'reports.export' END;
  IF code IS NULL OR NOT app.current_user_has_permission(code) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_file IS NULL OR p_size IS NULL OR p_size < 1 OR p_checksum IS NULL OR octet_length(p_checksum) <> 32
     OR p_rows IS NULL OR p_rows < 0 OR p_name IS NULL OR p_name !~ '^[a-z0-9][a-z0-9-]{0,80}\.csv$'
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
  INSERT INTO public.files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, status)
  VALUES (p_file, b.tenant_id, 'tenants/' || b.tenant_id || '/export/' || p_file, 'export', p_name, 'text/csv', p_size, p_checksum, 'pending');
  UPDATE public.files f SET status = 'ready' WHERE f.tenant_id = b.tenant_id AND f.id = p_file;
  INSERT INTO public.export_jobs (tenant_id, kind, requested_by, params, status, row_count, file_id, started_at, completed_at, expires_at)
  VALUES (b.tenant_id, p_kind, b.user_id, p_params, 'succeeded', p_rows, p_file, now(), now(),
          now() + pg_catalog.make_interval(secs => app.require_parameter('export_file_seconds')))
  RETURNING id INTO eid;
  RETURN QUERY SELECT 'ok'::text, eid;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.record_export(text, uuid, text, bigint, bytea, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.record_export(text, uuid, text, bigint, bytea, integer, jsonb) TO acube_app;
DELETE FROM export_jobs WHERE kind IN ('bank_advice', 'statutory_file');
ALTER TABLE export_jobs DROP CONSTRAINT export_jobs_kind_check;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_kind_check CHECK (kind IN ('audit_export', 'saved_report'));
DELETE FROM public.role_permissions WHERE permission_code IN ('payroll.bank_advice.export', 'payroll.filings.export');
DELETE FROM app.default_role_permissions WHERE permission_code IN ('payroll.bank_advice.export', 'payroll.filings.export');
DELETE FROM app.permission_codes WHERE code IN ('payroll.bank_advice.export', 'payroll.filings.export');
