-- Foundation: extensions, the app schema, tenant context, default privileges and
-- the helper that applies the standard tenant isolation policy (ADR-008).
-- Runs as acube_owner. Roles come from db/bootstrap/roles.sql.

-- +goose Up
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE SCHEMA app AUTHORIZATION acube_owner;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO acube_app, acube_platform;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT EXECUTE ON FUNCTIONS TO acube_app, acube_platform;

-- Tables created by acube_owner are usable by the runtime roles; row-level
-- security and per-table revokes narrow this further. The platform role gets no
-- DELETE anywhere: tenants are suspended, never deleted (PLAT-002).
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO acube_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO acube_platform;

-- The tenant of the current transaction. Set by the API with
-- SET LOCAL app.tenant_id from the signed-in user, never from client input.
-- +goose StatementBegin
CREATE FUNCTION app.current_tenant_id() RETURNS uuid
LANGUAGE sql STABLE PARALLEL SAFE
AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
-- +goose StatementEnd

-- Enables row-level security on a tenant table with the standard policy:
-- rows are visible and writable only for the current tenant.
-- +goose StatementBegin
CREATE FUNCTION app.apply_tenant_policy(target regclass) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s TO acube_app, acube_platform '
    'USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())',
    target);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.apply_tenant_policy(regclass) FROM acube_app, acube_platform;

-- +goose StatementBegin
CREATE FUNCTION app.set_updated_at() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- Blocks UPDATE, DELETE and TRUNCATE on append-only tables.
-- +goose StatementBegin
CREATE FUNCTION app.reject_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END
$$;
-- +goose StatementEnd

-- +goose Down
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM acube_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE ON TABLES FROM acube_platform;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM acube_app, acube_platform;
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
DROP SCHEMA app CASCADE;
DROP EXTENSION IF EXISTS btree_gist;
