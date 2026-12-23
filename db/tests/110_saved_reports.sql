-- Migration 00086 (IMP-180; owner decision 2026-12-16 item 23; RPT-002): saved report views and their
-- scheduled email. A saved report is read by its owner and by holders of a role it is shared with,
-- each holding reports.view; only the owner changes, shares, schedules or deletes it; another company
-- sees nothing. A schedule's recipients must be able to open the report, at each send too. The
-- worker's job waits while the company does not send email, then tells each recipient once per day
-- due, with a link and never the figures. Red first: before 00086 none of this exists. Fictional data
-- only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uOwn '''00000000-0000-7000-8000-0000000110c1'''
\set uPeer '''00000000-0000-7000-8000-0000000110c2'''
\set uOther '''00000000-0000-7000-8000-0000000110c3'''
\set uPlain '''00000000-0000-7000-8000-0000000110c4'''
\set rOwn '''00000000-0000-7000-8000-0000000110d1'''
\set rTeam '''00000000-0000-7000-8000-0000000110d2'''
\set rOther '''00000000-0000-7000-8000-0000000110d3'''
\set rPlain '''00000000-0000-7000-8000-0000000110d4'''
\set rB '''00000000-0000-7000-8000-0000000110d5'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uOwn, :A, 'rep-owner@tenant-a.example', 'Rekha Owner', 'active'),
  (:uPeer, :A, 'rep-peer@tenant-a.example', 'Pavan Peer', 'active'),
  (:uOther, :A, 'rep-other@tenant-a.example', 'Omar Other', 'active'),
  (:uPlain, :A, 'rep-plain@tenant-a.example', 'Pia Plain', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  (:rOwn, :A, 'rep_owner_test', 'Report owners test', false, false),
  (:rTeam, :A, 'rep_team_test', 'Report team test', false, false),
  (:rOther, :A, 'rep_other_test', 'Report others test', false, false),
  (:rPlain, :A, 'rep_plain_test', 'No reports test', false, false),
  (:rB, :B, 'rep_b_test', 'Tenant B reports test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :rOwn, 'reports.view', 'use'), (:A, :rOwn, 'employees.directory.view', 'use'),
  (:A, :rTeam, 'reports.view', 'use'),
  (:A, :rOther, 'reports.view', 'use'),
  (:A, :rPlain, 'employees.directory.view', 'use'),
  (:B, :rB, 'reports.view', 'use');
-- Pia holds no reports.view, though she holds a role the report is shared with (rPlain).
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000110e1', :A, :uOwn, :rOwn, true, :uOwn),
  ('00000000-0000-7000-8000-0000000110e2', :A, :uPeer, :rTeam, true, :uOwn),
  ('00000000-0000-7000-8000-0000000110e3', :A, :uOther, :rOther, true, :uOwn),
  ('00000000-0000-7000-8000-0000000110e4', :A, :uPlain, :rPlain, true, :uOwn),
  ('00000000-0000-7000-8000-0000000110e5', :B, '00000000-0000-7000-8000-0000000000b1', :rB, true, '00000000-0000-7000-8000-0000000000b1');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uOwn, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPeer, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOther, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPlain, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set own '''1111111111111111111111111111111111111111111111111111111111111111'''
\set peer '''2222222222222222222222222222222222222222222222222222222222222222'''
\set other '''3333333333333333333333333333333333333333333333333333333333333333'''
\set plain '''4444444444444444444444444444444444444444444444444444444444444444'''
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
-- The worker's job at a moment: "sent notified waiting".
CREATE FUNCTION pg_temp.run_job(at timestamptz) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_worker;
  SELECT concat_ws(' ', sent, notified, waiting) INTO v FROM app.report_schedules_run(at);
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set save '$q$INSERT INTO saved_reports (tenant_id, report_key, name, period) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, %L) RETURNING (owner_user_id::text = %L)::text$q$'

-- 1. The audit actions, the notification type and who runs the job.
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'report.%'),
  -- report.exported: a live report's export (00115, Z-09b3a).
  'report.exported,report.saved_created,report.saved_deleted,report.saved_exported,report.saved_updated,report.schedule_removed,report.schedule_set',
  'each change and export is audited by the application');
-- report.schedule_file_sent: a scheduled report's file sent to its recipient (00237, Z-92a2, D-40).
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.database_audit_actions WHERE action LIKE 'report.%'),
  'report.schedule_file_sent,report.schedule_sent', 'and each send by the database');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', category, link_path, email::text, mandatory::text) FROM app.notification_types WHERE notification_type = 'report.scheduled'),
  'system /reports/saved true false', 'an email with a link to the saved reports, never mandatory');
SELECT pg_temp.assert_eq((SELECT title FROM app.notification_types WHERE notification_type = 'report.scheduled'), 'A scheduled report is ready to open ({date})',
  'a fixed title with the day only');
SELECT pg_temp.assert_eq(concat_ws(' ', has_function_privilege('acube_worker', 'app.report_schedules_run(timestamptz)', 'EXECUTE'),
                                        has_function_privilege('acube_app', 'app.report_schedules_run(timestamptz)', 'EXECUTE'),
                                        has_function_privilege('acube_app', 'app.user_sees_saved_report(uuid, uuid, uuid)', 'EXECUTE')),
  't f f', 'the job is the worker''s only; the any-user check is internal');

-- 2. Saving: the owner is whoever saves it; checks on the period and the name.
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format(:save, 'headcount', 'Monthly headcount', 'last_month', :uOwn)), 'true', 'saved, owned by whoever saved it');
SELECT quote_literal(id::text) AS rep FROM saved_reports WHERE name = 'Monthly headcount' \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format(:save, 'headcount', 'MONTHLY HEADCOUNT', 'this_month', :uOwn)), 'error 23505', 'names are unique per owner, whatever the case');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format(:save, 'headcount', 'Monthly headcount', 'this_month', :uOther)), 'true', 'another person may use the same name');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format(:save, 'payroll', 'Pay', 'this_month', :uOwn)), 'error 23514', 'only the five reports');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format(:save, 'leave', 'Leave', 'fixed_dates', :uOwn)), 'error 23514', 'fixed dates need both days');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$INSERT INTO saved_reports (tenant_id, report_key, name, period, from_date, to_date) VALUES ('00000000-0000-7000-8000-00000000000a', 'leave', 'Long', 'fixed_dates', '2025-01-01', '2026-01-02') RETURNING 1$q$),
  'error 23514', 'at most 366 days');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$INSERT INTO saved_reports (tenant_id, report_key, name, period, from_date, to_date) VALUES ('00000000-0000-7000-8000-00000000000a', 'leave', 'Year', 'fixed_dates', '2025-01-01', '2026-01-01') RETURNING 1$q$),
  '1', '366 days is fine');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$INSERT INTO saved_reports (tenant_id, report_key, name, period, branch_id) VALUES ('00000000-0000-7000-8000-00000000000a', 'leave', 'Other branch', 'this_month', '00000000-0000-7000-8000-0000000000b2') RETURNING 1$q$),
  'error 23503', 'a branch of the company only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:plain, format(:save, 'headcount', 'Mine', 'this_month', :uPlain)), 'error 42501', 'no reports.view, no saving');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO saved_reports (tenant_id, owner_user_id, report_key, name, period) VALUES (%L, %L, 'headcount', 'For Pavan', 'this_month') RETURNING 1$q$, :A, :uPeer)),
  'error 42501', 'nobody saves in another''s name');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$WITH u AS (UPDATE saved_reports SET report_key = 'leave' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :rep)),
  'error 42501', 'the report never changes');

-- 3. Reading: the owner; a role it is shared with, with reports.view; nobody else; never another company.
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$SELECT count(*)::text FROM saved_reports WHERE id = %L$q$, :rep)), '0', 'not shared yet: the peer sees nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$INSERT INTO saved_report_shares (tenant_id, saved_report_id, role_id) VALUES (%L, %L, %L) RETURNING 1$q$, :A, :rep, :rTeam)),
  'error 42501', 'only the owner shares');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO saved_report_shares (tenant_id, saved_report_id, role_id) VALUES (%L, %L, %L) RETURNING 1$q$, :A, :rep, :rTeam)),
  '1', 'the owner shares it with the team role');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO saved_report_shares (tenant_id, saved_report_id, role_id) VALUES (%L, %L, %L) RETURNING 1$q$, :A, :rep, :rPlain)),
  '1', 'and with a role without reports.view');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO saved_report_shares (tenant_id, saved_report_id, role_id) VALUES (%L, %L, %L) RETURNING 1$q$, :A, :rep, :rB)),
  'error 23503', 'never with another company''s role');
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$SELECT name FROM saved_reports WHERE id = %L$q$, :rep)), 'Monthly headcount', 'a holder of the shared role reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$SELECT app.bound_user_sees_saved_report(%L)::text || ' ' || app.bound_user_owns_saved_report(%L)::text$q$, :rep, :rep)),
  'true false', 'sees it, does not own it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:plain, $q$SELECT count(*)::text FROM saved_reports$q$), '0', 'a shared role without reports.view reads nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format($q$SELECT count(*)::text FROM saved_reports WHERE id = %L$q$, :rep)), '0', 'reports.view alone does not open another''s report');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, $q$SELECT count(*)::text FROM saved_reports$q$), '1', 'Omar reads his own only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM saved_reports$q$), '0', 'another company reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM saved_report_shares$q$), '0', 'nor its shares');
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$WITH u AS (UPDATE saved_reports SET name = 'Mine now' WHERE id = %L RETURNING 1) SELECT count(*)::text FROM u$q$, :rep)),
  '0', 'a viewer changes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$WITH d AS (DELETE FROM saved_reports WHERE id = %L RETURNING 1) SELECT count(*)::text FROM d$q$, :rep)),
  '0', 'a viewer deletes nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$WITH d AS (DELETE FROM saved_report_shares WHERE saved_report_id = %L RETURNING 1) SELECT count(*)::text FROM d$q$, :rep)),
  '0', 'nor unshares it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$WITH u AS (UPDATE saved_reports SET name = 'Headcount last month' WHERE id = %L RETURNING version) SELECT version::text FROM u$q$, :rep)),
  '2', 'the owner renames it; the version counts');

-- 4. The next day a schedule is due.
SELECT pg_temp.assert_eq(concat_ws(' ',
    app.report_schedule_next('weekly', 1, NULL, '2026-12-16'), app.report_schedule_next('weekly', 3, NULL, '2026-12-16'),
    app.report_schedule_next('monthly', NULL, 1, '2026-12-16'), app.report_schedule_next('monthly', NULL, 28, '2026-12-16'),
    app.report_schedule_next('quarterly', NULL, 5, '2026-12-16'), app.report_schedule_next('quarterly', NULL, 5, '2027-01-05'),
    app.report_schedule_next('quarterly', NULL, 5, '2027-01-06')),
  '2026-12-21 2026-12-16 2027-01-01 2026-12-28 2027-01-05 2027-01-05 2027-04-05', 'weekly, monthly and quarterly days, on or after the day');

-- 5. Schedules: the owner's; the next day is the database's; recipients must be able to open it.
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$INSERT INTO report_schedules (tenant_id, saved_report_id, cadence, weekday) VALUES (%L, %L, 'weekly', 1) RETURNING 1$q$, :A, :rep)),
  'error 42501', 'a viewer schedules nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO report_schedules (tenant_id, saved_report_id, cadence, weekday, day_of_month) VALUES (%L, %L, 'weekly', 1, 3) RETURNING 1$q$, :A, :rep)),
  'error 23514', 'a weekly schedule has a weekday only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO report_schedules (tenant_id, saved_report_id, cadence, day_of_month) VALUES (%L, %L, 'monthly', 32) RETURNING 1$q$, :A, :rep)),
  -- D-42 (00231, 2026-12-23): days 29 to 31 are accepted (a day past the month's end is its last day),
  -- so the refused day is now 32 (was 29 under the 1 to 28 rule).
  'error 23514', 'days 1 to 31 only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO report_schedules (tenant_id, saved_report_id, cadence, day_of_month, send_time) VALUES (%L, %L, 'monthly', 1, '08:30')
    RETURNING (next_run_on = app.report_schedule_next('monthly', NULL, 1, (now() AT TIME ZONE 'Asia/Kolkata')::date) AND created_by IS NOT NULL)::text$q$, :A, :rep)),
  'true', 'monthly on the 1st at 08:30; its next day is the database''s');
SELECT quote_literal(id::text) AS sch FROM report_schedules WHERE saved_report_id = :rep::uuid \gset
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO report_schedules (tenant_id, saved_report_id, cadence, day_of_month) VALUES (%L, %L, 'monthly', 2) RETURNING 1$q$, :A, :rep)),
  'error 23505', 'one schedule per saved report');
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$SELECT cadence FROM report_schedules WHERE id = %L$q$, :sch)), 'monthly', 'a viewer sees the schedule');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO report_schedule_recipients (tenant_id, schedule_id, user_id) VALUES (%L, %L, %L) RETURNING 1$q$, :A, :sch, :uOther)),
  'error 23514', 'a recipient who cannot open the report is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO report_schedule_recipients (tenant_id, schedule_id, user_id) VALUES (%L, %L, %L) RETURNING 1$q$, :A, :sch, :uPlain)),
  'error 23514', 'nor one without reports.view');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$INSERT INTO report_schedule_recipients (tenant_id, schedule_id, user_id) VALUES (%L, %L, %L) RETURNING 1$q$, :A, :sch, '00000000-0000-7000-8000-0000000000b1')),
  'error 23514', 'nor another company''s user (refused before its key is checked)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$WITH i AS (INSERT INTO report_schedule_recipients (tenant_id, schedule_id, user_id) VALUES (%1$L, %2$L, %3$L), (%1$L, %2$L, %4$L) RETURNING 1) SELECT count(*)::text FROM i$q$, :A, :sch, :uOwn, :uPeer)),
  '2', 'the owner and the peer receive it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, $q$SELECT count(*)::text FROM report_schedule_recipients$q$), '0', 'the recipients are the owner''s to see');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$SELECT string_agg(display_name, ',' ORDER BY display_name) FROM app.saved_report_audience(%L)$q$, :rep)),
  'Pavan Peer,Rekha Owner', 'the audience: who can open it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$SELECT count(*)::text FROM app.saved_report_audience(%L)$q$, :rep)), 'error 42501', 'the owner''s list only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$SELECT app.report_email_ready()::text$q$), 'false', 'the company does not send email yet');

-- 6. The job waits while the company does not send email.
UPDATE report_schedules SET next_run_on = (now() AT TIME ZONE 'Asia/Kolkata')::date - 3 WHERE id = :sch::uuid;
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$SELECT count(*)::text FROM app.report_schedules_run(now())$q$), 'error 42501', 'acube_app never runs the job');
SELECT pg_temp.assert_eq(pg_temp.run_job(now()), '0 0 1', 'no email: one schedule waits');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE notification_type = 'report.scheduled'), 0::bigint, 'nothing was told');
SELECT pg_temp.assert_eq((SELECT (next_run_on < (now() AT TIME ZONE 'Asia/Kolkata')::date)::text FROM report_schedules WHERE id = :sch::uuid), 'true', 'and it stays due');
\i db/tests/_mailer_key.sql
RESET ROLE;
SELECT pg_temp.assert_eq(pg_temp.run_job(now()), '0 0 1', 'a key alone is not enough: the company''s sending switch is off');
UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = :A;
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$SELECT app.report_email_ready()::text$q$), 'true', 'now the company sends email');

-- 7. Once it does: each recipient once, in the app and by email; then the next day.
SELECT version AS v_before FROM saved_reports WHERE id = :rep::uuid \gset
SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date - 3 AS due \gset
SELECT pg_temp.assert_eq(pg_temp.run_job(now()), '1 2 0', 'one schedule sent to two people');
-- Z-40e1 (owner decision D-30 (1), 2026-12-20) changed this rule: the notice and the email name the
-- report and its period and link to the saved report (until then a fixed title and /reports/saved,
-- never the name). Still never the figures. The report (renamed above) is last month's: on its last day.
SELECT to_char(date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - interval '1 day', 'FMDD Mon YYYY') AS lastday \gset
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name || ':' || n.link_path || ':' || n.title, ',' ORDER BY u.display_name)
                            FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = 'report.scheduled'),
  'Pavan Peer:/reports/saved/' || :rep || ':Headcount last month, on ' || :'lastday' || ',Rekha Owner:/reports/saved/' || :rep || ':Headcount last month, on ' || :'lastday',
  'the report''s name and day, and its own link');
SELECT pg_temp.assert_eq((SELECT string_agg(d.status, ',') FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.notification_type = 'report.scheduled'),
  'queued,queued', 'both emails queued');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox o JOIN notifications n ON n.id = o.source_id WHERE n.notification_type = 'report.scheduled' AND o.kind = 'notification'),
  2::bigint, 'encrypted in the outbox');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', last_sent_on = :'due'::date, next_run_on = app.report_schedule_next('monthly', NULL, 1, (now() AT TIME ZONE 'Asia/Kolkata')::date + 1), last_sent_at IS NOT NULL)
                            FROM report_schedules WHERE id = :sch::uuid), 't t t', 'sent for its day; the next day is after today');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', actor_type, entity_type, details->>'recipients') FROM audit_events WHERE action = 'report.schedule_sent'),
  'system saved_report 2', 'the send is audited with the count only');
SELECT pg_temp.assert_eq((SELECT (version > :v_before)::text FROM saved_reports WHERE id = :rep::uuid), 'true',
  'a send moves the next day, so the saved report''s version rises (its ETag changes)');
SELECT pg_temp.assert_eq(pg_temp.run_job(now()), '0 0 0', 'running again sends nothing');
-- The report is no longer shared with Pavan's role: at the next send he is left out. Tenant B has
-- nothing due.
DELETE FROM saved_report_shares WHERE saved_report_id = :rep::uuid AND role_id = :rTeam::uuid;
UPDATE report_schedules SET next_run_on = (now() AT TIME ZONE 'Asia/Kolkata')::date - 1 WHERE id = :sch::uuid;
SELECT pg_temp.assert_eq(pg_temp.run_job(now()), '1 1 0', 'only those who can still open it are told');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE n.notification_type = 'report.scheduled' AND u.tenant_id = :B), 0::bigint,
  'another company is never told');
-- The same day twice is told once (the dedupe key), even if the schedule is moved back.
UPDATE report_schedules SET next_run_on = (now() AT TIME ZONE 'Asia/Kolkata')::date - 1 WHERE id = :sch::uuid;
SELECT pg_temp.assert_eq(pg_temp.run_job(now()), '1 0 0', 'a day already told is not told again');
-- Turning the system category's email off suppresses the email, never the notice.
INSERT INTO notification_settings (tenant_id, system_email, updated_by) VALUES (:A, false, :uOwn)
  ON CONFLICT (tenant_id) DO UPDATE SET system_email = false; -- every switch is on without a row
UPDATE report_schedules SET next_run_on = (now() AT TIME ZONE 'Asia/Kolkata')::date - 2 WHERE id = :sch::uuid;
SELECT pg_temp.assert_eq(pg_temp.run_job(now()), '1 1 0', 'told in the app');
SELECT pg_temp.assert_eq((SELECT d.status || ' ' || d.last_error FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
                           WHERE n.notification_type = 'report.scheduled' AND n.dedupe_key LIKE '%' || ((now() AT TIME ZONE 'Asia/Kolkata')::date - 2)::text),
  'suppressed company_switch', 'the company''s choice holds');
-- Changed on a day it already went, it is next due after that day, never twice the same day.
UPDATE report_schedules SET last_sent_on = (now() AT TIME ZONE 'Asia/Kolkata')::date WHERE id = :sch::uuid;
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$UPDATE report_schedules SET cadence = 'weekly', day_of_month = NULL,
    weekday = extract(isodow FROM (now() AT TIME ZONE 'Asia/Kolkata')::date)::smallint WHERE id = %L
    RETURNING (next_run_on - (now() AT TIME ZONE 'Asia/Kolkata')::date)::text$q$, :sch)),
  '7', 'weekly on today''s weekday, already sent today: next week');

-- 8. The owner unschedules and deletes; the shares, schedule and recipients go with it.
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, format($q$WITH d AS (DELETE FROM report_schedules WHERE id = %L RETURNING 1) SELECT count(*)::text FROM d$q$, :sch)),
  '0', 'a viewer removes no schedule');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, format($q$WITH d AS (DELETE FROM saved_reports WHERE id = %L RETURNING 1) SELECT count(*)::text FROM d$q$, :rep)),
  '1', 'the owner deletes it');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', (SELECT count(*) FROM saved_report_shares WHERE saved_report_id = :rep::uuid),
                                               (SELECT count(*) FROM report_schedules WHERE id = :sch::uuid),
                                               (SELECT count(*) FROM report_schedule_recipients WHERE schedule_id = :sch::uuid))),
  '0 0 0', 'with its shares, schedule and recipients');
