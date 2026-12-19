-- +goose Up
-- Z-09c1 (owner decision D-08, 2026-12-20; KL-27): the security alerts. Each threshold is a
-- platform setting in app.security_parameters (installed with the owner's approval); a missing one
-- turns its alert off. An alert carries no secret or personal data: what happened, in which
-- company, how many and where to look.
-- * Lock starts (password, re-authentication or two-step) in one company reaching alert_lockouts
--   within alert_lockout_minutes: the company's admins, in the app and by email (mandatory).
-- * Every platform admin lock start (password or two-step): the platform log.
-- * A person's exports past alert_daily_exports in a company day: the company's admins.
-- * Authorization refusals (the API reports them) by one user or from one address reaching
--   alert_denials within alert_denial_minutes: the company's admins.
-- * Unknown-account sign-ins from one address reaching alert_unknown_sign_ins within
--   alert_unknown_minutes: the platform log.
-- * Every tenant-binding refusal (the API reports it): the platform log, urgent.
-- Platform alerts are platform_audit_events rows, action platform.security_alert, with no
-- platform user; the platform console shows them. Signals are kept a day; addresses are hashed.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

CREATE TABLE app.security_signals (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('lockout', 'denial_user', 'denial_address', 'unknown_sign_in')),
  tenant_id   uuid REFERENCES public.tenants (id) ON DELETE CASCADE,
  subject     text NOT NULL CHECK (length(subject) <= 100),
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_signals_window_idx ON app.security_signals (kind, tenant_id, subject, occurred_at);
CREATE INDEX security_signals_time_idx ON app.security_signals (occurred_at);
COMMENT ON TABLE app.security_signals IS 'Z-09c (D-08): recent security events counted for the alerts; kept one day; addresses as sha256 hex. Internal.';
REVOKE ALL ON app.security_signals FROM PUBLIC;

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (64, 'security.lockouts_alert', 'system', 'Several people were locked out after failed sign-ins', '/audit', true, true, 'Security', 'Many sign-in lockouts',
     'When many accounts in the company are locked after failed sign-ins in a short time',
     'Several people in {company} were locked out', 'Hi {first_name}, several people in {company} were locked out after failed sign-ins in a short time. Check the audit log.'),
  (65, 'security.denials_alert', 'system', 'Repeated attempts to open pages without access', '/audit', true, true, 'Security', 'Repeated refused access',
     'When one person or address is refused access many times in a short time',
     'Repeated refused access in {company}', 'Hi {first_name}, someone in {company} was refused access many times in a short time. Check the audit log.'),
  (66, 'security.exports_alert', 'system', 'Someone made more exports than usual today', '/audit', true, true, 'Security', 'Unusual exports',
     'When one person makes more exports in a day than the platform''s alert level',
     'Unusual exports in {company}', 'Hi {first_name}, someone in {company} made more data exports today than usual. Check the audit log.');

-- The body of app.notify for a company named by the caller, for alerts raised without a bound
-- session (sign-in, triggers). Internal: owner-only, no runtime grant.
-- +goose StatementBegin
CREATE FUNCTION app.notify_in(p_tenant uuid, p_type text, p_users uuid[], p_employees uuid[], p_params jsonb, p_email boolean) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := p_tenant;
  t record; k text; v text; r record;
  v_title text; v_id uuid; v_n integer := 0; v_why text;
  v_company text; v_key boolean; v_subject text; v_intro text; v_first text; v_ok boolean;
  v_company_on boolean; v_template_on boolean; v_sending boolean;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'no company' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO t FROM app.notification_types nt WHERE nt.notification_type = p_type;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown notification type' USING ERRCODE = '22023';
  END IF;
  v_title := t.title;
  FOR k, v IN SELECT e.key, e.value FROM pg_catalog.jsonb_each_text(coalesce(p_params, '{}'::jsonb)) e LOOP
    v_ok := CASE k
         WHEN 'month' THEN v ~ '^(January|February|March|April|May|June|July|August|September|October|November|December) [0-9]{4}$'
         WHEN 'date' THEN v ~ '^[0-9]{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4}$'
         WHEN 'year' THEN v ~ '^[0-9]{4}$'
         WHEN 'ticket' THEN v ~ '^HD-[0-9]{4}-[0-9]{4,9}$'
         ELSE false END;
    IF v IS NULL OR NOT coalesce(v_ok, false) OR strpos(v_title, '{' || k || '}') = 0 THEN
      RAISE EXCEPTION 'notification parameter not allowed' USING ERRCODE = '22023';
    END IF;
    v_title := replace(v_title, '{' || k || '}', v);
  END LOOP;
  IF v_title ~ '[{}]' THEN
    RAISE EXCEPTION 'notification parameter missing' USING ERRCODE = '22023';
  END IF;
  SELECT x.name INTO v_company FROM public.tenants x WHERE x.id = v_tenant;
  v_key := EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active');
  -- IMP-172: the company's sending switch (off by default).
  v_sending := coalesce((SELECT s.sending_enabled FROM public.email_sender_settings s WHERE s.tenant_id = v_tenant), false);
  v_company_on := coalesce((SELECT CASE t.category WHEN 'approvals' THEN s.approvals_email WHEN 'payroll' THEN s.payroll_email
                              WHEN 'system' THEN s.system_email WHEN 'announcements' THEN s.announcements_email ELSE s.helpdesk_email END
                              FROM public.notification_settings s WHERE s.tenant_id = v_tenant), true);
  v_template_on := NOT EXISTS (SELECT 1 FROM public.notification_templates x WHERE x.tenant_id = v_tenant AND x.notification_type = p_type AND NOT x.enabled);
  FOR r IN
    SELECT u.id, coalesce((SELECT coalesce(nullif(btrim(e.preferred_name), ''), e.first_name) FROM public.employees e
                             WHERE e.tenant_id = u.tenant_id AND e.user_id = u.id ORDER BY e.joining_date DESC LIMIT 1),
                          split_part(btrim(u.display_name), ' ', 1)) AS first_name
      FROM public.users u
     WHERE u.tenant_id = v_tenant AND u.status = 'active'
       AND (u.id = ANY (coalesce(p_users, '{}'::uuid[]))
            OR u.id IN (SELECT e.user_id FROM public.employees e
                         WHERE e.tenant_id = v_tenant AND e.id = ANY (coalesce(p_employees, '{}'::uuid[])) AND e.user_id IS NOT NULL))
     ORDER BY u.id
  LOOP
    INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path)
    VALUES (v_tenant, r.id, p_type, t.category, v_title, t.link_path) RETURNING id INTO v_id;
    v_n := v_n + 1;
    -- A mandatory email goes whether or not the caller asked for it (Codex review).
    IF NOT t.email OR (NOT coalesce(p_email, false) AND NOT t.mandatory) THEN
      CONTINUE;
    END IF;
    v_why := NULL;
    IF NOT t.mandatory THEN
      IF NOT v_company_on THEN
        v_why := 'company_switch';
      ELSIF NOT v_template_on THEN
        v_why := 'template_switch';
      ELSIF EXISTS (SELECT 1 FROM public.notification_preferences x WHERE x.tenant_id = v_tenant AND x.user_id = r.id
                       AND x.category = t.category AND NOT x.email_enabled) THEN
        v_why := 'preference';
      END IF;
    END IF;
    IF v_why IS NULL AND NOT v_key THEN
      v_why := 'not_configured';
    ELSIF v_why IS NULL AND NOT v_sending THEN
      v_why := 'sending_off';
    END IF;
    IF v_why IS NOT NULL THEN
      INSERT INTO public.notification_deliveries (tenant_id, notification_id, channel, status, last_error)
      VALUES (v_tenant, v_id, 'email', 'suppressed', v_why);
      CONTINUE;
    END IF;
    SELECT coalesce(x.subject, t.default_subject), coalesce(x.intro, t.default_intro) INTO v_subject, v_intro
      FROM (SELECT 1) one LEFT JOIN public.notification_templates x ON x.tenant_id = v_tenant AND x.notification_type = p_type;
    v_first := coalesce(r.first_name, '');
    v_subject := replace(replace(replace(v_subject, '{first_name}', v_first), '{company}', v_company), '{link}', t.link_path);
    v_intro := replace(replace(replace(v_intro, '{first_name}', v_first), '{company}', v_company), '{link}', t.link_path);
    v_subject := regexp_replace(v_subject, '[\r\n\t]+', ' ', 'g');
    INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
    VALUES (v_tenant, r.id, 'notification',
            app.mailer_encrypt(pg_catalog.jsonb_build_object('subject', v_subject, 'intro', v_intro, 'title', v_title, 'link', t.link_path)::text),
            'notification', v_id);
    INSERT INTO public.notification_deliveries (tenant_id, notification_id, channel, status)
    VALUES (v_tenant, v_id, 'email', 'queued');
  END LOOP;
  RETURN v_n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.notify_in(uuid, text, uuid[], uuid[], jsonb, boolean) FROM PUBLIC;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.notify(p_type text, p_users uuid[], p_employees uuid[], p_params jsonb, p_email boolean) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_tenant_id() IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'no bound session' USING ERRCODE = '42501';
  END IF;
  RETURN app.notify_in(app.current_tenant_id(), p_type, p_users, p_employees, p_params, p_email);
