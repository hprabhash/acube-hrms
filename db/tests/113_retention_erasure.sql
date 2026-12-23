-- Migration 00089 (IMP-185; owner decision 2026-12-16 F7, amending item 18; BR-DATA-001): data
-- retention settings per category, off by default (keep indefinitely), versioned and lockable; the
-- daily retention job, which deletes nothing while every category is off, only a category's older rows
-- once its period has been in force for 7 days, never a statutory record, and always the Aadhaar
-- digits at exit + 1 year; and HR's erasure of a former employee's non-statutory personal data,
-- approved by a second person, audited with counts only. Another company sees and loses nothing.
-- Red first: before 00089 none of this exists. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set bala '''00000000-0000-7000-8000-0000000000b5'''
\set uAsha '''00000000-0000-7000-8000-0000000000a1'''
\set uHr '''00000000-0000-7000-8000-0000000113c1'''
\set uHr2 '''00000000-0000-7000-8000-0000000113c2'''
\set uBr '''00000000-0000-7000-8000-0000000113c3'''
\set uAdm '''00000000-0000-7000-8000-0000000113c4'''
\set uLata '''00000000-0000-7000-8000-0000000113c5'''
\set uGita '''00000000-0000-7000-8000-0000000113c6'''
\set gita '''00000000-0000-7000-8000-0000000113f1'''
\set lata '''00000000-0000-7000-8000-0000000113f2'''
\set pune '''00000000-0000-7000-8000-0000000113a2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'ret-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uHr2, :A, 'ret-hr2@tenant-a.example', 'Indu HR', 'active'),
  (:uBr, :A, 'ret-branch@tenant-a.example', 'Bindu Branch', 'active'),
  (:uAdm, :A, 'ret-admin@tenant-a.example', 'Arun Admin', 'active'),
  (:uLata, :A, 'ret-lata@tenant-a.example', 'Lata L', 'active'),
  (:uGita, :A, 'ret-gita@tenant-a.example', 'Gita G', 'active');
-- Gita left two years ago; Lata two months ago. Both have contact details on record.
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status, exit_date,
                       personal_email, mobile_phone, current_address, current_city, emergency_contact_name, emergency_contact_phone) VALUES
  (:gita, :A, :uGita, 'ATS-000301', 'Gita', 'G', 'ret-gita@tenant-a.example', current_date - 2000, 'exited', current_date - 730,
   'gita.home@example.test', '9000000001', '12 Fictional Street', 'Chennai', 'Ravi G', '9000000002'),
  (:lata, :A, :uLata, 'ATS-000302', 'Lata', 'L', 'ret-lata@tenant-a.example', current_date - 1500, 'exited', current_date - 60,
   'lata.home@example.test', '9000000003', '7 Imaginary Road', 'Pune', 'Mala L', '9000000004');
INSERT INTO branches (id, tenant_id, code, name) VALUES (:pune, :A, 'PN', 'Pune office');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000113d1', :A, 'ret_erasure_test', 'Erasure test', false, false),
  ('00000000-0000-7000-8000-0000000113d2', :A, 'ret_admin_test', 'Retention admin test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000113d1', 'employees.erasure.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000113d2', 'organization.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000113d2', 'organization.settings.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000113e1', :A, :uHr, '00000000-0000-7000-8000-0000000113d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000113e2', :A, :uHr2, '00000000-0000-7000-8000-0000000113d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000113e4', :A, :uAdm, '00000000-0000-7000-8000-0000000113d2', true, :uHr);
-- Bindu holds the erasure permission for the Pune office only.
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by)
VALUES ('00000000-0000-7000-8000-0000000113e3', :A, :uBr, '00000000-0000-7000-8000-0000000113d1', false, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000113e3', :pune);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uHr2, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set hr2 '''2222222222222222222222222222222222222222222222222222222222222222'''
\set br '''3333333333333333333333333333333333333333333333333333333333333333'''
\set adm '''4444444444444444444444444444444444444444444444444444444444444444'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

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
CREATE FUNCTION pg_temp.as_role(r text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  EXECUTE format('SET LOCAL ROLE %I', r);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

-- Old and recent records of every category, in both companies. The payroll month three months back is
-- approved, so attendance and leave up to its end are closed; the leave year three years back is closed.
\set old '(current_date - 1100)'
\set recent '(current_date - 10)'
INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256, status) VALUES
  ('00000000-0000-7000-8000-0000000113b1', :A, 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000113b1', 'employee_document', 'passport.pdf', 'application/pdf', 1024, sha256('x'), 'ready'),
  ('00000000-0000-7000-8000-0000000113b2', :A, 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000113b2', 'employee_document', 'offer.pdf', 'application/pdf', 1024, sha256('x'), 'ready'),
  ('00000000-0000-7000-8000-0000000113b3', :A, 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000113b3', 'employee_document', 'pan.pdf', 'application/pdf', 1024, sha256('x'), 'ready'),
  ('00000000-0000-7000-8000-0000000113b4', :A, 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000113b4', 'employee_document', 'relieving.pdf', 'application/pdf', 1024, sha256('x'), 'ready'),
  ('00000000-0000-7000-8000-0000000113b5', :A, 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000113b5', 'employee_document', 'card.pdf', 'application/pdf', 1024, sha256('x'), 'ready');
INSERT INTO employee_documents (tenant_id, employee_id, file_id, document_type) VALUES
  (:A, :gita, '00000000-0000-7000-8000-0000000113b1', 'passport'),
  (:A, :gita, '00000000-0000-7000-8000-0000000113b2', 'offer_letter'),
  (:A, :lata, '00000000-0000-7000-8000-0000000113b3', 'pan_card'),
  (:A, :lata, '00000000-0000-7000-8000-0000000113b4', 'relieving_letter'),
  (:A, :lata, '00000000-0000-7000-8000-0000000113b5', 'aadhaar_card');
INSERT INTO employee_aadhaar (tenant_id, employee_id, aadhaar_last4, consent_notice_version, consent_by) VALUES
  (:A, :gita, '1111', 1, 'hr'), (:A, :lata, '2222', 1, 'hr');
-- Lata's onboarding, finished long ago, holds the personal email it was sent to.
INSERT INTO onboardings (tenant_id, employee_id, stage, personal_email, joined_at, created_by, updated_by) VALUES
  (:A, :lata, 'joined', 'lata.home@example.test', now() - interval '900 days', :uHr, :uHr);
INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
  (:A, :asha, 'in', (:old + time '09:00') AT TIME ZONE 'Asia/Kolkata'),
  (:A, :asha, 'in', (:recent + time '09:00') AT TIME ZONE 'Asia/Kolkata'),
  (:B, :bala, 'in', (:old + time '09:00') AT TIME ZONE 'Asia/Kolkata');
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES
  ('00000000-0000-7000-8000-0000000113a7', :A, 'R13', 'Casual leave 113', true, 12);
INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, days) VALUES
  ('00000000-0000-7000-8000-0000000113a8', :A, :asha, '00000000-0000-7000-8000-0000000113a7', :old, :old, 1),
  ('00000000-0000-7000-8000-0000000113a9', :A, :asha, '00000000-0000-7000-8000-0000000113a7', :old + 1, :old + 1, 1);
UPDATE leave_requests SET status = 'approved' WHERE id = '00000000-0000-7000-8000-0000000113a8';
INSERT INTO leave_year_closings (tenant_id, year, leave_law, closed_by) VALUES (:A, extract(year FROM :old)::integer, 'osh_code', :uAdm);
INSERT INTO payroll_runs (tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  (:A, date_trunc('month', current_date - 90)::date, (date_trunc('month', current_date - 90) + interval '1 month - 1 day')::date, 'approved', now(), :uHr, now(), :uAdm);
INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES
  (:A, :asha, :old - extract(isodow FROM :old)::integer + 1),
  (:A, :asha, :recent - extract(isodow FROM :recent)::integer + 1);
INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details, requester_user_id, requester_employee_id, status, closed_at, closed_from, created_at, updated_at) VALUES
  (:A, 'it', 'low', 'Old closed laptop ticket', 'Fictional details', :uAsha, :asha, 'closed', (:old + time '12:00') AT TIME ZONE 'Asia/Kolkata', 'open',
   (:old + time '10:00') AT TIME ZONE 'Asia/Kolkata', (:old + time '12:00') AT TIME ZONE 'Asia/Kolkata'),
  (:A, 'it', 'low', 'Old open laptop ticket', 'Fictional details', :uAsha, :asha, 'open', NULL, NULL,
   (:old + time '10:00') AT TIME ZONE 'Asia/Kolkata', (:old + time '10:00') AT TIME ZONE 'Asia/Kolkata'),
  (:A, 'hr', 'low', 'Lata''s letter request', 'Fictional details', :uLata, :lata, 'open', NULL, NULL, now() - interval '70 days', now() - interval '70 days');
INSERT INTO notifications (id, tenant_id, recipient_user_id, notification_type, category, title, link_path, created_at) VALUES
  ('00000000-0000-7000-8000-0000000113f8', :A, :uAsha, 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll', now() - interval '3 years'),
  ('00000000-0000-7000-8000-0000000113f9', :A, :uAsha, 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll', now() - interval '3 years'),
  ('00000000-0000-7000-8000-0000000113fa', :A, :uAsha, 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll', now()),
  ('00000000-0000-7000-8000-0000000113fb', :A, :uLata, 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll', now() - interval '80 days'),
  ('00000000-0000-7000-8000-0000000113fc', :B, '00000000-0000-7000-8000-0000000000b1', 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll', now() - interval '3 years');
-- One old notification's email is still waiting to go.
INSERT INTO notification_deliveries (tenant_id, notification_id, channel) VALUES (:A, '00000000-0000-7000-8000-0000000113f9', 'email');
-- What each company holds before any run.
CREATE TEMP TABLE audit_before AS SELECT id FROM audit_events;
CREATE TEMP TABLE held_before AS
SELECT t.tenant_id,
       (SELECT count(*) FROM attendance_punches x WHERE x.tenant_id = t.tenant_id) AS punches,
       (SELECT count(*) FROM leave_requests x WHERE x.tenant_id = t.tenant_id) AS leave,
       (SELECT count(*) FROM timesheet_weeks x WHERE x.tenant_id = t.tenant_id) AS weeks,
       (SELECT count(*) FROM helpdesk_tickets x WHERE x.tenant_id = t.tenant_id) AS tickets,
       (SELECT count(*) FROM notifications x WHERE x.tenant_id = t.tenant_id) AS notes,
       (SELECT count(*) FROM employee_documents x WHERE x.tenant_id = t.tenant_id) AS docs,
       (SELECT count(*) FROM payroll_runs x WHERE x.tenant_id = t.tenant_id) AS runs
  FROM (VALUES ('00000000-0000-7000-8000-00000000000a'::uuid), ('00000000-0000-7000-8000-00000000000b'::uuid)) t(tenant_id);
\set held '$q$SELECT concat_ws('' '', (SELECT count(*) FROM attendance_punches WHERE tenant_id = %1$L), (SELECT count(*) FROM leave_requests WHERE tenant_id = %1$L), (SELECT count(*) FROM timesheet_weeks WHERE tenant_id = %1$L), (SELECT count(*) FROM helpdesk_tickets WHERE tenant_id = %1$L), (SELECT count(*) FROM notifications WHERE tenant_id = %1$L), (SELECT count(*) FROM employee_documents WHERE tenant_id = %1$L))$q$'

-- 1. The permission, the area, the catalogue and the audit actions.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', scope, delegation_policy, sensitive::text) FROM app.permission_codes WHERE code = 'employees.erasure.manage'),
  'tenant admin_assignable true', 'employees.erasure.manage is a sensitive, admin-assignable tenant permission');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key) FROM app.default_role_permissions WHERE permission_code = 'employees.erasure.manage'),
  'hr:use,org_admin:may_assign', 'HR uses it; an org admin assigns it');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', store_table, owner_permission, period_kind, statutory::text, screen_path) FROM app.policy_setting_areas WHERE key = 'retention'),
  'retention_settings organization.settings.manage none false /admin/settings/retention', 'retention is an org admin''s area of the policy settings');
SELECT pg_temp.assert_eq((SELECT string_agg(kind || ':' || n, ',' ORDER BY kind) FROM (SELECT kind, count(*) n FROM app.retention_categories GROUP BY kind) x),
  'fixed:1,kept:5,setting:7', 'seven categories to turn on, five statutory ones kept, one fixed rule');
SELECT pg_temp.assert_eq((SELECT string_agg(key, ',' ORDER BY sort_order) FROM app.retention_categories WHERE kind = 'kept'),
  'payroll,tax,pf_esi,settlements,audit', 'payroll, tax, PF/ESI, settlements and the audit log are kept');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.retention_categories WHERE legal_basis !~ '(legal adviser|CA) to confirm'), 0::bigint,
  'every category says who confirms it: nothing is claimed as compliant');
SELECT pg_temp.assert_eq((SELECT string_agg(key, ',' ORDER BY sort_order) FROM app.retention_categories WHERE kind = 'setting'),
  'attendance,leave,timesheets,helpdesk,notifications,documents,former_employee_details', 'the categories match the settings'' columns');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.retention_categories c WHERE c.kind = 'setting'
                           AND NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_name = 'retention_settings' AND i.column_name = c.key || '_months')), 0::bigint,
  'each category to turn on has its column');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action IN ('retention.settings_updated', 'employee.erasure_requested',
  'employee.erasure_approved', 'employee.erasure_rejected', 'employee.erasure_cancelled')), 5::bigint, 'the API''s five audit actions');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.database_audit_actions WHERE action IN ('employee.personal_data_erased', 'retention.purged')), 2::bigint, 'the database''s two');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM app.retention_categories$q$), '13', 'anyone signed in reads the catalogue');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE app.retention_categories SET kind = 'setting' WHERE key = 'payroll' RETURNING 1$q$), 'error 42501', 'nobody makes payroll erasable');

