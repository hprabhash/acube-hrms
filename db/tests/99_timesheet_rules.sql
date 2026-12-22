-- Migration 00075 (IMP-160; owner decision 2026-12-16 item 15, BR-TIM-001): the timesheet
-- deadline and rules. timesheet_settings (area timesheets: due Monday 12:00 company time, reminders
-- Friday 16:00 and Monday 10:00, a note for a day over 9 hours, reopening on, Done % off) is
-- versioned and lockable, and a change applies to weeks starting after the company's current week;
-- a submission after the deadline is flagged late, never blocked; a bound user's submission needs a
-- note on a day over the threshold; the week's approver, never the employee, reopens an approved
-- week with a reason; the worker's job reminds each unsubmitted week once per kind. Red first:
-- before 00075 none of these exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uAsha '''00000000-0000-7000-8000-0000000000a1'''
\set uMgr '''00000000-0000-7000-8000-0000000099a1'''
\set uHr '''00000000-0000-7000-8000-0000000099a2'''
\set uAdm '''00000000-0000-7000-8000-0000000099a3'''
\set uOther '''00000000-0000-7000-8000-0000000099a4'''
\set cl '''00000000-0000-7000-8000-0000000099c1'''
\set p1 '''00000000-0000-7000-8000-0000000099c2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'tr-mgr@tenant-a.example', 'Mohan Manager', 'active'),
  (:uHr, :A, 'tr-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uAdm, :A, 'tr-admin@tenant-a.example', 'Arun Admin', 'active'),
  (:uOther, :A, 'tr-other@tenant-a.example', 'Olga Other', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000099d1', :A, 'tr_hr_test', 'Timesheet rules HR test', false, false),
  ('00000000-0000-7000-8000-0000000099d2', :A, 'tr_admin_test', 'Timesheet rules admin test', false, false),
  ('00000000-0000-7000-8000-0000000099d3', :A, 'tr_view_test', 'Timesheet rules viewer test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  -- Since 00186 (Z-34b, D-23 (4)) the settings follow timesheets.settings.manage, which HR and org
  -- admins hold by default; these test roles gained it with the rule.
  (:A, '00000000-0000-7000-8000-0000000099d1', 'leave.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000099d1', 'timesheets.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000099d2', 'organization.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000099d2', 'timesheets.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-0000000099d3', 'timesheets.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000099f1', :A, :uHr, '00000000-0000-7000-8000-0000000099d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000099f2', :A, :uAdm, '00000000-0000-7000-8000-0000000099d2', true, :uAdm),
  ('00000000-0000-7000-8000-0000000099f3', :A, :uOther, '00000000-0000-7000-8000-0000000099d3', true, :uOther);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uHr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAdm, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOther, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set mgr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set hr '''2222222222222222222222222222222222222222222222222222222222222222'''
\set adm '''3333333333333333333333333333333333333333333333333333333333333333'''
\set other '''4444444444444444444444444444444444444444444444444444444444444444'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''

INSERT INTO clients (id, tenant_id, code, name) VALUES (:cl, :A, 'TRC', 'Timesheet rules client');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable) VALUES (:p1, :A, :cl, 'TRP1', 'Rules project', '2026-01-01', true);
INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable) VALUES
  (:A, :p1, :asha, '2026-01-01', NULL, 100, true);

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
-- The worker's job at a given time, as acube_worker: "week due".
CREATE FUNCTION pg_temp.run_job(at timestamptz) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_worker;
  SELECT j.week_reminders || ' ' || j.due_reminders INTO v FROM app.timesheet_reminders_run(at) j;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
-- Asha's week with one entry on its Monday of the given hours (written by the owner).
CREATE FUNCTION pg_temp.week(ws date, hrs numeric) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE w uuid;
BEGIN
  INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', ws) RETURNING id INTO w;
  INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
  VALUES ('00000000-0000-7000-8000-00000000000a', w, '00000000-0000-7000-8000-0000000000a5', ws, '00000000-0000-7000-8000-0000000099c2', 'Work', 8, hrs);
  RETURN w;
