-- +goose Up
-- Z-27f (owner decision D-14 (3); KL-111, AUTH-013): former-employee access. Sign-in still ends
-- on the last working day (00055). Afterwards HR may invite the person, at their personal email,
-- to read their own payslips, tax declaration and proofs, exit, letters and settlement
-- statement, for a limited time from the last working day (12 months by default, an exit
-- setting) and closing by itself. The API refuses every other operation to such a session
-- (authn.FormerAllowed); this migration records the access and marks the session.
--   1. exit_settings.former_access_months: how long the access lasts (null: D-14's 12 months).
--   2. former_employee_access: each access HR gave, and its end.
--   3. app.employee_access_ended (the AUTH-013 test of 00055) and app.former_access_open.
--   4. app.user_access_ended: an open former access keeps sign-in open.
--   5. app.bound_session_former(): whether the bound session is a former employee's.
--   6. app.admin_grant_former_access and app.admin_end_former_access, audited.

-- 1.
ALTER TABLE exit_settings
  ADD COLUMN former_access_months integer CONSTRAINT exit_settings_former_access_months
    CHECK (former_access_months IS NULL OR former_access_months BETWEEN 1 AND 24);
COMMENT ON COLUMN exit_settings.former_access_months IS 'How long a former employee''s read-only access lasts after the last working day (Z-27f, D-14 (3)); null keeps the 12 months of D-14.';
GRANT INSERT (former_access_months), UPDATE (former_access_months) ON exit_settings TO acube_app;

-- 2.
CREATE TABLE former_employee_access (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  exit_case_id  uuid NOT NULL,
  employee_id   uuid NOT NULL,
  user_id       uuid NOT NULL,
  invitation_id uuid NOT NULL,
  granted_by    uuid NOT NULL,
  granted_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  ended_at      timestamptz,
  ended_by      uuid,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, exit_case_id) REFERENCES exit_cases (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, invitation_id) REFERENCES invitations (tenant_id, id),
  FOREIGN KEY (tenant_id, granted_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, ended_by) REFERENCES users (tenant_id, id),
  CONSTRAINT former_employee_access_window CHECK (expires_at > granted_at),
  CONSTRAINT former_employee_access_end CHECK (ended_at IS NULL OR ended_at >= granted_at)
);
COMMENT ON TABLE former_employee_access IS 'A former employee''s read-only access HR gave after the last working day (Z-27f, D-14 (3)): open until expires_at unless ended earlier (ended_by null when a later grant replaced it or the person''s sign-in was ended by the system). Written by definer functions only.';
CREATE UNIQUE INDEX former_employee_access_one_open ON former_employee_access (tenant_id, employee_id) WHERE ended_at IS NULL;
CREATE INDEX former_employee_access_user_idx ON former_employee_access (tenant_id, user_id) WHERE ended_at IS NULL;
SELECT app.apply_tenant_policy('former_employee_access');
REVOKE ALL ON former_employee_access FROM acube_app;
GRANT SELECT ON former_employee_access TO acube_app;

INSERT INTO app.database_audit_actions (action) VALUES ('exit.former_access_granted'), ('exit.former_access_ended');

-- 3. The AUTH-013 test of 00055, unchanged: the employee record is exited, or its exit date
-- (the final last working day) has ended in the company's time zone. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.employee_access_ended(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees e JOIN public.tenants t ON t.id = e.tenant_id
                  WHERE e.tenant_id = p_tenant AND e.user_id = p_user
                    AND (e.status = 'exited'
                         OR (e.exit_date IS NOT NULL AND now() >= ((e.exit_date + 1)::timestamp AT TIME ZONE t.timezone))))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_access_ended(uuid, uuid) FROM PUBLIC;

-- Whether HR's former-employee access for the user is open now. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.former_access_open(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.former_employee_access a
                  WHERE a.tenant_id = p_tenant AND a.user_id = p_user AND a.ended_at IS NULL AND a.expires_at > now())
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.former_access_open(uuid, uuid) FROM PUBLIC;

