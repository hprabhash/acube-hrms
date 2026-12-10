-- Prompt 07 migration 00011: reading a counter without counting (D7 P3, owner-approved
-- 2026-12-10; IMP-041). Failure-only rules read the count before the expensive work and
-- count only failed attempts, so a refused request does no Argon2id work.

SET ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_peek(decode(repeat('c3', 32), 'hex'))$$, '42501', 'acube_app cannot read a counter');
RESET ROLE;
SET ROLE acube_platform;
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_peek(decode(repeat('c3', 32), 'hex'))$$, '42501', 'acube_platform cannot read a counter');
RESET ROLE;

SET ROLE acube_auth;
-- No window yet: zero, and no reset time.
SELECT hit_count AS p0, reset_at IS NULL AS p0_null FROM app.rate_limit_peek(decode(repeat('c3', 32), 'hex')) \gset
SELECT pg_temp.assert_eq(:p0, 0, 'an unknown key reads zero');
SELECT pg_temp.assert_true(:'p0_null'::boolean, 'an unknown key has no reset time');
-- Reading never counts.
SELECT hit_count AS h1, reset_at AS hr FROM app.rate_limit_hit(decode(repeat('c3', 32), 'hex'), 60) \gset
SELECT hit_count AS p1, reset_at AS pr FROM app.rate_limit_peek(decode(repeat('c3', 32), 'hex')) \gset
SELECT hit_count AS p2 FROM app.rate_limit_peek(decode(repeat('c3', 32), 'hex')) \gset
SELECT pg_temp.assert_eq(ARRAY[:h1, :p1, :p2], ARRAY[1, 1, 1], 'peek reads the count and adds nothing');
SELECT pg_temp.assert_true(:'hr'::timestamptz = :'pr'::timestamptz, 'peek returns the window reset time');
SELECT pg_temp.assert_eq((app.rate_limit_hit(decode(repeat('c3', 32), 'hex'), 60)).hit_count, 2, 'the next hit continues from the count');
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_peek(decode(repeat('c3', 31), 'hex'))$$, '22023', 'a short key is refused');
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_peek(NULL)$$, '22023', 'a null key is refused');
RESET ROLE;

-- A finished window reads zero.
UPDATE app.rate_limit_counters SET reset_at = clock_timestamp() - interval '1 second' WHERE key = decode(repeat('c3', 32), 'hex');
SET ROLE acube_auth;
SELECT hit_count AS p3, reset_at IS NULL AS p3_null FROM app.rate_limit_peek(decode(repeat('c3', 32), 'hex')) \gset
SELECT pg_temp.assert_eq(:p3, 0, 'a finished window reads zero');
SELECT pg_temp.assert_true(:'p3_null'::boolean, 'a finished window has no reset time');
RESET ROLE;