-- 2. Off by default: every company keeps everything indefinitely, version 1 from the owner's decision.
SELECT pg_temp.assert_eq((SELECT count(*) FROM retention_settings WHERE num_nonnulls(attendance_months, leave_months, timesheets_months, helpdesk_months,
  notifications_months, documents_months, former_employee_details_months) = 0), (SELECT count(*) FROM tenants), 'every company has a row with every category off');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', version, coalesce(effective_from::text, 'start'), (source ~ 'F7')::text) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'retention'),
  '1 start true', 'version 1 applies from the start, sourced to F7');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM retention_settings$q$), '1', 'the company''s row is readable to its people');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM retention_settings WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$q$), '0', 'never another company''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE retention_settings SET attendance_months = 12 RETURNING 1$q$), 'null', 'HR without the org settings changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE retention_settings SET attendance_months = 0 RETURNING 1$q$), 'error 23514', 'a period is at least a month');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE retention_settings SET attendance_months = 1201 RETURNING 1$q$), 'error 23514', 'and at most 100 years');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE retention_settings SET updated_at = now() RETURNING 1$q$), 'error 42501', 'only the periods are written');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$DELETE FROM retention_settings RETURNING 1$q$), 'error 42501', 'the row is never deleted');

-- 3. Nothing is deleted while every category is off; only the fixed Aadhaar rule runs (Gita left two
--    years ago; Lata two months ago keeps hers). The run is recorded and audited with counts.
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_app', format($q$SELECT app.retention_run_company(%L, now(), 1000)::text$q$, :A)), 'error 42501', 'the app does not run the job');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT app.retention_run_company(%L, now(), 1000)::text$q$, :A)), '{"aadhaar": 1}', 'the worker runs it: all off, only the Aadhaar rule');
SELECT pg_temp.assert_eq((SELECT pg_temp.as_role('acube_owner', format(:held, :A))), (SELECT concat_ws(' ', punches, leave, weeks, tickets, notes, docs) FROM held_before WHERE tenant_id = :A),
  'nothing of company A''s records went');
