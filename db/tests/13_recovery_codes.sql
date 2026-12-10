-- Recovery codes (owner-approved format, 2026-12-07): 10 codes per generation, 16
-- hexadecimal characters each (64 random bits from pgcrypto's CSPRNG), single use, only
-- SHA-256 hashes stored, previous unused codes invalidated on regeneration, plaintext
-- never stored, logged or readable. Password-version and lockout checks on the recovery
-- path are tested in 09 ("recovery code after the sign-in version changed", "valid
-- recovery code while locked"). Fixtures are committed by db/scripts/test.sh.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''

-- The generator: secure random source, the approved size, and no runtime access.
SELECT pg_temp.assert_true((SELECT prosrc ~ 'ext\.gen_random_bytes\(8\)' AND prosrc !~* '\mrandom\s*\(' AND array_length(regexp_split_to_array(prosrc, 'generate_series\(1, 10\)'), 1) = 2
  FROM pg_proc WHERE oid = 'app.new_recovery_codes()'::regprocedure), 'generator uses 8 bytes from gen_random_bytes, 10 times');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform']) r
  WHERE has_function_privilege(r, 'app.new_recovery_codes()', 'EXECUTE')), NULL::text, 'roles that can call the generator');
-- Every issuing function uses the one generator.
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'app'
  WHERE p.prosrc ~ 'INSERT INTO public\.(mfa|platform)_recovery_codes' AND p.prosrc !~ 'app\.new_recovery_codes\(\)'), NULL::text, 'issuers not using the generator');
SET ROLE acube_owner;
-- One call per row (in the select list): an uncorrelated call in FROM would run only once.
CREATE TEMP TABLE gen AS SELECT g, unnest(app.new_recovery_codes()) AS c FROM generate_series(1, 200) g;
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) || ' ' || count(DISTINCT c) || ' ' || count(*) FILTER (WHERE c ~ '^[0-9a-f]{16}$') || ' ' || min(n) || ' ' || max(n)
  FROM gen, LATERAL (SELECT count(*) AS n FROM gen x WHERE x.g = gen.g) k), '2000 2000 2000 10 10', '200 generations: 10 distinct 16-hex codes each');
-- Storage holds hashes only: no column of either table can hold a plaintext code.
SELECT pg_temp.assert_eq((SELECT string_agg(c.table_name || '.' || c.column_name || ':' || c.data_type, ',' ORDER BY c.table_name, c.column_name)
  FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name IN ('mfa_recovery_codes', 'platform_recovery_codes')
    AND c.data_type IN ('text', 'character varying', 'character', 'jsonb', 'json')), NULL::text, 'text columns in recovery-code tables');

-- Issue codes to a1 through the real enrolment path.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT app.app_start_totp_enrolment(decode(repeat('6b', 32), 'hex'));
SELECT array_to_string(app.app_confirm_totp_enrolment(pg_temp.asrt(:a1, 'totp', '-', 'totp_enrol', encode(sha256(decode(repeat('6b', 32), 'hex')), 'hex') || ':1000')), ',') AS first \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_recovery_codes r, unnest(string_to_array(:'first', ',')) c
  WHERE r.user_id = :a1 AND r.used_at IS NULL AND r.code_hash = sha256(convert_to(c, 'UTF8'))), 10::bigint, 'ten codes issued, stored as SHA-256 hashes');
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_recovery_codes r, unnest(string_to_array(:'first', ',')) c
  WHERE r.code_hash = convert_to(c, 'UTF8') OR position(convert_to(c, 'UTF8') IN r.code_hash) > 0), 0::bigint, 'no plaintext in storage');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events e, unnest(string_to_array(:'first', ',')) c
  WHERE e.details::text LIKE '%' || c || '%' OR coalesce(e.request_id, '') LIKE '%' || c || '%'), 0::bigint, 'no code in the audit log');
SET ROLE acube_app;
SELECT pg_temp.assert_fails('SELECT code_hash FROM mfa_recovery_codes', '42501', 'acube_app reads code hashes');
RESET ROLE;

-- Regeneration invalidates every previous unused code.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT array_to_string(app.app_regenerate_recovery_codes(), ',') AS second \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_recovery_codes WHERE user_id = :a1), 10::bigint, 'ten codes after regeneration');
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_recovery_codes r, unnest(string_to_array(:'first', ',')) c
  WHERE r.code_hash = sha256(convert_to(c, 'UTF8'))), 0::bigint, 'previous codes gone after regeneration');

-- Through sign-in: a previous code is refused, a current code works once.
SET ROLE acube_auth;
SELECT challenge_token AS ch1 FROM app.auth_sign_in(pg_temp.asrt(:a1, 'password', pg_temp.pw_cv(:a1), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch1', split_part(:'first', ',', 1), false, NULL, NULL)), 0::bigint, 'previous code refused');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch1', split_part(:'second', ',', 1), false, NULL, NULL)), 1::bigint, 'current code accepted');
SELECT challenge_token AS ch2 FROM app.auth_sign_in(pg_temp.asrt(:a1, 'password', pg_temp.pw_cv(:a1), 'sign_in', '-'), false, NULL, NULL, NULL) \gset
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch2', split_part(:'second', ',', 1), false, NULL, NULL)), 0::bigint, 'code is single use');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_complete_two_step_recovery(:'ch2', upper(split_part(:'second', ',', 2)), false, NULL, NULL)), 0::bigint, 'only the exact lowercase code matches');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT count(*) FROM mfa_recovery_codes WHERE user_id = :a1 AND used_at IS NOT NULL), 1::bigint, 'one code marked used');
SELECT pg_temp.assert_fails($$UPDATE mfa_recovery_codes SET used_at = NULL WHERE used_at IS NOT NULL$$, 'ACB05', 'a used code made unused');