END
$$;
-- A pending timesheet request for a week with one step for the manager: its id.
CREATE FUNCTION pg_temp.request(w uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE r uuid;
BEGIN
  INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'timesheet.week', w, '00000000-0000-7000-8000-0000000000a1') RETURNING id INTO r;
  INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id)
  VALUES ('00000000-0000-7000-8000-00000000000a', r, 1, '00000000-0000-7000-8000-0000000099a1');
  RETURN r;
END
$$;
-- Submitted by the owner at a given time, then (optionally) approved by the manager.
CREATE FUNCTION pg_temp.submit_at(w uuid, at timestamptz) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = pg_temp.request(w), submitted_at = at WHERE id = w;
  RETURN (SELECT coalesce(late::text, 'null') FROM timesheet_weeks WHERE id = w);
END
$$;
CREATE FUNCTION pg_temp.approve(w uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r uuid;
BEGIN
  SELECT approval_request_id INTO r FROM timesheet_weeks WHERE id = w;
  UPDATE approval_steps SET status = 'approved', decided_by_user_id = approver_user_id, decided_at = now() WHERE approval_request_id = r;
  UPDATE approval_requests SET status = 'approved', decided_at = now() WHERE id = r;
  UPDATE timesheet_weeks SET status = 'approved' WHERE id = w;
END
$$;

-- 1. The owner's defaults (item 15), per company, in the timesheets area with a baseline version.
SELECT pg_temp.assert_eq((SELECT deadline_weekday || ' ' || deadline_time || ' ' || week_reminder_weekday || ' ' || week_reminder_time || ' '
                                 || due_reminder_weekday || ' ' || due_reminder_time || ' ' || note_above_hours || ' ' || reopen_enabled || ' ' || done_percent_enabled
                            FROM timesheet_settings WHERE tenant_id = :A),
  '1 12:00:00 5 16:00:00 1 10:00:00 9.00 true false', 'the defaults: Monday 12:00, Friday 16:00, Monday 10:00, 9 hours, reopen on, Done % off');
SELECT pg_temp.assert_eq((SELECT note_above_hours::text FROM timesheet_settings WHERE tenant_id = :B), '9.00', 'Tenant B has its own');
SELECT pg_temp.assert_eq((SELECT owner_permission || ' ' || period_kind || ' ' || screen_path FROM app.policy_setting_areas WHERE key = 'timesheets'),
  'timesheets.settings.manage timesheet_week /timesheets/settings', 'the timesheets area: its own permission since 00186 (Z-34b), by timesheet week');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_setting_versions WHERE tenant_id = :A AND area = 'timesheets' AND version = 1 AND effective_from IS NULL), 1::bigint,
  'a baseline version from the start');
SELECT pg_temp.assert_eq((SELECT app.policy_closed_through_of(:A, 'timesheets') - app.company_today(:A) BETWEEN 0 AND 6
                                 AND extract(isodow FROM app.policy_closed_through_of(:A, 'timesheets')) = 7), true,
  'closed through the Sunday of the company''s current week');

-- 2. The deadline in the company's time zone: Monday 12:00 IST for the past week.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT ((app.timesheet_rules('2026-11-30', NULL)->>'deadline_at')::timestamptz = '2026-12-07 12:00+05:30')::text$q$),
  'true', 'the week of 30 Nov is due on Monday 7 Dec at 12:00 IST');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT app.timesheet_rules('2026-11-30', NULL)->>'version'$q$), '1', 'by the baseline version');
SELECT pg_temp.assert_eq(pg_temp.submit_at(pg_temp.week('2026-11-30', 8), '2026-12-07 11:59+05:30'), 'false', '11:59 on Monday: on time');
SELECT pg_temp.assert_eq(pg_temp.submit_at(pg_temp.week('2026-11-23', 8), '2026-11-30 12:01+05:30'), 'true', '12:01 on Monday: late, and still submitted');
SELECT pg_temp.assert_eq((SELECT status || ' ' || rules_version FROM timesheet_weeks WHERE week_start = '2026-11-23' AND employee_id = :asha), 'submitted 1',
  'a late week is flagged, not blocked, under version 1');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE timesheet_weeks SET late = false RETURNING 'changed'$q$), 'error 42501', 'nobody clears the flag');

