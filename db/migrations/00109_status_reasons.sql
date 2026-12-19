-- Z-06 (zero-open-items mandate; owner decision D-06, 2026-12-20; KL-6, KL-74): the reason for
-- disabling or enabling sign-in.
--
-- 1. Disabling needs a reason from a fixed list: left_company, long_leave, suspected_compromise,
--    policy_breach, duplicate_account, other. Re-enabling needs one too: returned,
--    issue_resolved, disabled_by_mistake, other. The code goes in the audit event's details
--    (reason_code, the approved field). An optional note of 1 to 500 characters is kept with the
--    account's status record (public.user_status_changes), never in the audit log.
-- 2. app.admin_set_user_status takes the reason and the note (the two-argument form is dropped).
--    A re-enable of a protected account carries both in its request, so they are recorded when
--    the second administrator approves. A containment disable is recorded as
--    suspected_compromise.
-- 3. app.list_user_status_changes(user) returns the record, notes included, only to a holder of
--    users.manage covering the person (D-06); acube_app.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up

CREATE TABLE user_status_changes (
  id                        uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                 uuid NOT NULL REFERENCES tenants (id),
  user_id                   uuid NOT NULL,
  status                    text NOT NULL CHECK (status IN ('active', 'disabled')),
  reason                    text NOT NULL,
  note                      text CHECK (note = pg_catalog.btrim(note) AND length(note) BETWEEN 1 AND 500),
  changed_by                uuid NOT NULL,
  changed_at                timestamptz NOT NULL DEFAULT now(),
  account_action_request_id uuid,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, changed_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, account_action_request_id) REFERENCES account_action_requests (tenant_id, id),
  CONSTRAINT user_status_changes_reason CHECK (
    (status = 'disabled' AND reason IN ('left_company', 'long_leave', 'suspected_compromise', 'policy_breach', 'duplicate_account', 'other'))
    OR (status = 'active' AND reason IN ('returned', 'issue_resolved', 'disabled_by_mistake', 'other')))
);
CREATE INDEX user_status_changes_user_idx ON user_status_changes (tenant_id, user_id, changed_at DESC);
SELECT app.apply_tenant_policy('user_status_changes');
COMMENT ON TABLE user_status_changes IS 'Why sign-in was disabled or enabled (owner decision D-06, KL-6, KL-74): the reason code (also in the audit details) and an optional note, which is never in the audit log. Written only by the owner-only status functions; read through app.list_user_status_changes by holders of users.manage covering the person.';

-- The reason and note of a status change are well formed for that status (D-06). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.status_change_ok(p_status text, p_change jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(
    pg_catalog.jsonb_typeof(p_change) = 'object'
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_change) k WHERE k NOT IN ('reason', 'note'))
    AND pg_catalog.jsonb_typeof(p_change -> 'reason') = 'string'
    AND ((p_status = 'disabled' AND p_change ->> 'reason' IN ('left_company', 'long_leave', 'suspected_compromise', 'policy_breach', 'duplicate_account', 'other'))
         OR (p_status = 'active' AND p_change ->> 'reason' IN ('returned', 'issue_resolved', 'disabled_by_mistake', 'other')))
    AND (p_change -> 'note' IS NULL OR pg_catalog.jsonb_typeof(p_change -> 'note') = 'null'
         OR (pg_catalog.jsonb_typeof(p_change -> 'note') = 'string' AND length(pg_catalog.btrim(p_change ->> 'note')) <= 500)),
    false)
$$;
-- +goose StatementEnd

-- The stored form: the reason, and the note trimmed (an empty note is none). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.status_change_clean(p_change jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('reason', p_change ->> 'reason',
           'note', NULLIF(pg_catalog.btrim(p_change ->> 'note'), '')))
$$;
-- +goose StatementEnd

