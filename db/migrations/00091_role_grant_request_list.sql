-- +goose Up
-- IMP-198 (KL-75; design 04-04; v16 11.7, r5 F.2): the read behind Admin > Users & roles > Security
-- requests. A gated grant (Triggers A-C) becomes a role_grant_requests row (00009), decided by
-- admin_approve_role_grant, admin_reject_role_grant and admin_cancel_role_grant, which hold every rule.
-- Nothing listed them. app.list_role_grant_requests lists the bound company's requests to a holder of
-- access.roles.assign within their branch scope, newest first (at most 200), with the names the screen shows and three viewer
-- facts the screen follows: may_decide (the approver rules of current_user_may_decide_grant, the
-- viewer's own two-step session included, and not restricted towards the target), may_cancel (the
-- requester, while pending) and viewer_role (requester, target or other). It writes nothing; the
-- decision functions check everything again. No rule, permission code or event name is added.

-- +goose StatementBegin
CREATE FUNCTION app.list_role_grant_requests(p_status text)
RETURNS TABLE (id uuid, role_id uuid, role_name text, role_version bigint, role_version_now bigint,
               target_user_id uuid, target_name text, target_email text,
               requested_by uuid, requested_by_name text, requested_at timestamptz,
               all_branches boolean, branch_ids uuid[], branch_names text[], triggers text[], status text,
               decided_by uuid, decided_by_name text, decided_at timestamptz, decision_reason text,
               invalidation_cause text, may_decide boolean, may_cancel boolean, viewer_role text)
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
  SELECT q.id, q.role_id, r.name, q.role_version, r.permission_version,
         q.target_user_id, t.display_name, q.target_email,
         q.requested_by, rq.display_name, q.requested_at,
         q.all_branches, q.branch_ids,
         ARRAY(SELECT y.name FROM pg_catalog.unnest(q.branch_ids) WITH ORDINALITY x (bid, n)
                 JOIN public.branches y ON y.tenant_id = q.tenant_id AND y.id = x.bid ORDER BY x.n),
         q.triggers, q.status, q.decided_by, d.display_name, q.decided_at, q.decision_reason, q.invalidation_cause,
         q.status = 'pending' AND app.current_user_may_decide_grant(q.requested_by, q.target_user_id)
           AND NOT app.is_restricted(b.tenant_id, b.user_id, q.target_user_id),
         q.status = 'pending' AND q.requested_by = b.user_id,
         CASE WHEN q.requested_by = b.user_id THEN 'requester' WHEN q.target_user_id = b.user_id THEN 'target' ELSE 'other' END
    FROM public.role_grant_requests q
    JOIN public.roles r ON r.tenant_id = q.tenant_id AND r.id = q.role_id
    JOIN public.users t ON t.tenant_id = q.tenant_id AND t.id = q.target_user_id
    JOIN public.users rq ON rq.tenant_id = q.tenant_id AND rq.id = q.requested_by
    LEFT JOIN public.users d ON d.tenant_id = q.tenant_id AND d.id = q.decided_by
   WHERE q.tenant_id = b.tenant_id AND (p_status IS NULL OR q.status = 'pending')
     -- Branch scope as for the user reads (00018): a branch-limited holder sees the requests they
     -- made, those about themselves, and those about people in their branches.
     AND (q.requested_by = b.user_id OR q.target_user_id = b.user_id
          OR app.current_user_covers_user('access.roles.assign', q.target_user_id))
   ORDER BY q.requested_at DESC, q.id DESC
   LIMIT 200;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.list_role_grant_requests(text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.list_role_grant_requests(text) TO acube_app;
COMMENT ON FUNCTION app.list_role_grant_requests(text) IS 'The bound company''s role-grant requests (IMP-198, KL-75; design 04-04), newest first, at most 200, for a holder of access.roles.assign (ACB04 otherwise); p_status pending or null for all. Viewer facts: may_decide (current_user_may_decide_grant and not restricted), may_cancel (requester, pending), viewer_role. Reads only; the decision functions check again.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00091 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.list_role_grant_requests(text);