SELECT pg_temp.assert_eq((SELECT string_agg(aadhaar_last4, ',') FROM employee_aadhaar WHERE tenant_id = :A), '2222', 'Gita''s digits went at exit + 1 year; Lata''s stay');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', complete::text, passes, counts::text) FROM retention_runs WHERE tenant_id = :A), 'true 1 {"aadhaar": 1}', 'the run is recorded, complete');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :A AND action = 'retention.purged' AND actor_type = 'system' AND details = '{"aadhaar": 1}'::jsonb), 1::bigint,
  'and audited with its counts');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT app.retention_run_company(%L, now(), 1000)::text$q$, :A)), 'null', 'a second run the same day does nothing');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', $q$SELECT count(*)::text FROM app.retention_due_companies(now()) d(t) WHERE d.t = '00000000-0000-7000-8000-00000000000a'$q$), '0',
  'company A is not due again today');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', $q$SELECT count(*)::text FROM app.retention_due_companies(now()) d(t) WHERE d.t = '00000000-0000-7000-8000-00000000000b'$q$), '1',
  'company B still is');

-- 4. An org admin turns categories on: a new version, applying only after 7 days in force (the safety
--    delay), at the longer of the two periods.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE retention_settings SET attendance_months = 12, leave_months = 12, timesheets_months = 12, helpdesk_months = 12,
  notifications_months = 12, documents_months = 12, former_employee_details_months = 12 RETURNING attendance_months::text$q$), '12', 'the org admin turns every category on at 12 months');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', version, (effective_from = app.company_today(:A))::text, source) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'retention' ORDER BY version DESC LIMIT 1),
  '2 true Company setting', 'version 2 from today');
