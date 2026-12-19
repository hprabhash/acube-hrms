-- +goose Up
-- Z-08 (owner decision D-07, 2026-12-20; KL-7, 8, 9, 12, 13, 14, 15, 16, 17, 20, 22, 23): the
-- administrator safeguard edge rules. Rules 1, 2 and 6 confirm what is built (the refusal notice
-- to the other admins, never the target; the union notified on grant approval; an expired
-- second-admin invitation kept and closed). This migration builds the rest:
-- (3) A role-change request lists how many people hold the role now (holders_now), and its
--     approval audits the count at approval (affected_user_count in role_change.applied).
-- (4) Company creation queues the first-admin notice too (no token; the mailer renders it:
--     the company is ready, the sign-in link, two-step set-up, invite a second admin).
-- (5) The sole admin may cancel a fulfilled second-admin request while its invitation is not
--     accepted: the request is voided with cause cancelled, which revokes the invitation and
--     withdraws the seeded grant and its authorization.
-- (7) Every second-admin step reaches the platform log (requested, cancelled, expired,
--     completed, voided; fulfilment already did), with the company and the request only.
-- (8) Approving a grant request whose target's account changed (status, email, authenticator,
--     Google link) invalidates it with cause account_changed and tells the requester.
-- (9) A containment while a clearance attempt is pending answers the named conflict
--     clearance_pending, filed or approved; an approved containment tells the target.
-- (10) A clearance attempt superseded by a newer one closes as superseded (clearance.superseded).
-- KL-16: app.second_admin_expiry_purge, for the worker, closes expired requests durably.

INSERT INTO app.database_audit_actions (action) VALUES ('clearance.superseded');

ALTER TABLE public.clearance_attempts DROP CONSTRAINT clearance_attempts_status_check,
  ADD CONSTRAINT clearance_attempts_status_check CHECK (status IN ('pending', 'completed', 'invalidated', 'expired', 'cancelled', 'superseded'));
