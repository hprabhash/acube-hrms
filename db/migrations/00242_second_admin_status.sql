-- KL-116 (IMP-389): the second-administrator request screen (design 04-06) needs to show where the
-- company's request stands: requested, fulfilled by the platform team, waiting for the recipient,
-- completed, or ended (expired, cancelled, invitation expired, checks failed at acceptance). The
-- requests table is readable under the tenant policy, but whether the caller may file a request
-- rests on app.active_admins, which the API role cannot call. This adds one read for the company's
-- administrators:
--
-- app.admin_second_admin_status() returns one row: whether the caller may file a request now (the
-- company is active, the caller is its only active admin-equivalent user and no request is open
-- or fulfilled, the conditions app.admin_request_second_admin checks), and the company's latest
-- request, if any. An open request past its expiry reads as expired (the request functions expire
-- it lazily under the company lock). A void request is told apart by the cause its
-- second_admin.voided audit event records: the invitation expired, the checks failed at acceptance
-- (the account is active without the grant), or the sole admin cancelled it after fulfilment
-- (00111 D-07 (5)), which reads as cancelled. Only a caller who is an active admin-equivalent user of the
-- company may read it (ACB04 otherwise); the recipient's email is never returned, only the name
-- the requester typed.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.admin_second_admin_status()
RETURNS TABLE (available boolean, request_id uuid, status text, requested_at timestamptz, expires_at timestamptz,
               fulfilled_at timestamptz, invitation_expires_at timestamptz, recipient_name text, requested_by_name text,
               closed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); adm uuid[]; r public.second_admin_requests;
        st text; ok boolean;
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  adm := app.active_admins(t);
  IF NOT (u = ANY (adm)) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO r FROM public.second_admin_requests x WHERE x.tenant_id = t ORDER BY x.created_at DESC, x.id DESC LIMIT 1;
  st := r.status;
  IF st = 'open' AND r.expires_at <= now() THEN
    st := 'expired';
  ELSIF st = 'void' THEN
    SELECT CASE a.details->>'cause' WHEN 'cancelled' THEN 'cancelled' WHEN 'acceptance_check_failed' THEN 'checks_failed'
             ELSE 'invitation_expired' END INTO st
      FROM public.audit_events a
     WHERE a.tenant_id = t AND a.action = 'second_admin.voided' AND a.entity_type = 'second_admin_request' AND a.entity_id = r.id
     ORDER BY a.occurred_at DESC LIMIT 1;
    st := coalesce(st, 'invitation_expired');
  END IF;
  ok := EXISTS (SELECT 1 FROM public.tenants y WHERE y.id = t AND y.status = 'active')
        AND adm = ARRAY[u]
        AND NOT EXISTS (SELECT 1 FROM public.second_admin_requests x WHERE x.tenant_id = t
                         AND (x.status = 'fulfilled' OR (x.status = 'open' AND x.expires_at > now())));
  RETURN QUERY SELECT ok, r.id, st, r.created_at, r.expires_at, r.fulfilled_at,
    (SELECT i.expires_at FROM public.invitations i WHERE i.tenant_id = t AND i.id = r.invitation_id),
    r.display_name, (SELECT y.display_name FROM public.users y WHERE y.tenant_id = t AND y.id = r.requested_by),
    r.closed_at;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_second_admin_status() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.admin_second_admin_status() TO acube_app;
COMMENT ON FUNCTION app.admin_second_admin_status() IS 'KL-116 (design 04-06): whether the caller may file a second-admin request now, and the company''s latest request; for its active admin-equivalent users only. Never the recipient''s email.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00242 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.admin_second_admin_status();
