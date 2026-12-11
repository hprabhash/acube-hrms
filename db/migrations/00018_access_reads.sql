-- S3 migration 00018 (IMP-060): narrow reads for the users and roles screens. acube_app cannot
-- read the permission catalogue (no runtime privilege, 00008) or another user's authenticator
-- (own_rows, 00008), and the branch-cover helper of 00009 is internal. Each function returns
-- the minimum the screen needs and checks the binding first.

-- +goose Up
-- The tenant permission codes and whether each is sensitive (v16 11.3, 11.7). The catalogue
-- is the same for every company and holds no company data; any bound session may read it.
-- +goose StatementBegin
CREATE FUNCTION app.permission_catalogue() RETURNS TABLE (code text, sensitive boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY SELECT pc.code, pc.sensitive FROM app.permission_codes pc
                WHERE pc.scope = 'tenant' ORDER BY pc.code COLLATE "C";
END
$$;
-- +goose StatementEnd

-- Which of the given users of the caller's company have a confirmed authenticator. Only for
-- holders of users.view, about users their scope covers (the users list shows two-step
-- status, AUTH-013; CL-S3-1 #5). Nothing else about
-- the factor leaves the function.
-- +goose StatementBegin
CREATE FUNCTION app.users_with_two_step(p_users uuid[]) RETURNS SETOF uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL OR NOT app.current_user_has_permission('users.view') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY SELECT f.user_id FROM public.mfa_totp_factors f
                WHERE f.tenant_id = app.current_tenant_id() AND f.user_id = ANY (p_users)
                  AND f.confirmed_at IS NOT NULL
                  AND app.current_user_covers_user('users.view', f.user_id);
END
$$;
-- +goose StatementEnd

-- The bound user holds use of the code for all branches, or for the branch of the target
-- user's current position (v16 D-12, ORG-008). A user of another company, or one without a
-- current position, is covered only as app.current_user_code_covers allows (all-branch).
-- +goose StatementBegin
CREATE FUNCTION app.current_user_covers_user(p_code text, p_user uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id();
BEGIN
  IF app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = t AND u.id = p_user) THEN
    RETURN false;
  END IF;
  RETURN app.current_user_code_covers(p_code, app.user_employee_branch(t, p_user));
END
$$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.permission_catalogue(), app.users_with_two_step(uuid[]),
  app.current_user_covers_user(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.permission_catalogue(), app.users_with_two_step(uuid[]),
  app.current_user_covers_user(text, uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00018 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.current_user_covers_user(text, uuid);
DROP FUNCTION app.users_with_two_step(uuid[]);
DROP FUNCTION app.permission_catalogue();
