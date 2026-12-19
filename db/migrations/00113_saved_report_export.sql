-- +goose Up
-- Z-09b1 (owner decision D-08, 2026-12-20; KL-27, KL-96): the saved-report export follows the
-- export rules.
-- * Its own permission, reports.export, never implied by reports.view. HR holds it by default,
--   as it holds reports.view, and an org admin may assign it.
-- * The export is made in the start request, under the starter's own access (the worker cannot
--   read tenant tables), and stored like every export: a private file of the starter's,
--   downloaded through a 5-minute link and deleted after export_file_seconds; it counts towards
--   export_daily_starts and waits while another export of the company runs. app.record_export
--   records it, already succeeded.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1. The permission, its defaults and the existing companies' roles.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('reports.export', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'reports.export', 'use'), ('org_admin', 'reports.export', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'reports.export'
ON CONFLICT DO NOTHING;

-- 2. The kind.
ALTER TABLE export_jobs DROP CONSTRAINT export_jobs_kind_check;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_kind_check CHECK (kind IN ('audit_export', 'saved_report'));

-- 3. Recording an export made in its start request (acube_app, bound session). The caller has
-- written the object at tenants/{company}/export/{file} and checked the export's own permission
-- for what it exported; this checks it again, with the limits, and records the file and the
-- export. Outcomes: ok with the export, export_running, export_limit or too_many_rows (nothing
-- recorded; the caller deletes the object).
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
  -- A bound user's file starts pending (files_check) and is then completed by its uploader.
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00113 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.record_export(text, uuid, text, bigint, bytea, integer, jsonb);
DELETE FROM export_jobs WHERE kind = 'saved_report';
ALTER TABLE export_jobs DROP CONSTRAINT export_jobs_kind_check;
ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_kind_check CHECK (kind IN ('audit_export'));
DELETE FROM public.role_permissions WHERE permission_code = 'reports.export';
DELETE FROM app.default_role_permissions WHERE permission_code = 'reports.export';
DELETE FROM app.permission_codes WHERE code = 'reports.export';
