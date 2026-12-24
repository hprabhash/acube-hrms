-- KL-116 part 2 (IMP-391): the company suspension request screen (design 04-07) shows, on a person's
-- page, whether an administrator may ask the platform team to suspend the company because of that
-- person, and the latest request about them. No application role reads company_suspension_requests
-- (11.17: the target never sees a request), so this adds one read:
--
-- app.admin_company_suspension_status(p_target) returns one row. For a caller who may see requests
-- about the person (an active admin-equivalent user, not the person, who is in the person's
-- restricted set or filed a request about them): whether a request may be filed now (the conditions
-- app.admin_request_company_suspension checks, less the two-step session, which the filing itself
-- re-checks), whether another request is open for the company (only one may be), and the latest
-- request about the person: its status, reason code and times. A dismissal without a platform admin
-- is the system outcome no_longer_eligible. For anyone else, the person included, the answer is the
-- same empty row (not available, nothing open, no request), so it reveals nothing. Never the
-- requester's name.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.admin_company_suspension_status(p_target uuid)
RETURNS TABLE (available boolean, other_open boolean, request_id uuid, status text, reason_code text,
               requested_at timestamptz, decided_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); r public.company_suspension_requests; st text;
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_target IS NULL OR u = p_target OR NOT app.is_admin_equivalent(u)
     OR NOT EXISTS (SELECT 1 FROM public.users x WHERE x.tenant_id = t AND x.id = p_target)
     OR NOT (app.is_restricted(t, u, p_target)
             OR EXISTS (SELECT 1 FROM public.company_suspension_requests x WHERE x.tenant_id = t AND x.target_user_id = p_target AND x.requested_by = u)) THEN
    RETURN QUERY SELECT false, false, NULL::uuid, NULL::text, NULL::text, NULL::timestamptz, NULL::timestamptz;
    RETURN;
  END IF;
  SELECT * INTO r FROM public.company_suspension_requests x WHERE x.tenant_id = t AND x.target_user_id = p_target
   ORDER BY x.created_at DESC, x.id DESC LIMIT 1;
  st := CASE WHEN r.status = 'dismissed' AND r.decided_by_platform_user IS NULL THEN 'no_longer_eligible' ELSE r.status END;
  RETURN QUERY SELECT
    EXISTS (SELECT 1 FROM public.tenants y WHERE y.id = t AND y.status = 'active')
      AND app.is_restricted(t, u, p_target) AND NOT app.has_eligible_containment_approver(t, p_target, u)
      AND NOT EXISTS (SELECT 1 FROM public.company_suspension_requests x WHERE x.tenant_id = t AND x.status = 'open'),
    EXISTS (SELECT 1 FROM public.company_suspension_requests x WHERE x.tenant_id = t AND x.status = 'open' AND x.target_user_id <> p_target),
    r.id, st, r.reason_code, r.created_at, r.decided_at;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_company_suspension_status(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.admin_company_suspension_status(uuid) TO acube_app;
COMMENT ON FUNCTION app.admin_company_suspension_status(uuid) IS 'KL-116 (design 04-07): whether a company suspension request about the person may be filed now, and the latest one, for the person''s restricted set or its filer only; the same empty row for anyone else, the person included.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00243 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.admin_company_suspension_status(uuid);
