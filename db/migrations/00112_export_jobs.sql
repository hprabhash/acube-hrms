-- +goose Up
-- Z-09a (owner decision D-08, 2026-12-20; KL-27 exports, KL-90 audit export): the export job, and
-- the audit-log export on it.
-- * An export needs its own permission (the audit log: audit.export, all branches), never a view
--   permission. It runs as a background job, bound to the company and person through a job token
--   tied to that job (app.job_kinds export_run / audit_export), never through its arguments.
-- * Limits, from app.security_parameters (owner decision D-08, installed by
--   db/security/install-approved-parameters.sql): export_max_rows (100,000; more fails the export
--   with too_many_rows), export_daily_starts (10 starts a person a company day) and
--   export_file_seconds (86,400: the file is deleted after it). One export at a time a company: a
--   unique index over the queued and running ones. An export that never finished frees its place
--   after two job-token lifetimes.
-- * The file (purpose export) is readable only by the person who started it, until it expires;
--   the API issues a 5-minute link (files policy) and audits it (file.download_link_issued). The
--   start is audited by the API (audit.export_started).
-- * The worker's maintenance purge deletes expired files (status deleted, object queued for the
--   storage sweeper) and closes exports that never finished.

-- 1. The job kind.
INSERT INTO app.job_kinds (kind, purpose, permission_code, description) VALUES
  ('export_run', 'audit_export', 'audit.export', 'The audit log export to CSV (D-08, Z-09a)');

-- 2. The exports.
CREATE TABLE export_jobs (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  kind         text NOT NULL CHECK (kind IN ('audit_export')),
  requested_by uuid NOT NULL,
  params       jsonb NOT NULL CHECK (jsonb_typeof(params) = 'object'),
  status       text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  row_count    integer CHECK (row_count >= 0),
  file_id      uuid,
  error_code   text CHECK (error_code IN ('too_many_rows', 'failed')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,
  completed_at timestamptz,
  expires_at   timestamptz,
  deleted_at   timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, file_id) REFERENCES files (tenant_id, id),
  CHECK ((status = 'succeeded') = (file_id IS NOT NULL AND row_count IS NOT NULL AND expires_at IS NOT NULL)),
  CHECK ((status = 'failed') = (error_code IS NOT NULL)),
  CHECK ((status IN ('succeeded', 'failed')) = (completed_at IS NOT NULL)),
  CHECK (deleted_at IS NULL OR status = 'succeeded')
);
CREATE UNIQUE INDEX export_jobs_one_running ON export_jobs (tenant_id) WHERE status IN ('queued', 'running');
CREATE INDEX export_jobs_requester_idx ON export_jobs (tenant_id, requested_by, created_at);
CREATE INDEX export_jobs_expiry_idx ON export_jobs (expires_at) WHERE status = 'succeeded' AND deleted_at IS NULL;
COMMENT ON TABLE export_jobs IS 'Background exports (D-08, Z-09a): who started which export, its state, its file and when the file is deleted. Read and written only through definer functions.';
SELECT app.apply_tenant_policy('export_jobs');