-- 3. A day over 9 hours needs a note when a person submits.
CREATE TEMP TABLE wk (name text PRIMARY KEY, id uuid, apr uuid);
GRANT SELECT ON wk TO acube_app;
INSERT INTO wk SELECT 'long', w, pg_temp.request(w) FROM pg_temp.week('2026-12-07', 9.25) w;
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = (SELECT apr FROM wk WHERE name = 'long'), submitted_at = now()
  WHERE id = (SELECT id FROM wk WHERE name = 'long') RETURNING status$q$), 'error 23514', '9.25 hours without a note is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE timesheet_entries SET note = '  ' WHERE week_id = (SELECT id FROM wk WHERE name = 'long') RETURNING 'ok'$q$),
  'error 23514', 'a note is not blank');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE timesheet_entries SET note = 'Release night' WHERE week_id = (SELECT id FROM wk WHERE name = 'long') RETURNING 'ok'$q$),
  'ok', 'Asha adds a note');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = (SELECT apr FROM wk WHERE name = 'long'), submitted_at = '2020-01-01'
  WHERE id = (SELECT id FROM wk WHERE name = 'long') RETURNING status$q$), 'submitted', 'with a note it goes');
SELECT pg_temp.assert_eq((SELECT submitted_at > now() - interval '1 minute' FROM timesheet_weeks WHERE id = (SELECT id FROM wk WHERE name = 'long')), true,
  'a person''s submission is stamped now, whatever the client sends');
INSERT INTO wk SELECT 'nine', w, pg_temp.request(w) FROM pg_temp.week('2026-12-14', 9) w;
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = (SELECT apr FROM wk WHERE name = 'nine')
  WHERE id = (SELECT id FROM wk WHERE name = 'nine') RETURNING status$q$), 'submitted', 'exactly 9 hours needs no note');


-- 4. The settings: an org admin or HR (all branches) changes them; a change applies to weeks
--    starting after this week; Tenant B and the past keep theirs.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$WITH u AS (UPDATE timesheet_settings SET note_above_hours = 10 RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'an employee changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, $q$WITH u AS (UPDATE timesheet_settings SET note_above_hours = 10 RETURNING 1) SELECT count(*)::text FROM u$q$), '0', 'nor a timesheet viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH u AS (UPDATE timesheet_settings SET note_above_hours = 10.5, reopen_enabled = false, week_reminder_time = '17:00' RETURNING 1) SELECT count(*)::text FROM u$q$),
  '1', 'HR changes them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH u AS (UPDATE timesheet_settings SET due_reminder_weekday = 1, due_reminder_time = '13:00' RETURNING 1) SELECT count(*)::text FROM u$q$),
  'error 23514', 'the due reminder comes before the deadline');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH u AS (UPDATE timesheet_settings SET note_above_hours = 9.1 RETURNING 1) SELECT count(*)::text FROM u$q$),
  'error 23514', 'quarter hours');
SELECT pg_temp.assert_eq((SELECT effective_from = app.policy_closed_through_of(:A, 'timesheets') + 1 AND extract(isodow FROM effective_from) = 1
                            FROM policy_setting_versions WHERE tenant_id = :A AND area = 'timesheets' AND version = 2), true,
  'version 2 takes effect on the Monday after this week');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT (app.timesheet_rules('2030-01-07', NULL)->>'note_above_hours') || ' ' || (app.timesheet_rules('2030-01-07', NULL)->>'version')$q$),
  '10.50 2', 'a later week follows the change');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT app.timesheet_rules('2026-11-30', NULL)->>'note_above_hours'$q$), '9.00', 'a past week keeps its rules');
SELECT pg_temp.assert_eq((SELECT note_above_hours::text FROM timesheet_settings WHERE tenant_id = :B), '9.00', 'Tenant B is untouched');
-- The new threshold is the check for a later week.
INSERT INTO wk SELECT 'later', w, pg_temp.request(w) FROM pg_temp.week('2030-01-07', 10.5) w;
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = (SELECT apr FROM wk WHERE name = 'later')
  WHERE id = (SELECT id FROM wk WHERE name = 'later') RETURNING rules_version::text$q$), '2', '10.5 hours under a 10.5-hour threshold needs no note, by version 2');

