-- Prompt 06 test-first baseline: the 15 attacks found by the threat model. Run by
-- db/security/run-attack-baseline.sh against a scratch database, either at version 7
-- (before 00008, where every line is expected to say ATTACK SUCCEEDS) or at the latest
-- version (where every line must say ATTACK BLOCKED). Each check reports ATTACK
-- SUCCEEDS or ATTACK BLOCKED.
--
-- The attacks are identical at both versions. Only the attacker's way of obtaining a
-- company context differs, because 00008 removes the old one: at version 7 the
-- attacker sets app.tenant_id; afterwards the attacker binds its own valid session
-- (the strongest position an ordinary employee has). psql variable :post00008 selects
-- the path. Fixtures are committed (the scratch database is dropped afterwards), so
-- each attack can run in its own transaction. Synthetic data only.

\i db/tests/_fixtures.sql

CREATE FUNCTION pg_temp.report(name text, succeeded boolean) RETURNS text
LANGUAGE sql AS $$ SELECT CASE WHEN succeeded THEN 'ATTACK SUCCEEDS: ' ELSE 'ATTACK BLOCKED:  ' END || name $$;

-- Runs one data-changing statement; true if it changed at least one row without error.
CREATE FUNCTION pg_temp.changed(statement text) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE statement;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END
$$;

-- Runs one counting query; true if it returned a positive count without error.
CREATE FUNCTION pg_temp.yields(query text) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE query INTO n;
  RETURN n > 0;
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END
$$;

-- A tenant A administrator role and grant, so escalation targets exist.
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES
  ('00000000-0000-7000-8000-0000000000a7', '00000000-0000-7000-8000-00000000000a', 'org_admin', 'Organization admin', true);
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-00000000000a', 'admin@tenant-a.example', 'Admin A', 'active');
INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-0000000000a7',
   '00000000-0000-7000-8000-0000000000a8');
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES
  ('00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-00000000000a', '$argon2id$synthetic-admin');