SELECT pg_temp.assert_eq(app.retention_months_in_force(:A, 'attendance', app.company_today(:A)), NULL::integer, 'not in force today: the version 7 days back is off');
SELECT pg_temp.assert_eq(app.retention_months_in_force(:A, 'attendance', app.company_today(:A) + 7), 12, 'in force after 7 days');
SELECT pg_temp.assert_eq(app.retention_months_in_force(:B, 'attendance', app.company_today(:A) + 7), NULL::integer, 'company B''s settings are its own');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT app.retention_run_company(%L, now() + interval '1 day', 1000)::text$q$, :A)), '{"aadhaar": 0}',
  'the next day nothing goes yet: the safety delay');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('retention', 'Legal adviser reviewing the periods')$q$), 'locked', 'an org admin locks the area');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$UPDATE retention_settings SET attendance_months = 6 RETURNING 1$q$), 'error ACB11', 'a locked area changes no period');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('retention', 'Review done')$q$), 'unlocked', 'unlocked again');

-- 5. Eight days on, the job removes only each category's older rows: punches and leave of closed
--    payroll months and leave years, decided weeks, closed tickets, sent notifications, former employees'
--    personal documents and contact details. Never a statutory record; never company B's.
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT app.retention_run_company(%L, now() + interval '8 days', 1000)::text$q$, :A)),
  '{"leave": 1, "aadhaar": 0, "helpdesk": 1, "documents": 1, "attendance": 1, "timesheets": 1, "notifications": 1, "former_employee_details": 1}', 'one older row of each category');
SELECT pg_temp.assert_eq((SELECT string_agg(work_date::text, ',') FROM attendance_punches WHERE tenant_id = :A AND employee_id = :asha), (current_date - 10)::text, 'the recent punch stays');
SELECT pg_temp.assert_eq((SELECT string_agg(status, ',') FROM leave_requests WHERE tenant_id = :A), 'pending', 'the pending request stays');
SELECT pg_temp.assert_eq((SELECT count(*) FROM timesheet_weeks WHERE tenant_id = :A AND week_start > current_date - 30), 1::bigint, 'the recent week stays');
SELECT pg_temp.assert_eq((SELECT string_agg(subject, ',' ORDER BY subject) FROM helpdesk_tickets WHERE tenant_id = :A), 'Lata''s letter request,Old open laptop ticket', 'open tickets stay');
SELECT pg_temp.assert_eq((SELECT string_agg(id::text, ',' ORDER BY id) FROM notifications WHERE tenant_id = :A AND recipient_user_id = :uAsha),
  '00000000-0000-7000-8000-0000000113f9,00000000-0000-7000-8000-0000000113fa', 'the recent notification and the one whose email waits stay');
SELECT pg_temp.assert_eq((SELECT string_agg(document_type, ',' ORDER BY document_type) FROM employee_documents WHERE employee_id = :gita), 'offer_letter', 'Gita''s passport went; her offer letter stays');
SELECT pg_temp.assert_eq((SELECT count(*) FROM files WHERE id = '00000000-0000-7000-8000-0000000113b1'), 0::bigint, 'with its file');
SELECT pg_temp.assert_eq((SELECT count(*) FROM file_object_purges WHERE tenant_id = :A AND object_key LIKE '%/00000000-0000-7000-8000-0000000113b1'), 1::bigint, 'its stored object queued for the sweeper');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', first_name, work_email, coalesce(personal_email, '-'), coalesce(mobile_phone, '-'), coalesce(current_address, '-')) FROM employees WHERE id = :gita),
  'Gita ret-gita@tenant-a.example - - -', 'Gita''s contact details are cleared; her name and work email stay');