ALTER TABLE public.role_grant_requests DROP CONSTRAINT role_grant_requests_invalidation_cause_check,
  ADD CONSTRAINT role_grant_requests_invalidation_cause_check CHECK (invalidation_cause IN ('role_changed', 'requester_not_entitled',
    'target_removed', 'branch_removed', 'recovery', 'acceptance_check_failed', 'account_changed'));

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (63, 'security.account_contained', 'system', 'A security action was taken on your sign-in', '/me/profile/security', true, true, 'Security', 'Security action on your account',
     'When two administrators take a security action on someone''s account',
     'An administrator acted on your account', 'Hi {first_name}, administrators of {company} took a security action on your account. If you did not expect this, contact your administrator.');

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.platform_create_tenant(p_token text, p_name text, p_legal_name text, p_slug text, p_prefix text, p_timezone text, p_admin_email text, p_admin_display_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE s public.platform_sessions; nm text := pg_catalog.btrim(p_name); ln text := pg_catalog.btrim(p_legal_name);
        em text := pg_catalog.btrim(p_admin_email); dn text := pg_catalog.btrim(p_admin_display_name);
        exp timestamptz; tid uuid; uid uuid; oa uuid; gid uuid; tok text; inv uuid;
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF nm IS NULL OR pg_catalog.length(nm) NOT BETWEEN 1 AND 200 OR nm ~ '[[:cntrl:]]'
     OR (p_legal_name IS NOT NULL AND (pg_catalog.length(ln) NOT BETWEEN 1 AND 300 OR ln ~ '[[:cntrl:]]'))
     OR p_slug IS NULL OR p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR pg_catalog.length(p_slug) > 63
     OR p_prefix IS NULL OR p_prefix !~ '^[A-Z][A-Z0-9]{1,9}$'
     OR p_timezone IS NULL OR pg_catalog.length(p_timezone) > 64
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_timezone)
     OR em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'
     OR dn IS NULL OR pg_catalog.length(dn) NOT BETWEEN 1 AND 200 OR dn ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  exp := now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds'));
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;

  INSERT INTO public.tenants (name, legal_name, slug, employee_id_prefix, timezone)
  VALUES (nm, ln, p_slug, p_prefix, p_timezone) RETURNING id INTO tid;
  INSERT INTO public.organization_settings (tenant_id) VALUES (tid);
  INSERT INTO public.employee_id_sequences (tenant_id) VALUES (tid);
  INSERT INTO public.roles (tenant_id, key, name, is_system, requires_two_step)
  SELECT tid, d.key, d.name, true, d.requires_two_step FROM app.default_roles d;
  INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT tid, r.id, d.permission_code, d.grant_kind
    FROM app.default_role_permissions d JOIN public.roles r ON r.tenant_id = tid AND r.key = d.role_key;
  BEGIN
    INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (tid, em, dn, 'invited') RETURNING id INTO uid;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END;
  UPDATE public.tenants t SET first_admin_user_id = uid, first_admin_email = em WHERE t.id = tid;
  SELECT r.id INTO oa FROM public.roles r WHERE r.tenant_id = tid AND r.key = 'org_admin';
  INSERT INTO app.tenant_creations (tenant_id, xact_id) VALUES (tid, pg_catalog.pg_current_xact_id());
  INSERT INTO public.user_roles (tenant_id, user_id, role_id, all_branches, granted_by, provenance)
  VALUES (tid, uid, oa, true, NULL, 'bootstrap_first_admin') RETURNING id INTO gid;
  DELETE FROM app.tenant_creations c WHERE c.tenant_id = tid;
  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (tid, uid, app.token_hash(tok), NULL, exp) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (tid, uid, 'first_admin_invitation', app.mailer_encrypt(tok)),
         (tid, uid, 'first_admin_notice', app.mailer_encrypt('{"notice":"company_ready"}'));
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.invited', 'user', uid,
    pg_catalog.jsonb_build_object('invitation_id', inv, 'expires_at', exp, 'account_created', true, 'platform_admin_id', s.platform_user_id));
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.role_granted', 'user', uid,
    app.grant_audit_details(gid, NULL) || pg_catalog.jsonb_build_object('platform_admin_id', s.platform_user_id));
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.tenant_created', tid, '{}');
  RETURN tid;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_cancel_second_admin_request()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); r record;
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(t);
  PERFORM app.expire_second_admin_requests(t);
  SELECT x.id, x.requested_by, x.status INTO r FROM public.second_admin_requests x WHERE x.tenant_id = t AND x.status IN ('open', 'fulfilled') FOR UPDATE;
  IF r.id IS NULL OR NOT app.current_session_verified() OR app.active_admins(t) IS DISTINCT FROM ARRAY[u] THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF r.status = 'open' THEN
    UPDATE public.second_admin_requests x SET status = 'cancelled', closed_at = now() WHERE x.id = r.id;
    PERFORM app.write_audit(t, 'user', u, 'second_admin.cancelled', 'second_admin_request', r.id, pg_catalog.jsonb_build_object('request_id', r.id));
    PERFORM app.notify_users(t, 'security.second_admin_update', ARRAY[r.requested_by]);
  ELSE
    -- D-07 (5): a fulfilled request whose invitation is not accepted. The void revokes the
    -- invitation, withdraws the seeded grant and its authorization, and tells the requester.
    PERFORM app.write_audit(t, 'user', u, 'second_admin.cancelled', 'second_admin_request', r.id, pg_catalog.jsonb_build_object('request_id', r.id));
    PERFORM app.void_second_admin_request(r.id, 'cancelled');
  END IF;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.void_second_admin_request(p_request uuid, p_cause text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE r public.second_admin_requests; det jsonb;
BEGIN
  SELECT * INTO r FROM public.second_admin_requests x WHERE x.id = p_request AND x.status = 'fulfilled' FOR UPDATE;
  IF r.id IS NULL OR p_cause NOT IN ('invitation_expired', 'acceptance_check_failed', 'cancelled') THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  UPDATE public.second_admin_requests x SET status = 'void', closed_at = now() WHERE x.id = r.id;
  UPDATE app.bootstrap_authorizations a SET voided_at = now() WHERE a.request_id = r.id AND a.used_at IS NULL AND a.voided_at IS NULL;
  IF p_cause IN ('invitation_expired', 'cancelled') THEN
    UPDATE public.invitations i SET revoked_at = now()
     WHERE i.tenant_id = r.tenant_id AND i.id = r.invitation_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL;
    IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = r.tenant_id AND ur.id = r.user_role_id) THEN
      det := app.grant_audit_details(r.user_role_id, NULL) || pg_catalog.jsonb_build_object('reason', p_cause);
      DELETE FROM public.user_roles ur WHERE ur.tenant_id = r.tenant_id AND ur.id = r.user_role_id;
      PERFORM app.write_audit(r.tenant_id, 'system', NULL, 'user.role_revoked', 'user', r.recipient_user_id, det);
    END IF;
  END IF;
  PERFORM app.write_audit(r.tenant_id, 'system', NULL, 'second_admin.voided', 'second_admin_request', r.id,
    pg_catalog.jsonb_build_object('request_id', r.id, 'invitation_id', r.invitation_id, 'cause', p_cause));
  PERFORM app.notify_users(r.tenant_id, 'security.second_admin_update', ARRAY[r.requested_by]);
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_approve_role_grant(p_request_id uuid, p_role_version bigint)
 RETURNS app.action_outcome
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; q record; rv bigint; cause text; gid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.role_grant_requests r WHERE r.tenant_id = b.tenant_id AND r.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT r.permission_version INTO rv FROM public.roles r WHERE r.tenant_id = b.tenant_id AND r.id = q.role_id;
  IF NOT app.current_user_may_decide_grant(q.requested_by, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_role_grant', 'approver_ineligible', q.target_user_id, q.role_id, q.id);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_role_grant', 'restricted_actor', q.target_user_id, q.role_id, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  IF p_role_version IS DISTINCT FROM q.role_version THEN
    RAISE EXCEPTION 'stale role version' USING ERRCODE = 'ACB06';
  END IF;
  cause := CASE
    WHEN rv IS DISTINCT FROM q.role_version THEN 'role_changed'
    WHEN NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.requested_by AND u.status = 'active')
      OR NOT app.user_has_use(b.tenant_id, q.requested_by, 'access.roles.assign')
      OR NOT app.user_may_assign_role(b.tenant_id, q.requested_by, q.role_id)
      OR NOT app.user_assignment_covers(b.tenant_id, q.requested_by, q.all_branches, q.branch_ids)
      OR app.is_restricted(b.tenant_id, q.requested_by, q.target_user_id) THEN 'requester_not_entitled'
    WHEN NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.target_user_id
                        AND u.status IN ('active', 'invited')) THEN 'target_removed'
    WHEN EXISTS (SELECT 1 FROM pg_catalog.unnest(q.branch_ids) x
                  WHERE NOT EXISTS (SELECT 1 FROM public.branches y WHERE y.tenant_id = b.tenant_id AND y.id = x)) THEN 'branch_removed'
    WHEN app.account_digest(b.tenant_id, q.target_user_id, false) IS DISTINCT FROM q.account_digest THEN 'account_changed'
  END;
  IF cause IS NOT NULL THEN
    UPDATE public.role_grant_requests r SET status = 'invalidated', decided_by = b.user_id, decided_at = now(), invalidation_cause = cause
     WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_grant.invalidated', 'user', q.target_user_id,
      pg_catalog.jsonb_build_object('request_id', q.id, 'role_id', q.role_id, 'cause', cause));
    IF cause = 'account_changed' THEN
      PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.requested_by]);
    END IF;
    RETURN ROW('invalidated', NULL, q.id)::app.action_outcome;
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = q.target_user_id AND ur.role_id = q.role_id) THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  gid := app.create_grant(b.tenant_id, q.target_user_id, q.role_id, q.all_branches, q.branch_ids, q.requested_by, b.user_id, q.role_version);
  UPDATE public.role_grant_requests r SET status = 'approved', decided_by = b.user_id, decided_at = now(), user_role_id = gid
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_grant.approved', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'role_id', q.role_id, 'role_version', q.role_version,
      'user_role_id', gid, 'requested_by', q.requested_by));
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.role_granted', 'user', q.target_user_id, app.grant_audit_details(gid, q.id));
  -- 11.7: the requester, the target and the admin-equivalent users; the approver, as the
  -- actor, is not told of their own decision (IMP-012).
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.requested_by, q.target_user_id]);
  PERFORM app.notify_admins(b.tenant_id, 'security.approval_decided', ARRAY[b.user_id, q.requested_by, q.target_user_id]);
  RETURN ROW('done', NULL, gid)::app.action_outcome;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.start_containment(p_operation text, p_target uuid, p_action text)
 RETURNS app.action_outcome
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; tu public.users; rid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_target FOR NO KEY UPDATE;
  PERFORM app.expire_clearance_attempts(b.tenant_id, tu.id);  -- lazy expiry (unit D7e)
  IF b.session_id IS NULL OR tu.id IS NULL OR NOT app.is_restricted(b.tenant_id, b.user_id, tu.id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF app.has_pending_clearance(b.tenant_id, tu.id) THEN
    RETURN ROW('conflict', 'clearance_pending', NULL)::app.action_outcome;
  END IF;
  IF NOT app.has_eligible_containment_approver(b.tenant_id, tu.id, b.user_id) THEN
    RETURN app.record_refusal(p_operation, 'no_eligible_approver', tu.id, NULL, NULL);
  END IF;
  IF p_action = 'contain_disable' AND tu.status <> 'active' THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  INSERT INTO public.account_action_requests (tenant_id, actor_user_id, target_user_id, action, change, target_rights_digest)
  VALUES (b.tenant_id, b.user_id, tu.id, p_action, '{}'::jsonb, app.account_digest(b.tenant_id, tu.id, true))
  RETURNING id INTO rid;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.requested', 'user', tu.id,
    pg_catalog.jsonb_build_object('request_id', rid, 'action', p_action));
  PERFORM app.notify_admins(b.tenant_id, 'security.approval_requested', ARRAY[b.user_id, tu.id]);
  RETURN ROW('pending', NULL, rid)::app.action_outcome;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_approve_account_action(p_request_id uuid, p_target_rights_digest bytea)
 RETURNS app.action_outcome
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; q public.account_action_requests; code text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.account_action_requests r WHERE r.tenant_id = b.tenant_id AND r.id = p_request_id FOR UPDATE;
  code := app.account_action_code(q.action);
  IF q.id IS NULL OR code IS NULL OR NOT app.current_user_has_permission(code) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.current_user_may_decide_grant(q.actor_user_id, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_account_action', 'approver_ineligible', q.target_user_id, NULL, q.id);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_account_action', 'restricted_actor', q.target_user_id, NULL, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  IF p_target_rights_digest IS DISTINCT FROM q.target_rights_digest THEN
    RAISE EXCEPTION 'stale target state' USING ERRCODE = 'ACB06';
  END IF;
  IF app.account_digest(b.tenant_id, q.target_user_id, true) IS DISTINCT FROM q.target_rights_digest THEN
    UPDATE public.account_action_requests r SET status = 'invalidated', decided_by = b.user_id, decided_at = now(), invalidation_cause = 'digest_changed'
     WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.invalidated', 'user', q.target_user_id,
      pg_catalog.jsonb_build_object('request_id', q.id, 'action', q.action, 'cause', 'digest_changed'));
    RETURN ROW('invalidated', NULL, q.id)::app.action_outcome;
  END IF;
  IF q.action LIKE 'contain\_%' THEN
    PERFORM app.expire_clearance_attempts(b.tenant_id, q.target_user_id);  -- lazy expiry (unit D7e)
  END IF;
  IF q.action LIKE 'contain\_%' AND app.has_pending_clearance(b.tenant_id, q.target_user_id) THEN
    RETURN ROW('conflict', 'clearance_pending', NULL)::app.action_outcome;
  END IF;
  IF q.action = 'contain_disable' AND NOT app.active_admin_remains(b.tenant_id, q.target_user_id, NULL) THEN
    RETURN app.record_refusal('admin_approve_account_action', 'delegation_last_admin', q.target_user_id, NULL, q.id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.actor_user_id AND u.status = 'active')
     OR NOT app.user_has_use(b.tenant_id, q.actor_user_id, code)
     OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = q.target_user_id
                   AND NOT app.user_may_assign_role(b.tenant_id, q.actor_user_id, ur.role_id))
     OR (q.action NOT LIKE 'contain\_%' AND app.is_restricted(b.tenant_id, q.actor_user_id, q.target_user_id))
     OR (q.action = 'clear_protection'
         AND (app.rights_protected(q.target_user_id) OR EXISTS (SELECT 1 FROM public.role_grant_requests g WHERE g.tenant_id = b.tenant_id
                                                                 AND g.target_user_id = q.target_user_id AND g.status = 'pending'))) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- D-07 (9): the target is told that an administrator acted on the account. Before the action,
  -- because a disabled account receives no notification.
  IF q.action LIKE 'contain\_%' THEN
    PERFORM app.notify('security.account_contained', ARRAY[q.target_user_id], NULL, '{}'::jsonb, true);
  END IF;
  IF NOT app.execute_account_action(b.tenant_id, q.actor_user_id, q.target_user_id, q.action, q.id, q.change) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.account_action_requests r SET status = 'approved', decided_by = b.user_id, decided_at = now()
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.approved', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'action', q.action, 'requested_by', q.actor_user_id));
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.actor_user_id]);
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.close_clearance_attempt(p_tenant uuid, p_attempt uuid, p_status text, p_actor uuid, p_cause text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE tgt uuid; kind text := CASE WHEN p_actor IS NULL THEN 'system' ELSE 'user' END;
BEGIN
  IF p_status NOT IN ('expired', 'cancelled', 'invalidated', 'superseded')
     OR (p_status = 'invalidated') <> coalesce(p_cause IN ('check_failed', 'recovery', 'company_suspended', 'credential_changed'), false) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  UPDATE public.clearance_attempts c SET status = p_status, closed_at = now()
   WHERE c.tenant_id = p_tenant AND c.id = p_attempt AND c.status = 'pending'
  RETURNING c.target_user_id INTO tgt;
  IF tgt IS NULL THEN
    RETURN;
  END IF;
  IF p_status = 'expired' THEN
    PERFORM app.write_audit(p_tenant, 'system', NULL, 'clearance.expired', 'user', tgt, pg_catalog.jsonb_build_object('attempt_id', p_attempt));
  ELSIF p_status = 'superseded' THEN
    PERFORM app.write_audit(p_tenant, kind, p_actor, 'clearance.superseded', 'user', tgt, pg_catalog.jsonb_build_object('attempt_id', p_attempt));
  ELSIF p_status = 'cancelled' THEN
    PERFORM app.write_audit(p_tenant, kind, p_actor, 'clearance.cancelled', 'user', tgt, pg_catalog.jsonb_build_object('attempt_id', p_attempt));
  ELSE
    PERFORM app.write_audit(p_tenant, kind, p_actor, 'clearance.invalidated', 'user', tgt,
      pg_catalog.jsonb_build_object('attempt_id', p_attempt, 'cause', p_cause, 'platform_admin_id', NULL));
  END IF;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.start_clearance(c two_step_challenges, p_totp_epoch bigint, p_session_token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE ids uuid[]; base bigint; email_rec boolean; since timestamptz; secs integer; s public.sessions; prev record;
        epoch bigint; eid uuid; aid uuid; n bigint;
BEGIN
  -- Unit D8a: under the company lock (re-entrant; the caller holds it), nothing starts in a
  -- company that is not active (v16 11.17, suspension and clearance cannot race).
  PERFORM app.lock_company(c.tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = c.tenant_id AND t.status = 'active') THEN
    RETURN;
  END IF;
  SELECT pg_catalog.array_agg(r.id ORDER BY r.created_at, r.id), pg_catalog.min(r.baseline_epoch),
         pg_catalog.bool_or(r.action = 'change_email'), pg_catalog.min(r.created_at)
    INTO ids, base, email_rec, since
    FROM public.recovery_restrictions r WHERE r.tenant_id = c.tenant_id AND r.target_user_id = c.user_id AND r.cleared_at IS NULL;
  IF ids IS NULL OR c.sign_in_cv > base OR p_totp_epoch > base THEN
    RETURN;
  END IF;
  SELECT p.value INTO secs FROM app.security_parameters p WHERE p.key = 'email_verification_seconds';
  SELECT * INTO s FROM public.sessions x WHERE x.tenant_id = c.tenant_id AND x.token_hash = app.token_hash(p_session_token);
  IF secs IS NULL OR s.id IS NULL THEN
    RETURN;
  END IF;
  PERFORM app.expire_clearance_attempts(c.tenant_id, c.user_id);
  FOR prev IN SELECT a.id FROM public.clearance_attempts a
               WHERE a.tenant_id = c.tenant_id AND a.target_user_id = c.user_id AND a.status = 'pending' ORDER BY a.created_at, a.id LOOP
    PERFORM app.close_clearance_attempt(c.tenant_id, prev.id, 'superseded', c.user_id, NULL);
  END LOOP;
  SELECT u.credential_epoch INTO epoch FROM public.users u WHERE u.tenant_id = c.tenant_id AND u.id = c.user_id;
  INSERT INTO public.authentication_events (tenant_id, user_id, session_id, method, qualifies_for_clearance)
  VALUES (c.tenant_id, c.user_id, s.id, c.sign_in_amr, true) RETURNING id INTO eid;
  INSERT INTO public.clearance_attempts (tenant_id, target_user_id, auth_event_id, session_id, restriction_ids,
                                         email_changed_by_recovery, credential_epoch, expires_at)
  VALUES (c.tenant_id, c.user_id, eid, s.id, ids, email_rec, epoch,
          LEAST(s.absolute_expires_at, now() + pg_catalog.make_interval(secs => secs)))
  RETURNING id INTO aid;
  PERFORM app.write_audit(c.tenant_id, 'user', c.user_id, 'clearance.started', 'user', c.user_id,
    pg_catalog.jsonb_build_object('attempt_id', aid, 'restriction_count', pg_catalog.cardinality(ids), 'email_changed_by_recovery', email_rec));
  PERFORM app.notify_users(c.tenant_id, 'security.clearance_pending', ARRAY[c.user_id]);
  PERFORM app.notify_admins(c.tenant_id, 'security.clearance_pending', ARRAY[c.user_id]);
  SELECT pg_catalog.count(*) INTO n FROM public.clearance_attempts a
   WHERE a.tenant_id = c.tenant_id AND a.target_user_id = c.user_id AND a.created_at >= since;
  IF n > 1 THEN
    PERFORM app.notify_admins(c.tenant_id, 'security.clearance_repeated', ARRAY[c.user_id]);
  END IF;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_approve_role_change(p_request_id uuid, p_base_permission_version bigint)
 RETURNS app.action_outcome
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; q record; rv bigint;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.role_change_requests c WHERE c.tenant_id = b.tenant_id AND c.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT r.permission_version INTO rv FROM public.roles r WHERE r.tenant_id = b.tenant_id AND r.id = q.role_id;
  IF NOT app.current_user_may_decide_change(q.requested_by, q.role_id) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'approver_ineligible', NULL, q.role_id, q.id);
  END IF;
  IF app.restricted_for_role(b.tenant_id, b.user_id, q.role_id) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'restricted_actor', NULL, q.role_id, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  IF p_base_permission_version IS DISTINCT FROM q.base_permission_version THEN
    RAISE EXCEPTION 'stale role version' USING ERRCODE = 'ACB06';
  END IF;
  IF rv IS DISTINCT FROM q.base_permission_version THEN
    RETURN app.invalidate_change_request(b.tenant_id, q.id, q.role_id, b.user_id, 'version_changed');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.requested_by AND u.status = 'active')
     OR NOT app.user_has_use(b.tenant_id, q.requested_by, 'access.roles.assign')
     OR app.restricted_for_role(b.tenant_id, q.requested_by, q.role_id) THEN
    RETURN app.invalidate_change_request(b.tenant_id, q.id, q.role_id, b.user_id, 'requester_not_entitled');
  END IF;
  IF NOT app.user_assignment_covers(b.tenant_id, q.requested_by, true, '{}'::uuid[]) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'delegation_branch_scope', NULL, q.role_id, q.id);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(q.added || q.removed) e
              WHERE NOT app.user_may_assign_code(b.tenant_id, q.requested_by, e ->> 'code')) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'delegation_missing_may_assign', NULL, q.role_id, q.id);
  END IF;
  IF NOT app.active_admin_remains_after_edit(b.tenant_id, q.role_id, q.proposed) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'delegation_last_admin', NULL, q.role_id, q.id);
  END IF;
  UPDATE public.role_change_requests c SET status = 'approved', decided_by = b.user_id, decided_at = now()
   WHERE c.tenant_id = b.tenant_id AND c.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_change.applied', 'role', q.role_id,
    app.apply_role_change(b.tenant_id, q.role_id, q.proposed, b.user_id, q.id)
      || pg_catalog.jsonb_build_object('affected_user_count',
           (SELECT pg_catalog.count(DISTINCT ur.user_id) FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.role_id = q.role_id)));
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.requested_by]);
  IF q.removed <> '[]'::jsonb THEN
    PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', '{}'::uuid[]);
  END IF;
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$function$;
-- +goose StatementEnd

