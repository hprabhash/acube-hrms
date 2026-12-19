-- Z-05 (zero-open-items mandate; owner decision D-03, 2026-12-20; KL-18, KL-19, KL-24): account
-- recovery.
--
-- 1. A new sensitive permission, "Recover user accounts" (users.recovery.manage). Only the
--    Organization admin role holds it by default (use and may-assign). It gates the three v16
--    11.13 recoveries that failed closed with ACB02 until now (IMP-021, KL-18): change_email,
--    reset_authenticator and unlink_google. They run through the existing account action
--    workflow, so a protected target (an admin, or one holding sensitive permissions) needs a
--    second admin's approval first, nobody acts on their own account, a restricted actor is
--    refused, and every request, decision and action is audited.
-- 2. Each recovery ends the target's sessions and trusted devices at once and tells the person:
--    security.email_changed (the new address, by the notification's email) and an
--    email_changed_notice to the old address; security.authenticator_reset;
--    security.google_unlinked. An email change also voids unused password reset links, which
--    went to the old address. The outbox learns a recipient_email column, used only by the
--    old-address notice; the mailer sends to it instead of the user's current address.
-- 3. KL-24: the address a recovery set is kept on its restriction row (set_email), so Step B of
--    clearance refuses it also after an immediate change that had no request row.
-- 4. KL-19: app.admin_revoke_user_devices ends another user's trusted devices, with the 11.17
--    bar: users.manage, not self, dominance, and never by a restricted actor (restricted_actor
--    recorded).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up

-- 1. The permission, its defaults and the existing companies' admin roles.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('users.recovery.manage', 'tenant', 'admin_assignable', true);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('org_admin', 'users.recovery.manage', 'use'), ('org_admin', 'users.recovery.manage', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'users.recovery.manage'
ON CONFLICT DO NOTHING;

INSERT INTO app.database_audit_actions (action) VALUES ('user.authenticator_reset'), ('user.google_unlinked');

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (61, 'security.email_changed', 'system', 'Your sign-in email was changed', '/me/profile/security', true, true, 'Security', 'Sign-in email changed',
     'When an administrator changes someone''s sign-in email',
     'Your sign-in email was changed', 'Hi {first_name}, an administrator changed the email you use to sign in to {company} to this address. If you did not expect this, contact your administrator at once.'),
  (62, 'security.authenticator_reset', 'system', 'Your authenticator was reset', '/me/profile/security', true, true, 'Security', 'Authenticator reset',
     'When an administrator resets someone''s authenticator app',
     'Your authenticator was reset', 'Hi {first_name}, an administrator reset the authenticator app for your {company} sign-in. Set it up again when you next sign in. If you did not expect this, contact your administrator at once.');

-- 2. Tables.
ALTER TABLE public.recovery_restrictions ADD COLUMN set_email text CHECK (length(set_email) BETWEEN 3 AND 320),
  ADD CONSTRAINT recovery_restrictions_set_email CHECK ((action = 'change_email') = (set_email IS NOT NULL));
COMMENT ON COLUMN public.recovery_restrictions.set_email IS 'The address a change_email recovery set (KL-24): Step B of clearance refuses it as the new address. Only for change_email.';

ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_kind_known,
  ADD CONSTRAINT auth_email_outbox_kind_known CHECK (kind IN ('invitation', 'first_admin_invitation', 'first_admin_notice',
    'second_admin_invitation', 'email_confirmation', 'email_change_confirmation', 'password_reset', 'notification', 'template_test', 'email_test',
    'email_changed_notice'));
ALTER TABLE app.auth_email_outbox ADD COLUMN recipient_email text CHECK (recipient_email LIKE '%_@_%' AND length(recipient_email) <= 320),
  ADD CONSTRAINT auth_email_outbox_recipient_only_notice CHECK ((kind = 'email_changed_notice') = (recipient_email IS NOT NULL));
COMMENT ON COLUMN app.auth_email_outbox.recipient_email IS 'Only for email_changed_notice (D-03): the old address, told that an administrator changed the sign-in email. Every other kind goes to the user''s current address.';

-- 3. The shape of a recovery address: the format Step B uses (clearance_email_ok). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.recovery_email_ok(p_email text) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(p_email LIKE '%_@_%' AND p_email !~ '\s' AND length(p_email) <= 320, false)
$$;
-- +goose StatementEnd

-- Ends a recovered user's sessions and trusted devices at once (D-03). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.end_recovered_access(p_tenant uuid, p_target uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = p_tenant AND x.user_id = p_target AND x.revoked_at IS NULL;
  UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = p_tenant AND d.user_id = p_target AND d.revoked_at IS NULL;
END
$$;
-- +goose StatementEnd

-- The restriction row records the address a change_email set (KL-24) and returns its id.
-- +goose StatementBegin
CREATE FUNCTION app.add_recovery_restriction(p_tenant uuid, p_actor uuid, p_target uuid, p_request uuid, p_action text, p_email text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE base bigint; rid uuid;
BEGIN
  SELECT r.baseline_epoch INTO base FROM public.recovery_restrictions r
   WHERE r.tenant_id = p_tenant AND r.target_user_id = p_target AND r.cleared_at IS NULL ORDER BY r.created_at, r.id LIMIT 1;
  IF base IS NULL THEN
    SELECT u.credential_epoch INTO base FROM public.users u WHERE u.tenant_id = p_tenant AND u.id = p_target;
  END IF;
  INSERT INTO public.recovery_restrictions (tenant_id, target_user_id, actor_user_id, account_action_request_id, action, baseline_epoch, set_email)
  VALUES (p_tenant, p_target, p_actor, p_request, p_action, base, p_email) RETURNING id INTO rid;
  PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.recovery_restricted', 'user', p_target,
    pg_catalog.jsonb_build_object('restriction_id', rid, 'request_id', p_request, 'action', p_action));
  RETURN rid;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_recovery_restriction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.cleared_at IS NOT NULL
     OR (NEW.id, NEW.tenant_id, NEW.target_user_id, NEW.actor_user_id, NEW.account_action_request_id, NEW.action, NEW.created_at, NEW.baseline_epoch, NEW.set_email)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.target_user_id, OLD.actor_user_id, OLD.account_action_request_id, OLD.action, OLD.created_at, OLD.baseline_epoch, OLD.set_email) THEN
    RAISE EXCEPTION 'a recovery restriction changes only by clearance' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.account_action_code(p_action text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN p_action IN ('reactivate', 'clear_protection', 'contain_disable', 'contain_revoke_sessions',
                                'contain_revoke_devices') THEN 'users.manage'
              WHEN p_action IN ('change_email', 'reset_authenticator', 'unlink_google') THEN 'users.recovery.manage' END
$$;
-- +goose StatementEnd

-- Executes an account action (11.13, 11.16 A-B, 11.17), now with the requested change, which
-- the three recoveries need (D-03). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.execute_account_action(p_tenant uuid, p_actor uuid, p_target uuid, p_action text, p_request uuid, p_change jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE tu public.users; n integer; e text; rid uuid;
BEGIN
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = p_tenant AND u.id = p_target FOR NO KEY UPDATE;
  IF p_action = 'reactivate' THEN
    IF tu.status IS DISTINCT FROM 'disabled' THEN
      RETURN false;
    END IF;
    PERFORM app.add_recovery_restriction(p_tenant, p_actor, p_target, p_request, 'reactivate', NULL);
    UPDATE public.users u SET status = 'active', disabled_at = NULL WHERE u.tenant_id = p_tenant AND u.id = p_target;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.enabled', 'user', p_target);
  ELSIF p_action = 'clear_protection' THEN
    IF NOT coalesce(tu.recovery_protected, false) THEN
      RETURN false;
    END IF;
    INSERT INTO app.protection_clearings (user_id, xact_id) VALUES (p_target, pg_catalog.pg_current_xact_id());
    UPDATE public.users u SET recovery_protected = false WHERE u.tenant_id = p_tenant AND u.id = p_target;
    DELETE FROM app.protection_clearings c WHERE c.user_id = p_target;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.protection_cleared', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', p_request));  -- r5 D.3 #20, D.8 (unit D9a)
  ELSIF p_action = 'contain_disable' THEN
    IF tu.status IS DISTINCT FROM 'active' THEN
      RETURN false;
    END IF;
    UPDATE public.users u SET status = 'disabled', disabled_at = now() WHERE u.tenant_id = p_tenant AND u.id = p_target;
    UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = p_tenant AND x.user_id = p_target AND x.revoked_at IS NULL;
    UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = p_tenant AND d.user_id = p_target AND d.revoked_at IS NULL;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.disabled', 'user', p_target);
    PERFORM app.notify_admins(p_tenant, 'security.access_removed', NULL);
  ELSIF p_action = 'contain_revoke_sessions' THEN
    UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = p_tenant AND x.user_id = p_target AND x.revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.sessions_revoked', 'user', p_target, pg_catalog.jsonb_build_object('count', n));
    PERFORM app.notify_admins(p_tenant, 'security.access_removed', NULL);
  ELSIF p_action = 'contain_revoke_devices' THEN
    UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = p_tenant AND d.user_id = p_target AND d.revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.trusted_devices_revoked', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', p_request, 'revoked_count', n));  -- r5 D.3 #19, D.8 (unit D9a)
    PERFORM app.notify_admins(p_tenant, 'security.access_removed', NULL);
  ELSIF p_action = 'change_email' THEN
    -- D-03: the address is checked again (it may have been taken while a request waited).
    e := pg_catalog.btrim(p_change ->> 'email');
    IF tu.status NOT IN ('active', 'disabled') OR NOT app.recovery_email_ok(e)
       OR pg_catalog.lower(e) = pg_catalog.lower(pg_catalog.btrim(tu.email))
       OR EXISTS (SELECT 1 FROM public.users u WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(e)) THEN
      RETURN false;
    END IF;
    rid := app.add_recovery_restriction(p_tenant, p_actor, p_target, p_request, 'change_email', e);
    UPDATE public.users u SET email = e WHERE u.tenant_id = p_tenant AND u.id = p_target;
    -- A reset link sent to the old address stops working.
    UPDATE public.password_reset_tokens k SET used_at = now() WHERE k.tenant_id = p_tenant AND k.user_id = p_target AND k.used_at IS NULL;
    PERFORM app.end_recovered_access(p_tenant, p_target);
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.email_changed', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', p_request));
    -- The new address hears through the notification's email; the old one through a notice.
    -- Like app.notify, no email is queued while no mailer key is active (nothing could send it).
    PERFORM app.notify('security.email_changed', ARRAY[p_target], NULL, '{}'::jsonb, true);
    IF EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
      INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id, recipient_email)
      VALUES (p_tenant, p_target, 'email_changed_notice', app.mailer_encrypt('{"notice":"email_changed"}'), 'recovery_restriction', rid,
              pg_catalog.btrim(tu.email));
    END IF;
  ELSIF p_action = 'reset_authenticator' THEN
    IF tu.status NOT IN ('active', 'disabled')
       OR NOT (EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.tenant_id = p_tenant AND m.user_id = p_target)
               OR EXISTS (SELECT 1 FROM public.mfa_recovery_codes c WHERE c.tenant_id = p_tenant AND c.user_id = p_target)) THEN
      RETURN false;
    END IF;
    PERFORM app.add_recovery_restriction(p_tenant, p_actor, p_target, p_request, 'reset_authenticator', NULL);
    DELETE FROM public.mfa_recovery_codes c WHERE c.tenant_id = p_tenant AND c.user_id = p_target;
    DELETE FROM public.mfa_totp_factors m WHERE m.tenant_id = p_tenant AND m.user_id = p_target;
    PERFORM app.end_recovered_access(p_tenant, p_target);
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.authenticator_reset', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', p_request));
    PERFORM app.notify('security.authenticator_reset', ARRAY[p_target], NULL, '{}'::jsonb, true);
  ELSIF p_action = 'unlink_google' THEN
    IF tu.status NOT IN ('active', 'disabled')
       OR NOT EXISTS (SELECT 1 FROM public.external_identities x WHERE x.tenant_id = p_tenant AND x.user_id = p_target) THEN
      RETURN false;
    END IF;
    PERFORM app.add_recovery_restriction(p_tenant, p_actor, p_target, p_request, 'unlink_google', NULL);
    DELETE FROM public.external_identities x WHERE x.tenant_id = p_tenant AND x.user_id = p_target;
    PERFORM app.end_recovered_access(p_tenant, p_target);
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.google_unlinked', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', p_request));
    PERFORM app.notify('security.google_unlinked', ARRAY[p_target], NULL, '{}'::jsonb, true);
  ELSE
    RAISE EXCEPTION 'account action is not available' USING ERRCODE = 'ACB02';
  END IF;
  PERFORM app.invalidate_requests_for_target(p_tenant, p_target, p_request);
  RETURN true;
