-- Prompt 06 design section 9: signed assertions. P7, P10 (consumption rolled back), P20.
-- Fixtures are loaded and committed by db/scripts/test.sh into this file's own database copy.
\i db/tests/_assertions.sql

\set a1 '''00000000-0000-7000-8000-0000000000a1'''
\set b1 '''00000000-0000-7000-8000-0000000000b1'''

-- MAC test vector computed independently (Python hmac, key 32 x 0x11).
SET ROLE acube_owner;
SELECT app.install_assertion_key('vec1', decode(repeat('11', 32), 'hex'));
SELECT app.install_assertion_key('test2', decode(repeat('22', 32), 'hex'));
RESET ROLE;
SELECT pg_temp.assert_eq(
  encode((pg_temp.sign('vec1', '00000000-0000-4000-8000-000000000001', :a1, 'password', '7', 'sign_in', '-', 1800000000, 1800000060)).mac, 'hex'),
  'ddacefc1e2e85757152ccf97353cbc78fa94df1dcd0b1d7e86dfc0038cc6bbd9', 'MAC test vector');
SELECT pg_temp.assert_eq(app.google_ctx('https://accounts.google.com', 'google-subject-a'),
  '03714cab1244d5cd101e4e5bbb3411984a72711947c494e8e00c1276a7ece4f8', 'link_google ctx test vector');

-- A valid assertion is accepted once (test1 and vec1 are now verify_only; test2 is active).
CREATE TEMP TABLE a AS SELECT pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-') AS x;
SELECT pg_temp.assert_true(pg_temp.verify((SELECT x FROM a), 'sign_in', :a1, '-'), 'valid assertion (verify_only key)');
SELECT pg_temp.assert_true(NOT pg_temp.verify((SELECT x FROM a), 'sign_in', :a1, '-'), 'replay');
-- Reuse of the same assertion ID for another purpose.
SELECT pg_temp.assert_true(NOT pg_temp.verify(
  pg_temp.sign('test2', ((SELECT x FROM a)).aid, :a1, 'totp', '1', 'two_step', 'c:5',
               floor(extract(epoch FROM now()))::bigint, floor(extract(epoch FROM now()))::bigint + 30),
  'two_step', :a1, 'c', true), 'assertion ID reused for another purpose');

-- Each claim altered after signing.
CREATE FUNCTION pg_temp.altered(field text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE x app.assertion := pg_temp.asrt('00000000-0000-7000-8000-0000000000a1', 'password', '1', 'sign_in', '-', 'test2');
BEGIN
  CASE field
    WHEN 'kid' THEN x.kid := 'test1';
    WHEN 'aid' THEN x.aid := gen_random_uuid();
    WHEN 'sub' THEN x.sub := '00000000-0000-7000-8000-0000000000b1';
    WHEN 'amr' THEN x.amr := 'google';
    WHEN 'cv'  THEN x.cv := '2';
    WHEN 'ctx' THEN x.ctx := '--';
    WHEN 'iat' THEN x.iat := x.iat - 1;
    WHEN 'exp' THEN x.exp := x.exp + 1;
    WHEN 'aud' THEN x.aud := 'other';
    WHEN 'v'   THEN x.v := 2;
    WHEN 'mac' THEN x.mac := ext.hmac('x', decode(repeat('11', 32), 'hex'), 'sha256');
    WHEN 'none' THEN NULL;
  END CASE;
  RETURN pg_temp.verify(x, 'sign_in', CASE WHEN field = 'sub' THEN x.sub ELSE '00000000-0000-7000-8000-0000000000a1' END,
                        CASE WHEN field = 'ctx' THEN x.ctx ELSE '-' END);
END $$;
SELECT pg_temp.assert_true(pg_temp.altered('none'), 'unaltered control');
SELECT pg_temp.assert_true(NOT pg_temp.altered(f), 'claim altered: ' || f)
  FROM unnest(ARRAY['kid', 'aid', 'sub', 'amr', 'cv', 'ctx', 'iat', 'exp', 'aud', 'v', 'mac']) f;

-- Wrong key, unknown key, retired key.
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-', 'rogue'), 'sign_in', :a1, '-'), 'unknown key');
CREATE FUNCTION pg_temp.wrong_key() RETURNS app.assertion LANGUAGE plpgsql AS $$
DECLARE x app.assertion := pg_temp.asrt('00000000-0000-7000-8000-0000000000a1', 'password', '1', 'sign_in', '-', 'rogue');
BEGIN x.kid := 'test2'; RETURN x; END $$;
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.wrong_key(), 'sign_in', :a1, '-'), 'MAC from the wrong key');
SET ROLE acube_owner; SELECT app.retire_assertion_key('test1'); RESET ROLE;
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-', 'test1'), 'sign_in', :a1, '-'), 'retired key');
SELECT pg_temp.assert_true(pg_temp.verify(pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-', 'test2'), 'sign_in', :a1, '-'), 'active key');
SELECT pg_temp.assert_fails($$INSERT INTO app.assertion_keys (kid, secret, status) VALUES ('short', '\x01', 'verify_only')$$, '23514', 'key shorter than 32 bytes');
SELECT pg_temp.assert_fails($$INSERT INTO app.assertion_keys (kid, secret, status) VALUES ('two', decode(repeat('44', 32), 'hex'), 'active')$$, '23505', 'two active keys');

-- Time: expired, lifetime too long, issued in the future.
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-', 'test2', -100, 90), 'sign_in', :a1, '-'), 'expired');
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-', 'test2', 0, 121), 'sign_in', :a1, '-'), 'lifetime too long');
SELECT pg_temp.assert_true(pg_temp.verify(pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-', 'test2', 0, 120), 'sign_in', :a1, '-'), 'maximum lifetime');
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-', 'test2', 30, 60), 'sign_in', :a1, '-'), 'iat in the future');

-- Wrong purpose, amr, ctx or sub.
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-', 'test2'), 'reauth', :a1, '-'), 'wrong purpose');
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'totp', '1', 'sign_in', '-', 'test2'), 'sign_in', :a1, '-'), 'amr not allowed for the purpose');
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'password', '-', 'sign_in', '-', 'test2'), 'sign_in', :a1, '-'), 'sign_in without a credential version');
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'google', '1', 'link_google', 'abc', 'test2'), 'link_google', :a1, 'abc'), 'cv on a purpose that takes none');
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'password', '1', 'sign_in', 'x', 'test2'), 'sign_in', :a1, '-'), 'wrong ctx');
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-', 'test2'), 'sign_in', :b1, '-'), 'wrong sub');
-- TOTP contexts: exactly "<ctx>:<step>".
SELECT pg_temp.assert_true(pg_temp.verify(pg_temp.asrt(:a1, 'totp', '1', 'two_step', 'chal:42', 'test2'), 'two_step', :a1, 'chal', true), 'TOTP ctx with step');
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'totp', '1', 'two_step', 'chal:42x', 'test2'), 'two_step', :a1, 'chal', true), 'TOTP step not numeric');
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'totp', '1', 'two_step', 'chal', 'test2'), 'two_step', :a1, 'chal', true), 'TOTP ctx without step');
SELECT pg_temp.assert_true(NOT pg_temp.verify(pg_temp.asrt(:a1, 'totp', '1', 'two_step', 'other:42', 'test2'), 'two_step', :a1, 'chal', true), 'TOTP ctx for another challenge');
SELECT pg_temp.assert_eq((app.verify_assertion(pg_temp.asrt(:a1, 'totp', '1', 'two_step', 'chal:77', 'test2'), 'two_step', :a1, 'chal', true)).step, 77::bigint, 'TOTP step returned');

