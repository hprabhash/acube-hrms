-- Migration 00227 (Z-91a; KL-172; IMP-364): an object the storage sweeper fails to remove for the
-- tenth time stops being retried, so the platform log gets an alert as it does (kind
-- stored_file_stuck, its company, the attempts; never the key). Once only: later failures add none.
-- Red first: before 00227 a failed removal raises nothing. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set key '''tenants/00000000-0000-7000-8000-00000000000a/employee_document/00000000-0000-7000-8000-0000000242b1'''

INSERT INTO public.file_object_purges (tenant_id, object_key, attempts) VALUES (:A, :key, 8);

CREATE TEMP TABLE alerts_before AS
  SELECT count(*) AS n FROM public.platform_audit_events WHERE action = 'platform.security_alert';
GRANT SELECT ON alerts_before TO acube_worker;

SET ROLE acube_worker;
SELECT pg_temp.assert_eq(app.file_object_purge_failed(:A, :key)::text, '9', 'the ninth failure counts an attempt');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.platform_audit_events WHERE action = 'platform.security_alert') - (SELECT n FROM alerts_before),
  0::bigint, 'and raises no alert: it will be tried again');

SET ROLE acube_worker;
SELECT pg_temp.assert_eq(app.file_object_purge_failed(:A, :key)::text, '10', 'the tenth failure is the last try');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.platform_audit_events WHERE action = 'platform.security_alert') - (SELECT n FROM alerts_before),
  1::bigint, 'the platform log gets one alert');
SELECT pg_temp.assert_eq((SELECT target_tenant_id::text || ' ' || (details - 'urgent')::text FROM public.platform_audit_events
                            WHERE action = 'platform.security_alert' ORDER BY occurred_at DESC, id DESC LIMIT 1),
  '00000000-0000-7000-8000-00000000000a {"kind": "stored_file_stuck", "count": 10}', 'naming the company and the attempts, never the key');

SET ROLE acube_worker;
SELECT pg_temp.assert_eq(app.file_object_purge_failed(:A, :key)::text, '11', 'a later failure still counts');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM public.platform_audit_events WHERE action = 'platform.security_alert') - (SELECT n FROM alerts_before),
  1::bigint, 'but raises no second alert');