SELECT pg_temp.assert_eq((SELECT personal_email FROM employees WHERE id = :lata), 'lata.home@example.test', 'Lata left within the period: hers stay');
SELECT pg_temp.assert_eq((SELECT count(*) FROM payroll_runs WHERE tenant_id = :A), (SELECT runs FROM held_before WHERE tenant_id = :A), 'payroll is never touched');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_before b WHERE NOT EXISTS (SELECT 1 FROM audit_events x WHERE x.id = b.id)), 0::bigint, 'the audit log loses nothing');
SELECT pg_temp.assert_eq((SELECT pg_temp.as_role('acube_owner', format(:held, :B))), (SELECT concat_ws(' ', punches, leave, weeks, tickets, notes, docs) FROM held_before WHERE tenant_id = :B),
  'company B loses nothing');
SELECT pg_temp.assert_eq((SELECT passes FROM retention_runs WHERE tenant_id = :A AND run_on = ((now() + interval '8 days') AT TIME ZONE 'Asia/Kolkata')::date), 1, 'that day''s run is its own record');
-- The batch limit: a run that hits it is not complete and the next pass that day goes on. Both
-- passes are at midday and 1 pm in Kolkata nine days on, so they fall on one company day whatever
-- the time the test runs (an hour after now crossed midnight after 11 pm IST).
\set day9 '((date_trunc(''day'', now() AT TIME ZONE ''Asia/Kolkata'') + interval ''9 days 12 hours'') AT TIME ZONE ''Asia/Kolkata'')'
INSERT INTO notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, created_at)
SELECT :A, :uAsha, 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll', now() - interval '3 years' FROM generate_series(1, 3);
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT (app.retention_run_company(%L, %s, 2) ->> 'notifications')$q$, :A, :'day9')), '2', 'two at a time');
SELECT pg_temp.assert_eq((SELECT complete FROM retention_runs WHERE tenant_id = :A AND run_on = ((:day9) AT TIME ZONE 'Asia/Kolkata')::date), false, 'the run is not complete');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT (app.retention_run_company(%L, %s + interval '1 hour', 2) ->> 'notifications')$q$, :A, :'day9')), '1', 'the next pass takes the rest');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', complete::text, passes, counts ->> 'notifications') FROM retention_runs WHERE tenant_id = :A AND run_on = ((:day9) AT TIME ZONE 'Asia/Kolkata')::date), 'true 2 3',
  'complete after two passes, the counts added up');
-- A month whose payroll is still open before a later approved month keeps its attendance.
INSERT INTO payroll_runs (tenant_id, period, pay_date) VALUES
  (:A, date_trunc('month', :old + 40)::date, (date_trunc('month', :old + 40) + interval '1 month - 1 day')::date);
INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at) VALUES
  (:A, :asha, 'in', (:old + 40 + time '09:00') AT TIME ZONE 'Asia/Kolkata');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT (app.retention_run_company(%L, now() + interval '11 days', 1000) ->> 'attendance')$q$, :A)), '0',
  'an open payroll month keeps its punches, though a later month is approved');
SELECT pg_temp.assert_eq((SELECT count(*) FROM attendance_punches WHERE tenant_id = :A AND work_date = :old + 40), 1::bigint, 'the punch stays');

-- 6. Deleting stays the database's: the app never deletes a ticket, a refusal, a document or a file,
--    even with the purge mark set; the owner without it does not either.
CREATE FUNCTION pg_temp.as_app_purging(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  PERFORM set_config('app.retention_purge', 'on', true);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
SELECT pg_temp.assert_eq(pg_temp.as_app_purging(:adm, $q$WITH d AS (DELETE FROM helpdesk_tickets RETURNING 1) SELECT count(*)::text FROM d$q$), 'error 42501', 'the app holds no delete on tickets, even with the purge mark');
SELECT pg_temp.assert_eq(pg_temp.as_app_purging(:adm, $q$WITH d AS (DELETE FROM employee_documents RETURNING 1) SELECT count(*)::text FROM d$q$), 'error 42501', 'nor documents');
SELECT pg_temp.assert_eq(pg_temp.as_app_purging(:adm, $q$WITH d AS (DELETE FROM files RETURNING 1) SELECT count(*)::text FROM d$q$), 'error 42501', 'nor files');
SELECT pg_temp.assert_eq(pg_temp.as_app_purging(:adm, $q$WITH d AS (DELETE FROM leave_refusals RETURNING 1) SELECT count(*)::text FROM d$q$), 'error 42501', 'nor leave refusals');
-- Timesheet entries (the one of these tables the app deletes from) and onboardings: the mark opens their
-- guards to owner code only, never to a runtime role that sets it.
SELECT pg_temp.assert_eq(pg_temp.as_app_purging(:adm, $q$SELECT app.retention_purging()::text$q$), 'false', 'the app setting the mark is not purging');
DO $$
BEGIN
  PERFORM set_config('app.retention_purge', 'on', true);
  IF NOT app.retention_purging() THEN RAISE EXCEPTION 'the owner with the mark should be purging'; END IF;
END
$$;
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_proc WHERE proname IN ('guard_timesheet_entry', 'reject_delete_unless_purging', 'retention_purging')
                           AND prosrc ~ 'acube_app'' *, *''acube_auth'' *, *''acube_platform'' *, *''acube_worker'' *, *''acube_mailer'''), 3::bigint,
  'each purge-aware guard refuses every runtime role');
