-- Migration 00200 (Z-39b; KL-166): appraisal reminders. A setting of the appraisals area (3 days,
-- 0 turns them off) sets when the worker reminds the people a cycle waits for: employees whose
-- self-review waits, that many days before it is due, and appraisers whose rating waits, that many
-- days before ratings are due; each once per cycle. HR's own reminder is kept once a day per cycle
-- and kind. Three notice types, emailed under the company's switch. Red first. Fictional data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uHr '''00000000-0000-7000-8000-0000000040c1'''
\set uPia '''00000000-0000-7000-8000-0000000040c3'''
\set uMo '''00000000-0000-7000-8000-0000000040c4'''
\set pia '''00000000-0000-7000-8000-0000000040e1'''
\set mohan '''00000000-0000-7000-8000-0000000040e5'''
\set ho '''00000000-0000-7000-8000-0000000000a2'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'rem-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uPia, :A, 'rem-pia@tenant-a.example', 'Pia P', 'active'),
  (:uMo, :A, 'rem-mohan@tenant-a.example', 'Mohan M', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:pia, :A, :uPia, 'ATS-000401', 'Pia', 'P', current_date - 700, 'active'),
  (:mohan, :A, :uMo, 'ATS-000405', 'Mohan', 'M', current_date - 1000, 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :pia, current_date - 700, :ho, :dep, :des, :mohan),
  (:A, :mohan, current_date - 1000, :ho, :dep, :des, NULL);
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-0000000040d1', :A, 'rem_hr_test', 'Reminders HR test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000040d1', 'appraisals.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000040a1', :A, :uHr, '00000000-0000-7000-8000-0000000040d1', true, :uHr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPia, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
CREATE FUNCTION pg_temp.run(d date) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_worker;
  v := app.appraisal_reminder_run(d)::text;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
CREATE FUNCTION pg_temp.told(u uuid, kind text) RETURNS text LANGUAGE sql AS $$
  SELECT count(*)::text FROM notifications WHERE recipient_user_id = u AND notification_type = kind
$$;

-- The setting and the notice types.
SELECT pg_temp.assert_eq((SELECT reminder_days::text FROM appraisal_settings WHERE tenant_id = :A), '3', 'three days by default');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'UPDATE appraisal_settings SET reminder_days = 31 RETURNING 1'), 'error 23514', 'up to 30 days');
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', notification_type, link_path, email::text), ',' ORDER BY notification_type) FROM app.notification_types
  WHERE notification_type IN ('appraisal.self_review_due', 'appraisal.rating_reminder', 'appraisal.ready_for_sign_off')),
  'appraisal.rating_reminder /appraisals/team true,appraisal.ready_for_sign_off /hr/appraisals true,appraisal.self_review_due /appraisals true', 'three notice types');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.notification_types WHERE notification_type LIKE 'appraisal.%' AND title ~* 'rating [0-9]|review:'), '0', 'no rating in a title');

-- A cycle with self-reviews due in 10 days and ratings in 20.
SELECT pg_temp.as_app('1', $$INSERT INTO appraisal_cycles (tenant_id, year, period_start, period_end, self_review_due, manager_review_due)
  VALUES ('00000000-0000-7000-8000-00000000000a', 2032, current_date - 364, current_date, current_date + 10, current_date + 20) RETURNING 1$$);
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'SELECT app.appraisal_reminder_run(current_date)::text'), 'error 42501', 'the run is the worker''s');
SELECT pg_temp.run(current_date + 6);
SELECT pg_temp.assert_eq(pg_temp.told(:uPia, 'appraisal.self_review_due'), '0', 'not four days before');
SELECT pg_temp.run(current_date + 7);
SELECT pg_temp.assert_eq(pg_temp.told(:uPia, 'appraisal.self_review_due'), '1', 'Pia is reminded three days before');
SELECT pg_temp.run(current_date + 8);
SELECT pg_temp.assert_eq(pg_temp.told(:uPia, 'appraisal.self_review_due'), '1', 'once');
SELECT pg_temp.assert_eq((SELECT title FROM notifications WHERE recipient_user_id = :uPia AND notification_type = 'appraisal.self_review_due'),
  'Your self-review is due on ' || to_char(current_date + 10, 'FMDD Mon YYYY'), 'with the due date');
-- Ratings: Pia's appraisal waits for Mohan once her self-review is past due.
SELECT pg_temp.run(current_date + 17);
SELECT pg_temp.assert_eq(pg_temp.told(:uMo, 'appraisal.rating_reminder'), '1', 'Mohan is reminded three days before ratings are due');
SELECT pg_temp.assert_eq((SELECT string_agg(kind || ':' || (recipients > 0)::text, ',' ORDER BY kind) FROM appraisal_reminder_runs), 'rating:true,self_review:true', 'each kind once, to someone');
-- HR reads the runs; an employee does not.
SELECT pg_temp.assert_eq(pg_temp.as_app('1', 'SELECT count(*)::text FROM appraisal_reminder_runs'), '2', 'HR reads them');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', 'SELECT count(*)::text FROM appraisal_reminder_runs'), '0', 'an employee does not');

-- HR's own reminder: once a day per cycle and kind.
\set cyc '(SELECT id FROM appraisal_cycles WHERE tenant_id = ''00000000-0000-7000-8000-00000000000a'' AND year = 2032)'
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$INSERT INTO appraisal_nudges (tenant_id, cycle_id, kind, recipients) VALUES (%L, %L, 'self_review', 1) RETURNING (nudged_by IS NOT NULL)::text$$, :A, :cyc)), 'true', 'HR reminds');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$INSERT INTO appraisal_nudges (tenant_id, cycle_id, kind, recipients) VALUES (%L, %L, 'self_review', 1) RETURNING 1$$, :A, :cyc)), 'error 23505', 'once a day');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$INSERT INTO appraisal_nudges (tenant_id, cycle_id, kind, recipients) VALUES (%L, %L, 'rating', 1) RETURNING 1$$, :A, :cyc)), '1', 'the other kind too');
SELECT pg_temp.assert_eq(pg_temp.as_app('3', format($$INSERT INTO appraisal_nudges (tenant_id, cycle_id, kind, recipients) VALUES (%L, %L, 'rating', 1) RETURNING 1$$, :A, :cyc)), 'error 42501', 'not an employee');
SELECT pg_temp.assert_eq(pg_temp.as_app('1', format($$UPDATE appraisal_nudges SET recipients = 9 WHERE cycle_id = %L RETURNING 1$$, :cyc)), 'error 42501', 'never changed');

SELECT 'PASS 218_appraisal_reminders' AS result;
