-- Migration 00198 (Z-38b; owner decision D-29 (3), (4); KL-151): policy audiences and effective
-- dates. A version is published to everyone, or to chosen branches, departments or roles, fixed at
-- publication: only those people are asked to acknowledge it, see it, and are counted. The version
-- in force is the newest one whose effective date has come; a version published ahead is asked for
-- at once but takes effect on its date. Red first: before 00198 none of this exists. Fictional data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000027c1'''
\set uRavi '''00000000-0000-7000-8000-0000000027c4'''
\set ravi '''00000000-0000-7000-8000-0000000027f1'''
\set pune '''00000000-0000-7000-8000-0000000027b1'''
\set sales '''00000000-0000-7000-8000-0000000027b2'''
\set doc '''00000000-0000-7000-8000-0000000027d7'''
\set roleHr '''00000000-0000-7000-8000-0000000027e1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'aud-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uRavi, :A, 'aud-ravi@tenant-a.example', 'Ravi K', 'active');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:pune, :A, 'PNQ', 'Pune');
INSERT INTO departments (id, tenant_id, name) VALUES (:sales, :A, 'Sales');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:ravi, :A, :uRavi, 'ATS-000271', 'Ravi', 'K', '2025-01-06', 'active');
-- Asha works in head office Engineering (if she has no position yet, give her one); Ravi in Pune Sales.
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
SELECT :A, :asha, '2026-01-05', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'
 WHERE NOT EXISTS (SELECT 1 FROM employee_positions WHERE employee_id = :asha);
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :ravi, '2025-01-06', :pune, :sales, '00000000-0000-7000-8000-0000000000a4');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES (:roleHr, :A, 'aud_hr_test', 'Policies HR test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, :roleHr, 'policies.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000027a1', :A, :uHr, :roleHr, true, :uHr),
  -- Ravi holds the role too, so a role audience reaches him.
  ('00000000-0000-7000-8000-0000000027a2', :A, :uRavi, :roleHr, true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRavi, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat(tok, 64));
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
CREATE FUNCTION pg_temp.file(p uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, uploaded_by_user_id, status)
  VALUES (p, '00000000-0000-7000-8000-00000000000a', 'tenants/00000000-0000-7000-8000-00000000000a/policy_document/' || p, 'policy_document',
          'p.pdf', 'application/pdf', 2048, sha256('x'), '00000000-0000-7000-8000-0000000027c1', 'ready')
$$;
-- HR publishes file f with an audience (kind, ids) and an effective date: the version number, or the error.
CREATE FUNCTION pg_temp.publish(f uuid, kind text, ids uuid[], eff date) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_app('1', format($q$INSERT INTO policy_document_versions (tenant_id, document_id, file_id, effective_from, audience, audience_ids)
    VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000027d7', %L, %L, %L, %L) RETURNING version_number::text$q$, f, eff, kind, ids))
$$;
-- Who the newest version asks, as employee codes.
CREATE FUNCTION pg_temp.asked() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(e.employee_code, ',' ORDER BY e.employee_code) FROM employees e
   WHERE e.id IN (SELECT app.policy_audience('00000000-0000-7000-8000-00000000000a',
                   (SELECT id FROM policy_document_versions WHERE document_id = '00000000-0000-7000-8000-0000000027d7' ORDER BY version_number DESC LIMIT 1)))
     AND e.employee_code IN ('ATS-000001', 'ATS-000271')
$$;

\set today 'app.company_today(''00000000-0000-7000-8000-00000000000a'')'
INSERT INTO policy_documents (id, tenant_id, title, category, acknowledgement_required) VALUES (:doc, :A, 'Pune office rules', 'policy', true);
SELECT pg_temp.file('00000000-0000-7000-8000-000000002701'), pg_temp.file('00000000-0000-7000-8000-000000002702'),
       pg_temp.file('00000000-0000-7000-8000-000000002703'), pg_temp.file('00000000-0000-7000-8000-000000002704'),
       pg_temp.file('00000000-0000-7000-8000-000000002705');

-- The audience is well formed and the company's own.
SELECT pg_temp.assert_eq(pg_temp.publish('00000000-0000-7000-8000-000000002701', 'branches', '{}', :today), 'error 23514', 'a chosen audience names someone');
SELECT pg_temp.assert_eq(pg_temp.publish('00000000-0000-7000-8000-000000002701', 'everyone', ARRAY[:pune]::uuid[], :today), 'error 23514', 'everyone names nobody');
SELECT pg_temp.assert_eq(pg_temp.publish('00000000-0000-7000-8000-000000002701', 'branches', ARRAY['00000000-0000-7000-8000-0000000000b2']::uuid[], :today), 'error 23514', 'not another company''s branch');
SELECT pg_temp.assert_eq(pg_temp.publish('00000000-0000-7000-8000-000000002701', 'departments', ARRAY[:pune]::uuid[], :today), 'error 23514', 'a branch is not a department');

-- Branches: Pune only.
SELECT pg_temp.assert_eq(pg_temp.publish('00000000-0000-7000-8000-000000002701', 'branches', ARRAY[:pune]::uuid[], :today), '1', 'version 1 for Pune');
SELECT pg_temp.assert_eq(pg_temp.asked(), 'ATS-000271', 'Ravi in Pune is asked; Asha is not');
SELECT pg_temp.assert_eq(pg_temp.as_app('a', format($q$INSERT INTO policy_acknowledgements (tenant_id, version_id, document_id, employee_id)
  SELECT tenant_id, id, document_id, %L FROM policy_document_versions WHERE document_id = %L RETURNING 'ok'$q$, :asha, :doc)), 'error 23514', 'Asha, not asked, cannot acknowledge');
SELECT pg_temp.assert_eq(pg_temp.as_app('a', format('SELECT app.bound_user_in_policy_audience(id)::text FROM policy_document_versions WHERE document_id = %L', :doc)), 'false', 'Asha is not in the audience');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', format('SELECT app.bound_user_in_policy_audience(id)::text FROM policy_document_versions WHERE document_id = %L', :doc)), 'true', 'Ravi is');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format('SELECT app.policy_audience_names(id)::text FROM policy_document_versions WHERE document_id = %L', :doc)),
  format('[{"id": "%s", "name": "Pune"}]', '00000000-0000-7000-8000-0000000027b1'), 'the audience by name');
-- Departments and roles.
SELECT pg_temp.assert_eq(pg_temp.publish('00000000-0000-7000-8000-000000002702', 'departments', ARRAY['00000000-0000-7000-8000-0000000000a3']::uuid[], :today), '2', 'version 2 for Engineering');
SELECT pg_temp.assert_eq(pg_temp.asked(), 'ATS-000001', 'Asha in Engineering is asked');
SELECT pg_temp.assert_eq(pg_temp.publish('00000000-0000-7000-8000-000000002703', 'roles', ARRAY[:roleHr]::uuid[], :today), '3', 'version 3 for a role');
SELECT pg_temp.assert_eq(pg_temp.asked(), 'ATS-000271', 'Ravi, who holds the role, is asked');
SELECT pg_temp.assert_eq(pg_temp.publish('00000000-0000-7000-8000-000000002704', 'everyone', '{}', :today), '4', 'version 4 for everyone');
SELECT pg_temp.assert_eq(pg_temp.asked(), 'ATS-000001,ATS-000271', 'both are asked');

-- Effective dates: version 5 published ahead; version 4 stays in force until then.
SELECT pg_temp.assert_eq(pg_temp.publish('00000000-0000-7000-8000-000000002705', 'everyone', '{}', :today + 10), '5', 'version 5 takes effect in ten days');
SELECT pg_temp.assert_eq((SELECT version_number::text FROM app.policy_version_in_force(:doc, :today)), '4', 'version 4 is in force today');
SELECT pg_temp.assert_eq((SELECT version_number::text FROM app.policy_version_in_force(:doc, :today + 10)), '5', 'version 5 from its date');
SELECT pg_temp.assert_eq((SELECT version_number::text FROM app.policy_version_in_force(:doc, :today - 400)), '1', 'before any took effect, the first');
-- The options HR chooses from.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', $$SELECT (options->'branches') @> '[{"name": "Pune"}]' AND (options->'roles') @> '[{"name": "Policies HR test"}]' FROM app.policy_audience_options() options$$), 'true', 'HR reads the branches, departments and roles');
SELECT pg_temp.assert_eq(pg_temp.as_app('a', 'SELECT app.policy_audience_options()::text'), 'error 42501', 'an employee does not');

SELECT 'PASS 216_policy_audiences' AS result;
