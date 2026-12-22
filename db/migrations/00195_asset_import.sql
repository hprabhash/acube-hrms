-- +goose Up
-- Z-37d (owner decision D-27 (9), D-37; KL-95 part): the asset import.
--   app.asset_tags_taken(tags): which of the tags a device of the caller's company already has, in
--   any branch. The import's dry run names a clash row by row with it, also for branch IT, who reads
--   only its branches' devices (00192); a direct add learns the same from the unique tag. Another
--   company's tags are never consulted.
--   asset.imported: the import's audit name (one event for the file, with its row count).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose StatementBegin
CREATE FUNCTION app.asset_tags_taken(p_tags text[]) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(array_agg(a.tag ORDER BY a.tag), '{}')
    FROM public.assets a
   WHERE a.tenant_id = app.current_tenant_id() AND a.tag = ANY (p_tags)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.asset_tags_taken(text[]) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.asset_tags_taken(text[]) TO acube_app;
COMMENT ON FUNCTION app.asset_tags_taken(text[]) IS 'Z-37d: which of the tags the caller''s company already uses, in any branch, for the import''s dry run.';

INSERT INTO app.application_audit_actions (action) VALUES ('asset.imported');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00195 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'asset.imported';
DROP FUNCTION app.asset_tags_taken(text[]);
