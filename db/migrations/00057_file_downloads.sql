-- Migration 00057 (IMP-119 fix, Codex review): a file is downloaded only through the record it is
-- attached to. 00056 lets the uploader select their own file whether or not it is attached, so a
-- download link could be issued for a ready file attached to nothing. The uploader still reads
-- their own file's details (to complete it and attach it; files_select is unchanged); a download
-- link is issued only when app.bound_user_downloads_file holds: the file is ready, in the bound
-- company, and the caller may read the record it is attached to (app.bound_user_reads_file).

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_downloads_file(p_file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.files f
     WHERE f.tenant_id = app.current_tenant_id() AND f.id = p_file AND f.status = 'ready'
       AND app.bound_user_reads_file(f.purpose, f.id))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_downloads_file(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_downloads_file(uuid) TO acube_app;
COMMENT ON FUNCTION app.bound_user_downloads_file(uuid) IS 'Whether the bound user may get a download link for a file: ready, in their company, and attached to a record they may read (IMP-119). Uploading a file alone is not enough.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00057 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.bound_user_downloads_file(uuid);
