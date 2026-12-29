-- Migration 00055 (IMP-124; HR-010, HR-011, AUTH-013): exits. An employee resigns with their
-- manager's approval step; the step's approver accepts (perhaps proposing another last working
-- day); HR covering the employee confirms the type, final LWD and waiver, or starts an exit
-- directly; confirming puts the employee on notice with the final LWD as their exit date; four
-- teams clear in parallel, each only its own item, never the leaver; the interview is HR's only;
-- the company's exit settings are written by all-branch exit managers. After the final LWD the
-- user no longer signs in and their sessions end, both audited. Red first: before 00055 none of
-- this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uAsha '''00000000-0000-7000-8000-0000000000a1'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set eng '''00000000-0000-7000-8000-0000000000a3'''
\set desig '''00000000-0000-7000-8000-0000000000a4'''
\set cbe '''00000000-0000-7000-8000-0000000020c1'''
\set uHr '''00000000-0000-7000-8000-0000000020a1'''
\set uLim '''00000000-0000-7000-8000-0000000020a2'''
\set uIt '''00000000-0000-7000-8000-0000000020a3'''
\set uFin '''00000000-0000-7000-8000-0000000020a4'''
\set uRavi '''00000000-0000-7000-8000-0000000020a5'''
\set uSam '''00000000-0000-7000-8000-0000000020a6'''
\set ravi '''00000000-0000-7000-8000-0000000020b1'''
\set meera '''00000000-0000-7000-8000-0000000020b2'''
\set sam '''00000000-0000-7000-8000-0000000020b3'''
\set case1 '''00000000-0000-7000-8000-0000000020f1'''

-- Rule 1 and rule 10: the permissions and the audit names.
SELECT pg_temp.assert_eq((SELECT string_agg(code || ' ' || scope || ' ' || delegation_policy || ' ' || sensitive, ',' ORDER BY code) FROM app.permission_codes WHERE code LIKE 'exits.%'),
  'exits.clear.finance tenant admin_assignable false,exits.clear.it tenant admin_assignable false,exits.manage tenant admin_assignable true',
  'exit codes: manage is sensitive (it ends employment and access and reads the interview)');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || permission_code || ':' || grant_kind, ',' ORDER BY role_key, permission_code) FROM app.default_role_permissions WHERE permission_code LIKE 'exits.%'),
  'hr:exits.manage:use,it_admin:exits.clear.it:use,org_admin:exits.clear.finance:may_assign,org_admin:exits.clear.it:may_assign,org_admin:exits.manage:may_assign,payroll:exits.clear.finance:use',
  'hr manages, IT and payroll clear; org_admin may assign each');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'exit.%'),
  'exit.accepted,exit.asset_recovery_added,exit.asset_recovery_withdrawn,exit.cancelled,exit.clearance_updated,exit.closed,exit.confirmed,exit.interview_saved,exit.interview_viewed,exit.letter_downloaded,exit.resigned,exit.settings_updated,exit.settled,exit.settling,exit.started,exit.withdrawn',
  'every write is audited, and reading the interview (00058 adds the settlement''s moves and the letters, 00283 the asset recoveries)');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.database_audit_actions WHERE action LIKE 'auth.%exited'),
  'auth.session_ended_exited,auth.sign_in_refused_exited', 'the end of access is recorded by the database only');

-- Fixtures: a manager (Asha), HR for every branch and for Coimbatore only, IT and finance
-- clearers, Ravi (reports to Asha, has an account), Meera (Coimbatore, no account) and Sam
-- (no manager, has an account).
INSERT INTO branches (id, tenant_id, code, name) VALUES (:cbe, :A, 'CBE', 'Coimbatore');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'ex-hr@tenant-a.example', 'HR', 'active'),
  (:uLim, :A, 'ex-lim@tenant-a.example', 'Branch HR', 'active'),
  (:uIt, :A, 'ex-it@tenant-a.example', 'IT', 'active'),
  (:uFin, :A, 'ex-fin@tenant-a.example', 'Finance', 'active'),
  (:uRavi, :A, 'ex-ravi@tenant-a.example', 'Ravi', 'active'),
  (:uSam, :A, 'ex-sam@tenant-a.example', 'Sam', 'active');
INSERT INTO password_credentials (user_id, tenant_id, password_hash) VALUES (:uRavi, :A, '$argon2id$synthetic-ravi');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:ravi, :A, :uRavi, 'ATS-000002', 'Ravi', 'Kumar', '2025-01-06', 'active'),
  (:meera, :A, NULL, 'ATS-000003', 'Meera', 'Nair', '2024-03-01', 'active'),
  (:sam, :A, :uSam, 'ATS-000004', 'Sam', 'Joseph', '2026-06-01', 'probation');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :asha, '2026-01-05', :hq, :eng, :desig, NULL),
  (:A, :ravi, '2025-01-06', :hq, :eng, :desig, :asha),
  (:A, :meera, '2024-03-01', :cbe, :eng, :desig, NULL),
  (:A, :sam, '2026-06-01', :hq, :eng, :desig, NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000020d1', :A, 'ex_manage', 'Exits manage', false, false),
  ('00000000-0000-7000-8000-0000000020d2', :A, 'ex_it', 'Exits IT', false, false),
  ('00000000-0000-7000-8000-0000000020d3', :A, 'ex_fin', 'Exits finance', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000020d1', 'exits.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000020d2', 'exits.clear.it', 'use'),
  (:A, '00000000-0000-7000-8000-0000000020d3', 'exits.clear.finance', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000020e1', :A, :uHr, '00000000-0000-7000-8000-0000000020d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000020e2', :A, :uLim, '00000000-0000-7000-8000-0000000020d1', false, :uHr),
  ('00000000-0000-7000-8000-0000000020e3', :A, :uIt, '00000000-0000-7000-8000-0000000020d2', true, :uHr),
  ('00000000-0000-7000-8000-0000000020e4', :A, :uFin, '00000000-0000-7000-8000-0000000020d3', true, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000020e2', :cbe);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uLim, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uIt, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uFin, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRavi, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uSam, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set mgr '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set other '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set lim '''2222222222222222222222222222222222222222222222222222222222222222'''
\set it '''3333333333333333333333333333333333333333333333333333333333333333'''
\set fin '''4444444444444444444444444444444444444444444444444444444444444444'''
\set emp '''5555555555555555555555555555555555555555555555555555555555555555'''
\set samt '''6666666666666666666666666666666666666666666666666666666666666666'''
SELECT app.company_today(:A) AS today \gset

-- Rule 2: an exit date only for someone on notice or exited; an exited person always has one.
SELECT pg_temp.assert_fails(format($$UPDATE employees SET exit_date = %L WHERE id = %L$$, :'today', :meera), '23514', 'no exit date while active');
SELECT pg_temp.assert_fails(format($$UPDATE employees SET status = 'exited' WHERE id = %L$$, :meera), '23514', 'an exited person has an exit date');

-- Rule 4: Ravi resigns, with his manager's step.
SELECT pg_temp.as_app(:emp, format($q$INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id) VALUES (%L, 'exit.resignation', %L, %L) RETURNING id::text$q$, :A, :case1, :uRavi)) AS req \gset
SELECT pg_temp.as_app(:emp, format($q$INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES (%L, %L, 1, %L) RETURNING id::text$q$, :A, :'req', :uAsha)) AS step \gset
\set resign '$q$INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd, recovery_consent, approval_request_id, status %s) VALUES (%L, %L, %L, %L, ''Career growth'', %L::date + %s, %L::date + 60, 60, %L::date + %s + 60, true, %L, ''submitted'' %s) RETURNING status$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:resign, ', final_lwd', :case1, :A, :ravi, 'resignation', :'today', 0, :'today', :'today', 0, :'req', ', ' || quote_literal(:'today'))), 'error 23514', 'HR sets the final terms, not the employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:resign, '', :case1, :A, :ravi, 'termination', :'today', 0, :'today', :'today', 0, :'req', '')), 'error 23514', 'an employee only resigns');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:resign, '', :case1, :A, :ravi, 'resignation', :'today', -1, :'today', :'today', -1, :'req', '')), 'error 23514', 'submitted today');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:resign, '', :case1, :A, :meera, 'resignation', :'today', 0, :'today', :'today', 0, NULL, '')), 'error 42501', 'not for someone else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:resign, '', :case1, :A, :ravi, 'resignation', :'today', 0, :'today', :'today', 0, :'req', '')), 'submitted', 'Ravi resigns');
SELECT pg_temp.assert_eq((SELECT created_by::text || ' ' || updated_by::text || ' ' || version FROM exit_cases WHERE id = :case1), :uRavi || ' ' || :uRavi || ' 1', 'who is stamped');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:resign, '', '00000000-0000-7000-8000-0000000020f2', :A, :ravi, 'resignation', :'today', 0, :'today', :'today', 0, NULL, '')), 'error 23505', 'one open exit per employee');

-- Rule 8: who reads it.
\set count '$q$SELECT count(*)::text FROM exit_cases WHERE id = %L$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:count, :case1)), '1', 'the employee reads their own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:count, :case1)), '1', 'their manager reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:count, :case1)), '1', 'HR covering the employee reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:count, :case1)), '0', 'HR for another branch does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:count, :case1)), '0', 'clearers see a case only once confirmed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format(:count, :case1)), '0', 'another company sees nothing');
-- What only exit managers and the employee read (Codex review of IMP-124): the reason, the note,
-- the consent, the buyout request, the shortfall and the waiver are not readable from the table at
-- all; app.exit_case_private serves them to those two only. A manager reads the rest.
SELECT pg_temp.assert_eq((SELECT string_agg(c, ',' ORDER BY c) FROM unnest(ARRAY['reason', 'note', 'recovery_consent', 'buyout_requested', 'shortfall_days', 'waived_days', 'waiver_reason', 'cancel_reason']) c
  WHERE has_column_privilege('acube_app', 'exit_cases', c, 'SELECT')), NULL::text, 'private columns acube_app reads directly');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$SELECT reason FROM exit_cases WHERE id = %L$q$, :case1)), 'error 42501', 'the manager does not read the reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$SELECT recovery_consent::text FROM exit_cases WHERE id = %L$q$, :case1)), 'error 42501', 'nor the consent');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$SELECT status || ' ' || separation_type || ' ' || (requested_lwd - submitted_on) FROM exit_cases WHERE id = %L$q$, :case1)), 'submitted resignation 60', 'the manager reads the type, status and dates');
\set private '$q$SELECT count(*)::text FROM app.exit_case_private(%L)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:private, :case1)), '0', 'the private fields are not the manager''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:private, :case1)), '0', 'nor a clearer''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format(:private, :case1)), '0', 'nor another company''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format($q$SELECT reason || ' ' || recovery_consent FROM app.exit_case_private(%L)$q$, :case1)), 'Career growth true', 'the employee reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:private, :case1)), '1', 'HR covering the employee reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:private, :case1)), '0', 'HR for another branch does not');

-- The manager's step: accepted only once the step is approved, by its approver.
\set accept '$q$UPDATE exit_cases SET status = ''accepted'', manager_lwd = %L::date + 30 WHERE id = %L RETURNING status$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:accept, :'today', :case1)), 'error 23514', 'not before the step is approved');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE exit_cases SET status = 'confirmed', final_lwd = %L::date + 30, shortfall_days = 30 WHERE id = %L RETURNING status$q$, :'today', :case1)),
  'error 23514', 'HR does not confirm past a pending manager step');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE approval_steps SET status = 'approved', decided_by_user_id = %L, decided_at = now() WHERE id = %L RETURNING status$q$, :uAsha, :'step')), 'approved', 'the manager approves the step');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:accept, :'today', :case1)), 'error 23514', 'the employee does not accept their own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:accept, :'today', :case1)), 'accepted', 'the approver accepts, proposing another LWD');
SELECT pg_temp.assert_eq((SELECT accepted_by::text || ' ' || (manager_lwd - :'today'::date) FROM exit_cases WHERE id = :case1), :uAsha || ' 30', 'who accepted and the proposed day');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format($q$UPDATE exit_cases SET status = 'withdrawn' WHERE id = %L RETURNING status$q$, :case1)), 'error 23514', 'no withdrawing once accepted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format($q$UPDATE exit_cases SET status = 'confirmed', final_lwd = %L, shortfall_days = 0 WHERE id = %L RETURNING status$q$, :'today', :case1)), 'error 42501', 'the employee does not confirm');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$UPDATE exit_cases SET status = 'confirmed', final_lwd = %L, shortfall_days = 0 WHERE id = %L RETURNING status$q$, :'today', :case1)), 'error 42501', 'nor does the manager');

-- HR confirms: a waiver needs its reason; the employee goes on notice with the final LWD.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE exit_cases SET status = 'confirmed', final_lwd = %L::date + 30, shortfall_days = 20, waived_days = 10 WHERE id = %L RETURNING status$q$, :'today', :case1)),
  'error 23514', 'a waiver has its reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE exit_cases SET status = 'confirmed', final_lwd = %L::date + 30, shortfall_days = 20, waived_days = 10, waiver_reason = 'Project handed over early' WHERE id = %L RETURNING status$q$, :'today', :case1)),
  'confirmed', 'HR confirms the final terms');
SELECT pg_temp.assert_eq((SELECT confirmed_by::text || ' ' || (confirmed_at IS NOT NULL) FROM exit_cases WHERE id = :case1), :uHr || ' true', 'who confirmed');
SELECT pg_temp.assert_eq((SELECT status || ' ' || (exit_date - :'today'::date) FROM employees WHERE id = :ravi), 'on_notice 30', 'Ravi is on notice until his final LWD');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE exit_cases SET reason = 'Other' WHERE id = %L RETURNING reason$q$, :case1)), 'error 42501', 'what the employee wrote is not HR''s to change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:count, :case1)), '1', 'IT sees the confirmed case');

-- Rule 5: clearance, four teams in parallel, each its own.
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format($q$INSERT INTO exit_clearance_items (tenant_id, case_id, team) VALUES (%L, %L, 'it') RETURNING state$q$, :A, :case1)), 'error 42501', 'only HR adds the items');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH i AS (INSERT INTO exit_clearance_items (tenant_id, case_id, team) SELECT %L, %L, t FROM unnest(ARRAY['it', 'finance', 'manager', 'hr']) t RETURNING 1) SELECT count(*)::text FROM i$q$, :A, :case1)),
  '4', 'HR adds the four items on confirming');
\set clear '$q$WITH u AS (UPDATE exit_clearance_items SET state = %L, note = %L WHERE case_id = %L AND team = %L RETURNING 1) SELECT count(*)::text FROM u$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:clear, 'cleared', NULL, :case1, 'finance')), '0', 'IT does not clear finance''s item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:clear, 'cleared', NULL, :case1, 'it')), '0', 'the leaver clears nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:clear, 'cleared', NULL, :case1, 'it')), '1', 'IT clears its item');
SELECT pg_temp.assert_eq((SELECT status FROM exit_cases WHERE id = :case1), 'clearing', 'the first clearance moves the case to clearing');
SELECT pg_temp.assert_eq((SELECT updated_by::text FROM exit_clearance_items WHERE case_id = :case1 AND team = 'it'), :uIt, 'who cleared');
SELECT pg_temp.assert_eq(pg_temp.as_app(:fin, format(:clear, 'flagged', NULL, :case1, 'finance')), 'error 23514', 'a flag has its note');
SELECT pg_temp.assert_eq(pg_temp.as_app(:fin, format(:clear, 'flagged', 'Advance of 5000 open', :case1, 'finance')), '1', 'finance flags with a note');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:clear, 'cleared', NULL, :case1, 'manager')), '1', 'the manager clears the handover');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:clear, 'cleared', NULL, :case1, 'hr')), '1', 'HR clears its item');
\set teams '$q$SELECT string_agg(team, '','' ORDER BY team) FROM exit_clearance_items WHERE case_id = %L$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:teams, :case1)), 'manager', 'the manager sees their own item only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:teams, :case1)), 'finance,hr,it,manager', 'a clearer sees the progress');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:teams, :case1)), 'finance,hr,it,manager', 'and the leaver');SELECT pg_temp.assert_eq(pg_temp.as_app(:fin, format($q$SELECT assets_held || ' ' || loans_open || ' ' || claims_open FROM app.exit_clearance_context(%L)$q$, :case1)), '0 0 0', 'what is left to clear');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format($q$SELECT assets_held::text FROM app.exit_clearance_context(%L)$q$, :case1)), 'ok', 'not for the leaver');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE exit_cases SET status = 'settling' WHERE id = %L RETURNING status$q$, :case1)), 'error 23514', 'settling comes with the settlement (IMP-125)');

-- Rule 6: the interview is HR's only.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO exit_interviews (tenant_id, case_id, interview_on, notes, rehire) VALUES (%L, %L, %L, 'Wants a larger role.', 'yes') RETURNING rehire$q$, :A, :case1, :'today')), 'yes', 'HR records the interview');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format($q$INSERT INTO exit_interviews (tenant_id, case_id, notes) VALUES (%L, %L, 'x') RETURNING rehire$q$, :A, :case1)), 'error 42501', 'the manager does not');
\set icount '$q$SELECT count(*)::text FROM exit_interviews WHERE case_id = %L$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:icount, :case1)), '1', 'HR reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:icount, :case1)), '0', 'the leaver does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:icount, :case1)), '0', 'nor the manager');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:icount, :case1)), '0', 'nor IT');

-- HR starts an exit directly, confirmed, for an employee in a branch they cover.
\set start '$q$INSERT INTO exit_cases (tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd, final_lwd, shortfall_days, recovery_consent, status) VALUES (%L, %L, ''termination'', ''Policy breach'', %L, %L::date + 30, 30, %L::date + 30, %L::date + 30, 0, %L, ''confirmed'') RETURNING status$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:start, :A, :asha, :'today', :'today', :'today', :'today', false)), 'error 42501', 'not in a branch HR does not cover');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:start, :A, :meera, :'today', :'today', :'today', :'today', true)), 'error 23514', 'the consent is the employee''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:start, :A, :meera, :'today', :'today', :'today', :'today', false)), 'confirmed', 'Coimbatore HR starts a termination');
SELECT pg_temp.assert_eq((SELECT status FROM employees WHERE id = :meera), 'on_notice', 'Meera is on notice');

-- Cancelling (Codex review of IMP-124): HR covering the employee cancels an accepted, confirmed or
-- clearing exit with a reason, while the final LWD has not passed; the employee is back in the
-- status they had before notice, without an exit date; the clearance stays as history.
SELECT id::text AS meeracase FROM exit_cases WHERE employee_id = :meera \gset
SELECT pg_temp.assert_eq((SELECT prior_status FROM exit_cases WHERE id = :'meeracase'), 'active', 'the status before notice is kept on confirming');
\set cancel '$q$UPDATE exit_cases SET status = ''cancelled'', cancel_reason = %L WHERE id = %L RETURNING status$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, format(:cancel, 'No', :case1)), 'error 42501', 'the manager does not cancel');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, format(:cancel, 'No', :case1)), 'error 42501', 'nor the employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:cancel, NULL, :'meeracase')), 'error 23514', 'a cancellation has its reason');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:cancel, 'Termination reversed on appeal', :'meeracase')), 'cancelled', 'HR cancels');
SELECT pg_temp.assert_eq((SELECT cancelled_by::text || ' ' || (cancelled_at IS NOT NULL) FROM exit_cases WHERE id = :'meeracase'), :uLim || ' true', 'who cancelled');
SELECT pg_temp.assert_eq((SELECT status || ' ' || coalesce(exit_date::text, '-') FROM employees WHERE id = :meera), 'active -', 'Meera is an active employee again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format($q$UPDATE exit_cases SET status = 'confirmed', final_lwd = %L WHERE id = %L RETURNING status$q$, :'today', :'meeracase')), 'error 23514', 'a cancelled exit does not change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:start, :A, :meera, :'today', :'today', :'today', :'today', false)), 'confirmed', 'and she may have another');
SELECT id::text AS meeracase2 FROM exit_cases WHERE employee_id = :meera AND status = 'confirmed' \gset
UPDATE exit_cases SET status = 'settling' WHERE id = :'meeracase2';
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:cancel, 'Too late', :'meeracase2')), 'error 23514', 'not once settling: payroll has acted');
-- Withdrawing: Sam (no manager step) resigns, withdraws, resigns again; HR confirms from submitted.
\set samresign '$q$INSERT INTO exit_cases (tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd) VALUES (%L, %L, ''resignation'', ''Higher studies'', %L, %L::date + 30, 30, %L::date + 30) RETURNING id::text$q$'
SELECT pg_temp.as_app(:samt, format(:samresign, :A, :sam, :'today', :'today', :'today')) AS samcase \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE exit_cases SET status = 'withdrawn' WHERE id = %L RETURNING status$q$, :'samcase')), 'error 23514', 'only the employee withdraws');
SELECT pg_temp.assert_eq(pg_temp.as_app(:samt, format($q$UPDATE exit_cases SET status = 'withdrawn' WHERE id = %L RETURNING (withdrawn_at IS NOT NULL)::text$q$, :'samcase')), 'true', 'Sam withdraws');
SELECT pg_temp.as_app(:samt, format(:samresign, :A, :sam, :'today', :'today', :'today')) AS samcase2 \gset
SELECT pg_temp.assert_true(:'samcase2' ~ '^[0-9a-f-]{36}$', 'and may resign again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:samt, format($q$UPDATE exit_cases SET status = 'withdrawn' WHERE id = %L RETURNING status$q$, :'samcase')), 'error 23514', 'a withdrawn case does not change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE exit_cases SET status = 'confirmed', final_lwd = %L::date + 30, shortfall_days = 0 WHERE id = %L RETURNING status$q$, :'today', :'samcase2')), 'confirmed', 'HR confirms a resignation with no manager step');
SELECT pg_temp.assert_eq((SELECT status FROM employees WHERE id = :sam), 'on_notice', 'from probation to on notice');
SELECT pg_temp.assert_fails(format($$DELETE FROM exit_cases WHERE id = %L$$, :'samcase'), 'P0001', 'nothing is deleted');

-- Rule 7: the company's exit settings.
\set settings '$q$INSERT INTO exit_settings (tenant_id, notice_days_probation, notice_days_confirmed, notice_recovery_types) VALUES (%L, 15, 45, ''{resignation}'') RETURNING version::text$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:settings, :A)), 'error 42501', 'only all-branch exit managers write them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:settings, :A)), '1', 'HR sets them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE exit_settings SET notice_recovery_types = '{resignation,fired}' RETURNING version::text$q$), 'error 23514', 'only known types');
SELECT pg_temp.assert_eq(pg_temp.as_app(:emp, $q$SELECT notice_days_confirmed::text FROM exit_settings$q$), '45', 'the company reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, $q$SELECT count(*)::text FROM exit_settings$q$), '0', 'another company does not');

-- Rule 9 (AUTH-013): Ravi signs in until his final LWD has ended in the company's time zone.
SELECT pg_temp.assert_eq((SELECT outcome FROM app.auth_sign_in(pg_temp.asrt(:uRavi, 'password', pg_temp.pw_cv(:uRavi), 'sign_in', '-'), false, NULL, NULL, NULL)),
  'session', 'Ravi signs in while serving notice');
UPDATE exit_cases SET final_lwd = :'today'::date - 1 WHERE id = :case1;
SELECT pg_temp.assert_eq((SELECT exit_date - :'today'::date FROM employees WHERE id = :ravi), -1, 'the exit date follows the final LWD');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_sign_in(pg_temp.asrt(:uRavi, 'password', pg_temp.pw_cv(:uRavi), 'sign_in', '-'), false, NULL, NULL, NULL)),
  0::bigint, 'not after his last working day');
SELECT pg_temp.assert_eq((SELECT count(*) || ' ' || min(actor_type) FROM audit_events WHERE action = 'auth.sign_in_refused_exited' AND entity_id = :uRavi), '1 unauthenticated', 'the refusal is recorded');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :uRavi AND revoked_at IS NULL), 2::bigint, 'his sessions are still open');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.bind_session(:emp)), 0::bigint, 'his session no longer binds');
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE user_id = :uRavi AND revoked_at IS NULL), 0::bigint, 'and every session of his is revoked');
SELECT pg_temp.assert_eq((SELECT count(*) || ' ' || min(actor_type) || ' ' || min(details->>'sessions') FROM audit_events WHERE action = 'auth.session_ended_exited' AND entity_id = :uRavi), '1 system 2', 'the end is recorded once');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.bind_session(:mgr)), 1::bigint, 'others still bind');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:cancel, 'Changed his mind', :case1)), 'error 23514', 'no cancelling once the last working day has passed');SELECT pg_temp.assert_eq((SELECT count(*) FROM app.bind_session(:samt)), 1::bigint, 'someone on notice still binds before their last day ends');
SELECT pg_temp.assert_true(NOT has_function_privilege('acube_app', 'app.user_access_ended(uuid, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('acube_auth', 'app.user_access_ended(uuid, uuid)', 'EXECUTE'), 'the check is internal');