END
$$;
-- +goose StatementEnd

-- A threshold, or NULL when it is not installed (the alert is off).
-- +goose StatementBegin
CREATE FUNCTION app.alert_parameter(p_key text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT p.value FROM app.security_parameters p WHERE p.key = p_key $$;
-- +goose StatementEnd

-- Records a signal and returns how many of its kind and subject fall in the window.
-- +goose StatementBegin
CREATE FUNCTION app.record_signal(p_kind text, p_tenant uuid, p_subject text, p_minutes integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer;
BEGIN
  DELETE FROM app.security_signals s WHERE s.occurred_at < now() - interval '1 day';
  INSERT INTO app.security_signals (kind, tenant_id, subject) VALUES (p_kind, p_tenant, p_subject);
  IF p_minutes IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT pg_catalog.count(*) INTO n FROM app.security_signals s
   WHERE s.kind = p_kind AND s.tenant_id IS NOT DISTINCT FROM p_tenant AND s.subject = p_subject
     AND s.occurred_at > now() - pg_catalog.make_interval(mins => p_minutes);
  RETURN n;
END
$$;
-- +goose StatementEnd

-- The company's active admins, in the app and by email.
-- +goose StatementBegin
CREATE FUNCTION app.alert_admins(p_tenant uuid, p_type text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE admins uuid[];
BEGIN
  SELECT pg_catalog.array_agg(u.id) INTO admins FROM public.users u
   WHERE u.tenant_id = p_tenant AND u.status = 'active' AND app.is_admin_equivalent(u.id);
  IF admins IS NOT NULL THEN
    PERFORM app.notify_in(p_tenant, p_type, admins, NULL, '{}'::jsonb, true);
  END IF;
END
$$;
-- +goose StatementEnd

-- A platform alert: the platform log, no platform user, never a person or an address.
-- +goose StatementBegin
CREATE FUNCTION app.alert_platform(p_kind text, p_tenant uuid, p_count integer, p_minutes integer, p_urgent boolean) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.write_platform_audit(NULL, 'platform.security_alert', p_tenant,
    pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('kind', p_kind, 'count', p_count, 'minutes', p_minutes, 'urgent', p_urgent)))
$$;
-- +goose StatementEnd

-- A company lock start: counted per company; the alert fires as the count reaches the threshold.
-- +goose StatementBegin
CREATE FUNCTION app.tenant_lock_started() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer; lim integer := app.alert_parameter('alert_lockouts'); mins integer := app.alert_parameter('alert_lockout_minutes');
BEGIN
  IF NEW.locked_until IS NOT NULL AND NEW.locked_until > now()
     AND (TG_OP = 'INSERT' OR OLD.locked_until IS NULL OR OLD.locked_until <= now()) THEN
    n := app.record_signal('lockout', NEW.tenant_id, 'company', mins);
    IF lim IS NOT NULL AND n = lim THEN
      PERFORM app.alert_admins(NEW.tenant_id, 'security.lockouts_alert');
    END IF;
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER password_credentials_lock_alert AFTER INSERT OR UPDATE OF locked_until ON public.password_credentials
  FOR EACH ROW EXECUTE FUNCTION app.tenant_lock_started();
CREATE TRIGGER mfa_totp_factors_lock_alert AFTER INSERT OR UPDATE OF locked_until ON public.mfa_totp_factors
  FOR EACH ROW EXECUTE FUNCTION app.tenant_lock_started();

-- Every platform admin lock start, password or two-step.
-- +goose StatementBegin
CREATE FUNCTION app.platform_lock_started() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.locked_until IS NOT NULL AND NEW.locked_until > now() AND (OLD.locked_until IS NULL OR OLD.locked_until <= now()))
     OR (NEW.otp_locked_until IS NOT NULL AND NEW.otp_locked_until > now() AND (OLD.otp_locked_until IS NULL OR OLD.otp_locked_until <= now())) THEN
    PERFORM app.alert_platform('platform_lockout', NULL, NULL, NULL, NULL);
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER platform_users_lock_alert AFTER UPDATE OF locked_until, otp_locked_until ON public.platform_users
  FOR EACH ROW EXECUTE FUNCTION app.platform_lock_started();

-- A person's exports in the company day: the alert fires on the first past the alert level.
-- +goose StatementBegin
CREATE FUNCTION app.export_started_alert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE lim integer := app.alert_parameter('alert_daily_exports'); tz text; n integer;
BEGIN
  IF lim IS NULL OR NEW.requested_by IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT x.timezone INTO tz FROM public.tenants x WHERE x.id = NEW.tenant_id;
  SELECT pg_catalog.count(*) INTO n FROM public.export_jobs e
   WHERE e.tenant_id = NEW.tenant_id AND e.requested_by = NEW.requested_by
     AND e.created_at >= (app.company_today(NEW.tenant_id)::timestamp AT TIME ZONE tz);
  IF n = lim + 1 THEN
    PERFORM app.alert_admins(NEW.tenant_id, 'security.exports_alert');
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER export_jobs_alert AFTER INSERT ON public.export_jobs FOR EACH ROW EXECUTE FUNCTION app.export_started_alert();

-- The API reports a refused request of a signed-in session (403) and its client address. An
-- unknown or ended session is not counted. Granted to acube_auth only.
-- +goose StatementBegin
CREATE FUNCTION app.auth_record_denial(p_token text, p_addr text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s record; lim integer := app.alert_parameter('alert_denials'); mins integer := app.alert_parameter('alert_denial_minutes');
  nu integer; na integer;
BEGIN
  SELECT x.tenant_id, x.user_id INTO s FROM public.sessions x
   WHERE x.token_hash = app.token_hash(p_token) AND x.revoked_at IS NULL AND x.absolute_expires_at > now();
  IF s.tenant_id IS NULL THEN
    RETURN;
  END IF;
  nu := app.record_signal('denial_user', s.tenant_id, s.user_id::text, mins);
  na := app.record_signal('denial_address', s.tenant_id,
          pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(p_addr, ''), 'UTF8')), 'hex'), mins);
  IF lim IS NOT NULL AND (nu = lim OR na = lim) THEN
    PERFORM app.alert_admins(s.tenant_id, 'security.denials_alert');
  END IF;
