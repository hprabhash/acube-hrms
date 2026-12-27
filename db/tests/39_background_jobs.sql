-- P09 migration 00012: the job queue and the worker role (P09 proposal D-1 to D-3, approved
-- 2026-12-10, IMP-045; v16 section 13; ADR-009). Red first: before 00012 neither the river
-- schema nor acube_worker exists, and db/security/attack-p09.sql shows J1 to J6 succeeding
-- against the pre-P09 design. Synthetic data only.

-- Roles (db/bootstrap/roles.sql): both new roles log in, hold no attribute and belong to no role.
SELECT pg_temp.assert_eq((SELECT string_agg(r.rolname, ',' ORDER BY r.rolname) FROM pg_roles r
   WHERE r.rolname IN ('acube_worker', 'acube_mailer') AND r.rolcanlogin AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole
     OR r.rolcreatedb OR r.rolreplication) AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid OR m.roleid = r.oid)),
  'acube_mailer,acube_worker', 'acube_worker and acube_mailer are plain login roles');

-- The river schema and everything in it belong to acube_owner; PUBLIC has nothing.
SELECT pg_temp.assert_eq((SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname = 'river'), 'acube_owner'::name, 'river is owned by acube_owner');
SELECT pg_temp.assert_eq((SELECT string_agg(c.relname, ',') FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'river' AND pg_get_userbyid(c.relowner) <> 'acube_owner'), NULL::text, 'every river relation is owned by acube_owner');
SELECT pg_temp.assert_eq((SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'river' AND c.relkind = 'r'),
  'river_job,river_leader,river_migration,river_notification,river_queue', 'River v0.51.2 tables');
SELECT pg_temp.assert_eq((SELECT string_agg(line || ':' || version, ',' ORDER BY version) FROM river.river_migration),
  'main:1,main:2,main:3,main:4,main:5,main:6,main:7,main:8', 'River records its main-line migrations 1 to 8 as applied');
SELECT pg_temp.assert_true(NOT has_schema_privilege('public', 'river', 'USAGE'), 'PUBLIC has no access to river');
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname, ',') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'river' AND has_function_privilege('public', p.oid, 'EXECUTE')), NULL::text, 'no river function is executable by PUBLIC');

-- Exact privileges on river, per role (D-2). acube_app: INSERT on river_job only (plus its sequence
-- for the default id). acube_worker: what the River client needs, and no DDL.
CREATE FUNCTION pg_temp.river_privileges(r text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(c.relname || ':' || p.priv, ',' ORDER BY c.relname, p.priv), '-')
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'river'
    CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'USAGE']) p (priv)
   WHERE (c.relkind IN ('r', 'p') AND p.priv <> 'USAGE' AND has_table_privilege(r, c.oid, p.priv))
      OR (c.relkind = 'S' AND p.priv IN ('SELECT', 'UPDATE', 'USAGE') AND has_sequence_privilege(r, c.oid, p.priv))
$$;
-- Z-53 (KL-39), 00144: acube_app's INSERT on river_job and the sequence are revoked; it enqueues
-- only through app.enqueue_job (definer), which writes a fresh job. Updated from
-- 'river_job:INSERT,river_job_id_seq:USAGE' by that change; the enqueue checks below follow it.
SELECT pg_temp.assert_eq(pg_temp.river_privileges('acube_app'), '-', 'acube_app holds nothing on river; it enqueues through app.enqueue_job');
SELECT pg_temp.assert_eq(pg_temp.river_privileges('acube_worker'),
  'river_job:DELETE,river_job:INSERT,river_job:SELECT,river_job:UPDATE,river_job_id_seq:USAGE,'
  'river_leader:DELETE,river_leader:INSERT,river_leader:SELECT,river_leader:UPDATE,'
  'river_migration:SELECT,'
  'river_notification:DELETE,river_notification:INSERT,river_notification:SELECT,river_notification_id_seq:USAGE,'
  'river_queue:DELETE,river_queue:INSERT,river_queue:SELECT,river_queue:UPDATE',
  'acube_worker holds the River client privileges and nothing more');
SELECT pg_temp.assert_eq(pg_temp.river_privileges('acube_auth') || pg_temp.river_privileges('acube_platform') || pg_temp.river_privileges('acube_mailer'),
  '---', 'acube_auth, acube_platform and acube_mailer have no queue access');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['acube_app', 'acube_worker', 'acube_auth', 'acube_platform', 'acube_mailer']) r
   WHERE has_schema_privilege(r, 'river', 'CREATE')), NULL::text, 'no runtime role may create objects in river');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_worker', 'acube_auth', 'acube_platform', 'acube_mailer']) r
   WHERE has_function_privilege(r, 'river.river_job_state_in_bitmask(bit, river.river_job_state)', 'EXECUTE')), 'acube_app,acube_worker',
  'the unique-index predicate function: enqueuer and worker only');

