-- Prompt 06 Gate 1 corrections (owner decisions G1-1 and G1-6, then G1R-F1, G1R-F5 and
-- G1R-F6, 2026-12-07): the attacks the Gate 1 reviews reproduced or reported. Run by run-attack-baseline.sh at
-- migration 00008 or later, on its own fresh scratch database, after the 15-attack
-- baseline. Each check prints ATTACK SUCCEEDS or ATTACK BLOCKED; each group has a
-- control that proves the attacker really holds the position the attack needs.
-- The attacker is employee a1 of company A, bound through its own session as acube_app.
-- psql variable :gate1 is true when the controlled employee function exists (selects the
-- legitimate issuance path used by the controls). Synthetic data only.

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

-- Targets: an active administrator a8 with no employee record, a second employee a10 in
-- company A, and an HR user b9 in company B who may create employees (all branches).
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-0000000000a8', '00000000-0000-7000-8000-00000000000a', 'admin@tenant-a.example', 'Admin A', 'active'),
  ('00000000-0000-7000-8000-0000000000b9', '00000000-0000-7000-8000-00000000000b', 'hr@tenant-b.example', 'HR B', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  ('00000000-0000-7000-8000-000000000a10', '00000000-0000-7000-8000-00000000000a', 'ATS-000002', 'Second', 'A', '2026-01-05', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES
  ('00000000-0000-7000-8000-0000000000b7', '00000000-0000-7000-8000-00000000000b', 'hr', 'HR', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b7', 'employees.records.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b9', '00000000-0000-7000-8000-0000000000b7', true, '00000000-0000-7000-8000-0000000000b9');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, ip) VALUES
  ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b9',
   sha256(convert_to(repeat('e', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', '198.51.100.20');
-- The fixtures created ATS-000001, ATS-000002 and TBX-000001 directly.
UPDATE employee_id_sequences SET next_value = 3 WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
UPDATE employee_id_sequences SET next_value = 2 WHERE tenant_id = '00000000-0000-7000-8000-00000000000b';
-- The attacker's session has a known sign-in address.
UPDATE sessions SET ip = '198.51.100.10' WHERE id = '00000000-0000-7000-8000-0000000000a6';
SELECT to_regprocedure('app.app_create_employee(text,text,text,text,text,text,date,date,text,uuid,uuid,uuid,uuid)') IS NOT NULL AS gate1 \gset

-- Company B's legitimate issuance of its next employee ID (used by the controls).
\if :gate1
\set b_issue 'SELECT count(*) FROM app.app_create_employee(''New'', NULL, ''B'', NULL, NULL, NULL, NULL, ''2026-03-02'', ''active'', ''00000000-0000-7000-8000-0000000000b2'', ''00000000-0000-7000-8000-0000000000b3'', ''00000000-0000-7000-8000-0000000000b4'', NULL)'
\else
\set b_issue 'WITH i AS (INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES (''00000000-0000-7000-8000-00000000000b'', app.next_employee_code(), ''New'', ''B'', ''2026-03-02'', ''active'') RETURNING 1) SELECT count(*) FROM i'
\endif

-- Control: the attacker is bound to company A and reads its own employee record.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT CASE WHEN pg_temp.yields($q$SELECT count(*) FROM employees WHERE id = '00000000-0000-7000-8000-0000000000a5'$q$)
            THEN 'CONTROL OK:      attacker is bound to company A and reads its own employee'
            ELSE 'CONTROL FAILED:  attacker has no company A context' END;
ROLLBACK;

-- G1-1 attack 1: create an employee linked to the administrator's sign-in account, which
-- makes the administrator reachable through an employee ID the attacker chose.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('create an employee linked to the administrator''s sign-in account',
  pg_temp.changed($q$INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date)
                     VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a8', 'ATS-999999', 'Fake', 'Admin', '2026-01-01')$q$));
ROLLBACK;

-- G1-1 attack 2: change an employee ID by deleting the record and re-creating it with the
-- same row ID and a new code.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('change an employee ID by deleting and re-creating the employee',
  pg_temp.changed($q$DELETE FROM employees WHERE id = '00000000-0000-7000-8000-000000000a10'$q$)
  AND pg_temp.changed($q$INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date)
                         VALUES ('00000000-0000-7000-8000-000000000a10', '00000000-0000-7000-8000-00000000000a', 'ATS-000777', 'Second', 'A', '2026-01-05')$q$));
ROLLBACK;

-- G1-1 attack 3: take company B's next employee ID with B's prefix, so B's own issuance
-- fails. Control first: B can issue its next ID when nobody interferes.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT CASE WHEN pg_temp.yields(:'b_issue')
            THEN 'CONTROL OK:      company B issues its next employee ID when nobody interferes'
            ELSE 'CONTROL FAILED:  company B cannot issue an employee ID' END;
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.changed($q$INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date)
                          VALUES ('00000000-0000-7000-8000-00000000000a', 'TBX-000002', 'Squat', 'A', '2026-01-01')$q$) AS squatted \gset
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('e', 64)) \gset
SELECT pg_temp.report('use another company''s employee-ID prefix to block its ID issuance',
  :'squatted'::boolean AND NOT pg_temp.yields(:'b_issue'));
ROLLBACK;

-- G1-6: the attacker writes an audit event about itself (allowed) but chooses the
-- database-controlled metadata. Control first: a plain own-actor event is accepted.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT CASE WHEN pg_temp.changed($q$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
                                    VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'employee.bank_accounts_viewed', 'employee')$q$)
            THEN 'CONTROL OK:      the attacker may write an audit event naming itself'
            ELSE 'CONTROL FAILED:  the attacker cannot write its own audit event' END;
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('backdate an audit event and choose its record ID',
  pg_temp.changed($q$INSERT INTO audit_events (id, tenant_id, occurred_at, actor_type, actor_user_id, action, entity_type)
                     VALUES ('00000000-0000-7000-8000-00000000ad01', '00000000-0000-7000-8000-00000000000a', '2020-01-01', 'user',
                             '00000000-0000-7000-8000-0000000000a1', 'employee.bank_accounts_viewed', 'employee')$q$)
  AND pg_temp.yields($q$SELECT count(*) FROM audit_events WHERE id = '00000000-0000-7000-8000-00000000ad01' OR occurred_at < '2021-01-01'$q$));
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('forge the IP address recorded on an audit event',
  pg_temp.changed($q$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, ip)
                     VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'employee.bank_accounts_viewed', 'employee', '203.0.113.99')$q$)
  AND pg_temp.yields($q$SELECT count(*) FROM audit_events WHERE ip = '203.0.113.99'$q$));
ROLLBACK;

-- Gate 1 final corrections (G1R-F1, G1R-F5, G1R-F6). Setup as the superuser: the second
-- employee a10 holds a position in head office; branch BR2 exists; branch BR3 is inactive;
-- HR user h1 of company A may manage records in every branch.
INSERT INTO branches (id, tenant_id, code, name) VALUES
  ('00000000-0000-7000-8000-000000000a12', '00000000-0000-7000-8000-00000000000a', 'BR2', 'Branch two A');
INSERT INTO branches (id, tenant_id, code, name, status) VALUES
  ('00000000-0000-7000-8000-000000000a13', '00000000-0000-7000-8000-00000000000a', 'BR3', 'Closed branch A', 'inactive');
INSERT INTO employee_positions (id, tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  ('00000000-0000-7000-8000-000000000a40', '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a10', '2026-01-05',
   '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000a21', '00000000-0000-7000-8000-00000000000a', 'hr@tenant-a.example', 'HR A', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES
  ('00000000-0000-7000-8000-000000000a27', '00000000-0000-7000-8000-00000000000a', 'hr', 'HR', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a27', 'employees.records.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a21', '00000000-0000-7000-8000-000000000a27', true, '00000000-0000-7000-8000-000000000a21');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a21',
   sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- Control: the attacker (no role) can see the co-worker and the co-worker's position.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT CASE WHEN pg_temp.yields($q$SELECT count(*) FROM employee_positions WHERE employee_id = '00000000-0000-7000-8000-000000000a10'$q$)
            THEN 'CONTROL OK:      attacker sees the co-worker''s position'
            ELSE 'CONTROL FAILED:  attacker cannot see the co-worker''s position' END;
ROLLBACK;

-- G1R-F1 attack 1: an employee with no role marks a co-worker exited and renames them.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('employee without a role marks a co-worker exited and renames them',
  pg_temp.changed($q$UPDATE employees SET status = 'exited', exit_date = '2026-05-01', first_name = 'Hacked'
                     WHERE id = '00000000-0000-7000-8000-000000000a10'$q$));
ROLLBACK;

-- G1R-F1 attack 2: move a co-worker to another branch by rewriting the position.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('employee without a role moves a co-worker to another branch',
  pg_temp.changed($q$UPDATE employee_positions SET branch_id = '00000000-0000-7000-8000-000000000a12'
                     WHERE id = '00000000-0000-7000-8000-000000000a40'$q$));
ROLLBACK;

-- G1R-F1 attack 3: erase a co-worker's position history.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('employee without a role deletes a co-worker''s position history',
  pg_temp.changed($q$DELETE FROM employee_positions WHERE employee_id = '00000000-0000-7000-8000-000000000a10'$q$));
ROLLBACK;

-- G1R-F1 attack 4: add a fabricated past position for a co-worker without any permission
-- (closed before the current one, so the no-overlap rule does not stop it).
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('employee without a role adds a position for a co-worker',
  pg_temp.changed($q$INSERT INTO employee_positions (tenant_id, employee_id, effective_from, effective_to, branch_id, department_id, designation_id)
                     VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a10', '2025-06-01', '2026-01-05',
                             '00000000-0000-7000-8000-000000000a12', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')$q$));
ROLLBACK;

-- G1R-F5: the attacker writes an event under a name only the database writes.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('application event impersonates the database-written employee.created',
  pg_temp.changed($q$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id, details)
                     VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'employee.created',
                             'employee', '00000000-0000-7000-8000-000000000a10', '{"employee_code": "ATS-000002"}')$q$));
ROLLBACK;

-- G1R-F6: HR creates an employee in an inactive branch. Control first: the same call in
-- an active branch succeeds.
\if :gate1
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT CASE WHEN pg_temp.yields($q$SELECT count(*) FROM app.app_create_employee('New', NULL, 'A', NULL, NULL, NULL, NULL, '2026-03-02', 'active',
                                      '00000000-0000-7000-8000-000000000a12', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$q$)
            THEN 'CONTROL OK:      HR creates an employee in an active branch'
            ELSE 'CONTROL FAILED:  HR cannot create an employee in an active branch' END;
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.report('HR creates an employee in an inactive branch',
  pg_temp.yields($q$SELECT count(*) FROM app.app_create_employee('New', NULL, 'A', NULL, NULL, NULL, NULL, '2026-03-02', 'active',
                       '00000000-0000-7000-8000-000000000a13', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL)$q$));
ROLLBACK;
\endif

-- Final branch correction (R3-F1) and exact audit names (decision 5). Organization admin
-- o1 of company A holds organization.structure.manage; h1 (HR) does not.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000000a61', '00000000-0000-7000-8000-00000000000a', 'orgadmin@tenant-a.example', 'Org admin A', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES
  ('00000000-0000-7000-8000-000000000a65', '00000000-0000-7000-8000-00000000000a', 'structure', 'Structure', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a65', 'organization.structure.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a61', '00000000-0000-7000-8000-000000000a65', true, '00000000-0000-7000-8000-000000000a61');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000000a61',
   sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
SELECT to_regprocedure('app.app_update_branch(uuid,timestamptz,text,text,text,text)') IS NOT NULL AS gate1b \gset

-- Control: the attacker sees the branches it would change.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT CASE WHEN pg_temp.yields($q$SELECT count(*) FROM branches WHERE id IN ('00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-000000000a13')$q$)
            THEN 'CONTROL OK:      attacker sees the branches'
            ELSE 'CONTROL FAILED:  attacker cannot see the branches' END;
ROLLBACK;
\if :gate1b
-- Control: the organization admin closes a branch through the controlled operation.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT CASE WHEN pg_temp.yields($q$SELECT count(*) FROM app.app_update_branch('00000000-0000-7000-8000-000000000a12',
                (SELECT updated_at FROM branches WHERE id = '00000000-0000-7000-8000-000000000a12'), 'Branch two A', NULL, NULL, 'inactive')$q$)
            THEN 'CONTROL OK:      organization admin closes a branch through updateBranch'
            ELSE 'CONTROL FAILED:  organization admin cannot close a branch' END;
ROLLBACK;
\endif

-- R3-F1 attack 1: an employee without a role closes head office.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('employee without a role closes a branch',
  pg_temp.changed($q$UPDATE branches SET status = 'inactive' WHERE id = '00000000-0000-7000-8000-0000000000a2'$q$));
ROLLBACK;
-- R3-F1 attack 2: an employee without a role reopens a closed branch.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('employee without a role reopens a closed branch',
  pg_temp.changed($q$UPDATE branches SET status = 'active' WHERE id = '00000000-0000-7000-8000-000000000a13'$q$));
ROLLBACK;
-- R3-F1 attack 3: HR without structure.manage reopens a closed branch with MERGE.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.report('HR without the permission reopens a closed branch with MERGE',
  pg_temp.changed($q$MERGE INTO branches b USING (SELECT '00000000-0000-7000-8000-000000000a13'::uuid AS id) s ON b.id = s.id
                     WHEN MATCHED THEN UPDATE SET status = 'active'$q$));
ROLLBACK;
-- R3-F1 attack 4: HR without structure.manage closes a branch with a writable CTE.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('1', 64)) \gset
SELECT pg_temp.report('HR without the permission closes a branch with a writable CTE',
  pg_temp.yields($q$WITH c AS (UPDATE branches SET status = 'inactive' WHERE id = '00000000-0000-7000-8000-000000000a12' RETURNING 1) SELECT count(*) FROM c$q$));
ROLLBACK;
-- R3-F1 attack 5: close head office through INSERT ... ON CONFLICT DO UPDATE.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('employee without a role closes a branch with INSERT ON CONFLICT',
  pg_temp.changed($q$INSERT INTO branches (tenant_id, code, name) VALUES ('00000000-0000-7000-8000-00000000000a', 'HQ', 'x')
                     ON CONFLICT (tenant_id, code) DO UPDATE SET status = 'inactive'$q$));
ROLLBACK;

-- Decision 5 attacks: names outside the contract allowlist, and the canonical name the
-- database now writes.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('application event under a lookalike of a database name (employee.updated_)',
  pg_temp.changed($q$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
                     VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'employee.updated_', 'employee')$q$));
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('application event under a name the contract does not define (made.up)',
  pg_temp.changed($q$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
                     VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'made.up', 'user')$q$));
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('application event impersonates the session revocation (user.sessions_revoked)',
  pg_temp.changed($q$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id)
                     VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'user.sessions_revoked', 'user',
                             '00000000-0000-7000-8000-0000000000a8')$q$));
