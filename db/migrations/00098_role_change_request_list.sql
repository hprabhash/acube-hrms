-- +goose Up
-- IMP-218 (KL-75; RBAC-003; design 04-01 and 04-04; v16 11.12): the read behind Admin > Users & roles >
-- Security requests for role changes. Editing a role's permission set is admin_request_role_change
-- (00009): applied at once, or a role_change_requests row when gated (Triggers A to C), decided by
-- admin_approve_role_change, admin_reject_role_change and admin_cancel_role_change, which hold every
-- rule. app.list_role_change_requests lists the bound company's requests to a holder of
-- access.roles.assign (a role is company-wide, so there is no branch filter), newest first (at most
-- 200), with the role's name and current version, what is added and removed, and the viewer facts
-- may_decide (current_user_may_decide_change and not restricted for the role), may_cancel (the
-- requester, while pending) and viewer_role (requester, holder of the role, or other). It writes
-- nothing; the decision functions check everything again. No rule, permission code or event is added.

-- +goose StatementBegin
CREATE FUNCTION app.list_role_change_requests(p_status text)
RETURNS TABLE (id uuid, role_id uuid, role_name text, base_version bigint, version_now bigint,
               added jsonb, removed jsonb, triggers text[], requested_by uuid, requested_by_name text,
               requested_at timestamptz, status text, decided_by uuid, decided_by_name text,
               decided_at timestamptz, decision_reason text, invalidation_cause text,
               may_decide boolean, may_cancel boolean, viewer_role text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_status IS NOT NULL AND p_status <> 'pending' THEN
    RAISE EXCEPTION 'status is pending or null' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT q.id, q.role_id, r.name, q.base_permission_version, r.permission_version,
         q.added, q.removed, q.triggers, q.requested_by, rq.display_name, q.requested_at, q.status,
         q.decided_by, d.display_name, q.decided_at, q.decision_reason, q.invalidation_cause,
         q.status = 'pending' AND app.current_user_may_decide_change(q.requested_by, q.role_id)
           AND NOT app.restricted_for_role(b.tenant_id, b.user_id, q.role_id),
         q.status = 'pending' AND q.requested_by = b.user_id,
         CASE WHEN q.requested_by = b.user_id THEN 'requester'
              WHEN EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = q.tenant_id AND ur.user_id = b.user_id AND ur.role_id = q.role_id) THEN 'holder'
              ELSE 'other' END
    FROM public.role_change_requests q
    JOIN public.roles r ON r.tenant_id = q.tenant_id AND r.id = q.role_id
    JOIN public.users rq ON rq.tenant_id = q.tenant_id AND rq.id = q.requested_by
    LEFT JOIN public.users d ON d.tenant_id = q.tenant_id AND d.id = q.decided_by
   WHERE q.tenant_id = b.tenant_id AND (p_status IS NULL OR q.status = 'pending')
   ORDER BY q.requested_at DESC, q.id DESC
   LIMIT 200;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.list_role_change_requests(text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.list_role_change_requests(text) TO acube_app;
COMMENT ON FUNCTION app.list_role_change_requests(text) IS 'The bound company''s role-change requests (IMP-218, KL-75; RBAC-003; design 04-04) for a holder of access.roles.assign (ACB04 otherwise), newest first, at most 200; p_status pending or null for all. Viewer facts: may_decide (current_user_may_decide_change, not restricted for the role), may_cancel, viewer_role (requester, holder, other). Reads only; the decision functions check again.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00098 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.list_role_change_requests(text);