DROP FUNCTION app.list_role_change_requests(text);
-- +goose StatementBegin
CREATE FUNCTION app.list_role_change_requests(p_status text)
 RETURNS TABLE(id uuid, role_id uuid, role_name text, base_version bigint, version_now bigint, added jsonb, removed jsonb, triggers text[], requested_by uuid, requested_by_name text, requested_at timestamp with time zone, status text, decided_by uuid, decided_by_name text, decided_at timestamp with time zone, decision_reason text, invalidation_cause text, may_decide boolean, may_cancel boolean, viewer_role text, holders_now bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
              ELSE 'other' END,
         (SELECT pg_catalog.count(DISTINCT ur.user_id) FROM public.user_roles ur WHERE ur.tenant_id = q.tenant_id AND ur.role_id = q.role_id)
    FROM public.role_change_requests q
    JOIN public.roles r ON r.tenant_id = q.tenant_id AND r.id = q.role_id
    JOIN public.users rq ON rq.tenant_id = q.tenant_id AND rq.id = q.requested_by
    LEFT JOIN public.users d ON d.tenant_id = q.tenant_id AND d.id = q.decided_by
   WHERE q.tenant_id = b.tenant_id AND (p_status IS NULL OR q.status = 'pending')
   ORDER BY q.requested_at DESC, q.id DESC
   LIMIT 200;
END
$function$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.list_role_change_requests(text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.list_role_change_requests(text) TO acube_app;

-- (7) The platform log of the second-admin steps. Fulfilment writes its own row, with the
-- platform administrator, in app.platform_fulfil_second_admin_request.
-- +goose StatementBegin
CREATE FUNCTION app.second_admin_platform_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE det jsonb := pg_catalog.jsonb_build_object('request_id', NEW.id);
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM app.write_platform_audit(NULL, 'platform.second_admin_requested', NEW.tenant_id, det);
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'cancelled' THEN
      PERFORM app.write_platform_audit(NULL, 'platform.second_admin_cancelled', NEW.tenant_id, det);
    ELSIF NEW.status = 'expired' THEN
      PERFORM app.write_platform_audit(NULL, 'platform.second_admin_expired', NEW.tenant_id, det);
    ELSIF NEW.status = 'completed' THEN
      PERFORM app.write_platform_audit(NULL, 'platform.second_admin_completed', NEW.tenant_id, det);
    ELSIF NEW.status = 'void' THEN
      PERFORM app.write_platform_audit(NULL, 'platform.second_admin_voided', NEW.tenant_id, det);
    END IF;
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER z_second_admin_platform_log AFTER INSERT OR UPDATE OF status ON public.second_admin_requests
  FOR EACH ROW EXECUTE FUNCTION app.second_admin_platform_log();

-- KL-16: the worker closes expired second-admin requests and voids fulfilled ones whose
-- invitation lapsed, a company at a time under its row lock, at most p_limit companies a call.
-- Returns the number of companies it handled.
-- +goose StatementBegin
CREATE FUNCTION app.second_admin_expiry_purge(p_limit integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid; n integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100000 THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  FOR t IN SELECT DISTINCT x.tenant_id FROM public.second_admin_requests x
            LEFT JOIN public.invitations i ON i.tenant_id = x.tenant_id AND i.id = x.invitation_id
           WHERE (x.status = 'open' AND x.expires_at <= now())
              OR (x.status = 'fulfilled' AND i.accepted_at IS NULL AND i.expires_at <= now())
           ORDER BY x.tenant_id LIMIT p_limit LOOP
    PERFORM 1 FROM public.tenants y WHERE y.id = t FOR NO KEY UPDATE;
    PERFORM app.expire_second_admin_requests(t);
    n := n + 1;
  END LOOP;
  RETURN n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.second_admin_platform_log(), app.second_admin_expiry_purge(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.second_admin_expiry_purge(integer) TO acube_worker;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00111 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.second_admin_expiry_purge(integer);
DROP TRIGGER z_second_admin_platform_log ON public.second_admin_requests;
DROP FUNCTION app.second_admin_platform_log();

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.platform_create_tenant(p_token text, p_name text, p_legal_name text, p_slug text, p_prefix text, p_timezone text, p_admin_email text, p_admin_display_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE s public.platform_sessions; nm text := pg_catalog.btrim(p_name); ln text := pg_catalog.btrim(p_legal_name);
        em text := pg_catalog.btrim(p_admin_email); dn text := pg_catalog.btrim(p_admin_display_name);
        exp timestamptz; tid uuid; uid uuid; oa uuid; gid uuid; tok text; inv uuid;
BEGIN
  s := app.platform_check(p_token, true);
  IF s.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF nm IS NULL OR pg_catalog.length(nm) NOT BETWEEN 1 AND 200 OR nm ~ '[[:cntrl:]]'
     OR (p_legal_name IS NOT NULL AND (pg_catalog.length(ln) NOT BETWEEN 1 AND 300 OR ln ~ '[[:cntrl:]]'))
     OR p_slug IS NULL OR p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR pg_catalog.length(p_slug) > 63
     OR p_prefix IS NULL OR p_prefix !~ '^[A-Z][A-Z0-9]{1,9}$'
     OR p_timezone IS NULL OR pg_catalog.length(p_timezone) > 64
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_timezone)
     OR em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'
     OR dn IS NULL OR pg_catalog.length(dn) NOT BETWEEN 1 AND 200 OR dn ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  exp := now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds'));
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;

  INSERT INTO public.tenants (name, legal_name, slug, employee_id_prefix, timezone)
  VALUES (nm, ln, p_slug, p_prefix, p_timezone) RETURNING id INTO tid;
  INSERT INTO public.organization_settings (tenant_id) VALUES (tid);
  INSERT INTO public.employee_id_sequences (tenant_id) VALUES (tid);
  INSERT INTO public.roles (tenant_id, key, name, is_system, requires_two_step)
  SELECT tid, d.key, d.name, true, d.requires_two_step FROM app.default_roles d;
  INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
  SELECT tid, r.id, d.permission_code, d.grant_kind
    FROM app.default_role_permissions d JOIN public.roles r ON r.tenant_id = tid AND r.key = d.role_key;
  BEGIN
    INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (tid, em, dn, 'invited') RETURNING id INTO uid;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END;
  UPDATE public.tenants t SET first_admin_user_id = uid, first_admin_email = em WHERE t.id = tid;
  SELECT r.id INTO oa FROM public.roles r WHERE r.tenant_id = tid AND r.key = 'org_admin';
  INSERT INTO app.tenant_creations (tenant_id, xact_id) VALUES (tid, pg_catalog.pg_current_xact_id());
  INSERT INTO public.user_roles (tenant_id, user_id, role_id, all_branches, granted_by, provenance)
  VALUES (tid, uid, oa, true, NULL, 'bootstrap_first_admin') RETURNING id INTO gid;
  DELETE FROM app.tenant_creations c WHERE c.tenant_id = tid;
  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (tid, uid, app.token_hash(tok), NULL, exp) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (tid, uid, 'first_admin_invitation', app.mailer_encrypt(tok));
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.invited', 'user', uid,
    pg_catalog.jsonb_build_object('invitation_id', inv, 'expires_at', exp, 'account_created', true, 'platform_admin_id', s.platform_user_id));
  PERFORM app.write_audit(tid, 'platform', NULL, 'user.role_granted', 'user', uid,
    app.grant_audit_details(gid, NULL) || pg_catalog.jsonb_build_object('platform_admin_id', s.platform_user_id));
  PERFORM app.write_platform_audit(s.platform_user_id, 'platform.tenant_created', tid, '{}');
  RETURN tid;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_cancel_second_admin_request()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id(); r record;
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(t);
  PERFORM app.expire_second_admin_requests(t);
  SELECT x.id, x.requested_by INTO r FROM public.second_admin_requests x WHERE x.tenant_id = t AND x.status = 'open' FOR UPDATE;
  IF r.id IS NULL OR NOT app.current_session_verified() OR app.active_admins(t) IS DISTINCT FROM ARRAY[u] THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.second_admin_requests x SET status = 'cancelled', closed_at = now() WHERE x.id = r.id;
  PERFORM app.write_audit(t, 'user', u, 'second_admin.cancelled', 'second_admin_request', r.id, pg_catalog.jsonb_build_object('request_id', r.id));
  PERFORM app.notify_users(t, 'security.second_admin_update', ARRAY[r.requested_by]);
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.void_second_admin_request(p_request uuid, p_cause text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE r public.second_admin_requests; det jsonb;
BEGIN
  SELECT * INTO r FROM public.second_admin_requests x WHERE x.id = p_request AND x.status = 'fulfilled' FOR UPDATE;
  IF r.id IS NULL OR p_cause NOT IN ('invitation_expired', 'acceptance_check_failed') THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  UPDATE public.second_admin_requests x SET status = 'void', closed_at = now() WHERE x.id = r.id;
  UPDATE app.bootstrap_authorizations a SET voided_at = now() WHERE a.request_id = r.id AND a.used_at IS NULL AND a.voided_at IS NULL;
  IF p_cause = 'invitation_expired' THEN
    UPDATE public.invitations i SET revoked_at = now()
     WHERE i.tenant_id = r.tenant_id AND i.id = r.invitation_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL;
    IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = r.tenant_id AND ur.id = r.user_role_id) THEN
      det := app.grant_audit_details(r.user_role_id, NULL) || pg_catalog.jsonb_build_object('reason', 'invitation_expired');
      DELETE FROM public.user_roles ur WHERE ur.tenant_id = r.tenant_id AND ur.id = r.user_role_id;
      PERFORM app.write_audit(r.tenant_id, 'system', NULL, 'user.role_revoked', 'user', r.recipient_user_id, det);
    END IF;
  END IF;
  PERFORM app.write_audit(r.tenant_id, 'system', NULL, 'second_admin.voided', 'second_admin_request', r.id,
    pg_catalog.jsonb_build_object('request_id', r.id, 'invitation_id', r.invitation_id, 'cause', p_cause));
  PERFORM app.notify_users(r.tenant_id, 'security.second_admin_update', ARRAY[r.requested_by]);
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_approve_role_grant(p_request_id uuid, p_role_version bigint)
 RETURNS app.action_outcome
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; q record; rv bigint; cause text; gid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.role_grant_requests r WHERE r.tenant_id = b.tenant_id AND r.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT r.permission_version INTO rv FROM public.roles r WHERE r.tenant_id = b.tenant_id AND r.id = q.role_id;
  IF NOT app.current_user_may_decide_grant(q.requested_by, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_role_grant', 'approver_ineligible', q.target_user_id, q.role_id, q.id);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_role_grant', 'restricted_actor', q.target_user_id, q.role_id, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  IF p_role_version IS DISTINCT FROM q.role_version THEN
    RAISE EXCEPTION 'stale role version' USING ERRCODE = 'ACB06';
  END IF;
  cause := CASE
    WHEN rv IS DISTINCT FROM q.role_version THEN 'role_changed'
    WHEN NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.requested_by AND u.status = 'active')
      OR NOT app.user_has_use(b.tenant_id, q.requested_by, 'access.roles.assign')
      OR NOT app.user_may_assign_role(b.tenant_id, q.requested_by, q.role_id)
      OR NOT app.user_assignment_covers(b.tenant_id, q.requested_by, q.all_branches, q.branch_ids)
      OR app.is_restricted(b.tenant_id, q.requested_by, q.target_user_id) THEN 'requester_not_entitled'
    WHEN NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.target_user_id
                        AND u.status IN ('active', 'invited')) THEN 'target_removed'
    WHEN EXISTS (SELECT 1 FROM pg_catalog.unnest(q.branch_ids) x
                  WHERE NOT EXISTS (SELECT 1 FROM public.branches y WHERE y.tenant_id = b.tenant_id AND y.id = x)) THEN 'branch_removed'
  END;
  IF cause IS NOT NULL THEN
    UPDATE public.role_grant_requests r SET status = 'invalidated', decided_by = b.user_id, decided_at = now(), invalidation_cause = cause
     WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_grant.invalidated', 'user', q.target_user_id,
      pg_catalog.jsonb_build_object('request_id', q.id, 'role_id', q.role_id, 'cause', cause));
    RETURN ROW('invalidated', NULL, q.id)::app.action_outcome;
  END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = q.target_user_id AND ur.role_id = q.role_id) THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  gid := app.create_grant(b.tenant_id, q.target_user_id, q.role_id, q.all_branches, q.branch_ids, q.requested_by, b.user_id, q.role_version);
  UPDATE public.role_grant_requests r SET status = 'approved', decided_by = b.user_id, decided_at = now(), user_role_id = gid
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_grant.approved', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'role_id', q.role_id, 'role_version', q.role_version,
      'user_role_id', gid, 'requested_by', q.requested_by));
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.role_granted', 'user', q.target_user_id, app.grant_audit_details(gid, q.id));
  -- 11.7: the requester, the target and the admin-equivalent users; the approver, as the
  -- actor, is not told of their own decision (IMP-012).
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.requested_by, q.target_user_id]);
  PERFORM app.notify_admins(b.tenant_id, 'security.approval_decided', ARRAY[b.user_id, q.requested_by, q.target_user_id]);
  RETURN ROW('done', NULL, gid)::app.action_outcome;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.start_containment(p_operation text, p_target uuid, p_action text)
 RETURNS app.action_outcome
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; tu public.users; rid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_target FOR NO KEY UPDATE;
  PERFORM app.expire_clearance_attempts(b.tenant_id, tu.id);  -- lazy expiry (unit D7e)
  IF b.session_id IS NULL OR tu.id IS NULL OR NOT app.is_restricted(b.tenant_id, b.user_id, tu.id)
     OR app.has_pending_clearance(b.tenant_id, tu.id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.has_eligible_containment_approver(b.tenant_id, tu.id, b.user_id) THEN
    RETURN app.record_refusal(p_operation, 'no_eligible_approver', tu.id, NULL, NULL);
  END IF;
  IF p_action = 'contain_disable' AND tu.status <> 'active' THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  INSERT INTO public.account_action_requests (tenant_id, actor_user_id, target_user_id, action, change, target_rights_digest)
  VALUES (b.tenant_id, b.user_id, tu.id, p_action, '{}'::jsonb, app.account_digest(b.tenant_id, tu.id, true))
  RETURNING id INTO rid;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.requested', 'user', tu.id,
    pg_catalog.jsonb_build_object('request_id', rid, 'action', p_action));
  PERFORM app.notify_admins(b.tenant_id, 'security.approval_requested', ARRAY[b.user_id, tu.id]);
  RETURN ROW('pending', NULL, rid)::app.action_outcome;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_approve_account_action(p_request_id uuid, p_target_rights_digest bytea)
 RETURNS app.action_outcome
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; q public.account_action_requests; code text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.account_action_requests r WHERE r.tenant_id = b.tenant_id AND r.id = p_request_id FOR UPDATE;
  code := app.account_action_code(q.action);
  IF q.id IS NULL OR code IS NULL OR NOT app.current_user_has_permission(code) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.current_user_may_decide_grant(q.actor_user_id, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_account_action', 'approver_ineligible', q.target_user_id, NULL, q.id);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, q.target_user_id) THEN
    RETURN app.record_refusal('admin_approve_account_action', 'restricted_actor', q.target_user_id, NULL, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  IF p_target_rights_digest IS DISTINCT FROM q.target_rights_digest THEN
    RAISE EXCEPTION 'stale target state' USING ERRCODE = 'ACB06';
  END IF;
  IF app.account_digest(b.tenant_id, q.target_user_id, true) IS DISTINCT FROM q.target_rights_digest THEN
    UPDATE public.account_action_requests r SET status = 'invalidated', decided_by = b.user_id, decided_at = now(), invalidation_cause = 'digest_changed'
     WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.invalidated', 'user', q.target_user_id,
      pg_catalog.jsonb_build_object('request_id', q.id, 'action', q.action, 'cause', 'digest_changed'));
    RETURN ROW('invalidated', NULL, q.id)::app.action_outcome;
  END IF;
  IF q.action LIKE 'contain\_%' THEN
    PERFORM app.expire_clearance_attempts(b.tenant_id, q.target_user_id);  -- lazy expiry (unit D7e)
  END IF;
  IF q.action LIKE 'contain\_%' AND app.has_pending_clearance(b.tenant_id, q.target_user_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF q.action = 'contain_disable' AND NOT app.active_admin_remains(b.tenant_id, q.target_user_id, NULL) THEN
    RETURN app.record_refusal('admin_approve_account_action', 'delegation_last_admin', q.target_user_id, NULL, q.id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.actor_user_id AND u.status = 'active')
     OR NOT app.user_has_use(b.tenant_id, q.actor_user_id, code)
     OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = q.target_user_id
                   AND NOT app.user_may_assign_role(b.tenant_id, q.actor_user_id, ur.role_id))
     OR (q.action NOT LIKE 'contain\_%' AND app.is_restricted(b.tenant_id, q.actor_user_id, q.target_user_id))
     OR (q.action = 'clear_protection'
         AND (app.rights_protected(q.target_user_id) OR EXISTS (SELECT 1 FROM public.role_grant_requests g WHERE g.tenant_id = b.tenant_id
                                                                 AND g.target_user_id = q.target_user_id AND g.status = 'pending'))) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF NOT app.execute_account_action(b.tenant_id, q.actor_user_id, q.target_user_id, q.action, q.id, q.change) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.account_action_requests r SET status = 'approved', decided_by = b.user_id, decided_at = now()
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.approved', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'action', q.action, 'requested_by', q.actor_user_id));
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.actor_user_id]);
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.close_clearance_attempt(p_tenant uuid, p_attempt uuid, p_status text, p_actor uuid, p_cause text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE tgt uuid; kind text := CASE WHEN p_actor IS NULL THEN 'system' ELSE 'user' END;
BEGIN
  IF p_status NOT IN ('expired', 'cancelled', 'invalidated')
     OR (p_status = 'invalidated') <> coalesce(p_cause IN ('check_failed', 'recovery', 'company_suspended', 'credential_changed'), false) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  UPDATE public.clearance_attempts c SET status = p_status, closed_at = now()
   WHERE c.tenant_id = p_tenant AND c.id = p_attempt AND c.status = 'pending'
  RETURNING c.target_user_id INTO tgt;
  IF tgt IS NULL THEN
    RETURN;
  END IF;
  IF p_status = 'expired' THEN
    PERFORM app.write_audit(p_tenant, 'system', NULL, 'clearance.expired', 'user', tgt, pg_catalog.jsonb_build_object('attempt_id', p_attempt));
  ELSIF p_status = 'cancelled' THEN
    PERFORM app.write_audit(p_tenant, kind, p_actor, 'clearance.cancelled', 'user', tgt, pg_catalog.jsonb_build_object('attempt_id', p_attempt));
  ELSE
    PERFORM app.write_audit(p_tenant, kind, p_actor, 'clearance.invalidated', 'user', tgt,
      pg_catalog.jsonb_build_object('attempt_id', p_attempt, 'cause', p_cause, 'platform_admin_id', NULL));
  END IF;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.start_clearance(c two_step_challenges, p_totp_epoch bigint, p_session_token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE ids uuid[]; base bigint; email_rec boolean; since timestamptz; secs integer; s public.sessions; prev record;
        epoch bigint; eid uuid; aid uuid; n bigint;
BEGIN
  -- Unit D8a: under the company lock (re-entrant; the caller holds it), nothing starts in a
  -- company that is not active (v16 11.17, suspension and clearance cannot race).
  PERFORM app.lock_company(c.tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = c.tenant_id AND t.status = 'active') THEN
    RETURN;
  END IF;
  SELECT pg_catalog.array_agg(r.id ORDER BY r.created_at, r.id), pg_catalog.min(r.baseline_epoch),
         pg_catalog.bool_or(r.action = 'change_email'), pg_catalog.min(r.created_at)
    INTO ids, base, email_rec, since
    FROM public.recovery_restrictions r WHERE r.tenant_id = c.tenant_id AND r.target_user_id = c.user_id AND r.cleared_at IS NULL;
  IF ids IS NULL OR c.sign_in_cv > base OR p_totp_epoch > base THEN
    RETURN;
  END IF;
  SELECT p.value INTO secs FROM app.security_parameters p WHERE p.key = 'email_verification_seconds';
  SELECT * INTO s FROM public.sessions x WHERE x.tenant_id = c.tenant_id AND x.token_hash = app.token_hash(p_session_token);
  IF secs IS NULL OR s.id IS NULL THEN
    RETURN;
  END IF;
  PERFORM app.expire_clearance_attempts(c.tenant_id, c.user_id);
  FOR prev IN SELECT a.id FROM public.clearance_attempts a
               WHERE a.tenant_id = c.tenant_id AND a.target_user_id = c.user_id AND a.status = 'pending' ORDER BY a.created_at, a.id LOOP
    PERFORM app.close_clearance_attempt(c.tenant_id, prev.id, 'cancelled', c.user_id, NULL);
  END LOOP;
  SELECT u.credential_epoch INTO epoch FROM public.users u WHERE u.tenant_id = c.tenant_id AND u.id = c.user_id;
  INSERT INTO public.authentication_events (tenant_id, user_id, session_id, method, qualifies_for_clearance)
  VALUES (c.tenant_id, c.user_id, s.id, c.sign_in_amr, true) RETURNING id INTO eid;
  INSERT INTO public.clearance_attempts (tenant_id, target_user_id, auth_event_id, session_id, restriction_ids,
                                         email_changed_by_recovery, credential_epoch, expires_at)
  VALUES (c.tenant_id, c.user_id, eid, s.id, ids, email_rec, epoch,
          LEAST(s.absolute_expires_at, now() + pg_catalog.make_interval(secs => secs)))
  RETURNING id INTO aid;
  PERFORM app.write_audit(c.tenant_id, 'user', c.user_id, 'clearance.started', 'user', c.user_id,
    pg_catalog.jsonb_build_object('attempt_id', aid, 'restriction_count', pg_catalog.cardinality(ids), 'email_changed_by_recovery', email_rec));
  PERFORM app.notify_users(c.tenant_id, 'security.clearance_pending', ARRAY[c.user_id]);
  PERFORM app.notify_admins(c.tenant_id, 'security.clearance_pending', ARRAY[c.user_id]);
  SELECT pg_catalog.count(*) INTO n FROM public.clearance_attempts a
   WHERE a.tenant_id = c.tenant_id AND a.target_user_id = c.user_id AND a.created_at >= since;
  IF n > 1 THEN
    PERFORM app.notify_admins(c.tenant_id, 'security.clearance_repeated', ARRAY[c.user_id]);
  END IF;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_approve_role_change(p_request_id uuid, p_base_permission_version bigint)
 RETURNS app.action_outcome
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; q record; rv bigint;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO q FROM public.role_change_requests c WHERE c.tenant_id = b.tenant_id AND c.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('access.roles.assign') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT r.permission_version INTO rv FROM public.roles r WHERE r.tenant_id = b.tenant_id AND r.id = q.role_id;
  IF NOT app.current_user_may_decide_change(q.requested_by, q.role_id) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'approver_ineligible', NULL, q.role_id, q.id);
  END IF;
  IF app.restricted_for_role(b.tenant_id, b.user_id, q.role_id) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'restricted_actor', NULL, q.role_id, q.id);
  END IF;
  IF q.status = 'invalidated' THEN
    RETURN ROW('conflict', 'request_invalidated', NULL)::app.action_outcome;
  ELSIF q.status <> 'pending' THEN
    RETURN ROW('conflict', 'already_decided', NULL)::app.action_outcome;
  END IF;
  IF p_base_permission_version IS DISTINCT FROM q.base_permission_version THEN
    RAISE EXCEPTION 'stale role version' USING ERRCODE = 'ACB06';
  END IF;
  IF rv IS DISTINCT FROM q.base_permission_version THEN
    RETURN app.invalidate_change_request(b.tenant_id, q.id, q.role_id, b.user_id, 'version_changed');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = q.requested_by AND u.status = 'active')
     OR NOT app.user_has_use(b.tenant_id, q.requested_by, 'access.roles.assign')
     OR app.restricted_for_role(b.tenant_id, q.requested_by, q.role_id) THEN
    RETURN app.invalidate_change_request(b.tenant_id, q.id, q.role_id, b.user_id, 'requester_not_entitled');
  END IF;
  IF NOT app.user_assignment_covers(b.tenant_id, q.requested_by, true, '{}'::uuid[]) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'delegation_branch_scope', NULL, q.role_id, q.id);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(q.added || q.removed) e
              WHERE NOT app.user_may_assign_code(b.tenant_id, q.requested_by, e ->> 'code')) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'delegation_missing_may_assign', NULL, q.role_id, q.id);
  END IF;
  IF NOT app.active_admin_remains_after_edit(b.tenant_id, q.role_id, q.proposed) THEN
    RETURN app.record_refusal('admin_approve_role_change', 'delegation_last_admin', NULL, q.role_id, q.id);
  END IF;
  UPDATE public.role_change_requests c SET status = 'approved', decided_by = b.user_id, decided_at = now()
   WHERE c.tenant_id = b.tenant_id AND c.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'role_change.applied', 'role', q.role_id,
    app.apply_role_change(b.tenant_id, q.role_id, q.proposed, b.user_id, q.id));
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.requested_by]);
  IF q.removed <> '[]'::jsonb THEN
    PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', '{}'::uuid[]);
  END IF;
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$function$;
-- +goose StatementEnd