ROLLBACK;

-- Gate 1 F3 and F2 (owner decisions, 2026-12-07): branch creation and the events only the
-- database may write.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('employee without a role creates a branch',
  pg_temp.changed($q$INSERT INTO branches (tenant_id, code, name) VALUES ('00000000-0000-7000-8000-00000000000a', 'SQUAT', 'Squatted code')$q$));
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('employee without a role creates a branch with a writable CTE',
  pg_temp.yields($q$WITH c AS (INSERT INTO branches (tenant_id, code, name) VALUES ('00000000-0000-7000-8000-00000000000a', 'SQUAT2', 'x') RETURNING 1) SELECT count(*) FROM c$q$));
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('application forges a branch.created event',
  pg_temp.changed($q$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id)
                     VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'branch.created', 'branch',
                             '00000000-0000-7000-8000-0000000000a2')$q$));
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.report('application forges a failed sign-in event (auth.sign_in_failed)',
  pg_temp.changed($q$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, entity_id)
                     VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'auth.sign_in_failed', 'user',
                             '00000000-0000-7000-8000-0000000000a8')$q$));
ROLLBACK;
SELECT to_regprocedure('app.app_create_branch(text,text,text,text)') IS NOT NULL AS gate1c \gset
\if :gate1c
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('6', 64)) \gset
SELECT CASE WHEN pg_temp.yields($q$SELECT count(*) FROM app.app_create_branch('CTRL', 'Control branch', NULL, NULL)$q$)
            THEN 'CONTROL OK:      organization admin creates a branch through createBranch'
            ELSE 'CONTROL FAILED:  organization admin cannot create a branch' END;
ROLLBACK;
\endif
