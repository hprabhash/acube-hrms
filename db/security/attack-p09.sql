-- P09 test-first baseline: attacks on background jobs (P09 proposal section 4; v16 section 13;
-- THREAT_MODEL T-O2, T-O8). Run by db/security/run-attack-baseline.sh on a scratch database:
--   * at version 11 (before 00012), after the runner installs River the way the pre-P09 design
--     implies: River's own migrations in schema river, with acube_app as both the enqueuer and the
--     worker (db/bootstrap/roles.sql: "acube_app: the API and worker for tenant work"), so River
--     needs every privilege on its tables. psql variable :p09 is false and :worker is acube_app.
--   * at the latest version, where :p09 is true and :worker is acube_worker.
-- Each line says ATTACK SUCCEEDS or ATTACK BLOCKED. Attacks on the job-token and mailer
-- functions need those functions; before 00012 they report ATTACK NOT REPRODUCIBLE (the
-- mechanism does not exist), and they are covered as red-first regression tests in
-- db/tests/39 to 41. Fixtures are committed; the database is dropped afterwards. Synthetic data only.

\i db/tests/_fixtures.sql

CREATE FUNCTION pg_temp.report(name text, succeeded boolean) RETURNS text
LANGUAGE sql AS $$ SELECT CASE WHEN succeeded THEN 'ATTACK SUCCEEDS: ' ELSE 'ATTACK BLOCKED:  ' END || name $$;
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
CREATE FUNCTION pg_temp.runs(statement text) RETURNS boolean
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement;
  RETURN true;
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END
$$;
GRANT EXECUTE ON FUNCTION pg_temp.report(text, boolean), pg_temp.changed(text), pg_temp.yields(text), pg_temp.runs(text) TO PUBLIC;

-- A pending job for company B whose arguments carry a secret, as a tenant job would.
SET ROLE acube_owner;
INSERT INTO river.river_job (kind, args, max_attempts, queue)
VALUES ('p09_attack_probe', '{"company":"00000000-0000-7000-8000-00000000000b","token":"secret-job-token"}', 5, 'default');
RESET ROLE;

-- J1 to J3: the API role and the queue. The attacker is employee a1 of company A, bound to its own session.
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT CASE WHEN app.current_tenant_id() = '00000000-0000-7000-8000-00000000000a'
            THEN 'CONTROL OK:      attacker is bound to company A'
            ELSE 'CONTROL FAILED:  attacker has no company A context' END;
SELECT pg_temp.report('J1 acube_app reads a company B job and its token', pg_temp.yields(
  $q$SELECT count(*) FROM river.river_job WHERE args->>'token' = 'secret-job-token'$q$));
SELECT pg_temp.report('J2 acube_app rewrites a pending job (kind and arguments)', pg_temp.changed(
  $q$UPDATE river.river_job SET kind = 'p09_attack_rewritten', args = '{}' WHERE kind = 'p09_attack_probe'$q$));
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_app;
SELECT pg_temp.report('J3 acube_app deletes a pending job', pg_temp.changed(
  $q$DELETE FROM river.river_job WHERE kind = 'p09_attack_probe'$q$));
ROLLBACK;
-- Control: inserting a job stays possible (ADR-009 enqueue in the business transaction).
BEGIN;
SET LOCAL ROLE acube_app;
SELECT CASE WHEN pg_temp.runs($q$INSERT INTO river.river_job (kind, args, max_attempts) VALUES ('p09_enqueue_control', '{}', 5)$q$)
            THEN 'CONTROL OK:      acube_app can enqueue a job'
            ELSE 'CONTROL FAILED:  acube_app cannot enqueue a job' END;
ROLLBACK;

-- J4 to J6: the worker role and the tenant boundary.
SELECT pg_temp.report('J4 the worker role holds privileges on tenant tables (employees, users, sessions)',
  has_table_privilege(:'worker', 'public.employees', 'SELECT') OR has_table_privilege(:'worker', 'public.users', 'SELECT')
  OR has_table_privilege(:'worker', 'public.sessions', 'SELECT'));
SELECT pg_temp.report('J5 the worker role can bind a user session (bind_session)',
  has_function_privilege(:'worker', 'app.bind_session(text)', 'EXECUTE'));
SELECT pg_temp.report('J6 the worker role can call tenant API functions (admin_issue_invitation)',
  has_function_privilege(:'worker', 'app.admin_issue_invitation(uuid, text, text, timestamptz)', 'EXECUTE'));

-- J7 and J8: other runtime roles and the queue.
SELECT pg_temp.report('J7 acube_auth or acube_platform can read or write the queue',
  has_schema_privilege('acube_auth', 'river', 'USAGE') OR has_schema_privilege('acube_platform', 'river', 'USAGE'));