-- 5. Reopening: the week's approver, with a reason, while the week's rules allow it.
SELECT pg_temp.approve((SELECT id FROM wk WHERE name = 'long'));
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT app.reopen_timesheet_week((SELECT id FROM wk WHERE name = 'long'), 'I made a mistake')$q$),
  'not_approver', 'never the employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, $q$SELECT app.reopen_timesheet_week((SELECT id FROM wk WHERE name = 'long'), 'Looks wrong')$q$),
  'not_approver', 'nor a timesheet viewer');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.reopen_timesheet_week((SELECT id FROM wk WHERE name = 'nine'), 'Wrong project')$q$),
  'not_approved', 'only an approved week');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.reopen_timesheet_week((SELECT id FROM wk WHERE name = 'long'), ' x ')$q$), 'reason', 'a reason of 3 characters or more');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.reopen_timesheet_week('00000000-0000-7000-8000-000000000000', 'Wrong project')$q$), 'not_found', 'no such week');
-- An approved week goes back to draft only through the function: the guard refuses the move, and
-- the reopen columns are not granted.
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$UPDATE timesheet_weeks SET status = 'draft', approval_request_id = NULL WHERE id = (SELECT id FROM wk WHERE name = 'long') RETURNING 'ok'$q$),
  'error 23514', 'not by a direct update');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$UPDATE timesheet_weeks SET reopened_at = now() WHERE id = (SELECT id FROM wk WHERE name = 'long') RETURNING 'ok'$q$),
  'error 42501', 'nor by writing the reopen columns');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.reopen_timesheet_week((SELECT id FROM wk WHERE name = 'long'), 'Wrong project on Monday')$q$),
  'reopened', 'the approver reopens it');
SELECT pg_temp.assert_eq((SELECT status || ' ' || (approval_request_id IS NULL) || ' ' || reopened_by || ' ' || reopen_reason || ' ' || late FROM timesheet_weeks WHERE id = (SELECT id FROM wk WHERE name = 'long')),
  'draft true 00000000-0000-7000-8000-0000000099a1 Wrong project on Monday true', 'back to draft, with who and why; the late flag stays');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE timesheet_entries SET actual_hours = 8 WHERE week_id = (SELECT id FROM wk WHERE name = 'long') RETURNING 'ok'$q$),
  'ok', 'Asha corrects it');
-- Reopening is off for weeks after this one (version 2).
SELECT pg_temp.approve((SELECT id FROM wk WHERE name = 'later'));
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT app.reopen_timesheet_week((SELECT id FROM wk WHERE name = 'later'), 'Wrong project')$q$),
  'reopen_off', 'not while the week''s rules turn it off');

-- 6. The lock: an org admin locks the area and HR's change is refused.
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.lock_policy_setting('timesheets', 'Agreed with the delivery leads')$q$), 'locked', 'locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH u AS (UPDATE timesheet_settings SET note_above_hours = 11 RETURNING 1) SELECT count(*)::text FROM u$q$), 'error ACB11', 'refused while locked');
SELECT pg_temp.assert_eq(pg_temp.as_app(:adm, $q$SELECT app.unlock_policy_setting('timesheets', 'Change agreed')$q$), 'unlocked', 'unlocked');

-- 7. The job: once per person, week and kind, in IST, by the week's rules; in-app only.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT j.week_reminders::text FROM app.timesheet_reminders_run(now()) j$q$), 'error 42501', 'only the worker runs it');
-- The week of 9 Nov (baseline rules; Asha has saved nothing for it).
SELECT pg_temp.assert_eq(pg_temp.run_job('2026-11-13 15:59+05:30'), '0 0', 'Friday 15:59 IST: nothing yet');
SELECT pg_temp.assert_eq(pg_temp.run_job('2026-11-13 16:00+05:30'), '1 0', 'Friday 16:00 IST: this week''s reminder to Asha');
SELECT pg_temp.assert_eq(pg_temp.run_job('2026-11-13 18:00+05:30'), '0 0', 'once');
SELECT pg_temp.assert_eq(pg_temp.run_job('2026-11-16 09:59+05:30'), '0 0', 'Monday 09:59: not yet');
SELECT pg_temp.assert_eq(pg_temp.run_job('2026-11-16 10:00+05:30'), '0 1', 'Monday 10:00: last week''s reminder');
SELECT pg_temp.assert_eq(pg_temp.run_job('2026-11-16 11:00+05:30'), '0 0', 'once');
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type || ' ' || title, '; ' ORDER BY notification_type DESC) FROM notifications WHERE recipient_user_id = :uAsha AND notification_type LIKE 'timesheet.reminder%'),
  'timesheet.reminder_week Submit your timesheet for the week of 9 Nov 2026; timesheet.reminder_due Your timesheet for the week of 9 Nov 2026 is due soon', 'two in-app notifications for the week');