-- P10: consumption is rolled back with its transaction.
CREATE TEMP TABLE r AS SELECT pg_temp.asrt(:a1, 'password', '1', 'sign_in', '-', 'test2') AS x;
BEGIN; SELECT pg_temp.assert_true(pg_temp.verify((SELECT x FROM r), 'sign_in', :a1, '-'), 'first use'); ROLLBACK;
SELECT pg_temp.assert_true(pg_temp.verify((SELECT x FROM r), 'sign_in', :a1, '-'), 'use after the consuming transaction rolled back');

-- Keys and the verifier are out of reach of every runtime role.
SET ROLE acube_app;
SELECT pg_temp.assert_fails('SELECT * FROM app.assertion_keys', '42501', 'acube_app reads keys');
SELECT pg_temp.assert_fails('SELECT * FROM app.consumed_assertions', '42501', 'acube_app reads consumed assertions');
SELECT pg_temp.assert_fails($$SELECT app.verify_assertion(NULL, 'sign_in', NULL, '-', false)$$, '42501', 'acube_app calls verify_assertion');
SELECT pg_temp.assert_fails($$SELECT app.install_assertion_key('x', decode(repeat('55', 32), 'hex'))$$, '42501', 'acube_app installs a key');
RESET ROLE;
SET ROLE acube_auth;
SELECT pg_temp.assert_fails('SELECT * FROM app.assertion_keys', '42501', 'acube_auth reads keys');
SELECT pg_temp.assert_fails($$SELECT app.verify_assertion(NULL, 'sign_in', NULL, '-', false)$$, '42501', 'acube_auth calls verify_assertion');
RESET ROLE;
SET ROLE acube_platform;
SELECT pg_temp.assert_fails('SELECT * FROM app.assertion_keys', '42501', 'acube_platform reads keys');
SELECT pg_temp.assert_fails($$SELECT app.verify_assertion(NULL, 'sign_in', NULL, '-', false)$$, '42501', 'acube_platform calls verify_assertion');
RESET ROLE;

-- P20: functions refuse when a parameter they need is missing.
DELETE FROM app.security_parameters WHERE key = 'assertion_max_seconds';
SELECT pg_temp.assert_fails($$SELECT pg_temp.verify(pg_temp.asrt('00000000-0000-7000-8000-0000000000a1', 'password', '1', 'sign_in', '-', 'test2'), 'sign_in', '00000000-0000-7000-8000-0000000000a1', '-')$$,
  'ACB02', 'verification without assertion_max_seconds');
SET ROLE acube_auth;
SELECT pg_temp.assert_fails($$SELECT * FROM app.auth_sign_in(pg_temp.asrt('00000000-0000-7000-8000-0000000000a1', 'password', pg_temp.pw_cv('00000000-0000-7000-8000-0000000000a1'), 'sign_in', '-', 'test2'), false, NULL, NULL, NULL)$$,
  'ACB02', 'sign-in without assertion_max_seconds');
RESET ROLE;
DELETE FROM app.security_parameters WHERE key = 'platform_absolute_hours';
SELECT pg_temp.assert_fails($$SELECT app.platform_new_session(gen_random_uuid(), NULL, NULL, NULL)$$, 'ACB02', 'platform session without platform_absolute_hours');
SELECT pg_temp.assert_fails($$SELECT app.require_parameter('second_admin_request_seconds')$$, 'ACB02', 'unconfigured parameter');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.security_parameters WHERE key LIKE 'd21%' OR key LIKE 'd7%'), 0::bigint, 'no invented D21 or D7 values');
