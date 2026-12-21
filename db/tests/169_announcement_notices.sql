-- Migration 00147 (Z-45b, KL-108): a scheduled announcement that comes out on its own tells its
-- audience once, less whoever last edited it, through the worker's app.announcements_due_run. Red
-- first: before 00147 the job does not exist. Synthetic data.
\i db/tests/_assertions.sql
\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a1'''
\set bala '''00000000-0000-7000-8000-0000000000b1'''

CREATE FUNCTION pg_temp.run_job(at timestamptz) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_worker;
  v := app.announcements_due_run(at)::text;
  RESET ROLE;
  RETURN v;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

INSERT INTO announcements (id, tenant_id, title, body, audience_kind, email_requested, status, publish_at, created_by, updated_by) VALUES
  ('00000000-0000-7000-8000-0000000169a1', :A, 'Office move', 'We move on Monday.', 'all', false, 'scheduled', '2031-01-10 09:00+05:30', :asha, :asha),
  ('00000000-0000-7000-8000-0000000169a2', :A, 'Later news', 'Next month.', 'all', false, 'scheduled', '2031-02-10 09:00+05:30', :asha, :asha),
  ('00000000-0000-7000-8000-0000000169b1', :B, 'Other company', 'Not for A.', 'all', false, 'scheduled', '2031-01-10 09:00+05:30', :bala, :bala);
INSERT INTO announcements (id, tenant_id, title, body, audience_kind, status, publish_at, archived_at, archived_from, created_by, updated_by) VALUES
  ('00000000-0000-7000-8000-0000000169a3', :A, 'Withdrawn', 'Never mind.', 'all', 'archived', '2031-01-05 09:00+05:30', now(), 'scheduled', :asha, :asha);

SELECT pg_temp.assert_eq(pg_temp.run_job('2031-01-09 09:00+05:30'), '0', 'nothing is due yet');
SELECT pg_temp.assert_eq(pg_temp.run_job('2031-01-10 10:00+05:30'), '2', 'the two due posts, one per company');
SELECT pg_temp.assert_eq(pg_temp.run_job('2031-01-10 11:00+05:30'), '0', 'once');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM notifications WHERE notification_type = 'announcement.published' AND tenant_id = :A),
  (SELECT (count(*) - 1)::text FROM users WHERE tenant_id = :A AND status = 'active'), 'everyone active in A but the author');
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE notification_type = 'announcement.published' AND recipient_user_id = :asha), 0::bigint, 'not the author');
SELECT pg_temp.assert_eq((SELECT recipients::text FROM announcement_notices WHERE announcement_id = '00000000-0000-7000-8000-0000000169a1'),
  (SELECT count(*)::text FROM notifications WHERE notification_type = 'announcement.published' AND tenant_id = :A), 'the count is recorded');
SELECT pg_temp.assert_eq((SELECT count(*) FROM announcement_notices WHERE announcement_id IN ('00000000-0000-7000-8000-0000000169a2', '00000000-0000-7000-8000-0000000169a3')), 0::bigint,
  'neither the later nor the archived post');
SELECT pg_temp.assert_eq(pg_temp.run_job('2031-02-10 09:00+05:30'), '1', 'the later post when its time comes');

-- Privileges: only the worker runs the job; the table has no runtime grant; the bound audience still refuses an unbound caller.
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.announcements_due_run(timestamptz)', 'EXECUTE'), false, 'not the API');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.audience_in(uuid, text, uuid)', 'EXECUTE'), false, 'internal audience');
SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'announcement_notices', 'SELECT'), false, 'no grant on the record');
SELECT pg_temp.assert_fails($$SELECT app.notification_audience('everyone', NULL)$$, '42501', 'the bound audience needs a user');
