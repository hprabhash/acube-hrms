-- +goose Up
-- Owner decision D-77 (UX-B-034): "People with this role" in Roles & access shows each holder's last
-- sign-in. Sessions are own-rows only for acube_app (00008), so this narrow definer answers, for the
-- given users of the bound company, the start of their latest web session, to a holder of users.view
-- and within its scope (current_user_covers_user), as app.users_with_two_step does for two-step. A
-- revoked or expired session still counts: it records when the person last signed in. It writes nothing.
-- +goose StatementBegin
CREATE FUNCTION app.users_last_sign_in(p_users uuid[]) RETURNS TABLE (user_id uuid, signed_in_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL OR NOT app.current_user_has_permission('users.view') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY SELECT s.user_id, max(s.created_at) FROM public.sessions s
                WHERE s.tenant_id = app.current_tenant_id() AND s.user_id = ANY (p_users)
                  AND s.purpose = 'web'
                  AND app.current_user_covers_user('users.view', s.user_id)
                GROUP BY s.user_id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.users_last_sign_in(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.users_last_sign_in(uuid[]) TO acube_app;

-- +goose Down
DROP FUNCTION app.users_last_sign_in(uuid[]);