-- Writes one status record (D-06). Internal.
-- +goose StatementBegin
CREATE FUNCTION app.record_status_change(p_tenant uuid, p_user uuid, p_status text, p_reason text, p_note text, p_by uuid, p_request uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  INSERT INTO public.user_status_changes (tenant_id, user_id, status, reason, note, changed_by, account_action_request_id)
  VALUES (p_tenant, p_user, p_status, p_reason, NULLIF(pg_catalog.btrim(p_note), ''), p_by, p_request)
$$;
-- +goose StatementEnd

-- Status changes (11.1, 11.8, 11.13) with the D-06 reason and note. The two-argument form is
-- dropped, so no caller can change a status without a reason.
DROP FUNCTION app.admin_set_user_status(uuid, text);
-- +goose StatementBegin
CREATE FUNCTION app.admin_set_user_status(p_user_id uuid, p_status text, p_reason text, p_note text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; tu record; ch jsonb := app.status_change_clean(pg_catalog.jsonb_build_object('reason', p_reason, 'note', p_note));
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('active', 'disabled') THEN
    RAISE EXCEPTION 'status must be active or disabled' USING ERRCODE = '22023';
  END IF;
  -- D-06: a reason from the fixed list for this status, and an optional note of 1 to 500 characters.
  IF NOT app.status_change_ok(p_status, pg_catalog.jsonb_build_object('reason', p_reason, 'note', p_note)) THEN
    RAISE EXCEPTION 'invalid reason or note' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('users.manage') OR tu.status = 'invited' THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF tu.id = b.user_id THEN
    RETURN app.record_refusal('admin_set_user_status', 'delegation_self', tu.id, NULL, NULL);
  END IF;
  IF NOT app.current_user_dominates(tu.id) THEN
    RETURN app.record_refusal('admin_set_user_status', 'not_dominant', tu.id, NULL, NULL);
  END IF;
  IF p_status = 'disabled' AND tu.status = 'active' AND NOT app.active_admin_remains(b.tenant_id, tu.id, NULL) THEN
    RETURN app.record_refusal('admin_set_user_status', 'delegation_last_admin', tu.id, NULL, NULL);
  END IF;
  IF tu.status = p_status THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  IF p_status = 'active' THEN
    RETURN app.start_account_action('admin_set_user_status', tu.id, 'reactivate', ch);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, tu.id) THEN
    RETURN app.record_refusal('admin_set_user_status', 'restricted_actor', tu.id, NULL, NULL);
  END IF;
  UPDATE public.users u SET status = 'disabled', disabled_at = now() WHERE u.tenant_id = b.tenant_id AND u.id = tu.id;
  UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = b.tenant_id AND x.user_id = tu.id AND x.revoked_at IS NULL;
  UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = b.tenant_id AND d.user_id = tu.id AND d.revoked_at IS NULL;
  PERFORM app.record_status_change(b.tenant_id, tu.id, 'disabled', ch ->> 'reason', ch ->> 'note', b.user_id, NULL);
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.disabled', 'user', tu.id, pg_catalog.jsonb_build_object('reason_code', ch ->> 'reason'));
  PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', NULL);
  RETURN ROW('done', NULL, tu.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd

-- Reactivation and containment record their reason (D-06).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.execute_account_action(p_tenant uuid, p_actor uuid, p_target uuid, p_action text, p_request uuid, p_change jsonb) RETURNS boolean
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
    -- D-06: the reason code goes in the audit details; the note only in the status record.
    PERFORM app.record_status_change(p_tenant, p_target, 'active', p_change ->> 'reason', p_change ->> 'note', p_actor, p_request);
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.enabled', 'user', p_target,
      pg_catalog.jsonb_build_object('reason_code', p_change ->> 'reason'));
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
    -- D-06: a containment disable is, by definition, for a suspected compromise (v16 11.17).
    PERFORM app.record_status_change(p_tenant, p_target, 'disabled', 'suspected_compromise', NULL, p_actor, p_request);
    PERFORM app.write_audit(p_tenant, 'user', p_actor, 'user.disabled', 'user', p_target,
      pg_catalog.jsonb_build_object('reason_code', 'suspected_compromise'));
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

-- The request: a reactivate names its reason (D-06).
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
                                   OR (p_action IN ('clear_protection', 'contain_disable', 'contain_revoke_sessions',
                                                    'contain_revoke_devices', 'reset_authenticator', 'unlink_google') AND p_change <> '{}'::jsonb)))
     -- D-06: re-enabling names its reason, with an optional note.
     OR (p_action = 'reactivate' AND NOT app.status_change_ok('active', p_change))
     -- D-03: an email change names exactly one well-formed address.
     OR (p_action = 'change_email' AND (p_change IS NULL OR (SELECT pg_catalog.array_agg(k) FROM pg_catalog.jsonb_object_keys(p_change) k) <> ARRAY['email']
                                        OR pg_catalog.jsonb_typeof(p_change -> 'email') <> 'string'
                                        OR NOT app.recovery_email_ok(pg_catalog.btrim(p_change ->> 'email')))) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'change_email' THEN
    p_change := pg_catalog.jsonb_build_object('email', pg_catalog.btrim(p_change ->> 'email'));
  ELSIF p_action = 'reactivate' THEN
    p_change := app.status_change_clean(p_change);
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

