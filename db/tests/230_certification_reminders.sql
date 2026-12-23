-- Migration 00212 (Z-41c2; KL-117; IMP-342): certification expiry reminders. The employee records
-- settings (area employee_records) keep the reminder days, 60 by default, changed by HR managing
-- records for all branches, versioned and lockable; app.certification_expiry_run, the worker's
-- only, reminds the employee once when an expiry is within those days and not past, and again
-- after the date changes. Red first: before 00212 none of this exists. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000230c1'''
\set uBr '''00000000-0000-7000-8000-0000000230c2'''
\set uAdm '''00000000-0000-7000-8000-0000000230c3'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'cr-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uBr, :A, 'cr-branch@tenant-a.example', 'Bala Branch', 'active'),
  (:uAdm, :A, 'cr-adm@tenant-a.example', 'Ada Admin', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000230d1', :A, 'cr_hr', 'Reminders HR', false, false),
  ('00000000-0000-7000-8000-0000000230d2', :A, 'cr_adm', 'Reminders admin', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000230d1', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000230d2', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000230e1', :A, :uHr, '00000000-0000-7000-8000-0000000230d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000230e2', :A, :uBr, '00000000-0000-7000-8000-0000000230d1', false, :uHr),
  ('00000000-0000-7000-8000-0000000230e3', :A, :uAdm, '00000000-0000-7000-8000-0000000230d2', true, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES
  (:A, '00000000-0000-7000-8000-0000000230e2', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:A, :uBr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now()),
  (:A, :uAdm, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set br '''2222222222222222222222222222222222222222222222222222222222222222'''
\set adm '''3333333333333333333333333333333333333333333333333333333333333333'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set setDays '$q$UPDATE employee_record_settings SET certification_reminder_days = %s RETURNING certification_reminder_days::text$q$'

-- 1. The setting: 60 by default, read by everyone, changed by all-branch records managers only.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT certification_reminder_days::text FROM employee_record_settings$q$), '60', 'everyone reads the default');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM policy_setting_versions WHERE tenant_id = :A AND area = 'employee_records'), '1', 'the first version');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:setDays, 30)), 'null', 'the employee changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format(:setDays, 30)), 'null', 'nor a branch-limited records manager');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:setDays, 0)), 'error 23514', 'at least a day');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:setDays, 366)), 'error 23514', 'at most a year');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:setDays, 30)), '30', 'HR for all branches changes it');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM policy_setting_versions WHERE tenant_id = :A AND area = 'employee_records'), '2', 'a new version');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('employee_records', 'Review in progress')$q$), 'locked', 'the admin locks the area');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:setDays, 45)), 'error ACB11', 'a locked setting does not change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('employee_records', 'Done')$q$), 'unlocked', 'unlocked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE employee_certifications SET expiry_reminded_on = '2026-01-01' RETURNING 1$q$), 'error 42501', 'nobody but the run marks a reminder');

-- 2. The run: once within the reminder days (30 now), not past, again after a new date.
INSERT INTO employee_certifications (id, tenant_id, employee_id, name, issuer, issued_on, expires_on, created_by, updated_by) VALUES
  ('00000000-0000-7000-8000-0000000230f1', :A, :asha, 'Cert soon', 'Issuer', '2025-01-01', '2027-02-10', :uHr, :uHr),
  ('00000000-0000-7000-8000-0000000230f2', :A, :asha, 'Cert past', 'Issuer', '2024-01-01', '2026-12-01', :uHr, :uHr),
  ('00000000-0000-7000-8000-0000000230f3', :A, :asha, 'Cert none', 'Issuer', '2024-01-01', NULL, :uHr, :uHr);
SELECT pg_temp.assert_eq(app.certification_expiry_run('2027-01-10')::text, '0', 'not 31 days before');
SELECT pg_temp.assert_eq(app.certification_expiry_run('2027-01-11')::text, '1', '30 days before, and never a past or open-ended one');
SELECT pg_temp.assert_eq(app.certification_expiry_run('2027-01-12')::text, '0', 'once');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM notifications n JOIN employees e ON e.user_id = n.recipient_user_id
  WHERE e.id = :asha AND n.notification_type = 'certification.expiring'), '1', 'Asha is reminded');
UPDATE employee_certifications SET expires_on = '2027-02-11' WHERE id = '00000000-0000-7000-8000-0000000230f1';
SELECT pg_temp.assert_eq((SELECT expiry_reminded_on IS NULL FROM employee_certifications WHERE id = '00000000-0000-7000-8000-0000000230f1')::text, 'true', 'a new date clears the reminder');
SELECT pg_temp.assert_eq(app.certification_expiry_run('2027-01-12')::text, '1', 'and the new date is reminded');
UPDATE employees SET status = 'exited', exit_date = '2027-01-12' WHERE id = :asha;
UPDATE employee_certifications SET expires_on = '2027-02-12' WHERE id = '00000000-0000-7000-8000-0000000230f1';
SELECT pg_temp.assert_eq(app.certification_expiry_run('2027-01-13')::text, '0', 'never someone who has left');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.certification_expiry_run(date)', 'EXECUTE')::text, 'false', 'the run is the worker''s only');
SELECT pg_temp.assert_eq(has_function_privilege('acube_worker', 'app.certification_expiry_run(date)', 'EXECUTE')::text, 'true', 'the worker runs it');