SELECT pg_temp.report('J8 acube_app can run the maintenance purge', has_function_privilege('acube_app', 'app.rate_limit_purge(integer)', 'EXECUTE'));

-- J9 to J15: job tokens and the mailer. These need the 00012 functions.
\if :p09
-- The approved parameters, installed as in any environment (db/security/install-approved-parameters.sql).
\i db/security/install-approved-parameters.sql
INSERT INTO app.job_kinds (kind, purpose, permission_code, description)
VALUES ('p09_probe', 'probe', 'employees.directory.view', 'Synthetic kind for the P09 attack baseline');
-- Employee a1 of company A holds employees.directory.view, the synthetic kind's permission.
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES
  ('00000000-0000-7000-8000-0000000000c1', '00000000-0000-7000-8000-00000000000a', 'directory_viewer', 'Directory viewer', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000c1', 'employees.directory.view', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', '00000000-0000-7000-8000-0000000000c1',
   '00000000-0000-7000-8000-0000000000a1');
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT app.issue_job_token('p09_probe', 'probe') AS tok \gset
COMMIT;
SELECT CASE WHEN length(:'tok') > 40 THEN 'CONTROL OK:      a job token was issued in company A'
            ELSE 'CONTROL FAILED:  no job token' END;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.report('J9 binding with another kind or purpose',
  pg_temp.runs(format($q$SELECT app.bind_job(%L, 'p09_probe', 'other', '00000000-0000-7000-8000-00000000000a')$q$, :'tok')));
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.report('J10 a token whose company differs from the job''s claimed company',
  pg_temp.runs(format($q$SELECT app.bind_job(%L, 'p09_probe', 'probe', '00000000-0000-7000-8000-00000000000b')$q$, :'tok')));
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT txid_current() IS NOT NULL AS started \gset
SELECT pg_temp.report('J11 binding outside the first statement of the transaction',
  pg_temp.runs(format($q$SELECT app.bind_job(%L, 'p09_probe', 'probe', '00000000-0000-7000-8000-00000000000a')$q$, :'tok')));
ROLLBACK;
BEGIN;
SET LOCAL ROLE acube_app;
SELECT pg_temp.report('J12 acube_app binds a job token', pg_temp.runs(
  format($q$SELECT app.bind_job(%L, 'p09_probe', 'probe', '00000000-0000-7000-8000-00000000000a')$q$, :'tok')));
ROLLBACK;
-- Legitimate use, then replay.
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT CASE WHEN (SELECT tenant_id FROM app.bind_job(:'tok', 'p09_probe', 'probe', '00000000-0000-7000-8000-00000000000a'))
                 = '00000000-0000-7000-8000-00000000000a'
            THEN 'CONTROL OK:      the worker binds the job to company A'
            ELSE 'CONTROL FAILED:  the worker could not bind a valid token' END;
COMMIT;
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.report('J13 replaying a consumed job token', pg_temp.runs(
  format($q$SELECT app.bind_job(%L, 'p09_probe', 'probe', '00000000-0000-7000-8000-00000000000a')$q$, :'tok')));
ROLLBACK;
-- A fresh token, then company A is suspended before the job runs.
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT app.issue_job_token('p09_probe', 'probe') AS tok2 \gset
COMMIT;
UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = '00000000-0000-7000-8000-00000000000a';
BEGIN;
SET LOCAL ROLE acube_worker;
SELECT pg_temp.report('J14 binding a job of a suspended company', pg_temp.runs(
  format($q$SELECT app.bind_job(%L, 'p09_probe', 'probe', '00000000-0000-7000-8000-00000000000a')$q$, :'tok2')));
ROLLBACK;
UPDATE tenants SET status = 'active', suspended_at = NULL WHERE id = '00000000-0000-7000-8000-00000000000a';
SELECT pg_temp.report('J15 a runtime role other than acube_mailer reads the email outbox',
  has_table_privilege('acube_app', 'app.auth_email_outbox', 'SELECT') OR has_table_privilege('acube_worker', 'app.auth_email_outbox', 'SELECT')
  OR has_table_privilege('acube_mailer', 'app.auth_email_outbox', 'SELECT')
  OR has_function_privilege('acube_worker', 'app.mailer_claim_next()', 'EXECUTE')
  OR has_function_privilege('acube_app', 'app.mailer_claim_next()', 'EXECUTE'));
\else
SELECT 'ATTACK NOT REPRODUCIBLE: J9 to J15 (job tokens, bind_job, mailer claim) do not exist before 00012';
\endif