END
$$;
-- +goose StatementEnd

-- A sign-in for an account that does not exist (a company's or the platform's), by client
-- address. Internal: each runtime role has its own entry below (one role per function).
-- +goose StatementBegin
CREATE FUNCTION app.record_unknown_sign_in(p_addr text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE lim integer := app.alert_parameter('alert_unknown_sign_ins'); mins integer := app.alert_parameter('alert_unknown_minutes'); n integer;
BEGIN
  n := app.record_signal('unknown_sign_in', NULL,
         pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(p_addr, ''), 'UTF8')), 'hex'), mins);
  IF lim IS NOT NULL AND n = lim THEN
    PERFORM app.alert_platform('unknown_sign_ins', NULL, n, mins, NULL);
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.auth_record_unknown_sign_in(p_addr text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT app.record_unknown_sign_in(p_addr) $$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION app.platform_record_unknown_sign_in(p_addr text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT app.record_unknown_sign_in(p_addr) $$;
-- +goose StatementEnd

-- A session's request the database refused across companies (row-level security): urgent, with
-- the session's company. Granted to acube_auth only.
-- +goose StatementBegin
CREATE FUNCTION app.auth_record_binding_refusal(p_token text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t uuid;
BEGIN
  SELECT x.tenant_id INTO t FROM public.sessions x WHERE x.token_hash = app.token_hash(p_token);
  PERFORM app.alert_platform('tenant_binding_refused', t, NULL, NULL, true);
END
$$;
-- +goose StatementEnd

-- The platform console's security posture counts the alerts of the last 24 hours, and the urgent ones.
DROP FUNCTION app.platform_security_posture(text);
-- +goose StatementBegin
CREATE FUNCTION app.platform_security_posture(p_token text)
RETURNS TABLE (admins bigint, admins_with_two_step bigint, locked_admins bigint, failed_sign_ins_24h bigint,
               alerts_24h bigint, urgent_alerts_24h bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT count(*), count(*) FILTER (WHERE a.totp_confirmed_at IS NOT NULL),
         count(*) FILTER (WHERE a.locked_until > now() OR a.otp_locked_until > now()),
         (SELECT count(*) FROM public.platform_audit_events e WHERE e.action = 'platform.sign_in_failed' AND e.occurred_at > now() - interval '24 hours'),
         (SELECT count(*) FROM public.platform_audit_events e WHERE e.action = 'platform.security_alert' AND e.occurred_at > now() - interval '24 hours'),
         (SELECT count(*) FROM public.platform_audit_events e WHERE e.action = 'platform.security_alert' AND e.occurred_at > now() - interval '24 hours'
             AND e.details @> '{"urgent": true}')
    FROM public.platform_users a WHERE a.status = 'active';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_security_posture(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_security_posture(text) TO acube_platform;

REVOKE EXECUTE ON FUNCTION app.alert_parameter(text), app.record_signal(text, uuid, text, integer),
  app.alert_admins(uuid, text), app.alert_platform(text, uuid, integer, integer, boolean),
  app.tenant_lock_started(), app.platform_lock_started(), app.export_started_alert(),
  app.auth_record_denial(text, text), app.auth_record_unknown_sign_in(text), app.auth_record_binding_refusal(text),
  app.record_unknown_sign_in(text), app.platform_record_unknown_sign_in(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_record_denial(text, text), app.auth_record_unknown_sign_in(text),
  app.auth_record_binding_refusal(text) TO acube_auth;
-- Platform sign-ins for unknown accounts count towards the same alert.
GRANT EXECUTE ON FUNCTION app.platform_record_unknown_sign_in(text) TO acube_platform;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00117 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.auth_record_binding_refusal(text);
DROP FUNCTION app.platform_security_posture(text);
-- +goose StatementBegin
CREATE FUNCTION app.platform_security_posture(p_token text)
RETURNS TABLE (admins bigint, admins_with_two_step bigint, locked_admins bigint, failed_sign_ins_24h bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT count(*), count(*) FILTER (WHERE a.totp_confirmed_at IS NOT NULL),
         count(*) FILTER (WHERE a.locked_until > now() OR a.otp_locked_until > now()),
         (SELECT count(*) FROM public.platform_audit_events e WHERE e.action = 'platform.sign_in_failed' AND e.occurred_at > now() - interval '24 hours')
    FROM public.platform_users a WHERE a.status = 'active';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_security_posture(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_security_posture(text) TO acube_platform;
DROP FUNCTION app.platform_record_unknown_sign_in(text);
DROP FUNCTION app.auth_record_unknown_sign_in(text);
DROP FUNCTION app.record_unknown_sign_in(text);
DROP FUNCTION app.auth_record_denial(text, text);
DROP TRIGGER export_jobs_alert ON public.export_jobs;
DROP FUNCTION app.export_started_alert();
DROP TRIGGER platform_users_lock_alert ON public.platform_users;
DROP FUNCTION app.platform_lock_started();
DROP TRIGGER mfa_totp_factors_lock_alert ON public.mfa_totp_factors;
DROP TRIGGER password_credentials_lock_alert ON public.password_credentials;
DROP FUNCTION app.tenant_lock_started();
DROP FUNCTION app.alert_platform(text, uuid, integer, integer, boolean);
DROP FUNCTION app.alert_admins(uuid, text);
DROP FUNCTION app.record_signal(text, uuid, text, integer);
DROP FUNCTION app.alert_parameter(text);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.notify(p_type text, p_users uuid[], p_employees uuid[], p_params jsonb, p_email boolean) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_actor uuid := app.current_user_id();
  t record; k text; v text; r record;
  v_title text; v_id uuid; v_n integer := 0; v_why text;
  v_company text; v_key boolean; v_subject text; v_intro text; v_first text; v_ok boolean;
  v_company_on boolean; v_template_on boolean; v_sending boolean;
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL THEN
    RAISE EXCEPTION 'no bound session' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM app.notification_types nt WHERE nt.notification_type = p_type;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown notification type' USING ERRCODE = '22023';
  END IF;
  v_title := t.title;
  FOR k, v IN SELECT e.key, e.value FROM pg_catalog.jsonb_each_text(coalesce(p_params, '{}'::jsonb)) e LOOP
    v_ok := CASE k
         WHEN 'month' THEN v ~ '^(January|February|March|April|May|June|July|August|September|October|November|December) [0-9]{4}$'
         WHEN 'date' THEN v ~ '^[0-9]{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4}$'
         WHEN 'year' THEN v ~ '^[0-9]{4}$'
         WHEN 'ticket' THEN v ~ '^HD-[0-9]{4}-[0-9]{4,9}$'
         ELSE false END;
    IF v IS NULL OR NOT coalesce(v_ok, false) OR strpos(v_title, '{' || k || '}') = 0 THEN
      RAISE EXCEPTION 'notification parameter not allowed' USING ERRCODE = '22023';
    END IF;
    v_title := replace(v_title, '{' || k || '}', v);
  END LOOP;
  IF v_title ~ '[{}]' THEN
    RAISE EXCEPTION 'notification parameter missing' USING ERRCODE = '22023';
  END IF;
  SELECT x.name INTO v_company FROM public.tenants x WHERE x.id = v_tenant;
  v_key := EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active');
  -- IMP-172: the company's sending switch (off by default).
  v_sending := coalesce((SELECT s.sending_enabled FROM public.email_sender_settings s WHERE s.tenant_id = v_tenant), false);
  v_company_on := coalesce((SELECT CASE t.category WHEN 'approvals' THEN s.approvals_email WHEN 'payroll' THEN s.payroll_email
                              WHEN 'system' THEN s.system_email WHEN 'announcements' THEN s.announcements_email ELSE s.helpdesk_email END
                              FROM public.notification_settings s WHERE s.tenant_id = v_tenant), true);
  v_template_on := NOT EXISTS (SELECT 1 FROM public.notification_templates x WHERE x.tenant_id = v_tenant AND x.notification_type = p_type AND NOT x.enabled);
  FOR r IN
    SELECT u.id, coalesce((SELECT coalesce(nullif(btrim(e.preferred_name), ''), e.first_name) FROM public.employees e
                             WHERE e.tenant_id = u.tenant_id AND e.user_id = u.id ORDER BY e.joining_date DESC LIMIT 1),
                          split_part(btrim(u.display_name), ' ', 1)) AS first_name
      FROM public.users u
     WHERE u.tenant_id = v_tenant AND u.status = 'active'
       AND (u.id = ANY (coalesce(p_users, '{}'::uuid[]))
            OR u.id IN (SELECT e.user_id FROM public.employees e
                         WHERE e.tenant_id = v_tenant AND e.id = ANY (coalesce(p_employees, '{}'::uuid[])) AND e.user_id IS NOT NULL))
     ORDER BY u.id
  LOOP
    INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path)
    VALUES (v_tenant, r.id, p_type, t.category, v_title, t.link_path) RETURNING id INTO v_id;
    v_n := v_n + 1;
    -- A mandatory email goes whether or not the caller asked for it (Codex review).
    IF NOT t.email OR (NOT coalesce(p_email, false) AND NOT t.mandatory) THEN
      CONTINUE;
    END IF;
    v_why := NULL;
    IF NOT t.mandatory THEN
      IF NOT v_company_on THEN
        v_why := 'company_switch';
      ELSIF NOT v_template_on THEN
        v_why := 'template_switch';
      ELSIF EXISTS (SELECT 1 FROM public.notification_preferences x WHERE x.tenant_id = v_tenant AND x.user_id = r.id
                       AND x.category = t.category AND NOT x.email_enabled) THEN
        v_why := 'preference';
      END IF;
    END IF;
    IF v_why IS NULL AND NOT v_key THEN
      v_why := 'not_configured';
    ELSIF v_why IS NULL AND NOT v_sending THEN
      v_why := 'sending_off';
    END IF;
    IF v_why IS NOT NULL THEN
      INSERT INTO public.notification_deliveries (tenant_id, notification_id, channel, status, last_error)
      VALUES (v_tenant, v_id, 'email', 'suppressed', v_why);
      CONTINUE;
    END IF;
    SELECT coalesce(x.subject, t.default_subject), coalesce(x.intro, t.default_intro) INTO v_subject, v_intro
      FROM (SELECT 1) one LEFT JOIN public.notification_templates x ON x.tenant_id = v_tenant AND x.notification_type = p_type;
    v_first := coalesce(r.first_name, '');
    v_subject := replace(replace(replace(v_subject, '{first_name}', v_first), '{company}', v_company), '{link}', t.link_path);
    v_intro := replace(replace(replace(v_intro, '{first_name}', v_first), '{company}', v_company), '{link}', t.link_path);
    v_subject := regexp_replace(v_subject, '[\r\n\t]+', ' ', 'g');
    INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
    VALUES (v_tenant, r.id, 'notification',
            app.mailer_encrypt(pg_catalog.jsonb_build_object('subject', v_subject, 'intro', v_intro, 'title', v_title, 'link', t.link_path)::text),
            'notification', v_id);
    INSERT INTO public.notification_deliveries (tenant_id, notification_id, channel, status)
    VALUES (v_tenant, v_id, 'email', 'queued');
  END LOOP;
  RETURN v_n;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.notify_in(uuid, text, uuid[], uuid[], jsonb, boolean);
DELETE FROM public.notification_deliveries d USING public.notifications n
 WHERE d.notification_id = n.id AND n.notification_type IN ('security.lockouts_alert', 'security.denials_alert', 'security.exports_alert');
DELETE FROM public.notifications WHERE notification_type IN ('security.lockouts_alert', 'security.denials_alert', 'security.exports_alert');
DELETE FROM app.notification_types WHERE notification_type IN ('security.lockouts_alert', 'security.denials_alert', 'security.exports_alert');
DROP TABLE app.security_signals;