DROP FUNCTION app.list_role_change_requests(text);
-- +goose StatementBegin
CREATE FUNCTION app.list_role_change_requests(p_status text)
 RETURNS TABLE(id uuid, role_id uuid, role_name text, base_version bigint, version_now bigint, added jsonb, removed jsonb, triggers text[], requested_by uuid, requested_by_name text, requested_at timestamp with time zone, status text, decided_by uuid, decided_by_name text, decided_at timestamp with time zone, decision_reason text, invalidation_cause text, may_decide boolean, may_cancel boolean, viewer_role text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
$function$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.list_role_change_requests(text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.list_role_change_requests(text) TO acube_app;
ALTER TABLE public.clearance_attempts DISABLE TRIGGER USER;
ALTER TABLE public.role_grant_requests DISABLE TRIGGER USER;
UPDATE public.clearance_attempts SET status = 'cancelled' WHERE status = 'superseded';
UPDATE public.role_grant_requests SET invalidation_cause = 'requester_not_entitled' WHERE invalidation_cause = 'account_changed';
ALTER TABLE public.clearance_attempts ENABLE TRIGGER USER;
ALTER TABLE public.role_grant_requests ENABLE TRIGGER USER;
ALTER TABLE public.clearance_attempts DROP CONSTRAINT clearance_attempts_status_check,
  ADD CONSTRAINT clearance_attempts_status_check CHECK (status IN ('pending', 'completed', 'invalidated', 'expired', 'cancelled'));
ALTER TABLE public.role_grant_requests DROP CONSTRAINT role_grant_requests_invalidation_cause_check,
  ADD CONSTRAINT role_grant_requests_invalidation_cause_check CHECK (invalidation_cause IN ('role_changed', 'requester_not_entitled',
    'target_removed', 'branch_removed', 'recovery', 'acceptance_check_failed'));
DELETE FROM public.notifications WHERE notification_type = 'security.account_contained';
DELETE FROM public.notification_templates WHERE notification_type = 'security.account_contained';
DELETE FROM app.notification_types WHERE notification_type = 'security.account_contained';
DELETE FROM app.database_audit_actions WHERE action = 'clearance.superseded';
