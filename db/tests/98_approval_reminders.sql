-- Migration 00074 (IMP-158; owner decision 2026-12-16 item 14, BR-APR-001): approval reminders,
-- escalation and delegation. approval_settings (area approvals: a reminder after 2 working days,
-- escalation to HR after 5, delegation on) is versioned and lockable; working days follow the
-- company's working week and company-wide holidays; the worker's job reminds and escalates each
-- pending step once; a delegate decides within the range only and never a bank or PAN change; the
-- HR holder a step escalated to decides it and so does the approver. Red first: before 00074 none
-- of these exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uAsha '''00000000-0000-7000-8000-0000000000a1'''
\set uMgr '''00000000-0000-7000-8000-0000000098a1'''
\set uDel '''00000000-0000-7000-8000-0000000098a2'''
\set uHr '''00000000-0000-7000-8000-0000000098a3'''
\set uAdm '''00000000-0000-7000-8000-0000000098a4'''
\set uNo '''00000000-0000-7000-8000-0000000098a5'''
\set uMgr2 '''00000000-0000-7000-8000-0000000098a6'''
\set uBank '''00000000-0000-7000-8000-0000000098a7'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'ar-mgr@tenant-a.example', 'Mohan Manager', 'active'),
  (:uDel, :A, 'ar-del@tenant-a.example', 'Divya Delegate', 'active'),
  (:uHr, :A, 'ar-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uAdm, :A, 'ar-admin@tenant-a.example', 'Arun Admin', 'active'),
  (:uNo, :A, 'ar-none@tenant-a.example', 'Nikhil None', 'active'),
  (:uMgr2, :A, 'ar-mgr2@tenant-a.example', 'Meera Manager', 'active'),
  (:uBank, :A, 'ar-bank@tenant-a.example', 'Bhuvan Bank', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000098d1', :A, 'ar_decide_test', 'Approval reminders decider test', false, false),
  ('00000000-0000-7000-8000-0000000098d2', :A, 'ar_hr_test', 'Approval reminders HR test', false, false),
  ('00000000-0000-7000-8000-0000000098d3', :A, 'ar_admin_test', 'Approval reminders admin test', false, false),
  ('00000000-0000-7000-8000-0000000098d4', :A, 'ar_bank_test', 'Approval reminders bank test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000098d1', 'approvals.decide', 'use'),
  (:A, '00000000-0000-7000-8000-0000000098d2', 'leave.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000098d3', 'organization.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000098d4', 'employees.bank.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000098d4', 'approvals.decide', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000098f1', :A, :uMgr, '00000000-0000-7000-8000-0000000098d1', true, :uMgr),
  ('00000000-0000-7000-8000-0000000098f2', :A, :uDel, '00000000-0000-7000-8000-0000000098d1', true, :uDel),
  ('00000000-0000-7000-8000-0000000098f3', :A, :uHr, '00000000-0000-7000-8000-0000000098d2', true, :uHr),
  ('00000000-0000-7000-8000-0000000098f4', :A, :uAdm, '00000000-0000-7000-8000-0000000098d3', true, :uAdm),
  ('00000000-0000-7000-8000-0000000098f5', :A, :uMgr2, '00000000-0000-7000-8000-0000000098d1', true, :uMgr2),
  ('00000000-0000-7000-8000-0000000098f6', :A, :uBank, '00000000-0000-7000-8000-0000000098d4', true, :uBank);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uDel, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uHr, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uNo, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMgr2, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
-- The worker's job at a given time, as acube_worker: "reminded escalated".
CREATE FUNCTION pg_temp.run_job(at timestamptz) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_worker;
  SELECT j.reminded || ' ' || j.escalated INTO v FROM app.approval_reminders_run(at) j;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
-- A pending request by Asha with one step for an approver, submitted at a time: the step's id.
CREATE FUNCTION pg_temp.request(kind text, approver uuid, at timestamptz) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE r uuid; s uuid;
BEGIN
  INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id, submitted_at)
  VALUES ('00000000-0000-7000-8000-00000000000a', kind, gen_random_uuid(), '00000000-0000-7000-8000-0000000000a1', at) RETURNING id INTO r;
  INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id)
  VALUES ('00000000-0000-7000-8000-00000000000a', r, 1, approver) RETURNING id INTO s;
  RETURN s;
END
$$;
\set mgr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set del '''2222222222222222222222222222222222222222222222222222222222222222'''
\set hr '''3333333333333333333333333333333333333333333333333333333333333333'''
\set adm '''4444444444444444444444444444444444444444444444444444444444444444'''
\set none '''5555555555555555555555555555555555555555555555555555555555555555'''
\set mgr2 '''6666666666666666666666666666666666666666666666666666666666666666'''
\set asha '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bala '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

-- 1. The owner's defaults (item 14), per company, in the approvals area with a baseline version.
SELECT pg_temp.assert_eq((SELECT reminder_working_days || ' ' || escalation_working_days || ' ' || delegation_enabled::text FROM approval_settings WHERE tenant_id = :A),
  '2 5 true', 'the defaults: remind after 2 working days, escalate after 5, delegation on');
SELECT pg_temp.assert_eq((SELECT reminder_working_days || ' ' || escalation_working_days FROM approval_settings WHERE tenant_id = :B), '2 5', 'Tenant B has its own');
SELECT pg_temp.assert_eq((SELECT owner_permission || ' ' || period_kind || ' ' || screen_path FROM app.policy_setting_areas WHERE key = 'approvals'),
  -- Z-31c (KL-129, 00173) changed the owner from organization.settings.manage to leave.manage, the
  -- code that already let HR save these settings, so HR sees the area and its lock.
  'leave.manage none /admin/approvals', 'the approvals area: HR (an org admin sees every area), not period-based');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'approvals' AND version = 1 AND effective_from IS NULL), 1::bigint,
  'a baseline version from the start');

-- 2. Working days: the company's week (Saturday and Sunday off) and company-wide holidays only.
INSERT INTO holiday_calendars (id, tenant_id, year, status, published_at) VALUES ('00000000-0000-7000-8000-0000000098c1', :A, 2027, 'published', now());
INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES (:A, '00000000-0000-7000-8000-0000000098c1', '2027-01-26', 'Republic Day');
SELECT pg_temp.assert_eq(app.approval_working_days(:A, '2027-01-22', '2027-01-25'), 1, 'Friday to Monday: the weekend does not count');
SELECT pg_temp.assert_eq(app.approval_working_days(:A, '2027-01-22', '2027-01-29'), 4, 'Friday to Friday: less the weekend and the holiday');
SELECT pg_temp.assert_eq(app.approval_working_days(:B, '2027-01-22', '2027-01-29'), 5, 'another company''s holiday does not count');
SELECT pg_temp.assert_eq(app.approval_working_days(:A, '2027-01-29', '2027-01-22'), 0, 'backwards is none');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.approval_working_days(uuid, date, date)', 'EXECUTE'), false, 'owner only');

-- 3. The job: once reminded after 2 working days, once escalated to HR after 5.
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.approval_reminders_run(timestamptz)', 'EXECUTE'), false, 'the application cannot run the job');
SELECT pg_temp.assert_eq(has_function_privilege('acube_worker', 'app.approval_reminders_run(timestamptz)', 'EXECUTE'), true, 'the worker runs it');
CREATE TEMP TABLE steps (name text PRIMARY KEY, id uuid);
GRANT SELECT ON steps TO acube_app, acube_worker;
-- Friday 22 January 2027, 11:30 IST.
INSERT INTO steps VALUES ('leave', pg_temp.request('leave.request', :uMgr, '2027-01-22 06:00Z'));
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-01-25 06:00Z'), '0 0', 'Monday: one working day, nothing yet');
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-01-27 06:00Z'), '1 0', 'Wednesday: two working days (Tuesday a holiday): reminded');
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-01-27 07:00Z'), '0 0', 'the next hour: not again');
SELECT pg_temp.assert_eq((SELECT kind || ' ' || user_id::text || ' ' || working_days FROM approval_step_events WHERE approval_step_id = (SELECT id FROM steps WHERE name = 'leave')),
  'reminded ' || :uMgr || ' 2', 'the reminder went to the approver');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :uMgr AND notification_type = 'approval.reminder'), 1::bigint, 'one in-app reminder');
-- 00146 (Z-45) changed this rule: reminders are now emailed under the usual switches. With no mailer
-- key in this test, the one email delivery is suppressed as not configured (it was "no delivery").
SELECT pg_temp.assert_eq((SELECT string_agg(d.status || ' ' || d.last_error, ',') FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.notification_type IN ('approval.reminder', 'approval.escalated')),
  'suppressed not_configured', 'the reminder''s email is recorded, suppressed without a mailer key');
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-01-29 06:00Z'), '0 0', 'four working days: no escalation yet');
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-02-01 06:00Z'), '0 1', 'Monday 1 February: five working days: escalated');
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-02-02 06:00Z'), '0 0', 'not again');
SELECT pg_temp.assert_eq((SELECT user_id::text FROM approval_step_events WHERE approval_step_id = (SELECT id FROM steps WHERE name = 'leave') AND kind = 'escalated'),
  :uHr, 'escalated to the all-branch leave.manage holder, not the requester or the approver');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE recipient_user_id = :uHr AND notification_type = 'approval.escalated'), 1::bigint, 'HR told once');
-- Who may act on it now: the approver still, and the HR holder; nobody else.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.approval_step_role((SELECT id FROM steps WHERE name = 'leave'))$q$), 'approver', 'the approver keeps it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT app.approval_step_role((SELECT id FROM steps WHERE name = 'leave'))$q$), 'escalated', 'HR may decide it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:none, $q$SELECT app.approval_step_role((SELECT id FROM steps WHERE name = 'leave'))$q$), 'null', 'nobody else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT count(*)::text FROM approval_requests$q$), '1', 'HR reads the escalated request');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT count(*)::text FROM approval_step_events$q$), '2', 'the approver sees the step''s events');
SELECT pg_temp.assert_eq(pg_temp.as_app(:none, $q$SELECT count(*)::text FROM approval_step_events$q$), '0', 'others see none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bala, $q$SELECT count(*)::text FROM approval_step_events$q$), '0', 'another company sees none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO approval_step_events (tenant_id, approval_step_id, kind, user_id, working_days)
  SELECT tenant_id, id, 'reminded', approver_user_id, 0 FROM approval_steps LIMIT 1 RETURNING 'x'$q$), 'error 42501', 'only the job writes events');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH u AS (UPDATE approval_steps SET status = 'approved', decided_by_user_id = app.current_user_id(), decided_at = now()
  WHERE id = (SELECT id FROM steps WHERE name = 'leave') RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'the HR holder decides the escalated step');
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-02-03 06:00Z'), '0 0', 'a decided step is left alone');

-- Bank and PAN changes escalate only to another bank permission holder who decides approvals.
INSERT INTO steps VALUES ('bank', pg_temp.request('employee.bank_change', :uMgr2, '2027-01-22 06:00Z'));
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-02-01 06:00Z'), '1 1', 'reminded and escalated in one run');
SELECT pg_temp.assert_eq((SELECT user_id::text FROM approval_step_events WHERE approval_step_id = (SELECT id FROM steps WHERE name = 'bank') AND kind = 'escalated'),
  :uBank, 'a bank change goes to the bank permission holder, not leave HR');

-- 4. Settings: an org admin or HR changes them; the next run uses the change; a lock stops them.
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha, $q$WITH u AS (UPDATE approval_settings SET reminder_working_days = 1 RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'an employee changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH u AS (UPDATE approval_settings SET reminder_working_days = 5, escalation_working_days = 5 RETURNING 1) SELECT count(*)::text FROM u$q$),
  'error 23514', 'escalation comes after the reminder');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$WITH u AS (UPDATE approval_settings SET reminder_working_days = 3 RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'an org admin changes them');
SELECT pg_temp.assert_eq((SELECT value ->> 'reminder_working_days' || ' ' || source FROM policy_setting_versions WHERE tenant_id = :A AND area = 'approvals' ORDER BY version DESC LIMIT 1),
  '3 Company setting', 'a new version with its source');
-- Friday 5 March 2027.
INSERT INTO steps VALUES ('later', pg_temp.request('leave.request', :uMgr, '2027-03-05 06:00Z'));
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-03-09 06:00Z'), '0 0', 'two working days: under the new three');
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-03-10 06:00Z'), '1 0', 'three working days: reminded');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH u AS (UPDATE approval_settings SET escalation_working_days = 0 RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'HR turns escalation off');
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-04-30 06:00Z'), '0 0', 'never escalated while off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('approvals', 'Settled for the year')$q$), 'locked', 'an org admin locks them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH u AS (UPDATE approval_settings SET escalation_working_days = 5 RETURNING 1) SELECT count(*)::text FROM u$q$), 'error ACB11', 'locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('approvals', 'Open again')$q$), 'unlocked', 'unlocked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH u AS (UPDATE approval_settings SET escalation_working_days = 5 RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'changed again');

-- 5. Delegation: to someone who decides approvals, for a range from today, never overlapping.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
  VALUES (app.current_tenant_id(), app.current_user_id(), '00000000-0000-7000-8000-0000000098a2', (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t), (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) + 10, 'Annual leave') RETURNING 'ok'$q$),
  'ok', 'the manager delegates to Divya');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
  VALUES (app.current_tenant_id(), app.current_user_id(), app.current_user_id(), (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) + 20, (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) + 21, 'Myself') RETURNING 'ok'$q$),
  'error 23514', 'never to oneself');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
  VALUES (app.current_tenant_id(), app.current_user_id(), '00000000-0000-7000-8000-0000000098a5', (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) + 20, (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) + 21, 'No rights') RETURNING 'ok'$q$),
  'error 23514', 'the delegate must decide approvals');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
  VALUES (app.current_tenant_id(), app.current_user_id(), '00000000-0000-7000-8000-0000000098a6', (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) + 5, (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) + 15, 'Overlap') RETURNING 'ok'$q$),
  'error 23P01', 'ranges of one person never overlap');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
  VALUES (app.current_tenant_id(), app.current_user_id(), '00000000-0000-7000-8000-0000000098a2', (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) - 30, (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) - 25, 'Past') RETURNING 'ok'$q$),
  'error 23514', 'never back-dated');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha, $q$INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
  VALUES (app.current_tenant_id(), app.current_user_id(), '00000000-0000-7000-8000-0000000098a2', (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t), (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) + 1, 'Not an approver') RETURNING 'ok'$q$),
  'error 42501', 'only an approver delegates');
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$SELECT count(*)::text FROM approval_delegations$q$), '1', 'the delegate sees it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:none, $q$SELECT count(*)::text FROM approval_delegations$q$), '0', 'others do not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bala, $q$SELECT count(*)::text FROM approval_delegations$q$), '0', 'another company does not');
-- Within the range the delegate decides the manager's pending steps, never a bank or PAN change.
INSERT INTO steps VALUES ('delegated', pg_temp.request('leave.request', :uMgr, now()));
INSERT INTO steps VALUES ('pan', pg_temp.request('employee.pan_change', :uMgr, now()));
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$SELECT app.approval_step_role((SELECT id FROM steps WHERE name = 'delegated'))$q$), 'delegate', 'a delegate today');
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$SELECT app.approval_step_role((SELECT id FROM steps WHERE name = 'pan'))$q$), 'null', 'a PAN change is never delegated');
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$SELECT count(*)::text FROM approval_requests r JOIN approval_steps s ON s.approval_request_id = r.id
  WHERE s.id = (SELECT id FROM steps WHERE name = 'pan')$q$), '0', 'nor seen');
-- Out of range: Meera's delegation to Divya starts in twenty days.
INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
  VALUES (:A, :uMgr2, :uDel, app.company_today(:A) + 20, app.company_today(:A) + 25, 'Later trip');
INSERT INTO steps VALUES ('meera', pg_temp.request('leave.request', :uMgr2, now()));
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$SELECT app.approval_step_role((SELECT id FROM steps WHERE name = 'meera'))$q$), 'null', 'outside the range: no');
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$WITH u AS (UPDATE approval_steps SET status = 'approved', decided_by_user_id = app.current_user_id(), decided_at = now()
  WHERE id = (SELECT id FROM steps WHERE name = 'meera') RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'nor decided');
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$WITH u AS (UPDATE approval_steps SET status = 'approved', decided_by_user_id = '00000000-0000-7000-8000-0000000098a1', decided_at = now()
  WHERE id = (SELECT id FROM steps WHERE name = 'delegated') RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 42501', 'the delegate decides as themselves');
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$WITH u AS (UPDATE approval_steps SET status = 'approved', decided_by_user_id = app.current_user_id(), decided_at = now()
  WHERE id = (SELECT id FROM steps WHERE name = 'delegated') RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'the delegate decides within the range');
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$SELECT app.bound_user_approves(approval_request_id)::text FROM approval_steps WHERE id = (SELECT id FROM steps WHERE name = 'delegated')$q$),
  'true', 'and still reads what they decided');
-- Switched off, delegation stops at once.
INSERT INTO steps VALUES ('off', pg_temp.request('leave.request', :uMgr, now()));
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$WITH u AS (UPDATE approval_settings SET delegation_enabled = false RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'delegation off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$SELECT app.approval_step_role((SELECT id FROM steps WHERE name = 'off'))$q$), 'null', 'no delegate while off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO approval_delegations (tenant_id, from_user_id, to_user_id, start_date, end_date, reason)
  VALUES (app.current_tenant_id(), app.current_user_id(), '00000000-0000-7000-8000-0000000098a2', (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) + 40, (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) + 41, 'While off') RETURNING 'ok'$q$),
  'error 23514', 'nor a new delegation');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$WITH u AS (UPDATE approval_settings SET delegation_enabled = true RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'delegation on again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$SELECT app.approval_step_role((SELECT id FROM steps WHERE name = 'off'))$q$), 'delegate', 'a delegate again');
-- Cancelled before it starts, or ended early while it runs; never deleted. Z-31c (KL-133, 00173)
-- changed the rule: this asserted 'error 23514' for the started delegation, which is now ended, and
-- its delegate loses the step at once.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$WITH u AS (UPDATE approval_delegations SET cancelled_at = now() WHERE start_date = (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t) RETURNING 1) SELECT count(*)::text FROM u$q$),
  '1', 'a running delegation is ended early');
SELECT pg_temp.assert_eq(pg_temp.as_app(:del, $q$SELECT coalesce(app.approval_step_role((SELECT id FROM steps WHERE name = 'off')), 'none')$q$), 'none', 'the delegate loses the step at once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr2, $q$WITH u AS (UPDATE approval_delegations SET cancelled_at = now() RETURNING 1) SELECT count(*)::text FROM u$q$), '1', 'Meera cancels hers before it starts');
SELECT pg_temp.assert_eq((SELECT count(*) FROM approval_delegations WHERE from_user_id = :uMgr2 AND cancelled_at IS NOT NULL), 1::bigint, 'kept, cancelled');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr2, $q$WITH u AS (UPDATE approval_delegations SET cancelled_at = now() RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 23514', 'once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$WITH u AS (DELETE FROM approval_delegations RETURNING 1) SELECT count(*)::text FROM u$q$), 'error 42501', 'never deleted');

-- 6. The inbox's overdue mark: waited the reminder's working days (three now).
INSERT INTO steps VALUES ('old', pg_temp.request('leave.request', :uMgr, now() - interval '30 days'));
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.approval_step_overdue((SELECT id FROM steps WHERE name = 'old'))::text$q$), 'true', 'thirty days old: overdue');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.approval_step_overdue((SELECT id FROM steps WHERE name = 'off'))::text$q$), 'false', 'new: not overdue');
SELECT pg_temp.assert_eq(pg_temp.as_app(:none, $q$SELECT coalesce(app.approval_step_overdue((SELECT id FROM steps WHERE name = 'old'))::text, 'hidden')$q$), 'hidden', 'not for others');

-- 7. A resignation is accepted by whoever decided its manager step.
SELECT pg_temp.assert_eq(strpos(pg_get_functiondef('app.exit_case_check()'::regprocedure), 's.decided_by_user_id = v_user AND s.status = ''approved''') > 0, true,
  'the resignation check asks who decided the step');

-- 8. Never the requester, even one named as the step's approver (APR-006; Codex, IMP-158).
INSERT INTO steps VALUES ('self', pg_temp.request('leave.request', '00000000-0000-7000-8000-0000000000a1', now()));
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha, $q$SELECT coalesce(app.approval_step_role((SELECT id FROM steps WHERE name = 'self')), 'none')$q$), 'none', 'the requester has no role on their own step');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha, $q$WITH u AS (UPDATE approval_steps SET status = 'approved', decided_by_user_id = app.current_user_id(), decided_at = now()
  WHERE id = (SELECT id FROM steps WHERE name = 'self') RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'nor decides it');