DO $$
BEGIN
  DELETE FROM helpdesk_tickets WHERE subject = 'Old open laptop ticket';
  RAISE EXCEPTION 'the owner deleted a ticket without the purge mark';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'helpdesk_tickets is append-only' THEN RAISE; END IF;
END
$$;
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname, ',' ORDER BY t.tgname) FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
                           WHERE t.tgname IN ('helpdesk_tickets_no_delete', 'helpdesk_messages_no_delete', 'helpdesk_ticket_events_no_delete', 'leave_refusals_no_delete',
                                              'employee_documents_no_delete', 'files_no_delete')),
  'reject_delete_unless_purging,reject_delete_unless_purging,reject_delete_unless_purging,reject_delete_unless_purging,reject_delete_unless_purging,reject_delete_unless_purging',
  'the six append-only tables the job empties use the purge-aware guard');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_trigger WHERE tgname = 'leave_refusals_no_update'), 1::bigint, 'a refusal still never changes');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_app', format($q$SELECT app.retention_purge(%L, 'notifications', current_date, 10)::text$q$, :A)), 'error 42501', 'the app cannot purge');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT app.retention_purge(%L, 'notifications', current_date, 10)::text$q$, :A)), 'error 42501', 'nor the worker but through the run');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname = 'retention_purge'
                           AND p.prosrc ~* '(payroll_run_lines|tax_|settlement|employee_statutory|audit_events|employee_salaries|employee_bank)'), 0::bigint,
  'the purge names no statutory table');

-- 00214 (Z-41d2, IMP-344): Lata's skill and passport go with the erasure (profile_extras); her
-- mother, a family member who may be a PF or gratuity nominee, is kept and counted (family).
INSERT INTO employee_skills (tenant_id, employee_id, name, category, proficiency, created_by, updated_by)
VALUES (:A, :lata, 'Go', 'languages_frameworks', 3, :uHr, :uHr);
INSERT INTO employee_passports (tenant_id, employee_id, number_ciphertext, number_last4, name_on_passport, place_of_issue, issued_on, expires_on, created_by, updated_by)
VALUES (:A, :lata, '\x00', '9173', 'Lata L', 'Chennai', current_date - 400, current_date + 3000, :uHr, :uHr);
-- 00215 (Z-41e, IMP-345): her request for a new permanent address goes too (profile_extras).
INSERT INTO employee_change_requests (tenant_id, employee_id, change_type, status, requested_by_user_id, detail_field, new_permanent_address, new_permanent_city, new_permanent_pin)
VALUES (:A, :lata, 'personal_details', 'cancelled', :uLata, 'permanent_address', '9 Imaginary Lane', 'Madurai', '625001');
DO $$
BEGIN
  DELETE FROM employee_change_requests WHERE change_type = 'personal_details';
  RAISE EXCEPTION 'a request was deleted outside an erasure';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'employee_change_requests is append-only' THEN RAISE; END IF;
END
$$;
INSERT INTO employee_family_members (tenant_id, employee_id, full_name, relation, birth_date, created_by, updated_by)
VALUES (:A, :lata, 'Sita L', 'mother', '1960-02-02', :uHr, :uHr);
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT (app.erasure_preview(%L) -> 'keep' ->> 'family')$q$, :lata)), '1', 'the preview keeps her family member');
-- 7. Erasure: maker-checker by all-branch employees.erasure.manage, only of a former employee.
\set ask '$q$INSERT INTO erasure_requests (tenant_id, employee_id, reason) VALUES (''00000000-0000-7000-8000-00000000000a'', %1$L, %2$L) RETURNING concat_ws('' '', status, (requested_by IS NOT NULL)::text, preview -> ''erase'' ->> ''personal_documents'')$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT (app.erasure_preview(%L) -> 'erase')::text$q$, :lata)),
  '{"aadhaar": 1, "notifications": 1, "exit_interview": 0, "profile_extras": 3, "contact_details": 7, "helpdesk_tickets": 1, "personal_documents": 1}', 'HR previews what Lata''s erasure takes, counts only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT (app.erasure_preview(%L) -> 'keep' ->> 'employment_letters')$q$, :lata)), '1', 'and what it keeps: her relieving letter');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format($q$SELECT app.erasure_preview(%L)::text$q$, :lata)), 'error 42501', 'one branch is not enough');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, format($q$SELECT app.erasure_preview(%L)::text$q$, :lata)), 'error 42501', 'nor org settings');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$SELECT app.erasure_preview(%L)::text$q$, :bala)), 'error ACB04', 'another company''s employee is not found');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format(:ask, :lata, 'Asked by the former employee in writing')), 'error 42501', 'one branch cannot ask');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:ask, :asha, 'Asked by the employee in writing')), 'error 23514', 'only a former employee''s data is erased');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:ask, :lata, 'Asked')), 'error 23514', 'a reason of at least 10 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:ask, :lata, 'Asked by the former employee in writing')), 'pending true 1', 'HR asks, with the preview stored');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, format(:ask, :lata, 'Asked again by the former employee')), 'error 23505', 'one pending request per person');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, $q$SELECT string_agg(name, ',' ORDER BY exit_date DESC) FROM app.erasure_former_employees()$q$), 'Lata L,Gita G', 'the screen lists the former employees');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, $q$SELECT concat_ws(' ', employee_name, status, requested_by_name) FROM app.erasure_requests_view()$q$), 'Lata L pending Hema HR', 'and the requests with the names');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, $q$SELECT count(*)::text FROM app.erasure_former_employees()$q$), 'error 42501', 'not for one branch');
