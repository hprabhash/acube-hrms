-- Prompt 07 migration 00010: shared rate-limit counters (D7 approved rules A4 and A5;
-- SECURITY_CONTROLS section 8; IMP-038). Mechanism only: no numeric limit lives in the
-- database. Keys are HMACs computed by the API, so no identifier or address is stored.

-- Only acube_auth may count; nothing else may call the function or read the table.
SET ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_hit(decode(repeat('a1', 32), 'hex'), 60)$$, '42501', 'acube_app cannot count');
RESET ROLE;
SET ROLE acube_platform;
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_hit(decode(repeat('a1', 32), 'hex'), 60)$$, '42501', 'acube_platform cannot count');
RESET ROLE;
SET ROLE acube_auth;
SELECT pg_temp.assert_fails('SELECT count(*) FROM app.rate_limit_counters', '42501', 'acube_auth cannot read the counters');
SELECT pg_temp.assert_fails($$DELETE FROM app.rate_limit_counters$$, '42501', 'acube_auth cannot reset the counters');

-- Counting within one window. Results go to psql variables: runtime roles have no
-- TEMPORARY privilege in test databases (database.sql), so no temp table is used.
SELECT hit_count AS c1, reset_at AS r1, reset_at BETWEEN clock_timestamp() + interval '55 seconds'
       AND clock_timestamp() + interval '61 seconds' AS r1_ahead
  FROM app.rate_limit_hit(decode(repeat('a1', 32), 'hex'), 60) \gset
SELECT hit_count AS c2, reset_at AS r2 FROM app.rate_limit_hit(decode(repeat('a1', 32), 'hex'), 60) \gset
SELECT hit_count AS c3, reset_at AS r3 FROM app.rate_limit_hit(decode(repeat('a1', 32), 'hex'), 60) \gset
SELECT pg_temp.assert_eq(ARRAY[:c1, :c2, :c3], ARRAY[1, 2, 3], 'hits count up');
SELECT pg_temp.assert_true(:'r1'::timestamptz = :'r2'::timestamptz AND :'r2'::timestamptz = :'r3'::timestamptz, 'one window has one reset time');
SELECT pg_temp.assert_true(:'r1_ahead'::boolean, 'reset is one window ahead');
SELECT pg_temp.assert_eq((app.rate_limit_hit(decode(repeat('b2', 32), 'hex'), 60)).hit_count, 1, 'keys are independent');

-- Arguments are checked.
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_hit(decode(repeat('a1', 31), 'hex'), 60)$$, '22023', 'a short key is refused');
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_hit(NULL, 60)$$, '22023', 'a null key is refused');
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_hit(decode(repeat('a1', 32), 'hex'), 0)$$, '22023', 'a zero window is refused');
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_hit(decode(repeat('a1', 32), 'hex'), 86401)$$, '22023', 'a window over a day is refused');
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_hit(decode(repeat('a1', 32), 'hex'), NULL)$$, '22023', 'a null window is refused');
RESET ROLE;

-- A finished window starts again at 1.
UPDATE app.rate_limit_counters SET reset_at = clock_timestamp() - interval '1 second' WHERE key = decode(repeat('a1', 32), 'hex');
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((app.rate_limit_hit(decode(repeat('a1', 32), 'hex'), 60)).hit_count, 1, 'a finished window restarts');
RESET ROLE;

-- Purging finished windows is an owner operation (the background job, Prompt 09).
UPDATE app.rate_limit_counters SET reset_at = clock_timestamp() - interval '1 second' WHERE key = decode(repeat('b2', 32), 'hex');
SET ROLE acube_auth;
SELECT pg_temp.assert_fails('SELECT app.rate_limit_purge(100)', '42501', 'acube_auth cannot purge');
RESET ROLE;
SET ROLE acube_owner;
SELECT pg_temp.assert_eq(app.rate_limit_purge(100), 1, 'purge removes finished windows only');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.rate_limit_counters), 1::bigint, 'the live window remains');
