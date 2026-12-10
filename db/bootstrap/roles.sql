-- Run once per environment by an administrator, before the first migration.
-- Creates the four database roles from ADR-003 and ADR-008. Passwords are set
-- outside this file (secrets manager in hosted environments).
--
--   acube_owner     owns the schema and runs migrations. Never used by the running app.
--   acube_app       the API and worker for tenant work. Subject to row-level security.
--   acube_platform  platform administration. Holds no table privileges; works only
--                   through SECURITY DEFINER functions (Prompt 06, design section 8).
--   acube_auth      the pre-authentication service (sign-in, two-step, invitations,
--                   password reset). Holds no tenant-table privileges; works only
--                   through SECURITY DEFINER functions (Prompt 06, design section 6).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'acube_owner') THEN
    CREATE ROLE acube_owner LOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'acube_app') THEN
    CREATE ROLE acube_app LOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'acube_platform') THEN
    CREATE ROLE acube_platform LOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'acube_auth') THEN
    CREATE ROLE acube_auth LOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

-- Enforce the attributes on every run, so a role that already existed with
-- extra privileges is corrected rather than silently accepted.
ALTER ROLE acube_owner    LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
ALTER ROLE acube_app      LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
ALTER ROLE acube_platform LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
ALTER ROLE acube_auth     LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;

-- Fail closed if anything still does not match. The four roles must be
-- members of no other role: membership in acube_owner would let a runtime role
-- SET ROLE to the table owner and bypass row-level security. Memberships are
-- not revoked automatically, because an administrator must decide why one exists.
DO $$
DECLARE
  bad text;
BEGIN
  SELECT string_agg(r.rolname, ', ') INTO bad
    FROM pg_roles r
   WHERE r.rolname IN ('acube_owner', 'acube_app', 'acube_platform', 'acube_auth')
     AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR NOT r.rolcanlogin
          OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid));
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'roles with privileges or memberships beyond the design: %', bad;
  END IF;
END
$$;