-- 3. Closing exports that never finished: two job-token lifetimes after they were queued (a
-- token cannot bind later, so the job cannot run any more). Without an approved job_token_seconds
-- no token was ever issued, so no export can have started: nothing to close.
-- +goose StatementBegin
CREATE FUNCTION app.export_close_stale(p_tenant uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer; secs integer;
BEGIN
  SELECT p.value INTO secs FROM app.security_parameters p WHERE p.key = 'job_token_seconds';
  IF secs IS NULL THEN
    RETURN 0;
  END IF;
  UPDATE public.export_jobs e SET status = 'failed', error_code = 'failed', completed_at = now()
   WHERE (p_tenant IS NULL OR e.tenant_id = p_tenant) AND e.status IN ('queued', 'running')
     AND e.created_at < now() - pg_catalog.make_interval(secs => 2 * secs);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
-- +goose StatementEnd

-- 4. Starting an export (acube_app, bound session). Returns the outcome: ok with the export and its
-- job token, export_running (one at a time a company) or export_limit (the daily starts). The
-- caller enqueues the job with the token in the same transaction.
-- +goose StatementBegin
CREATE FUNCTION app.start_export(p_kind text, p_params jsonb)
RETURNS TABLE (outcome text, export_id uuid, job_token text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; code text; prm jsonb; f timestamptz; t timestamptz; tz text; day_start timestamptz; n integer; eid uuid; tok text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  code := CASE p_kind WHEN 'audit_export' THEN 'audit.export' END;
  IF code IS NULL OR NOT app.bound_user_all_scope(code) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_params IS NULL OR jsonb_typeof(p_params) <> 'object'
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_params) k WHERE k NOT IN ('from', 'to', 'action', 'entity_type')) THEN
    RAISE EXCEPTION 'invalid parameters' USING ERRCODE = '22023';
  END IF;
  BEGIN
    f := (p_params ->> 'from')::timestamptz;
    t := (p_params ->> 'to')::timestamptz;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'invalid period' USING ERRCODE = '22023';
  END;
  IF f IS NULL OR t IS NULL OR t <= f
     OR (p_params ? 'action' AND (jsonb_typeof(p_params -> 'action') <> 'string' OR (p_params ->> 'action') !~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'))
     OR (p_params ? 'entity_type' AND (jsonb_typeof(p_params -> 'entity_type') <> 'string' OR (p_params ->> 'entity_type') !~ '^[a-z][a-z_]{1,49}$')) THEN
    RAISE EXCEPTION 'invalid parameters' USING ERRCODE = '22023';
  END IF;
  prm := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('from', f, 'to', t, 'action', p_params ->> 'action', 'entity_type', p_params ->> 'entity_type'));
  -- One at a time a company: the company row lock orders concurrent starts.
  PERFORM 1 FROM public.tenants x WHERE x.id = b.tenant_id FOR NO KEY UPDATE;
  PERFORM app.export_close_stale(b.tenant_id);
  IF EXISTS (SELECT 1 FROM public.export_jobs e WHERE e.tenant_id = b.tenant_id AND e.status IN ('queued', 'running')) THEN
    RETURN QUERY SELECT 'export_running'::text, NULL::uuid, NULL::text;
    RETURN;
  END IF;
  SELECT x.timezone INTO tz FROM public.tenants x WHERE x.id = b.tenant_id;
  day_start := (app.company_today(b.tenant_id)::timestamp AT TIME ZONE tz);
  SELECT pg_catalog.count(*) INTO n FROM public.export_jobs e
   WHERE e.tenant_id = b.tenant_id AND e.requested_by = b.user_id AND e.created_at >= day_start;
  IF n >= app.require_parameter('export_daily_starts') THEN
    RETURN QUERY SELECT 'export_limit'::text, NULL::uuid, NULL::text;
    RETURN;
  END IF;
  tok := app.issue_job_token('export_run', p_kind);
  INSERT INTO public.export_jobs (tenant_id, kind, requested_by, params) VALUES (b.tenant_id, p_kind, b.user_id, prm) RETURNING id INTO eid;
  RETURN QUERY SELECT 'ok'::text, eid, tok;
END
$$;
-- +goose StatementEnd

-- 5. An export, to the person who started it only (getOperation). The file can be downloaded
-- only until it expires (bound_user_reads_file).
-- +goose StatementBegin
CREATE FUNCTION app.get_export(p_export uuid)
RETURNS TABLE (id uuid, kind text, status text, created_at timestamptz, completed_at timestamptz, file_id uuid, error_code text, row_count integer, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT e.id, e.kind, e.status, e.created_at, e.completed_at,
         e.file_id,
         e.error_code, e.row_count, e.expires_at
    FROM public.export_jobs e
   WHERE app.current_user_id() IS NOT NULL AND e.tenant_id = app.current_tenant_id() AND e.id = p_export
     AND e.requested_by = app.current_user_id()
$$;
-- +goose StatementEnd

-- 6. The worker side. Each function needs the job binding made by app.bind_job in the same
-- transaction, for the export's company, person and kind; the export comes from the table, never
-- from the job's arguments alone. export_bound with a NULL status takes a queued or running export
-- (a failure recorded after the job's own transaction rolled back).
-- +goose StatementBegin
CREATE FUNCTION app.export_bound(p_export uuid, p_status text) RETURNS public.export_jobs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE j record; e public.export_jobs;
BEGIN
  SELECT * INTO j FROM app.current_job();
  IF j.token_id IS NULL OR j.kind <> 'export_run' THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO e FROM public.export_jobs x WHERE x.tenant_id = j.tenant_id AND x.id = p_export FOR UPDATE;
  IF e.id IS NULL OR e.requested_by <> j.user_id OR e.kind <> j.purpose
     OR NOT (e.status = p_status OR (p_status IS NULL AND e.status IN ('queued', 'running'))) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN e;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.export_job_begin(p_export uuid)
RETURNS TABLE (kind text, max_rows integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE e public.export_jobs;
BEGIN
  e := app.export_bound(p_export, 'queued');
  UPDATE public.export_jobs x SET status = 'running', started_at = now() WHERE x.tenant_id = e.tenant_id AND x.id = e.id;
  RETURN QUERY SELECT e.kind, app.require_parameter('export_max_rows');
END
$$;
-- +goose StatementEnd

-- The audit log rows of a running audit export, oldest first, at most p_limit (the caller asks for
-- one more than the maximum to tell a too-large export).
-- +goose StatementBegin
CREATE FUNCTION app.export_audit_rows(p_export uuid, p_limit integer)
RETURNS TABLE (occurred_at timestamptz, actor_type text, actor_user_id uuid, actor_name text, action text,
               entity_type text, entity_id uuid, request_id text, details jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE e public.export_jobs;
BEGIN
  e := app.export_bound(p_export, 'running');
  IF e.kind <> 'audit_export' OR p_limit IS NULL OR p_limit < 1 THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT a.occurred_at, a.actor_type, a.actor_user_id, u.display_name, a.action, a.entity_type, a.entity_id, a.request_id, a.details
    FROM public.audit_events a LEFT JOIN public.users u ON u.tenant_id = a.tenant_id AND u.id = a.actor_user_id
   WHERE a.tenant_id = e.tenant_id
     AND a.occurred_at >= (e.params ->> 'from')::timestamptz AND a.occurred_at < (e.params ->> 'to')::timestamptz
     AND (NOT e.params ? 'action' OR a.action = e.params ->> 'action')
     AND (NOT e.params ? 'entity_type' OR a.entity_type = e.params ->> 'entity_type')
   ORDER BY a.occurred_at, a.id
   LIMIT p_limit;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.export_job_finish(p_export uuid, p_file uuid, p_name text, p_size bigint, p_checksum bytea, p_rows integer)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE e public.export_jobs; exp timestamptz;
BEGIN
  e := app.export_bound(p_export, 'running');
  IF p_file IS NULL OR p_size IS NULL OR p_size < 1 OR p_checksum IS NULL OR octet_length(p_checksum) <> 32
     OR p_rows IS NULL OR p_rows < 0 OR p_rows > app.require_parameter('export_max_rows')
     OR p_name IS NULL OR p_name !~ '^[a-z0-9][a-z0-9-]{0,80}\.csv$' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  exp := now() + pg_catalog.make_interval(secs => app.require_parameter('export_file_seconds'));
  INSERT INTO public.files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, status, uploaded_by_user_id)
  VALUES (p_file, e.tenant_id, 'tenants/' || e.tenant_id || '/export/' || p_file, 'export', p_name, 'text/csv', p_size, p_checksum, 'ready', e.requested_by);
  UPDATE public.export_jobs x SET status = 'succeeded', file_id = p_file, row_count = p_rows, completed_at = now(), expires_at = exp
   WHERE x.tenant_id = e.tenant_id AND x.id = e.id;
  RETURN exp;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.export_job_fail(p_export uuid, p_code text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE e public.export_jobs;
BEGIN
  IF p_code IS NULL OR p_code NOT IN ('too_many_rows', 'failed') THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  e := app.export_bound(p_export, NULL);
  UPDATE public.export_jobs x SET status = 'failed', error_code = p_code, completed_at = now() WHERE x.tenant_id = e.tenant_id AND x.id = e.id;
END
$$;
-- +goose StatementEnd

-- 7. Maintenance (acube_worker): expired files are deleted and their objects queued for the
-- storage sweeper; exports that never finished are closed. Returns the files deleted.
-- +goose StatementBegin
CREATE FUNCTION app.export_expiry_purge(p_limit integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r record; n integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100000 THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  PERFORM app.export_close_stale(NULL);
  FOR r IN SELECT e.tenant_id, e.id, f.id AS file_id, f.object_key
             FROM public.export_jobs e JOIN public.files f ON f.tenant_id = e.tenant_id AND f.id = e.file_id
            WHERE e.status = 'succeeded' AND e.deleted_at IS NULL AND e.expires_at <= now()
            ORDER BY e.expires_at LIMIT p_limit FOR UPDATE OF e LOOP
    UPDATE public.files f SET status = 'deleted' WHERE f.tenant_id = r.tenant_id AND f.id = r.file_id;
    INSERT INTO public.file_object_purges (tenant_id, object_key) VALUES (r.tenant_id, r.object_key) ON CONFLICT DO NOTHING;
    UPDATE public.export_jobs e SET deleted_at = now() WHERE e.tenant_id = r.tenant_id AND e.id = r.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END
$$;
-- +goose StatementEnd

-- 8. Download: an export file is read only by the person who started it, until it expires.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id)
         AND (d.document_type <> 'aadhaar_card' OR app.bound_user_reads_aadhaar_card(d.employee_id)))
    WHEN 'tax_proof' THEN EXISTS (
      SELECT 1 FROM public.tax_proof_files x
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(x.employee_id)
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'claim_bill' THEN EXISTS (
      SELECT 1 FROM public.reimbursement_claim_files x
        JOIN public.reimbursement_claims c ON c.tenant_id = x.tenant_id AND c.id = x.claim_id
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(c.employee_id)
              OR (c.approval_request_id IS NOT NULL AND app.bound_user_approves(c.approval_request_id))
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'policy_document' THEN EXISTS (
      SELECT 1 FROM public.policy_document_versions v
        JOIN public.policy_documents d ON d.tenant_id = v.tenant_id AND d.id = v.document_id
       WHERE v.tenant_id = app.current_tenant_id() AND v.file_id = p_file
         AND (NOT d.archived OR app.bound_user_all_scope('policies.manage')))
    -- Z-09a (D-08): the person who started the export, until the file expires.
    WHEN 'export' THEN EXISTS (
      SELECT 1 FROM public.export_jobs e
       WHERE e.tenant_id = app.current_tenant_id() AND e.file_id = p_file AND e.requested_by = app.current_user_id()
         AND e.status = 'succeeded' AND e.deleted_at IS NULL AND e.expires_at > now())
    ELSE false END
$function$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.export_close_stale(uuid), app.start_export(text, jsonb), app.get_export(uuid),
  app.export_bound(uuid, text), app.export_job_begin(uuid), app.export_audit_rows(uuid, integer),
  app.export_job_finish(uuid, uuid, text, bigint, bytea, integer), app.export_job_fail(uuid, text),
  app.export_expiry_purge(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.start_export(text, jsonb), app.get_export(uuid) TO acube_app;
GRANT EXECUTE ON FUNCTION app.export_job_begin(uuid), app.export_audit_rows(uuid, integer),
  app.export_job_finish(uuid, uuid, text, bigint, bytea, integer), app.export_job_fail(uuid, text),
  app.export_expiry_purge(integer) TO acube_worker;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00112 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id)
         AND (d.document_type <> 'aadhaar_card' OR app.bound_user_reads_aadhaar_card(d.employee_id)))
    WHEN 'tax_proof' THEN EXISTS (
      SELECT 1 FROM public.tax_proof_files x
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(x.employee_id)
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'claim_bill' THEN EXISTS (
      SELECT 1 FROM public.reimbursement_claim_files x
        JOIN public.reimbursement_claims c ON c.tenant_id = x.tenant_id AND c.id = x.claim_id
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(c.employee_id)
              OR (c.approval_request_id IS NOT NULL AND app.bound_user_approves(c.approval_request_id))
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'policy_document' THEN EXISTS (
      SELECT 1 FROM public.policy_document_versions v
        JOIN public.policy_documents d ON d.tenant_id = v.tenant_id AND d.id = v.document_id
       WHERE v.tenant_id = app.current_tenant_id() AND v.file_id = p_file
         AND (NOT d.archived OR app.bound_user_all_scope('policies.manage')))
    ELSE false END
$function$;
-- +goose StatementEnd
DROP FUNCTION app.export_expiry_purge(integer);
DROP FUNCTION app.export_job_fail(uuid, text);
DROP FUNCTION app.export_job_finish(uuid, uuid, text, bigint, bytea, integer);
DROP FUNCTION app.export_audit_rows(uuid, integer);
DROP FUNCTION app.export_job_begin(uuid);
DROP FUNCTION app.export_bound(uuid, text);
DROP FUNCTION app.get_export(uuid);
DROP FUNCTION app.start_export(text, jsonb);
DROP FUNCTION app.export_close_stale(uuid);
DROP TABLE export_jobs;
DELETE FROM app.job_tokens WHERE kind = 'export_run';
DELETE FROM app.job_kinds WHERE kind = 'export_run';
