-- Run once per environment by an administrator, before the first migration.
-- Creates the six database roles from ADR-003, ADR-008 and P09 (IMP-045). Passwords are set
-- outside this file (secrets manager in hosted environments).
--
--   acube_owner     owns the schema and runs migrations. Never used by the running app.
--   acube_app       the API for tenant work. Subject to row-level security. May only enqueue jobs.
--   acube_platform  platform administration. Holds no table privileges; works only
--                   through SECURITY DEFINER functions (Prompt 06, design section 8).
--   acube_auth      the pre-authentication service (sign-in, two-step, invitations,
--                   password reset). Holds no tenant-table privileges; works only
--                   through SECURITY DEFINER functions (Prompt 06, design section 6).
--   acube_worker    the background-job worker (P09 D-1). Holds the River client privileges on
--                   schema river and nothing on tenant tables; binds a tenant job only through
--                   a job token (app.bind_job).
--   acube_mailer    the mailer (v16 section 11.6; U-1). Holds no table privileges; reads the
--                   email outbox only through app.mailer_claim_next and app.mailer_mark_sent.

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
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'acube_worker') THEN
    CREATE ROLE acube_worker LOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'acube_mailer') THEN
    CREATE ROLE acube_mailer LOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

-- Enforce the attributes on every run, so a role that already existed with
-- extra privileges is corrected rather than silently accepted.
ALTER ROLE acube_owner    LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
ALTER ROLE acube_app      LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
ALTER ROLE acube_platform LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
ALTER ROLE acube_auth     LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
ALTER ROLE acube_worker   LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION;
ALTER ROLE acube_mailer   LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION;

-- Fail closed if anything still does not match. The six roles must be
-- members of no other role: membership in acube_owner would let a runtime role
-- SET ROLE to the table owner and bypass row-level security. Memberships are
-- not revoked automatically, because an administrator must decide why one exists.
DO $$
DECLARE
  bad text;
BEGIN
  SELECT string_agg(r.rolname, ', ') INTO bad
    FROM pg_roles r
   WHERE r.rolname IN ('acube_owner', 'acube_app', 'acube_platform', 'acube_auth', 'acube_worker', 'acube_mailer')
     AND (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR NOT r.rolcanlogin
          OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid)
          OR (r.rolname IN ('acube_worker', 'acube_mailer') AND (r.rolreplication
              OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = r.oid))));
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'roles with privileges or memberships beyond the design: %', bad;
  END IF;
END
$$;