-- 00146 (Z-45) changed this rule: timesheet reminders are now emailed under the usual switches. With no
-- mailer key in this test, each email delivery is suppressed as not configured (it was "no delivery").
SELECT pg_temp.assert_eq((SELECT string_agg(d.status || ' ' || d.last_error, ',') FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.notification_type LIKE 'timesheet.reminder%'),
  'suppressed not_configured,suppressed not_configured', 'each reminder''s email is recorded, suppressed without a mailer key');
-- Past the deadline: no reminder (the week is late instead); a submitted week is never reminded.
SELECT pg_temp.assert_eq(pg_temp.run_job('2027-01-04 12:30+05:30'), '0 0', 'Monday 12:30: past the deadline, no due reminder');
SELECT pg_temp.assert_eq(pg_temp.run_job('2026-12-18 16:00+05:30'), '0 0', 'the week of 14 Dec is submitted: nothing');
-- A changed reminder time is used for the weeks after the change: 17:00 in 2030.
SELECT pg_temp.assert_eq(pg_temp.run_job('2030-01-18 16:30+05:30'), '0 0', 'Friday 16:30 in 2030: not yet under version 2');
SELECT pg_temp.assert_eq(pg_temp.run_job('2030-01-18 17:00+05:30'), '1 0', 'Friday 17:00: reminded');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM timesheet_reminders$q$), '3', 'Asha sees her reminders');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$SELECT count(*)::text FROM timesheet_reminders$q$), '0', 'nobody else does');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$WITH d AS (DELETE FROM timesheet_reminders RETURNING 1) SELECT count(*)::text FROM d$q$), 'error 42501', 'never deleted');
-- Done % takes 0 to 100 only.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$UPDATE timesheet_entries SET done_percent = 101 WHERE week_id = (SELECT id FROM wk WHERE name = 'long') RETURNING 'ok'$q$),
  'error 23514', 'Done % is 0 to 100');

-- 8. KL-136 (IMP-210): nobody is reminded for a week with no working day left for them: every day
-- a weekly off, a published holiday or approved full-day leave. A half day still counts.
INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES ('00000000-0000-7000-8000-0000000099e1', :A, 'TRL', 'Rules leave', true, 30);
INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days, status) VALUES
  (:A, :asha, '00000000-0000-7000-8000-0000000099e1', '2031-03-03', '2031-03-07', 'full', 'full', 5, 'approved'),
  (:A, :asha, '00000000-0000-7000-8000-0000000099e1', '2031-03-10', '2031-03-14', 'full', 'first_half', 4.5, 'approved'),
  (:A, :asha, '00000000-0000-7000-8000-0000000099e1', '2031-03-17', '2031-03-20', 'full', 'full', 4, 'approved'),
  (:A, :asha, '00000000-0000-7000-8000-0000000099e1', '2031-03-24', '2031-03-28', 'full', 'full', 5, 'rejected');
INSERT INTO holiday_calendars (id, tenant_id, year, status, published_at) VALUES ('00000000-0000-7000-8000-0000000099e2', :A, 2031, 'published', now());
INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES (:A, '00000000-0000-7000-8000-0000000099e2', '2031-03-21', 'Rules holiday');
SELECT pg_temp.assert_eq(pg_temp.run_job('2031-03-07 17:00+05:30'), '0 0', 'on leave all week: no reminder');
SELECT pg_temp.assert_eq(pg_temp.run_job('2031-03-14 17:00+05:30'), '1 0', 'half of Friday worked: reminded');
SELECT pg_temp.assert_eq(pg_temp.run_job('2031-03-21 17:00+05:30'), '0 0', 'leave and a holiday cover the week: no reminder');
SELECT pg_temp.assert_eq(pg_temp.run_job('2031-03-28 17:00+05:30'), '1 0', 'rejected leave does not count');
