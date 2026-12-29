-- +goose Up
-- Migration 00291 (owner decision D-86, 2026-12-28; IMP-415): loading demo data into a demo company.
--   The data itself goes through the API's own operations, as the company's demo users; these
--   functions only start the load, make its users and keep its progress.
--   1. app.demo_data_runs: one load per company, its credential's hash, steps and last sign of life.
--      app.demo_data_users: the users it made. app.demo_data_answers: the API's answers so far, so a
--      load that stopped goes on where it was; deleted when it is loaded. No role reads the tables.
--   2. app.platform_start_demo_data(token, tenant, steps): a verified platform session; an active
--      demo company; the outcome says why not (not_demo, suspended, running, loaded). Each start
--      gives a new credential, so an earlier load's calls are refused. A load with no sign of life
--      for two minutes counts as interrupted and may be started again.
--   3. app.demo_data_user, _link, _progress, _remember, _answers and _finish take that credential.
--      demo_data_user makes an active user of that company with one standard role, or updates the
--      password of one it made; it never touches another account. The password reaches the database
--      as its hash only. demo_data_finish (and each start) removes the demo users' authenticators and
--      recovery codes and ends their sessions, so an administrator sets up two-step at first sign-in.
--   4. app.platform_demo_data(token, tenant): the state, for the platform's progress view.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
CREATE TABLE app.demo_data_runs (
  tenant_id     uuid PRIMARY KEY REFERENCES public.tenants (id),
  token_hash    bytea UNIQUE,
  started_by    uuid NOT NULL REFERENCES public.platform_users (id),
  anchor_date   date NOT NULL,
  status        text NOT NULL CHECK (status IN ('running', 'failed', 'loaded')),
  steps_done    integer NOT NULL DEFAULT 0 CHECK (steps_done >= 0),
  steps_total   integer NOT NULL CHECK (steps_total BETWEEN 1 AND 100),
  problem       text CHECK (length(problem) BETWEEN 1 AND 300),
  started_at    timestamptz NOT NULL DEFAULT now(),
  heartbeat_at  timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  CHECK (steps_done <= steps_total),
  CHECK ((status = 'running') = (token_hash IS NOT NULL)),
  CHECK ((status = 'running') = (finished_at IS NULL)),
  CHECK ((status = 'failed') = (problem IS NOT NULL))
);
COMMENT ON TABLE app.demo_data_runs IS 'D-86: the demo data load of a demo company; one a company. anchor_date is the day of the first start, from which the load counts its dates.';
CREATE TABLE app.demo_data_users (
  tenant_id uuid NOT NULL REFERENCES app.demo_data_runs (tenant_id),
  user_id   uuid PRIMARY KEY,
  FOREIGN KEY (tenant_id, user_id) REFERENCES public.users (tenant_id, id)
);
COMMENT ON TABLE app.demo_data_users IS 'D-86: the demo users a load made; the only accounts it may change.';
CREATE INDEX demo_data_users_tenant_idx ON app.demo_data_users (tenant_id);
CREATE TABLE app.demo_data_answers (
  tenant_id uuid NOT NULL REFERENCES app.demo_data_runs (tenant_id),
  call_key  text NOT NULL CHECK (length(call_key) BETWEEN 1 AND 200),
  answer    jsonb NOT NULL,
  PRIMARY KEY (tenant_id, call_key)
);
COMMENT ON TABLE app.demo_data_answers IS 'D-86: the API answers of a load that has not finished, so it goes on where it stopped. Fictional data; deleted when loaded.';

