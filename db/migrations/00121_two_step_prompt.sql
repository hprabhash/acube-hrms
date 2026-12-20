-- Z-13 (KL-68; design 16-03-c1 states 2 and 3, navigation flow "Accept invitation"): whether
-- the signed-in user's roles require two-step verification, for the session body
-- (`twoStepRequired`). A privileged invitee is then taken straight into enrolment after
-- accepting, and a privileged user without two-step is prompted on every page. The rule is
-- app.user_is_privileged, unchanged: such a user holds no permission until the session is
-- two-step verified (11.5, app.current_user_has_permission).

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_requires_two_step() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_tenant_id() IS NULL OR app.current_user_id() IS NULL THEN false
              ELSE coalesce(app.user_is_privileged(app.current_tenant_id(), app.current_user_id()), false) END
$$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.bound_user_requires_two_step() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_requires_two_step() TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00121 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd

DROP FUNCTION app.bound_user_requires_two_step();
