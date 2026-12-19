-- Z-07 (zero-open-items mandate; owner decision D-05, 2026-12-20; KL-10): branch-scoped first
-- invitations.
--
-- 1. app.admin_invite_employee(employee, expires): a holder of employees.invitations.create whose
--    scope covers the employee's branch sends that employee's first invitation. It is tied to the
--    existing record: the account is created with the record's work email and name, linked to
--    the record, and starts with the Employee role only, scoped to the employee's branch. The
--    role is granted only while it is basic (no sensitive use code and no may-assign right);
--    otherwise the account starts with no role and more access follows the role rules.
--    user.invited records the employee; the grant is audited as user.role_granted.
-- 2. app.employee_invitation_branch(tenant, employee): the branch of the employee's current
--    position or, for a joiner whose first position has not started, of their first position.
--    Re-issuing an invitation (admin_issue_invitation for an invited user) uses it too, so branch
--    HR can also re-send a future joiner's invitation. A re-send to an invitee holding only the
--    basic Employee role needs no dominance (app.holds_only_basic_employee_role).
-- 3. admin_issue_invitation with no user (a free-standing account) stays with all-branch holders.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up

-- +goose StatementBegin
CREATE FUNCTION app.employee_invitation_branch(p_tenant uuid, p_employee uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.branch_id FROM public.employee_positions p
   WHERE p.tenant_id = p_tenant AND p.employee_id = p_employee
     AND (p.effective_to IS NULL OR p.effective_to > app.company_today(p_tenant))
   ORDER BY (p.effective_from <= app.company_today(p_tenant)) DESC, p.effective_from
   LIMIT 1
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.employee_invitation_branch(uuid, uuid) IS 'The branch an invitation for this employee is scoped by (D-05): the current position''s, else the first upcoming position''s; null with neither. Owner only.';

-- Whether a user's only grants are the company's basic Employee role (system role, no sensitive
-- use code, no may-assign right): the access a first invitation gives (D-05). Owner only.
-- +goose StatementBegin
CREATE FUNCTION app.holds_only_basic_employee_role(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
     WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user
       AND (r.key <> 'employee' OR NOT r.is_system
            OR EXISTS (SELECT 1 FROM public.role_permissions rp JOIN app.permission_codes pc ON pc.code = rp.permission_code
                        WHERE rp.tenant_id = r.tenant_id AND rp.role_id = r.id AND (rp.grant_kind = 'may_assign' OR pc.sensitive))))
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_issue_invitation(p_user_id uuid, p_email text, p_display_name text, p_expires_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; u record; em text; dn text; uid uuid; created boolean := false;
        ids uuid[]; exps timestamptz[]; tok text; inv uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  IF NOT app.current_user_has_permission('employees.invitations.create') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_expires_at IS NULL OR p_expires_at <= now()
     OR p_expires_at > now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds')) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;
  em := pg_catalog.btrim(p_email);
  dn := pg_catalog.btrim(p_display_name);

  IF p_user_id IS NULL THEN
    -- A free-standing account (no employee record) stays with all-branch holders (D-05).
    IF NOT app.current_user_code_covers('employees.invitations.create', NULL) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    IF em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'
       OR dn IS NULL OR pg_catalog.length(dn) NOT BETWEEN 1 AND 200 OR dn ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
    END IF;
    BEGIN
      INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (b.tenant_id, em, dn, 'invited') RETURNING id INTO uid;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END;
    created := true;
  ELSE
    SELECT x.id, x.email, x.display_name, x.status INTO u FROM public.users x
     WHERE x.tenant_id = b.tenant_id AND x.id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR u.status <> 'invited'
       OR NOT app.current_user_code_covers('employees.invitations.create',
                                           app.employee_invitation_branch(b.tenant_id, (SELECT e.id FROM public.employees e
                                                                                         WHERE e.tenant_id = b.tenant_id AND e.user_id = u.id))) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    IF (p_email IS NOT NULL AND pg_catalog.lower(em) IS DISTINCT FROM pg_catalog.lower(u.email))
       OR (p_display_name IS NOT NULL AND dn IS DISTINCT FROM u.display_name) THEN
      RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
    END IF;
    -- D-05: an invitee holding only the basic Employee role, as a first invitation creates it,
    -- needs no dominance: the inviter could have created exactly that account.
    IF NOT (app.current_user_dominates(u.id) OR app.holds_only_basic_employee_role(b.tenant_id, u.id))
       OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = u.id
                     AND ur.provenance IN ('bootstrap_first_admin', 'bootstrap_second_admin'))
       OR EXISTS (SELECT 1 FROM public.second_admin_requests r WHERE r.tenant_id = b.tenant_id AND r.recipient_user_id = u.id) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    uid := u.id;
    SELECT pg_catalog.array_agg(s.id ORDER BY s.id), pg_catalog.array_agg(s.expires_at ORDER BY s.id) INTO ids, exps
      FROM (SELECT i.id, i.expires_at FROM public.invitations i
             WHERE i.tenant_id = b.tenant_id AND i.user_id = uid AND i.accepted_at IS NULL AND i.revoked_at IS NULL
             FOR UPDATE) s;
    IF ids IS NOT NULL THEN
      UPDATE public.invitations i SET revoked_at = now() WHERE i.tenant_id = b.tenant_id AND i.id = ANY (ids);
      PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.invitation_revoked', 'user', uid,
        pg_catalog.jsonb_build_object('invitation_ids', pg_catalog.to_jsonb(ids), 'cause', 'reissue', 'expires_at', pg_catalog.to_jsonb(exps)));
    END IF;
  END IF;

  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (b.tenant_id, uid, app.token_hash(tok), b.user_id, p_expires_at) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (b.tenant_id, uid, 'invitation', app.mailer_encrypt(tok));
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.invited', 'user', uid,
    pg_catalog.jsonb_build_object('invitation_id', inv, 'expires_at', p_expires_at, 'account_created', created));
  RETURN inv;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.admin_invite_employee(p_employee_id uuid, p_expires_at timestamptz) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; e record; br uuid; em text; dn text; uid uuid; tok text; inv uuid; er uuid; gid uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  IF NOT app.current_user_has_permission('employees.invitations.create') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_expires_at IS NULL OR p_expires_at <= now()
     OR p_expires_at > now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds')) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;
  SELECT x.id, x.user_id, x.work_email, coalesce(NULLIF(pg_catalog.btrim(x.preferred_name), ''), x.first_name || ' ' || x.last_name) AS name
    INTO e FROM public.employees x WHERE x.tenant_id = b.tenant_id AND x.id = p_employee_id FOR NO KEY UPDATE;
  br := app.employee_invitation_branch(b.tenant_id, e.id);
  -- D-05: the inviter's scope covers the employee's branch; only a first invitation here.
  IF e.id IS NULL OR e.user_id IS NOT NULL OR NOT app.current_user_code_covers('employees.invitations.create', br) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  em := pg_catalog.btrim(e.work_email);
  dn := pg_catalog.btrim(e.name);
  IF em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'
     OR dn IS NULL OR pg_catalog.length(dn) NOT BETWEEN 1 AND 200 OR dn ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  BEGIN
    INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (b.tenant_id, em, dn, 'invited') RETURNING id INTO uid;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END;
  UPDATE public.employees x SET user_id = uid WHERE x.tenant_id = b.tenant_id AND x.id = e.id;

  -- D-05: the Employee role only, scoped to the employee's branch, while it is basic.
  SELECT r.id INTO er FROM public.roles r WHERE r.tenant_id = b.tenant_id AND r.key = 'employee' AND r.is_system;
  IF er IS NOT NULL AND br IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.role_permissions rp JOIN app.permission_codes pc ON pc.code = rp.permission_code
                      WHERE rp.tenant_id = b.tenant_id AND rp.role_id = er AND (rp.grant_kind = 'may_assign' OR pc.sensitive)) THEN
    gid := app.create_grant(b.tenant_id, uid, er, false, ARRAY[br], b.user_id, NULL, NULL);
    PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.role_granted', 'user', uid, app.grant_audit_details(gid, NULL));
  END IF;

  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (b.tenant_id, uid, app.token_hash(tok), b.user_id, p_expires_at) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (b.tenant_id, uid, 'invitation', app.mailer_encrypt(tok));
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.invited', 'user', uid,
    pg_catalog.jsonb_build_object('invitation_id', inv, 'expires_at', p_expires_at, 'account_created', true, 'employee_id', e.id));
  RETURN inv;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.admin_invite_employee(uuid, timestamptz) IS 'An employee''s first invitation (D-05, KL-10): employees.invitations.create covering the employee''s branch; the record''s work email and name; linked to the record; the Employee role only, branch-scoped, while it is basic. acube_app.';

