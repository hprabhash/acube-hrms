-- IMP-204 (KL-63): a trusted browser keeps the user agent it was trusted from. The column is
-- readable by the app role and never writable by it; it holds at most 512 characters, like
-- sessions.user_agent; app.finish_challenge stores it.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''

SELECT pg_temp.assert_true(has_column_privilege('acube_app', 'public.trusted_devices', 'user_agent', 'SELECT'),
  'the app role reads a trusted browser''s user agent');
SELECT pg_temp.assert_true(NOT has_column_privilege('acube_app', 'public.trusted_devices', 'user_agent', 'UPDATE')
  AND NOT has_column_privilege('acube_app', 'public.trusted_devices', 'user_agent', 'INSERT'),
  'the app role never writes it');
SELECT pg_temp.assert_true(NOT has_column_privilege('acube_platform', 'public.trusted_devices', 'user_agent', 'SELECT'),
  'the platform role does not read it');

DO $$
BEGIN
  INSERT INTO public.trusted_devices (tenant_id, user_id, token_hash, expires_at, user_agent)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1',
          sha256('too long'::bytea), now() + interval '1 day', repeat('x', 513));
  RAISE EXCEPTION 'ASSERTION FAILED: a 513-character user agent was stored';
EXCEPTION WHEN check_violation THEN NULL;
END
$$;

SELECT pg_temp.assert_true(pg_get_functiondef('app.finish_challenge(public.two_step_challenges, boolean, inet, text)'::regprocedure)
  LIKE '%nullif(left(p_ua, 512), '''')%', 'finish_challenge stores the user agent, cut to 512 characters');
