-- Run once per database by an administrator, connected to the new database, after
-- CREATE DATABASE ... OWNER acube_owner and before the first migration (Prompt 06,
-- design section 3). Closes object planting and temporary-table shadowing:
--   * nobody but acube_owner can create objects in schema public;
--   * PUBLIC loses TEMPORARY on the database, so runtime roles cannot create
--     temporary tables that shadow names (attack baseline check 15);
--   * runtime roles get only CONNECT and USAGE.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO acube_owner;
SELECT format('REVOKE TEMPORARY, CONNECT ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO acube_app, acube_platform, acube_auth, acube_worker, acube_mailer', current_database()) \gexec
GRANT USAGE ON SCHEMA public TO acube_app, acube_platform, acube_auth;
