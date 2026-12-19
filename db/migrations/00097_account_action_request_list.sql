-- +goose Up
-- IMP-217 (KL-75, KL-21; design 04-04; v16 11.13, 11.16; U-18 Option B): the read behind Admin >
-- Users & roles > Security requests for account actions. Re-enabling a protected account becomes a
-- reactivate request (admin_set_user_status, 00009), decided by admin_approve_account_action,
-- admin_reject_account_action and admin_cancel_account_action, which hold every rule; nothing listed
-- them. app.list_account_action_requests lists the bound company's requests to a holder of
-- users.manage (the code of every available action, app.account_action_code) within its user scope,
-- newest first (at most 200), with the names the screen shows, the stored target state the approval
-- is bound to (base64), and the viewer facts may_decide (current_user_may_decide_grant and not
-- restricted towards the target), may_cancel (the requester, while pending) and viewer_role. U-18:
-- the target of a pending containment request never sees it (KL-21). It writes nothing; the decision
-- functions check everything again. No rule, permission code or event name is added.

-- +goose StatementBegin
CREATE FUNCTION app.list_account_action_requests(p_status text)
RETURNS TABLE (id uuid, action text, target_user_id uuid, target_name text, target_email text,
               requested_by uuid, requested_by_name text, requested_at timestamptz, status text,
               decided_by uuid, decided_by_name text, decided_at timestamptz, decision_reason text,
               invalidation_cause text, target_state text, may_decide boolean, may_cancel boolean, viewer_role text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('users.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_status IS NOT NULL AND p_status <> 'pending' THEN
    RAISE EXCEPTION 'status is pending or null' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT q.id, q.action, q.target_user_id, t.display_name, t.email,
         q.actor_user_id, rq.display_name, q.requested_at, q.status,
         q.decided_by, d.display_name, q.decided_at, q.decision_reason, q.invalidation_cause,
         pg_catalog.encode(q.target_rights_digest, 'base64'),
         q.status = 'pending' AND app.current_user_may_decide_grant(q.actor_user_id, q.target_user_id)
           AND NOT app.is_restricted(b.tenant_id, b.user_id, q.target_user_id),
         q.status = 'pending' AND q.actor_user_id = b.user_id,
         CASE WHEN q.actor_user_id = b.user_id THEN 'requester' WHEN q.target_user_id = b.user_id THEN 'target' ELSE 'other' END
    FROM public.account_action_requests q
    JOIN public.users t ON t.tenant_id = q.tenant_id AND t.id = q.target_user_id
    JOIN public.users rq ON rq.tenant_id = q.tenant_id AND rq.id = q.actor_user_id
    LEFT JOIN public.users d ON d.tenant_id = q.tenant_id AND d.id = q.decided_by
   WHERE q.tenant_id = b.tenant_id AND (p_status IS NULL OR q.status = 'pending')
     -- U-18 Option B (KL-21): the target of a pending containment request may not see it.
     AND NOT (q.target_user_id = b.user_id AND q.status = 'pending' AND q.action LIKE 'contain\_%')
     -- Scope as the user reads (00018): what they asked, what is about them, people in their branches.
     AND (q.actor_user_id = b.user_id OR q.target_user_id = b.user_id
          OR app.current_user_covers_user('users.manage', q.target_user_id))
   ORDER BY q.requested_at DESC, q.id DESC
   LIMIT 200;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.list_account_action_requests(text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.list_account_action_requests(text) TO acube_app;
COMMENT ON FUNCTION app.list_account_action_requests(text) IS 'The bound company''s account-action requests (IMP-217, KL-75, KL-21; design 04-04) for a holder of users.manage within its user scope (ACB04 otherwise), newest first, at most 200; p_status pending or null for all. U-18: never the target''s own pending containment request. target_state is the stored digest (base64) the approval is bound to. Viewer facts: may_decide, may_cancel, viewer_role. Reads only; the decision functions check again.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00097 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.list_account_action_requests(text);