-- 4. Sign-in (auth_sign_in) and binding (bind_session) ask this; an open former access keeps
-- them open after the last working day, and its end closes them again.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.user_access_ended(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.employee_access_ended(p_tenant, p_user) AND NOT app.former_access_open(p_tenant, p_user)
$$;
-- +goose StatementEnd

-- 5. The API reads this beside bind_session: a session that binds although the employee's
-- access ended is a former employee's (the access is open, or binding would have failed).
-- VOLATILE on purpose: read in the same statement as bind_session, it must see the binding that
-- bind_session wrote, which a STABLE function (the statement's snapshot) would not.
-- +goose StatementBegin
CREATE FUNCTION app.bound_session_former() RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((SELECT app.employee_access_ended(b.tenant_id, b.user_id) FROM app.current_binding() b), false)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_session_former() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_session_former() TO acube_app;

-- 6. HR (exits.manage covering the employee, never their own exit) invites the former employee
-- at their personal email once the last working day of a confirmed exit has ended. The account
-- keeps its records but starts again: the sign-in email becomes the personal one, the password,
-- authenticator, recovery codes and Google link are removed, sessions and trusted devices end,
-- and an invitation to set a password goes to the new address. The access lasts until the
-- months set after the last working day; a second grant replaces the first within the same
-- window. Refusals: ACB04 (not permitted, or the email belongs to another account), 55000 (the
-- last working day has not ended, or the window has passed), 22023 (an invalid email), ACB02
-- (no mailer key). Returns the access's id. acube_app.
-- +goose StatementBegin
CREATE FUNCTION app.admin_grant_former_access(p_exit uuid, p_email text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; x record; e record; em text; uid uuid; tok text; inv uuid; exp timestamptz; aid uuid; months integer; n integer;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT c.id, c.employee_id, c.status INTO x FROM public.exit_cases c WHERE c.tenant_id = b.tenant_id AND c.id = p_exit FOR UPDATE;
  IF x.id IS NULL OR app.bound_user_is_employee(x.employee_id) OR NOT app.bound_user_covers_employee('exits.manage', x.employee_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  em := pg_catalog.btrim(p_email);
  IF em IS NULL OR pg_catalog.length(em) > 320 OR em !~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$' THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  SELECT y.id, y.user_id, y.exit_date, t.timezone,
         coalesce(NULLIF(pg_catalog.btrim(y.preferred_name), ''), y.first_name || ' ' || y.last_name) AS name
    INTO e FROM public.employees y JOIN public.tenants t ON t.id = y.tenant_id
   WHERE y.tenant_id = b.tenant_id AND y.id = x.employee_id FOR NO KEY UPDATE OF y;
  IF x.status NOT IN ('confirmed', 'clearing', 'settling', 'settled', 'closed') OR e.exit_date IS NULL
     OR now() < ((e.exit_date + 1)::timestamp AT TIME ZONE e.timezone) THEN
    RAISE EXCEPTION 'the last working day has not ended' USING ERRCODE = '55000';
  END IF;
  SELECT s.former_access_months INTO months FROM public.exit_settings s WHERE s.tenant_id = b.tenant_id;
  exp := ((e.exit_date + 1)::timestamp AT TIME ZONE e.timezone) + pg_catalog.make_interval(months => coalesce(months, 12));
  IF exp <= now() THEN
    RAISE EXCEPTION 'the access window has passed' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RAISE EXCEPTION 'mailer key is not configured' USING ERRCODE = 'ACB02';
  END IF;
  -- A second grant replaces the open one.
  UPDATE public.former_employee_access a SET ended_at = now()
   WHERE a.tenant_id = b.tenant_id AND a.employee_id = e.id AND a.ended_at IS NULL;
  IF e.user_id IS NULL THEN
    -- Never signed in: an account for the personal email, linked to the record, with no role.
    BEGIN
      INSERT INTO public.users (tenant_id, email, display_name, status) VALUES (b.tenant_id, em, pg_catalog.left(pg_catalog.btrim(e.name), 200), 'invited')
      RETURNING id INTO uid;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END;
    UPDATE public.employees y SET user_id = uid WHERE y.tenant_id = b.tenant_id AND y.id = e.id;
  ELSE
    uid := e.user_id;
    IF EXISTS (SELECT 1 FROM public.users u WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(em)
                AND NOT (u.tenant_id = b.tenant_id AND u.id = uid)) THEN
      RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
    END IF;
    PERFORM app.bump_credential_epoch(b.tenant_id, uid);
    UPDATE public.users u SET email = em, status = 'invited', disabled_at = NULL WHERE u.tenant_id = b.tenant_id AND u.id = uid;
    DELETE FROM public.password_credentials c WHERE c.tenant_id = b.tenant_id AND c.user_id = uid;
    DELETE FROM public.mfa_recovery_codes c WHERE c.tenant_id = b.tenant_id AND c.user_id = uid;
    DELETE FROM public.mfa_totp_factors m WHERE m.tenant_id = b.tenant_id AND m.user_id = uid;
    DELETE FROM public.external_identities i WHERE i.tenant_id = b.tenant_id AND i.user_id = uid;
    UPDATE public.password_reset_tokens k SET used_at = now() WHERE k.tenant_id = b.tenant_id AND k.user_id = uid AND k.used_at IS NULL;
    PERFORM app.end_recovered_access(b.tenant_id, uid);
    UPDATE public.invitations i SET revoked_at = now()
     WHERE i.tenant_id = b.tenant_id AND i.user_id = uid AND i.accepted_at IS NULL AND i.revoked_at IS NULL;
  END IF;
  tok := app.new_token();
  INSERT INTO public.invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at)
  VALUES (b.tenant_id, uid, app.token_hash(tok), b.user_id,
          least(exp, now() + pg_catalog.make_interval(secs => app.require_parameter('invitation_max_seconds'))))
  RETURNING id INTO inv;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES (b.tenant_id, uid, 'invitation', app.mailer_encrypt(tok));
  INSERT INTO public.former_employee_access (tenant_id, exit_case_id, employee_id, user_id, invitation_id, granted_by, expires_at)
  VALUES (b.tenant_id, x.id, e.id, uid, inv, b.user_id, exp) RETURNING id INTO aid;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'exit.former_access_granted', 'exit_case', x.id,
    pg_catalog.jsonb_build_object('access_id', aid, 'user_id', uid, 'invitation_id', inv, 'expires_at', exp));
  RETURN aid;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_grant_former_access(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_grant_former_access(uuid, text) TO acube_app;

-- HR ends an open former access early: the person's sessions and open invitation end too.
-- Returns whether an access was open. acube_app.
-- +goose StatementBegin
CREATE FUNCTION app.admin_end_former_access(p_exit uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; x record; a record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  PERFORM app.lock_company_for_change(b.tenant_id);
  SELECT c.id, c.employee_id INTO x FROM public.exit_cases c WHERE c.tenant_id = b.tenant_id AND c.id = p_exit;
  IF x.id IS NULL OR app.bound_user_is_employee(x.employee_id) OR NOT app.bound_user_covers_employee('exits.manage', x.employee_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  UPDATE public.former_employee_access f SET ended_at = now(), ended_by = b.user_id
   WHERE f.tenant_id = b.tenant_id AND f.employee_id = x.employee_id AND f.ended_at IS NULL
  RETURNING f.id, f.user_id, f.invitation_id INTO a;
  IF a.id IS NULL THEN
    RETURN false;
  END IF;
  PERFORM app.end_recovered_access(b.tenant_id, a.user_id);
  UPDATE public.invitations i SET revoked_at = now()
   WHERE i.tenant_id = b.tenant_id AND i.id = a.invitation_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'exit.former_access_ended', 'exit_case', x.id,
    pg_catalog.jsonb_build_object('access_id', a.id, 'user_id', a.user_id));
  RETURN true;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.admin_end_former_access(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.admin_end_former_access(uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00154 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.admin_end_former_access(uuid);
DROP FUNCTION app.admin_grant_former_access(uuid, text);
DROP FUNCTION app.bound_session_former();
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.user_access_ended(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees e JOIN public.tenants t ON t.id = e.tenant_id
                  WHERE e.tenant_id = p_tenant AND e.user_id = p_user
                    AND (e.status = 'exited'
                         OR (e.exit_date IS NOT NULL AND now() >= ((e.exit_date + 1)::timestamp AT TIME ZONE t.timezone))))
$$;
-- +goose StatementEnd
DROP FUNCTION app.former_access_open(uuid, uuid);
DROP FUNCTION app.employee_access_ended(uuid, uuid);
DELETE FROM app.database_audit_actions WHERE action IN ('exit.former_access_granted', 'exit.former_access_ended');
DROP TABLE former_employee_access;
ALTER TABLE exit_settings DROP COLUMN former_access_months;
