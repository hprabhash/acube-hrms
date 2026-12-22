-- Migration 00197 (Z-38a; owner decision D-29 (1), (2), (6); KL-151): policy acknowledgement due
-- dates. Each version that asks for acknowledgement has a due date, 14 days after publishing unless
-- HR chooses one (the policies settings keep the days and the two reminder days, 7 and 1). The worker
-- reminds the people still waiting 7 days and 1 day before, once each, and on the due date tells
-- their managers and HR, once. An org admin's lock on the policies area also stops publishing. A
-- manager reads which of their reports are waiting. Red first: before 00197 none of this exists.
-- Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uAsha '''00000000-0000-7000-8000-0000000000a1'''
\set uHr '''00000000-0000-7000-8000-0000000026c1'''
\set uAdm '''00000000-0000-7000-8000-0000000026c3'''
\set uRavi '''00000000-0000-7000-8000-0000000026c4'''
\set ravi '''00000000-0000-7000-8000-0000000026f1'''
\set doc '''00000000-0000-7000-8000-0000000026d7'''
\set plain '''00000000-0000-7000-8000-0000000026d8'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'due-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uAdm, :A, 'due-admin@tenant-a.example', 'Arun Admin', 'active'),
  (:uRavi, :A, 'due-ravi@tenant-a.example', 'Ravi K', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:ravi, :A, :uRavi, 'ATS-000261', 'Ravi', 'K', '2025-01-06', 'active');
-- Ravi reports to Asha.
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :ravi, '2025-01-06', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :asha);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000026e1', :A, 'due_hr_test', 'Policies HR test', false, false),
  ('00000000-0000-7000-8000-0000000026e3', :A, 'due_admin_test', 'Policies admin test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000026e1', 'policies.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000026e3', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000026a1', :A, :uHr, '00000000-0000-7000-8000-0000000026e1', true, :uHr),
  ('00000000-0000-7000-8000-0000000026a3', :A, :uAdm, '00000000-0000-7000-8000-0000000026e3', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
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
-- A ready policy file uploaded by HR (%s id).
CREATE FUNCTION pg_temp.file(p uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, uploaded_by_user_id, status)
  VALUES (p, '00000000-0000-7000-8000-00000000000a', 'tenants/00000000-0000-7000-8000-00000000000a/policy_document/' || p, 'policy_document',
          'handbook.pdf', 'application/pdf', 2048, sha256('x'), '00000000-0000-7000-8000-0000000026c1', 'ready')
$$;
-- HR publishes file f on document d, with a due date (or none): the due date given, or the error.
CREATE FUNCTION pg_temp.publish(d uuid, f uuid, due date) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_app('1', format($q$INSERT INTO policy_document_versions (tenant_id, document_id, file_id, effective_from, due_on)
    VALUES ('00000000-0000-7000-8000-00000000000a', %L, %L, current_date, %L) RETURNING coalesce(due_on::text, 'none')$q$, d, f, due))
$$;
CREATE FUNCTION pg_temp.told(u uuid, t text) RETURNS text LANGUAGE sql AS $$
  SELECT count(*)::text FROM notifications WHERE recipient_user_id = u AND notification_type = t
$$;

\set today 'app.company_today(''00000000-0000-7000-8000-00000000000a'')'

-- The settings.
SELECT pg_temp.assert_eq((SELECT acknowledgement_days || ',' || reminder_first_days || ',' || reminder_last_days FROM policy_settings WHERE tenant_id = :A),
  '14,7,1', 'due 14 days after publishing; reminders 7 days and 1 day before');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'UPDATE policy_settings SET reminder_first_days = 1, reminder_last_days = 7 RETURNING 1'), 'error 23514', 'the first reminder comes before the last');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'UPDATE policy_settings SET acknowledgement_days = 0 RETURNING 1'), 'error 23514', 'a due date is at least a day away');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'UPDATE policy_settings SET reminder_last_days = 0 RETURNING reminder_last_days::text'), '0', 'a reminder can be turned off');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'UPDATE policy_settings SET reminder_last_days = 1 RETURNING reminder_last_days::text'), '1', 'and on again');

INSERT INTO policy_documents (id, tenant_id, title, category, acknowledgement_required) VALUES
  (:doc, :A, 'Code of conduct', 'policy', true),
  (:plain, :A, 'Holiday list', 'other', false);
SELECT pg_temp.file('00000000-0000-7000-8000-000000002601'), pg_temp.file('00000000-0000-7000-8000-000000002602'),
       pg_temp.file('00000000-0000-7000-8000-000000002603'), pg_temp.file('00000000-0000-7000-8000-000000002604');

-- Due dates.
SELECT pg_temp.assert_eq(pg_temp.publish(:plain, '00000000-0000-7000-8000-000000002601', NULL), 'none', 'a document asking for no acknowledgement has no due date');
SELECT pg_temp.assert_eq(pg_temp.publish(:plain, '00000000-0000-7000-8000-000000002602', :today + 5), 'error 23514', 'nor can one be given');
SELECT pg_temp.assert_eq(pg_temp.publish(:doc, '00000000-0000-7000-8000-000000002602', :today - 1), 'error 23514', 'a due date is not in the past');
SELECT pg_temp.assert_eq(pg_temp.publish(:doc, '00000000-0000-7000-8000-000000002602', :today + 400), 'error 23514', 'nor more than a year away');

-- The lock stops publishing too (D-29 (6)).
SELECT pg_temp.assert_eq(pg_temp.as_app('3', $$SELECT app.lock_policy_setting('policies', 'Year-end review')$$) NOT LIKE 'error%', true, 'the org admin locks the policies area');
SELECT pg_temp.assert_eq(pg_temp.publish(:doc, '00000000-0000-7000-8000-000000002602', NULL), 'error ACB11', 'and no version is published while it is locked');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', $$SELECT app.unlock_policy_setting('policies', 'Done')$$) NOT LIKE 'error%', true, 'unlocked');
SELECT pg_temp.assert_eq(pg_temp.publish(:doc, '00000000-0000-7000-8000-000000002602', NULL), (:today + 14)::text, 'by default due 14 days after publishing');

-- Asha acknowledges; Ravi does not.
SELECT pg_temp.assert_eq(pg_temp.as_app('a', format($q$INSERT INTO policy_acknowledgements (tenant_id, version_id, document_id, employee_id)
  SELECT tenant_id, id, document_id, %L FROM policy_document_versions WHERE document_id = %L RETURNING 'ok'$q$, :asha, :doc)), 'ok', 'Asha acknowledges');

-- Reminders: 7 days and 1 day before, once each, to those still waiting.
SELECT pg_temp.assert_eq(app.policy_reminder_run(:today + 6)::text, '0', 'nothing a week and a day before');
SELECT pg_temp.assert_eq(app.policy_reminder_run(:today + 7)::text, '1', 'a week before: one reminder round');
SELECT pg_temp.assert_eq(pg_temp.told(:uRavi, 'policy.due_soon'), '1', 'Ravi is reminded');
SELECT pg_temp.assert_eq(pg_temp.told(:uAsha, 'policy.due_soon'), '0', 'Asha, who acknowledged, is not');
SELECT pg_temp.assert_eq(app.policy_reminder_run(:today + 8)::text, '0', 'once');
SELECT pg_temp.assert_eq(app.policy_reminder_run(:today + 13)::text, '1', 'the day before: the last reminder');
SELECT pg_temp.assert_eq(pg_temp.told(:uRavi, 'policy.due_soon'), '2', 'Ravi is reminded again');
-- On the due date: his manager and HR are told, once.
SELECT pg_temp.assert_eq(app.policy_reminder_run(:today + 14)::text, '1', 'the due date: overdue notices');
SELECT pg_temp.assert_eq(pg_temp.told(:uAsha, 'policy.overdue_team'), '1', 'Asha, his manager, is told');
SELECT pg_temp.assert_eq(pg_temp.told(:uHr, 'policy.overdue'), '1', 'HR is told');
SELECT pg_temp.assert_eq(pg_temp.told(:uRavi, 'policy.overdue_team'), '0', 'Ravi manages nobody waiting');
SELECT pg_temp.assert_eq(app.policy_reminder_run(:today + 15)::text, '0', 'once');

-- A manager reads which reports are waiting.
SELECT pg_temp.assert_eq(pg_temp.as_app('a', format($q$SELECT string_agg(employee_code || ':' || title || ':' || due_on, ',') FROM app.team_policy_status() WHERE employee_id = %L$q$, :ravi)),
  'ATS-000261:Code of conduct:' || (:today + 14), 'Asha sees Ravi waiting on the code of conduct, due in 14 days');
SELECT pg_temp.assert_eq(pg_temp.as_app('4', 'SELECT count(*)::text FROM app.team_policy_status()'), '0', 'Ravi manages nobody');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'SELECT count(*)::text FROM app.team_policy_status()'), '0', 'HR is no one''s manager here');
SELECT pg_temp.assert_eq(pg_temp.as_app('a', 'SELECT app.policy_reminder_run(current_date)::text'), 'error 42501', 'only the worker runs the reminders');

SELECT 'PASS 215_policy_due_dates' AS result;
