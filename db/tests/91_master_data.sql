-- Migration 00067 (IMP-144, ORG-005, ORG-006): editable master lists and grades.
-- Values of the editable lists (banks, visa types, countries, family relations) are added,
-- renamed and hidden by all-branch organization.structure.manage holders only; never deleted;
-- labels unique per list ignoring case, hidden values included; each rename closes the old
-- label in master_value_labels (written by the database). The fixed lists take no values.
-- Grades: codes unique ignoring case, never deleted; a designation links a grade of its own
-- company that is active; a grade made inactive stays on the designations that have it.
-- Another company sees nothing. Red first: before 00067 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uHr '''00000000-0000-7000-8000-000000009101'''
\set uLtd '''00000000-0000-7000-8000-000000009102'''
\set desA '''00000000-0000-7000-8000-0000000000a4'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'md-hr@tenant-a.example', 'Master HR', 'active'),
  (:uLtd, :A, 'md-ltd@tenant-a.example', 'Branch HR', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000009110', :A, 'md_struct', 'Structure', false, false),
  ('00000000-0000-7000-8000-000000009111', :B, 'md_struct', 'Structure', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000009110', 'organization.structure.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000009110', 'organization.structure.view', 'use'),
  (:B, '00000000-0000-7000-8000-000000009111', 'organization.structure.manage', 'use'),
  (:B, '00000000-0000-7000-8000-000000009111', 'organization.structure.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000009112', :A, :uHr, '00000000-0000-7000-8000-000000009110', true, :uHr),
  ('00000000-0000-7000-8000-000000009113', :A, :uLtd, '00000000-0000-7000-8000-000000009110', false, :uHr),
  ('00000000-0000-7000-8000-000000009114', :B, '00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000009111', true, '00000000-0000-7000-8000-0000000000b1');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-000000009113', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uLtd, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- Runs a statement as a bound user (value_as rolls back; do_as commits).
CREATE FUNCTION pg_temp.value_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
CREATE FUNCTION pg_temp.do_as(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;

-- The list catalogue: four editable lists, five fixed ones (their values are the database's sets).
SELECT pg_temp.assert_eq((SELECT string_agg(list_key || ':' || editable, ',' ORDER BY position) FROM app.master_lists),
  'employee_statuses:false,separation_types:false,family_relations:true,document_types:false,banks:true,bank_account_types:false,visa_types:true,countries:true,helpdesk_categories:false',
  'the list catalogue');
SELECT pg_temp.assert_eq((SELECT string_agg(v ->> 'code', ',') FROM app.master_lists, jsonb_array_elements(fixed_values) v WHERE list_key = 'employee_statuses'),
  'probation,active,on_notice,exited', 'employee statuses are the employees CHECK set');
SELECT pg_temp.assert_eq((SELECT jsonb_array_length(fixed_values) FROM app.master_lists WHERE list_key = 'document_types'), '10', 'the ten document types');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.master_lists WHERE editable AND (fixed_values IS NOT NULL OR suggested IS NULL)), '0',
  'editable lists have suggestions and no fixed set');

-- No delete, no truncate.
SELECT pg_temp.assert_eq((SELECT string_agg(t || ':' || has_table_privilege('acube_app', t, 'DELETE') || has_table_privilege('acube_app', t, 'TRUNCATE'), ',' ORDER BY t)
  FROM unnest(ARRAY['master_values', 'master_value_labels', 'grades']) t), 'grades:falsefalse,master_value_labels:falsefalse,master_values:falsefalse',
  'acube_app never deletes values, labels or grades');
SELECT pg_temp.assert_eq((SELECT has_table_privilege('acube_app', 'master_value_labels', 'INSERT') OR has_table_privilege('acube_app', 'master_value_labels', 'UPDATE')),
  'false', 'only the database writes label history');

-- Add: all-branch structure managers only.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$INSERT INTO master_values (tenant_id, list_key, label) VALUES (app.current_tenant_id(), 'banks', 'Canara Bank') RETURNING label$q$),
  'error 42501', 'a user without the permission adds nothing');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), $q$INSERT INTO master_values (tenant_id, list_key, label) VALUES (app.current_tenant_id(), 'banks', 'Canara Bank') RETURNING label$q$),
  'error 42501', 'a branch-limited manager adds nothing');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$INSERT INTO master_values (tenant_id, list_key, label) VALUES (app.current_tenant_id(), 'employee_statuses', 'Intern') RETURNING label$q$),
  'error 23514', 'a fixed list takes no values');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$INSERT INTO master_values (tenant_id, list_key, label) VALUES (app.current_tenant_id(), 'banks', repeat('x', 81)) RETURNING label$q$),
  'error 23514', 'a label has at most 80 characters');
SELECT pg_temp.do_as(repeat('1', 64), $q$INSERT INTO master_values (id, tenant_id, list_key, label) VALUES ('00000000-0000-7000-8000-000000009120', app.current_tenant_id(), 'banks', 'Canara Bank') RETURNING label$q$);
SELECT pg_temp.assert_eq((SELECT created_by_user_id::text || ' ' || active FROM master_values WHERE id = '00000000-0000-7000-8000-000000009120'),
  '00000000-0000-7000-8000-000000009101 true', 'the adder is stamped; a new value is active');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$INSERT INTO master_values (tenant_id, list_key, label) VALUES (app.current_tenant_id(), 'banks', 'CANARA bank') RETURNING label$q$),
  'error 23505', 'labels are unique per list, ignoring case');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$INSERT INTO master_values (tenant_id, list_key, label) VALUES (app.current_tenant_id(), 'countries', 'Canara Bank') RETURNING list_key$q$),
  'countries', 'the same label in another list is fine');
SELECT pg_temp.assert_eq((SELECT label || ' ' || (valid_to IS NULL) FROM master_value_labels WHERE value_id = '00000000-0000-7000-8000-000000009120'),
  'Canara Bank true', 'the first label opens its history');

-- Rename: history kept; the old label stays taken.
SELECT pg_temp.do_as(repeat('1', 64), $q$UPDATE master_values SET label = 'Canara Bank Ltd' WHERE id = '00000000-0000-7000-8000-000000009120' RETURNING label$q$);
SELECT pg_temp.assert_eq((SELECT string_agg(label || ':' || (valid_to IS NULL) || ':' || coalesce(changed_by_user_id::text, '-'), ',' ORDER BY valid_from, label)
  FROM master_value_labels WHERE value_id = '00000000-0000-7000-8000-000000009120'),
  'Canara Bank:false:00000000-0000-7000-8000-000000009101,Canara Bank Ltd:true:00000000-0000-7000-8000-000000009101', 'a rename closes the old label and opens the new one');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$UPDATE master_values SET list_key = 'countries' WHERE id = '00000000-0000-7000-8000-000000009120' RETURNING label$q$),
  'error 42501', 'a value never moves to another list');
-- A clock stepped back never closes a label before it began (Codex, IMP-144): the current label
-- is made to start tomorrow, then renamed now.
UPDATE master_value_labels SET valid_from = now() + interval '1 day' WHERE value_id = '00000000-0000-7000-8000-000000009120' AND valid_to IS NULL;
SELECT pg_temp.do_as(repeat('1', 64), $q$UPDATE master_values SET label = 'Canara Bank Limited' WHERE id = '00000000-0000-7000-8000-000000009120' RETURNING label$q$);
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM master_value_labels WHERE value_id = '00000000-0000-7000-8000-000000009120' AND valid_to < valid_from), '0',
  'history stays in order when the clock is behind the current label');
SELECT pg_temp.do_as(repeat('1', 64), $q$UPDATE master_values SET label = 'Canara Bank Ltd' WHERE id = '00000000-0000-7000-8000-000000009120' RETURNING label$q$);
-- Hide: the value stays, inactive.
SELECT pg_temp.do_as(repeat('1', 64), $q$UPDATE master_values SET active = false WHERE id = '00000000-0000-7000-8000-000000009120' RETURNING label$q$);
SELECT pg_temp.assert_eq((SELECT active::text FROM master_values WHERE id = '00000000-0000-7000-8000-000000009120'), 'false', 'hidden, not deleted');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$INSERT INTO master_values (tenant_id, list_key, label) VALUES (app.current_tenant_id(), 'banks', 'canara bank ltd') RETURNING label$q$),
  'error 23505', 'a hidden value''s label stays taken');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$DELETE FROM master_values RETURNING label$q$), 'error 42501', 'no delete');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), $q$UPDATE master_values SET active = true WHERE id = '00000000-0000-7000-8000-000000009120' RETURNING label$q$),
  NULL, 'a branch-limited manager changes nothing (no row is theirs to update)');

-- Tenant isolation: tenant B sees and changes nothing of tenant A.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT count(*)::text FROM master_values$q$), '0', 'tenant B lists nothing of tenant A');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT count(*)::text FROM master_value_labels$q$), '0', 'nor its label history');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$UPDATE master_values SET label = 'Taken' WHERE id = '00000000-0000-7000-8000-000000009120' RETURNING label$q$),
  NULL, 'tenant B updates no row of tenant A');

-- Grades.
SELECT pg_temp.do_as(repeat('1', 64), $q$INSERT INTO grades (id, tenant_id, code, name, level) VALUES ('00000000-0000-7000-8000-000000009130', app.current_tenant_id(), 'G1', 'Associate', 1) RETURNING code$q$);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$INSERT INTO grades (tenant_id, code, name, level) VALUES (app.current_tenant_id(), 'g1', 'Again', 2) RETURNING code$q$),
  'error 23505', 'grade codes are unique, ignoring case');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), $q$INSERT INTO grades (tenant_id, code, name, level) VALUES (app.current_tenant_id(), 'G2', 'Engineer', 2) RETURNING code$q$),
  'error 42501', 'a branch-limited manager adds no grade');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$DELETE FROM grades RETURNING code$q$), 'error 42501', 'grades are never deleted');
SELECT pg_temp.do_as(repeat('b', 64), $q$INSERT INTO grades (id, tenant_id, code, name, level) VALUES ('00000000-0000-7000-8000-000000009131', app.current_tenant_id(), 'G1', 'Associate', 1) RETURNING code$q$);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$UPDATE designations SET grade_id = '00000000-0000-7000-8000-000000009131' WHERE id = %L RETURNING grade_id::text$q$, :desA)),
  'error 23503', 'another company''s grade cannot be linked');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('2', 64), format($q$UPDATE designations SET grade_id = '00000000-0000-7000-8000-000000009130' WHERE id = %L RETURNING grade_id::text$q$, :desA)),
  'error 42501', 'a branch-limited manager links no grade');
SELECT pg_temp.do_as(repeat('1', 64), format($q$UPDATE designations SET grade_id = '00000000-0000-7000-8000-000000009130' WHERE id = %L RETURNING grade_id::text$q$, :desA));
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$SELECT string_agg(grade_id::text || ':' || people, ',') FROM app.grade_headcounts()$q$),
  '00000000-0000-7000-8000-000000009130:0', 'no one holds a position yet');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$SELECT count(*)::text FROM app.grade_headcounts()$q$), '0', 'headcounts need organization.structure.view');
-- People in employment are counted (on notice included, as the headcount report does); exited people are not (Codex, IMP-144).
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status, exit_date) VALUES
  ('00000000-0000-7000-8000-000000009140', :A, 'ATS-009140', 'Nila', 'Notice', 'nila.notice@tenant-a.example', current_date - 100, 'on_notice', NULL),
  ('00000000-0000-7000-8000-000000009141', :A, 'ATS-009141', 'Ezhil', 'Exited', 'ezhil.exited@tenant-a.example', current_date - 200, 'exited', current_date - 10);
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
SELECT :A, e, current_date - 30, '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', :desA
  FROM unnest(ARRAY['00000000-0000-7000-8000-000000009140', '00000000-0000-7000-8000-000000009141']::uuid[]) e;
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$SELECT string_agg(grade_id::text || ':' || people, ',') FROM app.grade_headcounts()$q$),
  '00000000-0000-7000-8000-000000009130:1', 'an employee on notice is counted; an exited one is not');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT string_agg(grade_id::text || ':' || people, ',') FROM app.grade_headcounts()$q$),
  '00000000-0000-7000-8000-000000009131:0', 'tenant B counts its own grades only');
-- An inactive grade stays where it is but is not linked anew.
SELECT pg_temp.do_as(repeat('1', 64), $q$UPDATE grades SET status = 'inactive' WHERE id = '00000000-0000-7000-8000-000000009130' RETURNING code$q$);
SELECT pg_temp.assert_eq((SELECT grade_id::text FROM designations WHERE id = :desA), '00000000-0000-7000-8000-000000009130', 'an inactive grade stays on its designations');
SELECT pg_temp.do_as(repeat('1', 64), format($q$UPDATE designations SET grade_id = NULL WHERE id = %L RETURNING id::text$q$, :desA));
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), format($q$UPDATE designations SET grade_id = '00000000-0000-7000-8000-000000009130' WHERE id = %L RETURNING grade_id::text$q$, :desA)),
  'error 23514', 'an inactive grade is not linked anew');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$UPDATE designations SET name = name || ' I' RETURNING name$q$), 'Engineer I', 'other designation changes need no grade');

-- Help desk routing: the handlers of each queue, for structure viewers only.
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$SELECT count(*)::text FROM app.helpdesk_queue_handlers()$q$), '0', 'no handlers in the fixtures');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('a', 64), $q$SELECT count(*)::text FROM app.helpdesk_queue_handlers()$q$), '0', 'nothing without the view permission');
-- The holders of a queue's handle permission, all-branch or not; another company sees none; a
-- revoked assignment (its row deleted) is no longer a handler (Codex, IMP-144).
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000009115', :A, 'md_it', 'IT desk', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000009115', 'helpdesk.it.handle', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000009116', :A, :uHr, '00000000-0000-7000-8000-000000009115', true, :uHr),
  ('00000000-0000-7000-8000-000000009117', :A, :uLtd, '00000000-0000-7000-8000-000000009115', false, :uHr);
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$SELECT string_agg(queue || ':' || display_name || ':' || all_branches, ',') FROM app.helpdesk_queue_handlers()$q$),
  'it:Branch HR:false,it:Master HR:true', 'each queue''s handlers, with their branch reach');
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('b', 64), $q$SELECT count(*)::text FROM app.helpdesk_queue_handlers()$q$), '0', 'tenant B sees no handler of tenant A');
DELETE FROM user_roles WHERE id = '00000000-0000-7000-8000-000000009117';
SELECT pg_temp.assert_eq(pg_temp.value_as(repeat('1', 64), $q$SELECT string_agg(queue || ':' || display_name || ':' || all_branches, ',') FROM app.helpdesk_queue_handlers()$q$),
  'it:Master HR:true', 'a revoked assignment is no longer a handler');