-- Whether the caller may invite this employee of their company (D-05), for the API's 404 before
-- it reads the record. acube_app.
-- +goose StatementBegin
CREATE FUNCTION app.current_user_may_invite_employee(p_employee_id uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid := app.current_tenant_id();
BEGIN
  IF app.current_user_id() IS NULL OR t IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN app.current_user_has_permission('employees.invitations.create')
     AND EXISTS (SELECT 1 FROM public.employees e WHERE e.tenant_id = t AND e.id = p_employee_id)
     AND app.current_user_code_covers('employees.invitations.create', app.employee_invitation_branch(t, p_employee_id));
END
$$;
-- +goose StatementEnd

REVOKE EXECUTE ON FUNCTION app.employee_invitation_branch(uuid, uuid), app.holds_only_basic_employee_role(uuid, uuid), app.admin_invite_employee(uuid, timestamptz),
  app.current_user_may_invite_employee(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_invite_employee(uuid, timestamptz), app.current_user_may_invite_employee(uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00110 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.admin_invite_employee(uuid, timestamptz);
DROP FUNCTION app.current_user_may_invite_employee(uuid);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.admin_issue_invitation(p_user_id uuid, p_email text, p_display_name text, p_expires_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE b record; u record; em text; dn text; uid uuid; created boolean := false;
        ids uuid[]; exps timestamptz[]; tok text; inv uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  IF NOT app.current_user_has_permission('employees.invitations.create') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_expires_at IS NULL OR p_expires_at <= now()
     OR p_expires_at > now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds')) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;
  em := pg_catalog.btrim(p_email);
  dn := pg_catalog.btrim(p_display_name);

  IF p_user_id IS NULL THEN
    IF NOT app.current_user_code_covers('employees.invitations.create', NULL) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    IF em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'
       OR dn IS NULL OR pg_catalog.length(dn) NOT BETWEEN 1 AND 200 OR dn ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
    END IF;
    BEGIN
      INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (b.tenant_id, em, dn, 'invited') RETURNING id INTO uid;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END;
    created := true;
  ELSE
    SELECT x.id, x.email, x.display_name, x.status INTO u FROM public.users x
     WHERE x.tenant_id = b.tenant_id AND x.id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR u.status <> 'invited'
       OR NOT app.current_user_code_covers('employees.invitations.create', app.user_employee_branch(b.tenant_id, u.id)) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    IF (p_email IS NOT NULL AND pg_catalog.lower(em) IS DISTINCT FROM pg_catalog.lower(u.email))
       OR (p_display_name IS NOT NULL AND dn IS DISTINCT FROM u.display_name) THEN
      RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
    END IF;
    IF NOT app.current_user_dominates(u.id)
       OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.tenant_id = b.tenant_id AND ur.user_id = u.id
                     AND ur.provenance IN ('bootstrap_first_admin', 'bootstrap_second_admin'))
       OR EXISTS (SELECT 1 FROM public.second_admin_requests r WHERE r.tenant_id = b.tenant_id AND r.recipient_user_id = u.id) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    uid := u.id;
    SELECT pg_catalog.array_agg(s.id ORDER BY s.id), pg_catalog.array_agg(s.expires_at ORDER BY s.id) INTO ids, exps
      FROM (SELECT i.id, i.expires_at FROM public.invitations i
             WHERE i.tenant_id = b.tenant_id AND i.user_id = uid AND i.accepted_at IS NULL AND i.revoked_at IS NULL
             FOR UPDATE) s;
    IF ids IS NOT NULL THEN
      UPDATE public.invitations i SET revoked_at = now() WHERE i.tenant_id = b.tenant_id AND i.id = ANY (ids);
      PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.invitation_revoked', 'user', uid,
        pg_catalog.jsonb_build_object('invitation_ids', pg_catalog.to_jsonb(ids), 'cause', 'reissue', 'expires_at', pg_catalog.to_jsonb(exps)));
    END IF;
  END IF;

  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (b.tenant_id, uid, app.token_hash(tok), b.user_id, p_expires_at) RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (b.tenant_id, uid, 'invitation', app.mailer_encrypt(tok));
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'user.invited', 'user', uid,
    pg_catalog.jsonb_build_object('invitation_id', inv, 'expires_at', p_expires_at, 'account_created', created));
  RETURN inv;
END
$function$;
-- +goose StatementEnd
DROP FUNCTION app.employee_invitation_branch(uuid, uuid);
DROP FUNCTION app.holds_only_basic_employee_role(uuid, uuid);