-- The status record of one person, newest first, notes included: only for a holder of
-- users.manage covering them (D-06). acube_app.
-- +goose StatementBegin
CREATE FUNCTION app.list_user_status_changes(p_user_id uuid)
RETURNS TABLE (id uuid, status text, reason text, note text, changed_by uuid, changed_by_name text, changed_at timestamptz, request_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id)
     OR NOT app.current_user_has_permission('users.manage') OR NOT app.current_user_covers_user('users.manage', p_user_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY
  SELECT c.id, c.status, c.reason, c.note, c.changed_by, w.display_name, c.changed_at, c.account_action_request_id
    FROM public.user_status_changes c
    JOIN public.users w ON w.tenant_id = c.tenant_id AND w.id = c.changed_by
   WHERE c.tenant_id = b.tenant_id AND c.user_id = p_user_id
   ORDER BY c.changed_at DESC, c.id DESC
   LIMIT 100;
END
$$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.status_change_ok(text, jsonb), app.status_change_clean(jsonb),
  app.record_status_change(uuid, uuid, text, text, text, uuid, uuid),
  app.admin_set_user_status(uuid, text, text, text), app.list_user_status_changes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_set_user_status(uuid, text, text, text), app.list_user_status_changes(uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00109 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.list_user_status_changes(uuid);
DROP FUNCTION app.admin_set_user_status(uuid, text, text, text);
-- +goose StatementBegin
CREATE FUNCTION app.admin_set_user_status(p_user_id uuid, p_status text) RETURNS app.action_outcome
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; tu record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('active', 'disabled') THEN
    RAISE EXCEPTION 'status must be active or disabled' USING ERRCODE = '22023';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT * INTO tu FROM public.users u WHERE u.tenant_id = b.tenant_id AND u.id = p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT app.current_user_has_permission('users.manage') OR tu.status = 'invited' THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF tu.id = b.user_id THEN
    RETURN app.record_refusal('admin_set_user_status', 'delegation_self', tu.id, NULL, NULL);
  END IF;
  IF NOT app.current_user_dominates(tu.id) THEN
    RETURN app.record_refusal('admin_set_user_status', 'not_dominant', tu.id, NULL, NULL);
  END IF;
  IF p_status = 'disabled' AND tu.status = 'active' AND NOT app.active_admin_remains(b.tenant_id, tu.id, NULL) THEN
    RETURN app.record_refusal('admin_set_user_status', 'delegation_last_admin', tu.id, NULL, NULL);
  END IF;
  IF tu.status = p_status THEN
    RETURN ROW('conflict', 'no_change', NULL)::app.action_outcome;
  END IF;
  IF p_status = 'active' THEN
    RETURN app.start_account_action('admin_set_user_status', tu.id, 'reactivate', NULL);
  END IF;
  IF app.is_restricted(b.tenant_id, b.user_id, tu.id) THEN
    RETURN app.record_refusal('admin_set_user_status', 'restricted_actor', tu.id, NULL, NULL);
  END IF;
  UPDATE public.users u SET status = 'disabled', disabled_at = now() WHERE u.tenant_id = b.tenant_id AND u.id = tu.id;
  UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = b.tenant_id AND x.user_id = tu.id AND x.revoked_at IS NULL;
  UPDATE public.trusted_devices d SET revoked_at = now() WHERE d.tenant_id = b.tenant_id AND d.user_id = tu.id AND d.revoked_at IS NULL;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.disabled', 'user', tu.id);
  PERFORM app.notify_admins(b.tenant_id, 'security.access_removed', NULL);
  RETURN ROW('done', NULL, tu.id)::app.action_outcome;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_set_user_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_set_user_status(uuid, text) TO acube_app;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.execute_account_action(p_tenant uuid, p_actor uuid, p_target uuid, p_action text, p_request uuid, p_change jsonb) RETURNS boolean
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
DROP FUNCTION app.record_status_change(uuid, uuid, text, text, text, uuid, uuid);
DROP FUNCTION app.status_change_clean(jsonb);
DROP FUNCTION app.status_change_ok(text, jsonb);
DROP TABLE user_status_changes;