-- J1 to J3 (regression): a company A employee bound through acube_app cannot read, rewrite or delete jobs.
INSERT INTO river.river_job (kind, args, max_attempts) VALUES ('p09_probe', '{"token":"secret"}', 5);
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT pg_temp.assert_fails($$SELECT count(*) FROM river.river_job$$, '42501', 'J1 acube_app cannot read jobs');
SELECT pg_temp.assert_fails($$UPDATE river.river_job SET args = '{}'$$, '42501', 'J2 acube_app cannot rewrite jobs');
SELECT pg_temp.assert_fails($$DELETE FROM river.river_job$$, '42501', 'J3 acube_app cannot delete jobs');
SELECT pg_temp.assert_fails($$INSERT INTO river.river_job (kind, args, max_attempts) VALUES ('x', '{}', 5)$$, '42501',
  'acube_app cannot insert a job directly (Z-53)');
-- Enqueueing works, in the same transaction as the business change (ADR-009).
SELECT app.enqueue_job('{}', 'p09_enqueued', 5::smallint, '{}', NULL, NULL, NULL);
ROLLBACK;
SELECT pg_temp.assert_eq((SELECT count(*) FROM river.river_job WHERE kind = 'p09_enqueued'), 0::bigint, 'a rolled-back enqueue leaves no job');
BEGIN;
SET LOCAL ROLE acube_app;
SELECT 1 FROM app.bind_session(repeat('a', 64));
SELECT app.enqueue_job('{}', 'p09_enqueued', 5::smallint, '{}', NULL, NULL, NULL);
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM river.river_job WHERE kind = 'p09_enqueued'), 1::bigint, 'a committed enqueue leaves one job');
-- A unique job (the adapter's path: an ID from the sequence, ON CONFLICT DO NOTHING) enqueues once
-- while unfinished, with no read privilege needed.
SET ROLE acube_app;
SELECT pg_temp.assert_true(app.enqueue_job('{}', 'p09_unique', 5::smallint, '{}', NULL, decode('0102', 'hex'), B'11110001') IS NOT NULL, 'a unique job enqueues');
SELECT pg_temp.assert_true(app.enqueue_job('{}', 'p09_unique', 5::smallint, '{}', NULL, decode('0102', 'hex'), B'11110001') IS NULL, 'its duplicate is skipped');
RESET ROLE;

-- J4 to J6 (regression): the worker is outside the tenant boundary and the other runtime roles' grants.
SELECT pg_temp.assert_eq((SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname IN ('public', 'app') AND c.relkind IN ('r', 'p', 'v', 'S')
     AND (has_table_privilege('acube_worker', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
          OR has_any_column_privilege('acube_worker', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))),
  NULL::text, 'J4 acube_worker holds no privilege on any public or app relation');
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'app' AND has_function_privilege('acube_worker', p.oid, 'EXECUTE')),
  -- 00074 (IMP-158): approval_reminders_run, the hourly approval reminder and escalation job.
  -- 00278 (UX-D-032, D-81 (2)): payroll_report_schedules_run, the scheduled payroll report reminders.
  -- 00075 (IMP-160): timesheet_reminders_run, the timesheet reminder job.
  -- 00086 (IMP-180): report_schedules_run, the scheduled report job.
  -- 00089 (IMP-185): retention_due_companies and retention_run_company (the retention job) and file_object_purges_due,
  -- file_object_purge_done and file_object_purge_failed (the storage sweeper).
  -- 00111 (Z-08, KL-16): second_admin_expiry_purge (the maintenance purge closes expired second-admin requests).
  -- 00112 (Z-09a, D-08): the export job's begin, rows, finish and fail (job-bound) and the expiry purge.
  -- 00147 (Z-45b): announcements_due_run (scheduled announcements); 00149 (Z-27a): settlement_due_warnings_run
  -- (the settlement due and overdue warnings). Missed in their own checks, caught by checkpoint cp3.
  -- 00177 (Z-32e): attendance_flag_reviews_run (the monthly flag review reminder), caught by checkpoint cp12.
  -- 00212 (Z-41c2): certification_expiry_run. 00213 (Z-41d): travel_expiry_run.
  -- 00192 (Z-37): asset_returns_due_run; 00193: licence_expiry_run; 00197 (Z-38a): policy_reminder_run; 00199 and
  -- 00200 (Z-39): appraisal_daily_run and appraisal_reminder_run. Missed in their own checks, caught by the Z-41a run.
  -- 00226 (Z-52a): apply_policy_setting_changes. Missed in its own check, caught by the Z-91a run.
  -- 00237 (Z-92a2, D-40): claim_report_delivery and report_delivery_link_only (only the worker mints a
  -- scheduled report's delivery session). Missed in its own checks, caught by checkpoint cp25.
  'announcements_due_run,apply_policy_setting_changes,appraisal_daily_run,appraisal_reminder_run,approval_reminders_run,assertion_purge,asset_returns_due_run,attendance_flag_reviews_run,bind_job,certification_expiry_run,claim_report_delivery,export_audit_rows,export_expiry_purge,export_job_begin,export_job_fail,export_job_finish,file_object_purge_done,file_object_purge_failed,file_object_purges_due,job_token_purge,licence_expiry_run,payroll_report_schedules_run,policy_reminder_run,rate_limit_purge,report_delivery_link_only,report_schedules_run,retention_due_companies,retention_run_company,second_admin_expiry_purge,settlement_due_warnings_run,timesheet_reminders_run,travel_expiry_run', 'J5 J6 acube_worker executes only its own functions');
SELECT pg_temp.assert_eq((SELECT string_agg(polname || ':' || r::regrole::text, ',') FROM pg_policy, unnest(polroles) r
   WHERE r IN ('acube_worker'::regrole, 'acube_mailer'::regrole)), NULL::text, 'no row-level policy names acube_worker or acube_mailer');
SET ROLE acube_worker;
SELECT pg_temp.assert_fails($$SELECT count(*) FROM public.employees$$, '42501', 'acube_worker cannot read employees');
SELECT pg_temp.assert_fails($$SELECT app.bind_session(repeat('a', 64))$$, '42501', 'acube_worker cannot bind a user session');
SELECT pg_temp.assert_fails($$SELECT count(*) FROM app.auth_email_outbox$$, '42501', 'acube_worker cannot read the outbox');
SELECT pg_temp.assert_eq((SELECT count(*) FROM river.river_job WHERE kind = 'p09_probe'), 1::bigint, 'acube_worker reads the queue');
SELECT pg_temp.assert_fails($$CREATE TABLE river.zz (id int)$$, '42501', 'acube_worker cannot create tables in river');
SELECT pg_temp.assert_fails($$DROP TABLE river.river_job$$, '42501', 'acube_worker cannot drop River tables');
SELECT pg_temp.assert_fails($$REINDEX INDEX river.river_job_kind$$, '42501', 'acube_worker cannot reindex (the River reindexer is disabled)');
RESET ROLE;

-- D-3 maintenance: the purges run as acube_worker only and touch no tenant row.
INSERT INTO app.rate_limit_counters VALUES (decode(repeat('c3', 32), 'hex'), 1, now() - interval '1 minute'),
  (decode(repeat('c4', 32), 'hex'), 1, now() + interval '1 hour');
INSERT INTO app.consumed_assertions (aid, purpose, consumed_at, expires_at) VALUES
  ('00000000-0000-7000-8000-00000000f001', 'reauth', now() - interval '2 hours', now() - interval '1 hour'),
  ('00000000-0000-7000-8000-00000000f002', 'reauth', now(), now() + interval '1 hour');
SET ROLE acube_worker;
SELECT pg_temp.assert_eq(app.rate_limit_purge(1000), 1, 'the worker purges one finished window');
SELECT pg_temp.assert_eq(app.assertion_purge(1000), 1, 'the worker purges one expired consumed assertion');
SELECT pg_temp.assert_fails($$SELECT app.assertion_purge(0)$$, '22023', 'a purge limit below 1 is refused');
SELECT pg_temp.assert_fails($$SELECT app.assertion_purge(100001)$$, '22023', 'a purge limit above 100000 is refused');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.consumed_assertions WHERE aid = '00000000-0000-7000-8000-00000000f002'), 1::bigint,
  'an unexpired consumed assertion stays, so its replay protection holds');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.rate_limit_counters WHERE key = decode(repeat('c4', 32), 'hex')), 1::bigint, 'a live window stays');
SET ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT app.assertion_purge(10)$$, '42501', 'acube_app cannot purge assertions');
RESET ROLE;

-- The adapter's unique-state mask (jobs.uniqueStates, B'11110001') covers exactly the unfinished
-- states: a duplicate is refused while a job is pending, running or retrying, and a finished job
-- does not block a new one (CX-P09-1).
SELECT pg_temp.assert_eq((SELECT string_agg(s::text, ',' ORDER BY s) FROM unnest(enum_range(NULL::river.river_job_state)) s
   WHERE river.river_job_state_in_bitmask(B'11110001', s)), 'available,pending,retryable,running,scheduled',
  'the unique mask covers the unfinished states only');