END
$$;
-- +goose StatementEnd

-- The shared start: an invited user is not recovered; a recovery with nothing to do is
-- no_change; an address another user holds is refused (22023). Internal.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.start_account_action(p_operation text, p_target uuid, p_action text, p_change jsonb) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; tu public.users; rid uuid; e text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_target FOR NO KEY UPDATE;
  IF b.session_id IS NULL OR tu.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_action LIKE 'contain\_%' THEN
    RETURN app.start_containment(p_operation, tu.id, p_action);
  END IF;
  IF p_action IN ('change_email', 'reset_authenticator', 'unlink_google') AND tu.status NOT IN ('active', 'disabled') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';  -- an invited user gets a new invitation instead (D-03)
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, tu.id) THEN
    RETURN app.record_refusal(p_operation, 'restricted_actor', tu.id, NULL, NULL);
  END IF;
  IF p_action = 'clear_protection'
     AND (app.rights_protected(tu.id) OR EXISTS (SELECT 1 FROM public.role_grant_requests q WHERE q.tenant_id = b.tenant_id
                                                    AND q.target_user_id = tu.id AND q.status = 'pending')) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  e := pg_catalog.btrim(p_change ->> 'email');
  IF (p_action = 'reactivate' AND tu.status <> 'disabled') OR (p_action = 'clear_protection' AND NOT tu.recovery_protected)
     OR (p_action = 'change_email' AND pg_catalog.lower(e) = pg_catalog.lower(pg_catalog.btrim(tu.email)))
     OR (p_action = 'reset_authenticator'
         AND NOT EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.tenant_id = b.tenant_id AND m.user_id = tu.id)
         AND NOT EXISTS (SELECT 1 FROM public.mfa_recovery_codes c WHERE c.tenant_id = b.tenant_id AND c.user_id = tu.id))
     OR (p_action = 'unlink_google'
         AND NOT EXISTS (SELECT 1 FROM public.external_identities x WHERE x.tenant_id = b.tenant_id AND x.user_id = tu.id)) THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  -- D-03: an address another user holds is refused like a malformed one, and only to a caller
  -- who passed the permission, self and dominance checks.
  IF p_action = 'change_email' AND EXISTS (SELECT 1 FROM public.users u WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(e)) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  IF NOT app.is_protected_target(tu.id) THEN
    PERFORM app.execute_account_action(b.tenant_id, b.user_id, tu.id, p_action, NULL, p_change);
    RETURN ROW('done', NULL, tu.id)::app.action_outcome;
  END IF;
  INSERT INTO public.account_action_requests (tenant_id, actor_user_id, target_user_id, action, change, target_rights_digest)
  VALUES (b.tenant_id, b.user_id, tu.id, p_action, coalesce(p_change, '{}'::jsonb), app.account_digest(b.tenant_id, tu.id, true))
  RETURNING id INTO rid;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.requested', 'user', tu.id,
    pg_catalog.jsonb_build_object('request_id', rid, 'action', p_action));
  PERFORM app.notify_admins(b.tenant_id, 'security.approval_requested', ARRAY[b.user_id, tu.id]);
  RETURN ROW('pending', NULL, rid)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- The request: shape checks for the three recoveries (D-03).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_request_account_action(p_target_user_id uuid, p_action text, p_change jsonb) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; code text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('reactivate', 'change_email', 'reset_authenticator', 'unlink_google', 'clear_protection',
                                          'contain_disable', 'contain_revoke_sessions', 'contain_revoke_devices')
     OR (p_change IS NOT NULL AND (pg_catalog.jsonb_typeof(p_change) <> 'object'
                                   OR (p_action IN ('reactivate', 'clear_protection', 'contain_disable', 'contain_revoke_sessions',
                                                    'contain_revoke_devices', 'reset_authenticator', 'unlink_google') AND p_change <> '{}'::jsonb)))
     -- D-03: an email change names exactly one well-formed address.
     OR (p_action = 'change_email' AND (p_change IS NULL OR (SELECT pg_catalog.array_agg(k) FROM pg_catalog.jsonb_object_keys(p_change) k) <> ARRAY['email']
                                        OR pg_catalog.jsonb_typeof(p_change -> 'email') <> 'string'
                                        OR NOT app.recovery_email_ok(pg_catalog.btrim(p_change ->> 'email')))) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'change_email' THEN
    p_change := pg_catalog.jsonb_build_object('email', pg_catalog.btrim(p_change ->> 'email'));
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  code := app.account_action_code(p_action);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_target_user_id)
     OR (code IS NOT NULL AND NOT app.current_user_has_permission(code)) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF code IS NULL THEN
    RAISE EXCEPTION 'account action is not available' USING ERRCODE = 'ACB02';
  END IF;
  -- D-03: a recovery reaches only the people the permission covers (a branch grant: its branches).
  IF code = 'users.recovery.manage' AND NOT app.current_user_covers_user(code, p_target_user_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_target_user_id = b.user_id THEN
    RETURN app.record_refusal('admin_request_account_action', 'delegation_self', p_target_user_id, NULL, NULL);
  END IF;
  IF NOT app.current_user_dominates(p_target_user_id) THEN
    RETURN app.record_refusal('admin_request_account_action', 'not_dominant', p_target_user_id, NULL, NULL);
  END IF;
  RETURN app.start_account_action('admin_request_account_action', p_target_user_id, p_action, p_change);
END
$$;
-- +goose StatementEnd

-- Approval passes the stored change to the execution.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_approve_account_action(p_request_id uuid, p_target_rights_digest bytea) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
$$;
-- +goose StatementEnd

-- Step B reads the address from the restriction row (KL-24).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.clearance_email_ok(a public.clearance_attempts, p_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_email IS NOT NULL AND p_email LIKE '%_@_%' AND p_email !~ '\s' AND length(p_email) <= 320
     AND NOT EXISTS (SELECT 1 FROM public.users u WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(pg_catalog.btrim(p_email)))
     AND NOT EXISTS (SELECT 1 FROM public.recovery_restrictions r
                      WHERE r.tenant_id = a.tenant_id AND r.id = ANY (a.restriction_ids) AND r.action = 'change_email'
                        AND pg_catalog.lower(pg_catalog.btrim(r.set_email)) = pg_catalog.lower(pg_catalog.btrim(p_email)))
$$;
-- +goose StatementEnd

-- The refusal record knows the device revocation.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.record_refusal(p_operation text, p_reason text, p_target uuid, p_role uuid, p_request uuid)
RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id();
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_operation IS NULL OR p_operation NOT IN (
       'admin_grant_user_role', 'admin_revoke_user_role', 'admin_set_user_status', 'admin_revoke_user_sessions', 'admin_revoke_user_devices',
       'admin_request_role_change', 'admin_approve_role_change', 'admin_reject_role_change',
       'admin_approve_role_grant', 'admin_reject_role_grant', 'admin_revoke_invitation',
       'admin_request_account_action', 'admin_approve_account_action', 'admin_reject_account_action')
     OR p_reason IS NULL OR p_reason NOT IN (
       'delegation_missing_may_assign', 'delegation_self', 'delegation_last_admin', 'delegation_branch_scope',
       'not_dominant', 'approver_ineligible', 'restricted_actor', 'no_eligible_approver')
     OR (p_target IS NULL AND p_role IS NULL) THEN
    RAISE EXCEPTION 'invalid refusal record' USING ERRCODE = '22023';
  END IF;
  PERFORM app.write_audit(t, 'user', u, 'user.action_refused',
                          CASE WHEN p_target IS NOT NULL THEN 'user' ELSE 'role' END, coalesce(p_target, p_role),
                          pg_catalog.jsonb_build_object('operation', p_operation, 'reason_code', p_reason,
                            'target_user_id', p_target, 'role_id', p_role, 'request_id', p_request));
  PERFORM app.notify_admins(t, 'security.action_refused', ARRAY[u, p_target]);
  RETURN ROW('refused', p_reason, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- The mailer sends the old-address notice to its own recipient.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.mailer_claim_next()
RETURNS TABLE (id uuid, lease_id uuid, kind text, recipient_email text, payload_ciphertext bytea, attempt smallint,
               lease_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  -- Rows at 5 attempts whose lease has ended are failed (their delivery or test send too).
  WITH f AS (
    UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL,
           last_error = coalesce(o.last_error, 'gave_up')
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts >= 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
    RETURNING o.tenant_id, o.kind, o.source_id
  ), t AS (
    UPDATE public.email_test_sends x SET failed_at = clock_timestamp()
      FROM f WHERE f.kind = 'email_test' AND x.tenant_id = f.tenant_id AND x.id = f.source_id
       AND x.accepted_at IS NULL AND x.failed_at IS NULL
    RETURNING x.id
  )
  UPDATE public.notification_deliveries d SET status = 'failed', last_error = 'gave_up'
    FROM f WHERE f.kind = 'notification' AND d.tenant_id = f.tenant_id AND d.notification_id = f.source_id
     AND d.channel = 'email' AND d.status = 'queued';
  -- IMP-172: the notification emails of a company whose sending is off are not sent.
  WITH s AS (
    UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL, last_error = 'sending_off'
     WHERE o.kind = 'notification' AND o.sent_at IS NULL AND o.failed_at IS NULL
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
       AND NOT EXISTS (SELECT 1 FROM public.email_sender_settings x WHERE x.tenant_id = o.tenant_id AND x.sending_enabled)
    RETURNING o.tenant_id, o.source_id
  )
  UPDATE public.notification_deliveries d SET status = 'suppressed', last_error = 'sending_off'
    FROM s WHERE d.tenant_id = s.tenant_id AND d.notification_id = s.source_id AND d.channel = 'email' AND d.status = 'queued';
  RETURN QUERY
  WITH c AS (
    SELECT o.id FROM app.auth_email_outbox o
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts < 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
       AND (o.next_attempt_at IS NULL OR o.next_attempt_at <= clock_timestamp())
     ORDER BY o.created_at, o.id
     LIMIT 1
     FOR UPDATE SKIP LOCKED
  ), u AS (
    UPDATE app.auth_email_outbox o
       SET attempts = o.attempts + 1, lease_id = pg_catalog.gen_random_uuid(),
           lease_expires_at = clock_timestamp() + interval '300 seconds'
      FROM c WHERE o.id = c.id
    RETURNING o.id, o.lease_id, o.kind, o.tenant_id, o.user_id, o.payload_ciphertext, o.attempts, o.lease_expires_at, o.source_id, o.recipient_email
  ), d AS (
    UPDATE public.notification_deliveries d SET attempt_count = u.attempts
      FROM u WHERE u.kind = 'notification' AND d.tenant_id = u.tenant_id AND d.notification_id = u.source_id AND d.channel = 'email'
    RETURNING d.id
  )
  SELECT u.id, u.lease_id, u.kind, coalesce(u.recipient_email, x.email), u.payload_ciphertext, u.attempts, u.lease_expires_at
    FROM u JOIN public.users x ON x.tenant_id = u.tenant_id AND x.id = u.user_id;
END
$$;
-- +goose StatementEnd

-- 4. KL-19: ending another user's trusted devices (11.17 bar). users.manage; not self;
-- dominance; a restricted actor is refused and recorded. acube_app.
-- +goose StatementBegin
CREATE FUNCTION app.admin_revoke_user_devices(p_user_id uuid) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; n integer;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id)
     OR NOT app.current_user_has_permission('users.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_user_id = b.user_id THEN
    RETURN app.record_refusal('admin_revoke_user_devices', 'delegation_self', p_user_id, NULL, NULL);
  END IF;
  IF NOT app.current_user_dominates(p_user_id) THEN
    RETURN app.record_refusal('admin_revoke_user_devices', 'not_dominant', p_user_id, NULL, NULL);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, p_user_id) THEN
    RETURN app.record_refusal('admin_revoke_user_devices', 'restricted_actor', p_user_id, NULL, NULL);
  END IF;
  UPDATE public.trusted_devices d SET revoked_at = now()
   WHERE d.tenant_id = b.tenant_id AND d.user_id = p_user_id AND d.revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.trusted_devices_revoked', 'user', p_user_id,
    pg_catalog.jsonb_build_object('request_id', NULL, 'revoked_count', n));
  PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', NULL);
  RETURN ROW('done', NULL, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- The request list shows the address an email recovery asks for, and may_decide also needs the
-- action's own permission (a recovery's approver holds users.recovery.manage, D-03).
DROP FUNCTION app.list_account_action_requests(text);
-- +goose StatementBegin
CREATE FUNCTION app.list_account_action_requests(p_status text)
RETURNS TABLE (id uuid, action text, target_user_id uuid, target_name text, target_email text,
               requested_by uuid, requested_by_name text, requested_at timestamptz, status text,
               decided_by uuid, decided_by_name text, decided_at timestamptz, decision_reason text,
               invalidation_cause text, target_state text, may_decide boolean, may_cancel boolean, viewer_role text, new_email text)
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
           AND NOT app.is_restricted(b.tenant_id, b.user_id, q.target_user_id)
           AND coalesce(app.current_user_has_permission(app.account_action_code(q.action)), false),
         q.status = 'pending' AND q.actor_user_id = b.user_id,
         CASE WHEN q.actor_user_id = b.user_id THEN 'requester' WHEN q.target_user_id = b.user_id THEN 'target' ELSE 'other' END,
         q.change ->> 'email'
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
COMMENT ON FUNCTION app.list_account_action_requests(text) IS 'The bound company''s account-action requests (IMP-217, KL-75, KL-21; design 04-04) for a holder of users.manage within its user scope, with the address an email recovery asks for (00108) (ACB04 otherwise), newest first, at most 200; p_status pending or null for all. U-18: never the target''s own pending containment request. target_state is the stored digest (base64) the approval is bound to. Viewer facts: may_decide, may_cancel, viewer_role. Reads only; the decision functions check again.';

REVOKE EXECUTE ON FUNCTION app.recovery_email_ok(text), app.end_recovered_access(uuid, uuid),
  app.add_recovery_restriction(uuid, uuid, uuid, uuid, text, text),
  app.execute_account_action(uuid, uuid, uuid, text, uuid, jsonb), app.admin_revoke_user_devices(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_revoke_user_devices(uuid) TO acube_app;
DROP FUNCTION app.execute_account_action(uuid, uuid, uuid, text, uuid);
DROP FUNCTION app.add_recovery_restriction(uuid, uuid, uuid, uuid, text);

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00108 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.admin_revoke_user_devices(uuid);
DROP FUNCTION app.list_account_action_requests(text);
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
-- +goose StatementBegin
CREATE FUNCTION app.add_recovery_restriction(p_tenant uuid, p_actor uuid, p_target uuid, p_request uuid, p_action text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE base bigint; rid uuid;
BEGIN
  SELECT r.baseline_epoch INTO base FROM public.recovery_restrictions r
   WHERE r.tenant_id = p_tenant AND r.target_user_id = p_target AND r.cleared_at IS NULL ORDER BY r.created_at, r.id LIMIT 1;
  IF base IS NULL THEN
    SELECT u.credential_epoch INTO base FROM public.users u WHERE u.tenant_id = p_tenant AND u.id = p_target;
  END IF;
  INSERT INTO public.recovery_restrictions (tenant_id, target_user_id, actor_user_id, account_action_request_id, action, baseline_epoch)
  VALUES (p_tenant, p_target, p_actor, p_request, p_action, base) RETURNING id INTO rid;
  PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.recovery_restricted', 'user', p_target,
    pg_catalog.jsonb_build_object('restriction_id', rid, 'request_id', p_request, 'action', p_action));
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.execute_account_action(p_tenant uuid, p_actor uuid, p_target uuid, p_action text, p_request uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE tu public.users; n integer;
BEGIN
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = p_tenant AND u.id = p_target FOR NO KEY UPDATE;
  IF p_action = 'reactivate' THEN
    IF tu.status IS DISTINCT FROM 'disabled' THEN
      RETURN false;
    END IF;
    PERFORM app.add_recovery_restriction(p_tenant, p_actor, p_target, p_request, 'reactivate');
    UPDATE public.users u SET status = 'active', disabled_at = NULL WHERE u.tenant_id = p_tenant AND u.id = p_target;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.enabled', 'user', p_target);
  ELSIF p_action = 'clear_protection' THEN
    IF NOT coalesce(tu.recovery_protected, false) THEN
      RETURN false;
    END IF;
    INSERT INTO app.protection_clearings (user_id, xact_id) VALUES (p_target, pg_catalog.pg_current_xact_id());
    UPDATE public.users u SET recovery_protected = false WHERE u.tenant_id = p_tenant AND u.id = p_target;
    DELETE FROM app.protection_clearings c WHERE c.user_id = p_target;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.protection_cleared', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', p_request));  -- r5 D.3 #20, D.8 (unit D9a)
  ELSIF p_action = 'contain_disable' THEN
    IF tu.status IS DISTINCT FROM 'active' THEN
      RETURN false;
    END IF;
    UPDATE public.users u SET status = 'disabled', disabled_at = now() WHERE u.tenant_id = p_tenant AND u.id = p_target;
    UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = p_tenant AND x.user_id = p_target AND x.revoked_at IS NULL;
    UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = p_tenant AND d.user_id = p_target AND d.revoked_at IS NULL;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.disabled', 'user', p_target);
    PERFORM app.notify_admins(p_tenant, 'security.access_removed', NULL);
  ELSIF p_action = 'contain_revoke_sessions' THEN
    UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = p_tenant AND x.user_id = p_target AND x.revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.sessions_revoked', 'user', p_target, pg_catalog.jsonb_build_object('count', n));
    PERFORM app.notify_admins(p_tenant, 'security.access_removed', NULL);
  ELSIF p_action = 'contain_revoke_devices' THEN
    UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = p_tenant AND d.user_id = p_target AND d.revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.trusted_devices_revoked', 'user', p_target,
      pg_catalog.jsonb_build_object('request_id', p_request, 'revoked_count', n));  -- r5 D.3 #19, D.8 (unit D9a)
    PERFORM app.notify_admins(p_tenant, 'security.access_removed', NULL);
  ELSE
    RAISE EXCEPTION 'account action is not available' USING ERRCODE = 'ACB02';
  END IF;
  PERFORM app.invalidate_requests_for_target(p_tenant, p_target, p_request);
  RETURN true;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.start_account_action(p_operation text, p_target uuid, p_action text, p_change jsonb) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; tu public.users; rid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_target FOR NO KEY UPDATE;
  IF b.session_id IS NULL OR tu.id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_action LIKE 'contain\_%' THEN
    RETURN app.start_containment(p_operation, tu.id, p_action);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, tu.id) THEN
    RETURN app.record_refusal(p_operation, 'restricted_actor', tu.id, NULL, NULL);
  END IF;
  IF p_action = 'clear_protection'
     AND (app.rights_protected(tu.id) OR EXISTS (SELECT 1 FROM public.role_grant_requests q WHERE q.tenant_id = b.tenant_id
                                                    AND q.target_user_id = tu.id AND q.status = 'pending')) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF (p_action = 'reactivate' AND tu.status <> 'disabled') OR (p_action = 'clear_protection' AND NOT tu.recovery_protected) THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  IF NOT app.is_protected_target(tu.id) THEN
    PERFORM app.execute_account_action(b.tenant_id, b.user_id, tu.id, p_action, NULL);
    RETURN ROW('done', NULL, tu.id)::app.action_outcome;
  END IF;
  INSERT INTO public.account_action_requests (tenant_id, actor_user_id, target_user_id, action, change, target_rights_digest)
  VALUES (b.tenant_id, b.user_id, tu.id, p_action, coalesce(p_change, '{}'::jsonb), app.account_digest(b.tenant_id, tu.id, true))
  RETURNING id INTO rid;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.requested', 'user', tu.id,
    pg_catalog.jsonb_build_object('request_id', rid, 'action', p_action));
  PERFORM app.notify_admins(b.tenant_id, 'security.approval_requested', ARRAY[b.user_id, tu.id]);
  RETURN ROW('pending', NULL, rid)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_request_account_action(p_target_user_id uuid, p_action text, p_change jsonb) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; code text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('reactivate', 'change_email', 'reset_authenticator', 'unlink_google', 'clear_protection',
                                          'contain_disable', 'contain_revoke_sessions', 'contain_revoke_devices')
     OR (p_change IS NOT NULL AND (pg_catalog.jsonb_typeof(p_change) <> 'object'
                                   OR (p_action IN ('reactivate', 'clear_protection', 'contain_disable', 'contain_revoke_sessions',
                                                    'contain_revoke_devices') AND p_change <> '{}'::jsonb))) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  code := app.account_action_code(p_action);
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_target_user_id)
     OR (code IS NOT NULL AND NOT app.current_user_has_permission(code)) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF code IS NULL THEN
    RAISE EXCEPTION 'account action is not available' USING ERRCODE = 'ACB02';
  END IF;
  IF p_target_user_id = b.user_id THEN
    RETURN app.record_refusal('admin_request_account_action', 'delegation_self', p_target_user_id, NULL, NULL);
  END IF;
  IF NOT app.current_user_dominates(p_target_user_id) THEN
    RETURN app.record_refusal('admin_request_account_action', 'not_dominant', p_target_user_id, NULL, NULL);
  END IF;
  RETURN app.start_account_action('admin_request_account_action', p_target_user_id, p_action, p_change);
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_approve_account_action(p_request_id uuid, p_target_rights_digest bytea) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
  IF NOT app.execute_account_action(b.tenant_id, q.actor_user_id, q.target_user_id, q.action, q.id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.account_action_requests r SET status = 'approved', decided_by = b.user_id, decided_at = now()
   WHERE r.tenant_id = b.tenant_id AND r.id = q.id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'account_action.approved', 'user', q.target_user_id,
    pg_catalog.jsonb_build_object('request_id', q.id, 'action', q.action, 'requested_by', q.actor_user_id));
  PERFORM app.notify_users(b.tenant_id, 'security.approval_decided', ARRAY[q.actor_user_id]);
  RETURN ROW('done', NULL, q.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.account_action_code(p_action text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN p_action IN ('reactivate', 'clear_protection', 'contain_disable', 'contain_revoke_sessions',
                                'contain_revoke_devices') THEN 'users.manage' END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.clearance_email_ok(a public.clearance_attempts, p_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_email IS NOT NULL AND p_email LIKE '%_@_%' AND p_email !~ '\s' AND length(p_email) <= 320
     AND NOT EXISTS (SELECT 1 FROM public.users u WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(pg_catalog.btrim(p_email)))
     AND NOT EXISTS (SELECT 1 FROM public.recovery_restrictions r
                       JOIN public.account_action_requests q ON q.tenant_id = r.tenant_id AND q.id = r.account_action_request_id
                      WHERE r.tenant_id = a.tenant_id AND r.id = ANY (a.restriction_ids) AND q.action = 'change_email' AND q.status = 'approved'
                        AND pg_catalog.lower(pg_catalog.btrim(q.change ->> 'email')) = pg_catalog.lower(pg_catalog.btrim(p_email)))
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.record_refusal(p_operation text, p_reason text, p_target uuid, p_role uuid, p_request uuid)
RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id(); u uuid := app.current_user_id();
BEGIN
  IF t IS NULL OR u IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_operation IS NULL OR p_operation NOT IN (
       'admin_grant_user_role', 'admin_revoke_user_role', 'admin_set_user_status', 'admin_revoke_user_sessions',
       'admin_request_role_change', 'admin_approve_role_change', 'admin_reject_role_change',
       'admin_approve_role_grant', 'admin_reject_role_grant', 'admin_revoke_invitation',
       'admin_request_account_action', 'admin_approve_account_action', 'admin_reject_account_action')
     OR p_reason IS NULL OR p_reason NOT IN (
       'delegation_missing_may_assign', 'delegation_self', 'delegation_last_admin', 'delegation_branch_scope',
       'not_dominant', 'approver_ineligible', 'restricted_actor', 'no_eligible_approver')
     OR (p_target IS NULL AND p_role IS NULL) THEN
    RAISE EXCEPTION 'invalid refusal record' USING ERRCODE = '22023';
  END IF;
  PERFORM app.write_audit(t, 'user', u, 'user.action_refused',
                          CASE WHEN p_target IS NOT NULL THEN 'user' ELSE 'role' END, coalesce(p_target, p_role),
                          pg_catalog.jsonb_build_object('operation', p_operation, 'reason_code', p_reason,
                            'target_user_id', p_target, 'role_id', p_role, 'request_id', p_request));
  PERFORM app.notify_admins(t, 'security.action_refused', ARRAY[u, p_target]);
  RETURN ROW('refused', p_reason, NULL)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_recovery_restriction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.cleared_at IS NOT NULL
     OR (NEW.id, NEW.tenant_id, NEW.target_user_id, NEW.actor_user_id, NEW.account_action_request_id, NEW.action, NEW.created_at, NEW.baseline_epoch)
        IS DISTINCT FROM
        (OLD.id, OLD.tenant_id, OLD.target_user_id, OLD.actor_user_id, OLD.account_action_request_id, OLD.action, OLD.created_at, OLD.baseline_epoch) THEN
    RAISE EXCEPTION 'a recovery restriction changes only by clearance' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.mailer_claim_next()
RETURNS TABLE (id uuid, lease_id uuid, kind text, recipient_email text, payload_ciphertext bytea, attempt smallint,
               lease_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  -- Rows at 5 attempts whose lease has ended are failed (their delivery or test send too).
  WITH f AS (
    UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL,
           last_error = coalesce(o.last_error, 'gave_up')
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts >= 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
    RETURNING o.tenant_id, o.kind, o.source_id
  ), t AS (
    UPDATE public.email_test_sends x SET failed_at = clock_timestamp()
      FROM f WHERE f.kind = 'email_test' AND x.tenant_id = f.tenant_id AND x.id = f.source_id
       AND x.accepted_at IS NULL AND x.failed_at IS NULL
    RETURNING x.id
  )
  UPDATE public.notification_deliveries d SET status = 'failed', last_error = 'gave_up'
    FROM f WHERE f.kind = 'notification' AND d.tenant_id = f.tenant_id AND d.notification_id = f.source_id
     AND d.channel = 'email' AND d.status = 'queued';
  -- IMP-172: the notification emails of a company whose sending is off are not sent.
  WITH s AS (
    UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL, last_error = 'sending_off'
     WHERE o.kind = 'notification' AND o.sent_at IS NULL AND o.failed_at IS NULL
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
       AND NOT EXISTS (SELECT 1 FROM public.email_sender_settings x WHERE x.tenant_id = o.tenant_id AND x.sending_enabled)
    RETURNING o.tenant_id, o.source_id
  )
  UPDATE public.notification_deliveries d SET status = 'suppressed', last_error = 'sending_off'
    FROM s WHERE d.tenant_id = s.tenant_id AND d.notification_id = s.source_id AND d.channel = 'email' AND d.status = 'queued';
  RETURN QUERY
  WITH c AS (
    SELECT o.id FROM app.auth_email_outbox o
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts < 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
       AND (o.next_attempt_at IS NULL OR o.next_attempt_at <= clock_timestamp())
     ORDER BY o.created_at, o.id
     LIMIT 1
     FOR UPDATE SKIP LOCKED
  ), u AS (
    UPDATE app.auth_email_outbox o
       SET attempts = o.attempts + 1, lease_id = pg_catalog.gen_random_uuid(),
           lease_expires_at = clock_timestamp() + interval '300 seconds'
      FROM c WHERE o.id = c.id
    RETURNING o.id, o.lease_id, o.kind, o.tenant_id, o.user_id, o.payload_ciphertext, o.attempts, o.lease_expires_at, o.source_id
  ), d AS (
    UPDATE public.notification_deliveries d SET attempt_count = u.attempts
      FROM u WHERE u.kind = 'notification' AND d.tenant_id = u.tenant_id AND d.notification_id = u.source_id AND d.channel = 'email'
    RETURNING d.id
  )
  SELECT u.id, u.lease_id, u.kind, x.email, u.payload_ciphertext, u.attempts, u.lease_expires_at
    FROM u JOIN public.users x ON x.tenant_id = u.tenant_id AND x.id = u.user_id;
END
$$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.add_recovery_restriction(uuid, uuid, uuid, uuid, text), app.execute_account_action(uuid, uuid, uuid, text, uuid) FROM PUBLIC;
DROP FUNCTION app.execute_account_action(uuid, uuid, uuid, text, uuid, jsonb);
DROP FUNCTION app.add_recovery_restriction(uuid, uuid, uuid, uuid, text, text);
DROP FUNCTION app.end_recovered_access(uuid, uuid);
DROP FUNCTION app.recovery_email_ok(text);
DELETE FROM app.auth_email_outbox WHERE kind = 'email_changed_notice';
ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_recipient_only_notice, DROP COLUMN recipient_email;
ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_kind_known,
  ADD CONSTRAINT auth_email_outbox_kind_known CHECK (kind IN ('invitation', 'first_admin_invitation', 'first_admin_notice',
    'second_admin_invitation', 'email_confirmation', 'email_change_confirmation', 'password_reset', 'notification', 'template_test', 'email_test'));
ALTER TABLE public.recovery_restrictions DISABLE TRIGGER recovery_restrictions_guard;
DELETE FROM public.recovery_restrictions WHERE action = 'change_email';
ALTER TABLE public.recovery_restrictions ENABLE TRIGGER recovery_restrictions_guard;
ALTER TABLE public.recovery_restrictions DROP CONSTRAINT recovery_restrictions_set_email, DROP COLUMN set_email;
DELETE FROM public.notifications WHERE notification_type IN ('security.email_changed', 'security.authenticator_reset');
DELETE FROM app.notification_types WHERE notification_type IN ('security.email_changed', 'security.authenticator_reset');
DELETE FROM app.database_audit_actions WHERE action IN ('user.authenticator_reset', 'user.google_unlinked');
DELETE FROM public.role_permissions WHERE permission_code = 'users.recovery.manage';
DELETE FROM app.default_role_permissions WHERE permission_code = 'users.recovery.manage';
DELETE FROM app.permission_codes WHERE code = 'users.recovery.manage';