-- 00148 (Z-42b, KL-174): beyond the latest 1,000, HR searches former employees by code or name;
-- wildcards are literal, at most 50 matches, the same permission.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, $q$SELECT string_agg(name, ',') FROM app.erasure_former_employees_search('lat')$q$), 'Lata L', 'by name, any case');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, $q$SELECT string_agg(name, ',') FROM app.erasure_former_employees_search('000301')$q$), 'Gita G', 'by employee code');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, $q$SELECT count(*)::text FROM app.erasure_former_employees_search('%%')$q$), '0', 'wildcards are literal');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, $q$SELECT count(*)::text FROM app.erasure_former_employees_search('a')$q$), 'error 22023', 'at least two characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, $q$SELECT count(*)::text FROM app.erasure_former_employees_search('Asha')$q$), '0', 'only former employees');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, $q$SELECT count(*)::text FROM app.erasure_former_employees_search('lata')$q$), 'error 42501', 'the search needs all branches too');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT count(*)::text FROM app.erasure_requests_view()$q$), 'error 42501', 'nor for org settings');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM app.erasure_requests_view()$q$), 'error 42501', 'nor another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE erasure_requests SET status = 'approved' WHERE employee_id = %L RETURNING status$q$, :lata)), 'error 42501', 'the asker never approves');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, format($q$UPDATE erasure_requests SET status = 'cancelled' WHERE employee_id = %L RETURNING status$q$, :lata)), 'error 42501', 'only the asker cancels');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, format($q$UPDATE erasure_requests SET status = 'rejected' WHERE employee_id = %L RETURNING status$q$, :lata)), 'error 23514', 'a rejection gives a note');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE erasure_requests SET status = 'cancelled' WHERE employee_id = %L RETURNING status$q$, :lata)), 'cancelled', 'the asker cancels');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', (personal_email IS NOT NULL)::text, (SELECT count(*) FROM employee_aadhaar WHERE employee_id = :lata)) FROM employees WHERE id = :lata), 'true 1',
  'nothing is erased before approval');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:ask, :lata, 'Asked by the former employee in writing')), 'pending true 1', 'HR asks again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM erasure_requests$q$), '0', 'another company sees no request');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM erasure_requests$q$), '0', 'nor does an employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, format($q$UPDATE erasure_requests SET status = 'approved', decision_note = 'Checked with the payroll team' WHERE employee_id = %L AND status = 'pending'
  RETURNING concat_ws(' ', status, (decided_by = app.current_user_id())::text, result::text)$q$, :lata)),
  'approved true {"aadhaar": 1, "notifications": 1, "exit_interview": 0, "profile_extras": 3, "contact_details": 7, "helpdesk_tickets": 1, "personal_documents": 1}', 'another HR approves: erased, with counts');

-- 8. What the erasure took and what it kept.
SELECT pg_temp.assert_eq((SELECT num_nonnulls(preferred_name, mobile_phone, personal_email, current_address, current_city, current_pin, permanent_address, permanent_city,
  permanent_pin, emergency_contact_name, emergency_contact_relation, emergency_contact_phone) FROM employees WHERE id = :lata), 0, 'her contact details are gone');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', personal_email, stage) FROM onboardings WHERE employee_id = :lata), 'erased@erased.invalid joined',
  'her onboarding''s personal email is replaced by a placeholder nothing is sent to');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', first_name, last_name, employee_code, work_email, status, (exit_date = current_date - 60)::text) FROM employees WHERE id = :lata),
  'Lata L ATS-000302 ret-lata@tenant-a.example exited true', 'her identity stays: payroll, tax and PF/ESI records name her');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_aadhaar WHERE employee_id = :lata), 0::bigint, 'her Aadhaar digits are gone');
SELECT pg_temp.assert_eq((SELECT string_agg(document_type, ',') FROM employee_documents WHERE employee_id = :lata), 'relieving_letter', 'her PAN card and Aadhaar card are gone; the relieving letter stays');
SELECT pg_temp.assert_eq((SELECT count(*) FROM file_object_purges WHERE tenant_id = :A AND (object_key LIKE '%/00000000-0000-7000-8000-0000000113b3' OR object_key LIKE '%/00000000-0000-7000-8000-0000000113b5')), 2::bigint,
  'both stored objects are queued');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :uLata), 0::bigint, 'her notifications are gone');
SELECT pg_temp.assert_eq((SELECT count(*) FROM helpdesk_tickets WHERE requester_user_id = :uLata), 0::bigint, 'and the tickets she raised');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', (SELECT count(*) FROM employee_skills WHERE employee_id = :lata), (SELECT count(*) FROM employee_passports WHERE employee_id = :lata),
  (SELECT count(*) FROM employee_family_members WHERE employee_id = :lata))), '0 0 1', 'her skill and passport are gone; her family member stays (00214)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employee_change_requests WHERE employee_id = :lata AND change_type = 'personal_details'), 0::bigint, 'and her request for a new address (00215)');

SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'employee.personal_data_erased' AND entity_id = :lata AND actor_user_id = :uHr2),
  (SELECT (result || jsonb_build_object('requestId', id::text))::text FROM erasure_requests WHERE employee_id = :lata AND status = 'approved'), 'audited with counts and the request only');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE tenant_id = :A AND details::text ~* '(lata\.home|imaginary|9000000003|mala l)'), 0::bigint, 'no audit entry holds an erased value');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, format($q$UPDATE erasure_requests SET status = 'rejected', decision_note = 'Changed my mind' WHERE employee_id = %L AND status = 'approved' RETURNING status$q$, :lata)),
  'error 23514', 'a decided request never changes');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$DELETE FROM erasure_requests WHERE employee_id = %L RETURNING 1$q$, :lata)), 'error 42501', 'nor is deleted');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE erasure_requests SET preview = '{}' WHERE employee_id = %L RETURNING 1$q$, :lata)), 'error 42501', 'the app writes only the status and the note');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_app', format($q$SELECT app.erase_personal_data(%L, %L, %L)::text$q$, :A, :gita, :gita)), 'error 42501', 'the app never erases directly');
-- Nobody acts on their own record: Indu (hr2, holding the permission) is linked to Gita's record. A
-- former employee's session never binds, so she can neither ask nor decide (the guard's own-record checks
-- stand behind that).
UPDATE employees SET user_id = :uHr2 WHERE id = :gita;
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, format(:ask, :gita, 'Asking to erase my own record')), 'error 42501', 'nobody asks to erase their own record');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:ask, :gita, 'Asked by the former employee in writing')), 'pending true 0', 'HR asks for Gita''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, format($q$UPDATE erasure_requests SET status = 'approved' WHERE employee_id = %L AND status = 'pending' RETURNING status$q$, :gita)),
  'null', 'nor approves it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, format($q$UPDATE erasure_requests SET status = 'rejected', decision_note = 'Not mine to erase' WHERE employee_id = %L AND status = 'pending' RETURNING status$q$, :gita)),
  'null', 'nor rejects it');
SELECT pg_temp.assert_eq((SELECT status FROM erasure_requests WHERE employee_id = :gita), 'pending', 'it waits for someone else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE erasure_requests SET status = 'cancelled' WHERE employee_id = %L AND status = 'pending' RETURNING status$q$, :gita)), 'cancelled', 'the asker cancels it');
UPDATE employees SET user_id = NULL WHERE id = :gita;
-- Linking Indu to a former employee ended her sessions; she signs in again.
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr2, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set hr2 '''6666666666666666666666666666666666666666666666666666666666666666'''
-- Asha leaves, HR asks, and she is taken back before the approval: nothing of a current employee is erased.
UPDATE employees SET status = 'exited', exit_date = current_date - 1 WHERE id = :asha;
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:ask, :asha, 'Asked by the former employee in writing')), 'pending true 0', 'HR asks for Asha''s');
UPDATE employees SET status = 'active', exit_date = NULL WHERE id = :asha;
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr2, format($q$UPDATE erasure_requests SET status = 'approved' WHERE employee_id = %L AND status = 'pending' RETURNING status$q$, :asha)),
  'error 23514', 'an approval for someone employed again is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$UPDATE erasure_requests SET status = 'cancelled' WHERE employee_id = %L AND status = 'pending' RETURNING status$q$, :asha)), 'cancelled', 'and the asker cancels it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, format($q$INSERT INTO erasure_requests (tenant_id, employee_id, reason) VALUES ('00000000-0000-7000-8000-00000000000a', %L, 'Across companies') RETURNING 1$q$, :gita)),
  'error 42501', 'another company cannot ask for company A''s former employee');

-- 9. The sweeper's queue is the worker's: due objects, done and failed; the app sees counts only.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.file_object_purges_waiting()::text$q$), '{"stuck": 0, "waiting": 3}', 'the company sees how many objects wait');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT app.file_object_purges_waiting()::text$q$), '{"stuck": 0, "waiting": 0}', 'another company sees its own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT count(*)::text FROM file_object_purges$q$), 'error 42501', 'the app never reads the queue');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_app', $q$SELECT count(*)::text FROM app.file_object_purges_due(10)$q$), 'error 42501', 'nor takes from it');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', $q$SELECT count(*)::text FROM app.file_object_purges_due(10)$q$), '3', 'the worker takes the due objects');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT app.file_object_purge_failed(%L, 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000113b1')::text$q$, :A)),
  '1', 'a failed removal counts an attempt');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', $q$SELECT count(*)::text FROM app.file_object_purges_due(10)$q$), '2', 'and waits an hour before the next');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT app.file_object_purge_done(%L, 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000113b3')::text$q$, :A)),
  'true', 'a removed object leaves the queue');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT app.file_object_purge_done(%L, 'tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000113b5')::text$q$, :B)),
  'false', 'another company''s key is not its to remove');
SELECT pg_temp.assert_eq((SELECT count(*) FROM file_object_purges WHERE tenant_id = :A), 2::bigint, 'two still wait');