-- 2.
-- +goose StatementBegin
CREATE FUNCTION app.demo_data_clear_sign_in(p_tenant uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  DELETE FROM public.mfa_recovery_codes c USING app.demo_data_users d WHERE d.tenant_id = p_tenant AND c.tenant_id = p_tenant AND c.user_id = d.user_id;
  DELETE FROM public.mfa_totp_factors f USING app.demo_data_users d WHERE d.tenant_id = p_tenant AND f.tenant_id = p_tenant AND f.user_id = d.user_id;
  UPDATE public.sessions s SET revoked_at = now() FROM app.demo_data_users d
   WHERE d.tenant_id = p_tenant AND s.tenant_id = p_tenant AND s.user_id = d.user_id AND s.revoked_at IS NULL;
  UPDATE public.trusted_devices t SET revoked_at = now() FROM app.demo_data_users d
   WHERE d.tenant_id = p_tenant AND t.tenant_id = p_tenant AND t.user_id = d.user_id AND t.revoked_at IS NULL;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.demo_data_clear_sign_in(uuid) IS 'D-86: removes the demo users'' authenticators and recovery codes and ends their sessions. Internal; no grant.';

-- +goose StatementBegin
CREATE FUNCTION app.platform_start_demo_data(p_token text, p_tenant uuid, p_steps integer)
RETURNS TABLE (outcome text, run_token text, slug text, anchor_date date)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
DECLARE s public.platform_sessions; t record; r record; tok text; d date;
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company(p_tenant);
  SELECT x.slug, x.demo, x.status, (now() AT TIME ZONE x.timezone)::date AS today INTO t FROM public.tenants x WHERE x.id = p_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT x.status, x.heartbeat_at INTO r FROM app.demo_data_runs x WHERE x.tenant_id = p_tenant;
  IF NOT t.demo THEN
    RETURN QUERY SELECT 'not_demo', NULL::text, NULL::text, NULL::date; RETURN;
  ELSIF t.status <> 'active' THEN
    RETURN QUERY SELECT 'suspended', NULL::text, NULL::text, NULL::date; RETURN;
  ELSIF r.status = 'loaded' THEN
    RETURN QUERY SELECT 'loaded', NULL::text, NULL::text, NULL::date; RETURN;
  ELSIF r.status = 'running' AND r.heartbeat_at > now() - interval '2 minutes' THEN
    RETURN QUERY SELECT 'running', NULL::text, NULL::text, NULL::date; RETURN;
  END IF;
  tok := app.new_token();
  INSERT INTO app.demo_data_runs AS x (tenant_id, token_hash, started_by, anchor_date, status, steps_total)
  VALUES (p_tenant, app.token_hash(tok), s.platform_user_id, t.today, 'running', p_steps)
  ON CONFLICT (tenant_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, started_by = EXCLUDED.started_by, status = 'running', steps_done = 0,
    steps_total = EXCLUDED.steps_total, problem = NULL, started_at = now(), heartbeat_at = now(), finished_at = NULL
  RETURNING x.anchor_date INTO d;
  PERFORM app.demo_data_clear_sign_in(p_tenant);
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.demo_data_started', p_tenant, '{}');
  RETURN QUERY SELECT 'started', tok, t.slug, d;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.platform_start_demo_data(text, uuid, integer) IS 'D-86: starts (or starts again) the demo data load of an active demo company, for a verified platform session; the outcome says why not. acube_platform.';

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.demo_data_run(p_run text) RETURNS app.demo_data_runs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r app.demo_data_runs;
BEGIN
  UPDATE app.demo_data_runs x SET heartbeat_at = now()
   WHERE x.token_hash = app.token_hash(p_run) AND x.status = 'running'
     AND EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = x.tenant_id AND t.demo AND t.status = 'active')
  RETURNING x.* INTO r;
  IF r.tenant_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN r;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.demo_data_run(text) IS 'D-86: the running load a credential names, marked alive; refused for any other. Internal; no grant.';

-- +goose StatementBegin
CREATE FUNCTION app.demo_data_user(p_run text, p_email text, p_display_name text, p_role_key text, p_password_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r app.demo_data_runs := app.demo_data_run(p_run); uid uuid; rid uuid; gid uuid; granter uuid;
BEGIN
  SELECT x.id INTO rid FROM public.roles x WHERE x.tenant_id = r.tenant_id AND x.key = p_role_key AND x.is_system;
  IF rid IS NULL OR p_password_hash IS NULL OR p_password_hash !~ '^\$argon2id\$' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company(r.tenant_id);
  SELECT d.user_id INTO uid FROM app.demo_data_users d JOIN public.users u ON u.tenant_id = d.tenant_id AND u.id = d.user_id
   WHERE d.tenant_id = r.tenant_id AND lower(u.email) = lower(p_email);
  IF uid IS NOT NULL THEN
    UPDATE public.password_credentials c SET password_hash = p_password_hash, failed_attempts = 0, first_failed_at = NULL, locked_until = NULL
     WHERE c.tenant_id = r.tenant_id AND c.user_id = uid AND c.password_hash <> p_password_hash;
    RETURN uid;
  END IF;
  BEGIN
    INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (r.tenant_id, p_email, p_display_name, 'active') RETURNING id INTO uid;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END;
  INSERT INTO app.demo_data_users (tenant_id, user_id) VALUES (r.tenant_id, uid);
  INSERT INTO public.password_credentials (user_id, tenant_id, password_hash) VALUES (uid, r.tenant_id, p_password_hash);
  -- A grant records its granter: the demo organization admin, made first (its own for itself).
  SELECT d.user_id INTO granter FROM app.demo_data_users d JOIN public.user_roles ur ON ur.tenant_id = d.tenant_id AND ur.user_id = d.user_id
    JOIN public.roles x ON x.tenant_id = ur.tenant_id AND x.id = ur.role_id AND x.key = 'org_admin' AND x.is_system
   WHERE d.tenant_id = r.tenant_id ORDER BY d.user_id LIMIT 1;
  IF granter IS NULL AND p_role_key <> 'org_admin' THEN
    RAISE EXCEPTION 'the organization admin comes first' USING ERRCODE = '22023';
  END IF;
  gid := app.create_grant(r.tenant_id, uid, rid, true, '{}'::uuid[], coalesce(granter, uid), NULL, NULL);
  PERFORM app.write_audit(r.tenant_id, 'platform', NULL, 'user.role_granted', 'user', uid,
    app.grant_audit_details(gid, NULL) || pg_catalog.jsonb_build_object('platform_admin_id', r.started_by, 'demo_data', true));
  RETURN uid;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.demo_data_user(text, text, text, text, text) IS 'D-86: makes a demo user of the load''s company, active, with one standard role (the organization admin first, who is recorded as granting the rest); asked again, sets its password. Never another account. acube_platform.';

-- +goose StatementBegin
CREATE FUNCTION app.demo_data_link(p_run text, p_user uuid, p_employee uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r app.demo_data_runs := app.demo_data_run(p_run);
BEGIN
  UPDATE public.employees e SET user_id = p_user
   WHERE e.tenant_id = r.tenant_id AND e.id = p_employee AND (e.user_id IS NULL OR e.user_id = p_user)
     AND EXISTS (SELECT 1 FROM app.demo_data_users d WHERE d.tenant_id = r.tenant_id AND d.user_id = p_user);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.demo_data_link(text, uuid, uuid) IS 'D-86: links a demo user to its employee record, which HR''s demo user made. acube_platform.';

-- +goose StatementBegin
CREATE FUNCTION app.demo_data_progress(p_run text, p_steps_done integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r app.demo_data_runs := app.demo_data_run(p_run);
BEGIN
  IF p_steps_done IS NULL THEN RETURN; END IF; -- a sign of life only
  IF p_steps_done NOT BETWEEN 0 AND r.steps_total THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  UPDATE app.demo_data_runs x SET steps_done = p_steps_done WHERE x.tenant_id = r.tenant_id;
END
$$;

CREATE FUNCTION app.demo_data_remember(p_run text, p_key text, p_answer jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r app.demo_data_runs := app.demo_data_run(p_run);
BEGIN
  INSERT INTO app.demo_data_answers (tenant_id, call_key, answer) VALUES (r.tenant_id, p_key, p_answer);
END
$$;

CREATE FUNCTION app.demo_data_answers(p_run text) RETURNS TABLE (call_key text, answer jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
DECLARE r app.demo_data_runs := app.demo_data_run(p_run);
BEGIN
  RETURN QUERY SELECT a.call_key, a.answer FROM app.demo_data_answers a WHERE a.tenant_id = r.tenant_id ORDER BY a.call_key;
END
$$;

CREATE FUNCTION app.demo_data_finish(p_run text, p_problem text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE r app.demo_data_runs; pr text := left(NULLIF(btrim(p_problem), ''), 300);
BEGIN
  -- Not app.demo_data_run: a company suspended during its load must still lose the load's sign-ins.
  SELECT x.* INTO r FROM app.demo_data_runs x WHERE x.token_hash = app.token_hash(p_run) AND x.status = 'running' FOR UPDATE;
  IF r.tenant_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.demo_data_clear_sign_in(r.tenant_id);
  UPDATE app.demo_data_runs x SET status = CASE WHEN pr IS NULL THEN 'loaded' ELSE 'failed' END, problem = pr, token_hash = NULL, finished_at = now(),
         steps_done = CASE WHEN pr IS NULL THEN x.steps_total ELSE x.steps_done END
   WHERE x.tenant_id = r.tenant_id;
  IF pr IS NULL THEN
    DELETE FROM app.demo_data_answers a WHERE a.tenant_id = r.tenant_id;
    PERFORM app.write_platform_audit(r.started_by, 'platform.demo_data_loaded', r.tenant_id, '{}');
  ELSE
    PERFORM app.write_platform_audit(r.started_by, 'platform.demo_data_failed', r.tenant_id, pg_catalog.jsonb_build_object('problem', pr));
  END IF;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.demo_data_progress(text, integer) IS 'D-86: how many steps the load has done; without a number, a sign of life. acube_platform.';
COMMENT ON FUNCTION app.demo_data_remember(text, text, jsonb) IS 'D-86: keeps an API answer of the load, so a load started again does not ask twice. acube_platform.';
COMMENT ON FUNCTION app.demo_data_answers(text) IS 'D-86: the answers the load has kept. acube_platform.';
COMMENT ON FUNCTION app.demo_data_finish(text, text) IS 'D-86: ends the load, loaded or with its problem; the demo users keep no authenticator, recovery code or session. acube_platform.';

-- 4.
-- +goose StatementBegin
CREATE FUNCTION app.platform_demo_data(p_token text, p_tenant uuid)
RETURNS TABLE (demo boolean, slug text, status text, steps_done integer, steps_total integer, problem text, started_at timestamptz, finished_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT t.demo, t.slug, CASE WHEN r.tenant_id IS NULL THEN 'none'
                              WHEN r.status = 'running' AND r.heartbeat_at <= now() - interval '2 minutes' THEN 'interrupted'
                              ELSE r.status END,
         coalesce(r.steps_done, 0), coalesce(r.steps_total, 0), r.problem, r.started_at, r.finished_at
    FROM public.tenants t LEFT JOIN app.demo_data_runs r ON r.tenant_id = t.id WHERE t.id = p_tenant;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.platform_demo_data(text, uuid) IS 'D-86: the state of a company''s demo data load, for a verified platform session. acube_platform.';

REVOKE ALL ON app.demo_data_runs, app.demo_data_users, app.demo_data_answers FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION app.demo_data_clear_sign_in(uuid), app.demo_data_run(text), app.platform_start_demo_data(text, uuid, integer),
  app.demo_data_user(text, text, text, text, text), app.demo_data_link(text, uuid, uuid), app.demo_data_progress(text, integer),
  app.demo_data_remember(text, text, jsonb), app.demo_data_answers(text), app.demo_data_finish(text, text), app.platform_demo_data(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_start_demo_data(text, uuid, integer), app.demo_data_user(text, text, text, text, text),
  app.demo_data_link(text, uuid, uuid), app.demo_data_progress(text, integer), app.demo_data_remember(text, text, jsonb), app.demo_data_answers(text),
  app.demo_data_finish(text, text), app.platform_demo_data(text, uuid) TO acube_platform;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00291 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.platform_demo_data(text, uuid), app.demo_data_finish(text, text), app.demo_data_answers(text),
  app.demo_data_remember(text, text, jsonb), app.demo_data_progress(text, integer), app.demo_data_link(text, uuid, uuid),
  app.demo_data_user(text, text, text, text, text), app.platform_start_demo_data(text, uuid, integer), app.demo_data_run(text), app.demo_data_clear_sign_in(uuid);
DROP TABLE app.demo_data_answers, app.demo_data_users, app.demo_data_runs;
