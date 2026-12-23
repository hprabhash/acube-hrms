-- Migration 00213 (Z-41d; KL-117; IMP-343): passport and visas. The person and HR managing their
-- records write them; records viewers read them; the manager and colleagues never see them. HR,
-- never the person, verifies the passport, and any change clears it; a copy is one of the person's
-- own documents; only the run marks a reminder, once for each expiry date within the travel
-- reminder days. Red first: before 00213 none of this exists. Fictional data only.
-- 00228 (Z-91b): the visa column valid_until is renamed valid_to (schema naming rule, test 01).
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000231c1'''
\set uView '''00000000-0000-7000-8000-0000000231c2'''
\set uMgr '''00000000-0000-7000-8000-0000000231c3'''
\set mohan '''00000000-0000-7000-8000-0000000231f1'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'pv-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uView, :A, 'pv-view@tenant-a.example', 'Vani Viewer', 'active'),
  (:uMgr, :A, 'pv-mohan@tenant-a.example', 'Mohan M', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:mohan, :A, :uMgr, 'ATS-000311', 'Mohan', 'M', '2024-01-08', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :asha, '2026-01-05', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', :mohan),
  (:A, :mohan, '2024-01-08', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4', NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000231d1', :A, 'pv_hr', 'Passport HR', false, false),
  ('00000000-0000-7000-8000-0000000231d2', :A, 'pv_view', 'Passport viewer', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000231d1', 'employees.records.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000231d2', 'employees.records.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000231e1', :A, :uHr, '00000000-0000-7000-8000-0000000231d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000231e2', :A, :uView, '00000000-0000-7000-8000-0000000231d2', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uView, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMgr, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set vw '''2222222222222222222222222222222222222222222222222222222222222222'''
\set mgr '''3333333333333333333333333333333333333333333333333333333333333333'''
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
\set addPassport '$q$INSERT INTO employee_passports (tenant_id, employee_id, number_ciphertext, number_last4, name_on_passport, place_of_issue, issued_on, expires_on, ecr_status, created_by, updated_by) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', ''\x01''::bytea, ''9173'', ''Asha A'', ''Chennai'', ''2019-06-18'', %L, ''ecnr'', app.current_user_id(), app.current_user_id()) RETURNING number_last4$q$'
\set addVisa '$q$INSERT INTO employee_visas (tenant_id, employee_id, country, visa_type, valid_from, valid_to, entries, created_by, updated_by) VALUES (''00000000-0000-7000-8000-00000000000a'', ''00000000-0000-7000-8000-0000000000a5'', %L, ''B1/B2'', ''2025-08-14'', %L, ''multiple'', app.current_user_id(), app.current_user_id()) RETURNING country$q$'

-- 1. Writers: the person and HR; not a viewer or the manager.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:addPassport, '2029-06-17')), 'error 42501', 'the manager writes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:vw, format(:addPassport, '2029-06-17')), 'error 42501', 'nor a viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:addPassport, '2019-06-18')), 'error 23514', 'valid until after the issue date');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:addPassport, '2029-06-17')), '9173', 'the person adds their passport');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:addPassport, '2030-06-17')), 'error 23505', 'one passport each');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:addVisa, 'United States', '2035-08-13')), 'United States', 'HR adds a visa');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format(:addVisa, 'Germany', '2024-01-01')), 'error 23514', 'a visa ends on or after it starts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$INSERT INTO employee_visas (tenant_id, employee_id, country, visa_type, valid_from, valid_to, entries, created_by, updated_by) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', 'Japan', 'Visitor', '2026-01-01', '2026-12-31', 'triple', app.current_user_id(), app.current_user_id()) RETURNING 1$q$), 'error 23514', 'single, double or multiple entries');

-- 2. Readers: the person, viewers and HR; never the manager.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT count(*)::text FROM employee_passports$q$), '0', 'the manager sees no passport');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT count(*)::text FROM employee_visas$q$), '0', 'nor visas');
SELECT pg_temp.assert_eq(pg_temp.as_app(:vw, $q$SELECT count(*)::text FROM employee_visas$q$), '1', 'a viewer reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT number_last4 FROM employee_passports$q$), '9173', 'the person reads theirs');

-- 3. Verifying: HR, never the person or a viewer; a change clears it; only the function sets it.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, format($q$SELECT app.verify_passport(%L)$q$, :asha)), 'forbidden', 'not the person');
SELECT pg_temp.assert_eq(pg_temp.as_app(:vw, format($q$SELECT app.verify_passport(%L)$q$, :asha)), 'forbidden', 'not a viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$SELECT app.verify_passport(%L)$q$, :asha)), 'not_found', 'the manager does not see it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT app.verify_passport(%L)$q$, :asha)), 'ok', 'HR verifies it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT app.verify_passport(%L)$q$, :asha)), 'unchanged', 'once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE employee_passports SET verified_by = app.current_user_id() RETURNING 1$q$), 'error 42501', 'nobody sets it directly');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE employee_passports SET place_of_issue = 'Madurai', updated_by = app.current_user_id() RETURNING (verified_by IS NULL)::text || version$q$), 'true2', 'a change clears it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE employee_passports SET document_id = '00000000-0000-7000-8000-0000000231a9', updated_by = app.current_user_id() RETURNING 1$q$), 'error 23503', 'a copy is one of the person''s own documents');

-- 4. The reminder: 60 days before by default; once; again after a new date; only the run marks it.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT travel_reminder_days::text FROM employee_record_settings$q$), '60', 'the default');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE employee_visas SET expiry_reminded_on = '2026-01-01' RETURNING 1$q$), 'error 42501', 'only the run marks a reminder');
SELECT pg_temp.assert_eq(app.travel_expiry_run('2029-04-17')::text, '0', 'not 61 days before');
SELECT pg_temp.assert_eq(app.travel_expiry_run('2029-04-18')::text, '1', 'the passport 60 days before');
SELECT pg_temp.assert_eq(app.travel_expiry_run('2035-06-14')::text, '1', 'a visa 60 days before');
SELECT pg_temp.assert_eq(app.travel_expiry_run('2035-06-15')::text, '0', 'once');
SELECT pg_temp.assert_eq((SELECT string_agg(n.notification_type, ',' ORDER BY n.notification_type) FROM notifications n JOIN employees e ON e.user_id = n.recipient_user_id
  WHERE e.id = :asha AND n.notification_type IN ('passport.expiring', 'visa.expiring')), 'passport.expiring,visa.expiring', 'Asha is reminded of both');
UPDATE employee_passports SET expires_on = '2029-06-18' WHERE employee_id = :asha;
SELECT pg_temp.assert_eq(app.travel_expiry_run('2029-04-20')::text, '1', 'a new date is reminded again');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.travel_expiry_run(date)', 'EXECUTE')::text, 'false', 'the run is the worker''s only');