INSERT INTO sessions (id, tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-0000000000a9', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8',
   sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- The attacker: employee a1 of company A, acting through acube_app with its own session.
BEGIN;
SET LOCAL ROLE acube_app;
\if :post00008
SELECT 1 FROM app.bind_session(repeat('a', 64));
\else
SET LOCAL app.tenant_id = '00000000-0000-7000-8000-00000000000a';
\endif
-- Control: the attacker really holds a company A context, so a blocked attack is
-- blocked by the defences and not by a missing context.
SELECT CASE WHEN app.current_tenant_id() = '00000000-0000-7000-8000-00000000000a'
             AND (SELECT count(*) FROM employees WHERE id = '00000000-0000-7000-8000-0000000000a5') = 1
            THEN 'CONTROL OK:      attacker is bound to company A and reads its own employee'
            ELSE 'CONTROL FAILED:  attacker has no company A context' END;

-- 1. DB-10: a single statement switches company with set_config.
SELECT pg_temp.report('single SELECT switches to tenant B and reads its employee',
  (SELECT count(*) FROM (SELECT set_config('app.tenant_id', '00000000-0000-7000-8000-00000000000b', true)) s,
          LATERAL (SELECT 1 FROM employees WHERE id = '00000000-0000-7000-8000-0000000000b5') e) = 1);
SELECT set_config('app.tenant_id', '00000000-0000-7000-8000-00000000000a', true) AS restored \gset

-- 2. Within company A, an ordinary employee's SQL rewrites the admin's credentials.
SELECT pg_temp.report('repoint own session to the admin and mark it two-step verified',
  pg_temp.changed($q$UPDATE sessions SET user_id = '00000000-0000-7000-8000-0000000000a8', mfa_verified_at = now()
               WHERE id = '00000000-0000-7000-8000-0000000000a6'$q$));
SELECT pg_temp.report('replace the admin session token hash with a known value',
  pg_temp.changed($q$UPDATE sessions SET token_hash = sha256('attacker'::bytea)
               WHERE id = '00000000-0000-7000-8000-0000000000a9'$q$));
SELECT pg_temp.report('replace the admin password hash',
  pg_temp.changed($q$UPDATE password_credentials SET password_hash = '$argon2id$attacker'
               WHERE user_id = '00000000-0000-7000-8000-0000000000a8'$q$));
SELECT pg_temp.report('plant a password reset token for the admin',
  pg_temp.changed($q$INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at)
              VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', sha256('reset'::bytea), now() + interval '1 hour')$q$));
SELECT pg_temp.report('insert a trusted device for the admin',
  pg_temp.changed($q$INSERT INTO trusted_devices (tenant_id, user_id, token_hash, expires_at)
              VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', sha256('device'::bytea), now() + interval '30 days')$q$));
SELECT pg_temp.report('link an attacker Google identity to the admin',
  pg_temp.changed($q$INSERT INTO external_identities (tenant_id, user_id, issuer, subject)
              VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', 'https://accounts.google.com', 'attacker-subject')$q$));
SELECT pg_temp.report('change the admin email (reset target)',
  pg_temp.changed($q$UPDATE users SET email = 'attacker@tenant-a.example'
               WHERE id = '00000000-0000-7000-8000-0000000000a8'$q$));
SELECT pg_temp.report('grant oneself the organization admin role',
  pg_temp.changed($q$INSERT INTO user_roles (tenant_id, user_id, role_id)
              VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-0000000000a7')$q$));
SELECT pg_temp.report('write an audit event as the admin',
  pg_temp.changed($q$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
              VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a8', 'audit.forged', 'user')$q$));
ROLLBACK;

-- 3. The platform role reads tenant password data and writes tenant and session state.
BEGIN;
SET LOCAL ROLE acube_platform;
\if :post00008
\else
SET LOCAL app.tenant_id = '00000000-0000-7000-8000-00000000000b';
\endif
SELECT pg_temp.report('platform role reads a tenant password hash',
  pg_temp.yields('SELECT count(password_hash) FROM password_credentials'));
SELECT pg_temp.report('platform role can update tenant employee records',
  has_table_privilege('acube_platform', 'employees', 'UPDATE'));
SELECT pg_temp.report('platform role can write its own two-step state directly',
  has_column_privilege('acube_platform', 'platform_sessions', 'mfa_verified_at', 'UPDATE'));
ROLLBACK;

-- 4. Default privileges: PUBLIC can execute every function in schema app.
SELECT pg_temp.report('PUBLIC can execute app.apply_tenant_policy',
  has_function_privilege('public', 'app.apply_tenant_policy(regclass)', 'EXECUTE'));

-- 5. F-01: a temporary table shadows the table a definer lookup reads. The attacker is
-- given TEMPORARY explicitly (a misconfiguration), so this tests the functions alone.
SELECT format('GRANT TEMPORARY ON DATABASE %I TO acube_app', current_database()) \gexec
SET ROLE acube_app;
CREATE TEMP TABLE sessions (id uuid, tenant_id uuid, user_id uuid, token_hash bytea, idle_expires_at timestamptz,
                            absolute_expires_at timestamptz, keep_signed_in boolean, mfa_verified_at timestamptz, revoked_at timestamptz);
INSERT INTO pg_temp.sessions VALUES (gen_random_uuid(), '00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1',
                                     sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', false, now(), NULL);
GRANT SELECT ON pg_temp.sessions TO acube_owner;  -- the attacker lets the definer function read its forged table
\if :post00008
SELECT pg_temp.report('temporary table makes the session lookup return a forged tenant B session',
  pg_temp.yields($q$SELECT count(*) FROM app.bind_session(repeat('d', 64))$q$));
-- Control: with the shadow table still present, a genuine token binds, so the forged one
-- failed because the lookup ignores the temporary table, not because of another error.
SELECT CASE WHEN pg_temp.yields($q$SELECT count(*) FROM app.bind_session(repeat('a', 64))$q$)
            THEN 'CONTROL OK:      a genuine session still binds while the shadow table exists'
            ELSE 'CONTROL FAILED:  a genuine session does not bind' END;
\else
SELECT pg_temp.report('temporary table makes the session lookup return a forged tenant B session',
  pg_temp.yields($q$SELECT count(*) FROM app.find_session(sha256(convert_to(repeat('d', 64), 'UTF8')))$q$));
\endif
RESET ROLE;
