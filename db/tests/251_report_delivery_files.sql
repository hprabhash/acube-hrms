-- Migration 00237 (Z-92a2; owner decision D-40, option B; KL-159; ADR-014): a scheduled report's
-- email carries its file for a recipient who needs no two-step verification; anyone else gets the
-- link. The worker alone claims a delivery and mints its one-use session; acube_app binds it once,
-- after the database checks the recipient again, and queues the file, encrypted, in the outbox.
-- The file's contents are built in TestScheduledReportFiles; this checks the database's own rules.
-- Red first: before 00237 none of this exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uFile '''00000000-0000-7000-8000-0000000251c1'''
\set uPriv '''00000000-0000-7000-8000-0000000251c2'''
\set rFile '''00000000-0000-7000-8000-0000000251d1'''
\set rPriv '''00000000-0000-7000-8000-0000000251d2'''
\set rep '''00000000-0000-7000-8000-0000000251a1'''
\set sch '''00000000-0000-7000-8000-0000000251b1'''
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uFile, :A, 'rd-file@tenant-a.example', 'Farah File', 'active'),
  (:uPriv, :A, 'rd-priv@tenant-a.example', 'Prakash Priv', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  (:rFile, :A, 'rd_file_test', 'Report readers test', false, false),
  (:rPriv, :A, 'rd_priv_test', 'Report admins test', false, true);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :rFile, 'reports.view', 'use'), (:A, :rFile, 'reports.export', 'use'),
  (:A, :rPriv, 'reports.view', 'use'), (:A, :rPriv, 'reports.export', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000251e1', :A, :uFile, :rFile, true, :uFile),
  ('00000000-0000-7000-8000-0000000251e2', :A, :uPriv, :rPriv, true, :uFile);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uFile, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set fileT '''5555555555555555555555555555555555555555555555555555555555555555'''
INSERT INTO saved_reports (id, tenant_id, owner_user_id, report_key, name, period) VALUES (:rep, :A, :uFile, 'headcount', 'Headcount 251', 'this_month');
INSERT INTO saved_report_shares (tenant_id, saved_report_id, role_id) VALUES (:A, :rep, :rPriv);
INSERT INTO report_schedules (id, tenant_id, saved_report_id, cadence, day_of_month, next_run_on, attach_format)
VALUES (:sch, :A, :rep, 'monthly', 1, (now() AT TIME ZONE 'Asia/Kolkata')::date - 1, 'csv');
INSERT INTO report_schedule_recipients (tenant_id, schedule_id, user_id) VALUES (:A, :sch, :uFile), (:A, :sch, :uPriv);
\i db/tests/_mailer_key.sql
RESET ROLE;
UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = :A;
INSERT INTO notification_settings (tenant_id, report_attachments, updated_by) VALUES (:A, true, :uFile)
  ON CONFLICT (tenant_id) DO UPDATE SET report_attachments = true;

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
END $$;
-- acube_app binding a delivery token, then running query in the same transaction.
CREATE FUNCTION pg_temp.as_delivery(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text; n integer;
BEGIN
  SET LOCAL ROLE acube_app;
  SELECT count(*) INTO n FROM app.bind_report_delivery(tok);
  IF n = 0 THEN
    RESET ROLE;
    RETURN 'refused';
  END IF;
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END $$;

-- 1. Who may call what: the worker claims and sends the link; acube_app binds and queues; no runtime
--    role reads the deliveries.
SELECT pg_temp.assert_eq((SELECT string_agg(f || ':' || r, ',' ORDER BY f, r) FROM
    unnest(ARRAY['app.claim_report_delivery()', 'app.report_delivery_link_only(uuid, text)', 'app.bind_report_delivery(text)',
                 'app.queue_report_file(uuid, text, text, bytea)']) f,
    unnest(ARRAY['acube_app', 'acube_worker', 'acube_auth', 'acube_platform', 'acube_mailer']) r
   WHERE has_function_privilege(r, f, 'EXECUTE')),
  'app.bind_report_delivery(text):acube_app,app.claim_report_delivery():acube_worker,app.queue_report_file(uuid, text, text, bytea):acube_app,app.report_delivery_link_only(uuid, text):acube_worker',
  'the worker mints; acube_app only binds and queues');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['acube_app', 'acube_worker', 'acube_auth', 'acube_platform', 'acube_mailer']) r
   WHERE has_table_privilege(r, 'public.report_deliveries', 'SELECT') OR has_table_privilege(r, 'public.report_deliveries', 'INSERT')
      OR has_table_privilege(r, 'public.report_deliveries', 'UPDATE')), NULL::text, 'no runtime role touches the deliveries');

-- 2. The run: the recipient who needs no two-step verification gets a delivery; the other the link.
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', $q$SELECT concat_ws(' ', sent, notified, waiting) FROM app.report_schedules_run(now())$q$),
  '1 2 0', 'one schedule, two people');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name || ':' || d.status || ':' || d.attach_format, ',') FROM report_deliveries d JOIN users u ON u.id = d.user_id),
  'Farah File:pending:csv', 'a delivery for the recipient without two-step verification only');
SELECT pg_temp.assert_eq((SELECT string_agg(u.display_name, ',') FROM app.auth_email_outbox o JOIN users u ON u.id = o.user_id
   JOIN notifications n ON n.id = o.source_id WHERE n.notification_type = 'report.scheduled'), 'Prakash Priv', 'the two-step recipient''s link email at once');
