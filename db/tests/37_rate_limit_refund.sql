-- Failure-only rate limits (D7 P3, owner-approved 2026-12-10; IMP-041). Migration 00011 let the
-- API read a counter before the work and count only failures; parallel requests could all read
-- below the limit (KL-35, KL-50, KL-54). Migration 00107 (Z-04) replaces the read: the API counts
-- each attempt up front (app.rate_limit_hit) and gives back an attempt that did not fail
-- (app.rate_limit_refund), only in the window it was counted in. Red first: before 00107 the
-- refund does not exist. Synthetic keys only.

SELECT pg_temp.assert_eq(to_regprocedure('app.rate_limit_peek(bytea)'), NULL::regprocedure, 'the read-only peek is gone');
SET ROLE acube_app;
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_refund(decode(repeat('c3', 32), 'hex'), now())$$, '42501', 'acube_app cannot refund');
RESET ROLE;
SET ROLE acube_platform;
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_refund(decode(repeat('c3', 32), 'hex'), now())$$, '42501', 'acube_platform cannot refund');
RESET ROLE;

SET ROLE acube_auth;
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_refund(decode(repeat('c3', 31), 'hex'), now())$$, '22023', 'a short key is refused');
SELECT pg_temp.assert_fails($$SELECT app.rate_limit_refund(NULL, now())$$, '22023', 'a null key is refused');
SELECT pg_temp.assert_eq(app.rate_limit_refund(decode(repeat('c3', 32), 'hex'), now() + interval '1 minute'), false, 'nothing to refund on an unknown key');
-- Two attempts reserved, one refunded: one counted.
SELECT reset_at AS w1 FROM app.rate_limit_hit(decode(repeat('c3', 32), 'hex'), 60) \gset
SELECT 1 FROM app.rate_limit_hit(decode(repeat('c3', 32), 'hex'), 60);
SELECT pg_temp.assert_eq(app.rate_limit_refund(decode(repeat('c3', 32), 'hex'), :'w1'), true, 'a refund in the window');
SELECT pg_temp.assert_eq(app.rate_limit_refund(decode(repeat('c3', 32), 'hex'), :'w1'::timestamptz + interval '1 second'), false,
  'a refund naming another window does nothing');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT hit_count FROM app.rate_limit_counters WHERE key = decode(repeat('c3', 32), 'hex')), 1, 'one attempt left');
SET ROLE acube_auth;
SELECT pg_temp.assert_eq(app.rate_limit_refund(decode(repeat('c3', 32), 'hex'), :'w1'), true, 'the last refund');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.rate_limit_counters WHERE key = decode(repeat('c3', 32), 'hex')), 0::bigint,
  'the last refund removes the row (counts stay positive)');

-- A finished window is never reduced, and a refund never reaches the next window.
SET ROLE acube_auth;
SELECT 1 FROM app.rate_limit_hit(decode(repeat('c3', 32), 'hex'), 60);
RESET ROLE;
UPDATE app.rate_limit_counters SET reset_at = clock_timestamp() - interval '1 second' WHERE key = decode(repeat('c3', 32), 'hex');
SELECT reset_at AS w3 FROM app.rate_limit_counters WHERE key = decode(repeat('c3', 32), 'hex') \gset
SET ROLE acube_auth;
SELECT pg_temp.assert_eq(app.rate_limit_refund(decode(repeat('c3', 32), 'hex'), :'w3'), false, 'a finished window is not refunded');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT hit_count FROM app.rate_limit_counters WHERE key = decode(repeat('c3', 32), 'hex')), 1, 'and keeps its count');