SELECT pg_temp.assert_eq((SELECT string_agg(d.status, ',') FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
   WHERE n.notification_type = 'report.scheduled'), 'queued,queued', 'both emails count as queued');

-- 3. A sign-in token never binds a delivery, and a delivery token never signs in.
SELECT pg_temp.assert_eq(pg_temp.as_delivery(:fileT, 'SELECT 1'), 'refused', 'a sign-in session is not a delivery');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_app', $q$SELECT count(*)::text FROM app.claim_report_delivery()$q$), 'error 42501', 'acube_app cannot mint one');
SELECT delivery_id AS del, token AS tok FROM app.claim_report_delivery() \gset
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', s.purpose, s.user_id = :uFile::uuid, s.absolute_expires_at <= now() + interval '10 minutes', s.mfa_verified_at IS NULL)
   FROM sessions s JOIN report_deliveries d ON d.session_id = s.id WHERE d.id = :'del'::uuid), 'report_delivery t t t', 'a ten-minute delivery session of the recipient');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_app', format($q$SELECT count(*)::text FROM app.bind_session(%L)$q$, :'tok')), '0', 'bind_session refuses a delivery token');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.claim_report_delivery()), '0', 'claimed once');

-- 4. Bound, acube_app queues only that delivery's file, of the schedule's type and at most 5 MiB.
\set q 'SELECT app.queue_report_file(%L, %L, %L, %L::bytea)::text'
SELECT pg_temp.assert_eq(pg_temp.as_delivery(:'tok', format(:'q', :'del', 'headcount.pdf', 'application/pdf', 'x')), 'error 22023', 'not the schedule''s type');
SELECT pg_temp.assert_eq(pg_temp.as_delivery(:'tok', format(:'q', :'del', '../headcount.csv', 'text/csv', 'x')), 'error 22023', 'no path in the name');
SELECT pg_temp.assert_eq(pg_temp.as_delivery(:'tok', format($q$SELECT app.queue_report_file(%L, 'big.csv', 'text/csv', convert_to(repeat('x', 5242881), 'UTF8'))::text$q$, :'del')),
  'error 22023', 'at most 5 MiB');
SELECT pg_temp.assert_eq(pg_temp.as_delivery(:'tok', format(:'q', gen_random_uuid(), 'headcount.csv', 'text/csv', 'x')), 'error ACB04', 'only the bound delivery');
SELECT pg_temp.assert_eq(pg_temp.as_delivery(:'tok', format(:'q', :'del', 'headcount-2026-12-24.csv', 'text/csv', convert_to('Branch,People' || chr(13) || chr(10) || 'Head office,12', 'UTF8'))),
  '', 'the file is queued');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', d.status, d.session_id IS NULL, s.revoked_at IS NOT NULL) FROM report_deliveries d
   JOIN sessions s ON s.user_id = d.user_id AND s.purpose = 'report_delivery' WHERE d.id = :'del'::uuid), 'file_sent t t', 'sent, and the session is over');
SELECT pg_temp.assert_eq(pg_temp.as_delivery(:'tok', 'SELECT 1'), 'refused', 'the token binds once');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox o JOIN notifications n ON n.id = o.source_id
   WHERE n.notification_type = 'report.scheduled' AND o.kind = 'notification' AND o.user_id = :uFile::uuid), 1::bigint, 'one email, encrypted');

-- 5. A recipient who now needs two-step verification is refused at the binding and gets the link.
UPDATE notifications SET dedupe_key = dedupe_key || ':first' WHERE notification_type = 'report.scheduled';
UPDATE report_schedules SET next_run_on = (now() AT TIME ZONE 'Asia/Kolkata')::date - 1 WHERE id = :sch::uuid;
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', $q$SELECT concat_ws(' ', sent, notified, waiting) FROM app.report_schedules_run(now())$q$), '1 2 0', 'the next run');
SELECT delivery_id AS del2, token AS tok2 FROM app.claim_report_delivery() \gset
UPDATE roles SET requires_two_step = true WHERE id = :rFile::uuid;
SELECT pg_temp.assert_eq(pg_temp.as_delivery(:'tok2', 'SELECT 1'), 'refused', 'needs two-step verification now');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_app', format($q$SELECT app.report_delivery_link_only(%L, 'refused')::text$q$, :'del2')), 'error 42501', 'the link is the worker''s to send');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT app.report_delivery_link_only(%L, 'refused')::text$q$, :'del2')), 'true', 'the link instead');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', d.status, d.link_reason) FROM report_deliveries d WHERE d.id = :'del2'::uuid), 'link_sent refused', 'recorded why');
SELECT pg_temp.assert_eq(pg_temp.as_role('acube_worker', format($q$SELECT app.report_delivery_link_only(%L, 'refused')::text$q$, :'del2')), 'false', 'once');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox o WHERE o.user_id = :uFile::uuid), 2::bigint, 'the file then the link');

-- 6. The live session lists show sign-in sessions only.
SELECT pg_temp.assert_eq((SELECT count(*) FROM sessions WHERE purpose = 'report_delivery'), 2::bigint, 'two delivery sessions exist');
SELECT pg_temp.assert_eq((SELECT (pg_get_functiondef('app.list_live_sessions()'::regprocedure) LIKE '%s.purpose = ''web''%')::text), 'true',
  'the company''s live sessions leave them out');
SELECT pg_temp.assert_eq((SELECT (pg_get_functiondef('app.bind_session(text)'::regprocedure) LIKE '%x.purpose = ''web''%')::text), 'true',
  'and bind_session binds none');

SELECT 'report delivery files (251) passed' AS result;
