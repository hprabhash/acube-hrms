-- +goose Up
-- IMP-172 and IMP-173 (owner decision 2026-12-16 item 20: email over standard SMTP, credentials
-- supplied at deploy time; item 27: payslips are never emailed, the email only says the payslip is
-- ready; KL-28, KL-108): the company's email sending settings, the SMTP test send, and the mailer's
-- retries with backoff and dead-lettering. The SMTP server and its credentials stay in the
-- deployment's secrets (ACUBE_SMTP_*); nothing here holds or returns them. Provisional defaults under
-- the owner's directives; no real email is sent by anything in this file.
-- 1. email_sender_settings (one row per company; area email of the IMP-152 framework: versioned,
--    audited, lockable by an org admin): sending_enabled (off by default: while off, no notification
--    email is sent; account emails such as invitations and password resets still go once the
--    deployment has a server), from_name (the company's name when not set), from_address (used only
--    at a domain the deployment verified; otherwise the deployment's), reply_to. All-branch
--    organization.settings.manage reads and changes it.
-- 2. "Which notification types email" is the notifications area: the category switches
--    (notification_settings) and now the per-type templates (notification_templates) too, so a
--    template change is versioned and an org admin's lock covers it. app.policy_setting_snapshot
--    orders a covered table's rows by id, or by its primary key when it has no id (unchanged for
--    every table it covered before).
-- 3. email_test_sends: an org admin's test email to their own sign-in address, through the outbox
--    (kind email_test), recording the server it was meant for and when the server accepted it (the
--    Integrations card reads "SMTP set up" only after an accepted test to the server in use).
--    app.app_send_email_test(server): 'queued', or 'not_configured' without a mailer key; audited
--    email.test_requested. The rate limit (5 an hour per user) is in the API.
-- 4. The outbox: next_attempt_at (backoff) and last_error (a short reason code such as rcpt_550,
--    never the server's text). app.mailer_mark_failed(id, lease, reason, permanent): a permanent
--    failure, or the fifth attempt, dead-letters the row (failed; a notification's delivery failed,
--    or suppressed for sending_off); otherwise it waits 1, 5, 30 or 120 minutes. The claim skips a
--    row waiting for its retry, and first suppresses (sending_off) the queued notification emails of
--    a company whose sending is off. app.mailer_sender_of(id, lease) gives the claimed row's company
--    sender settings, under the lease only. A sent test send records its acceptance.
-- 5. app.notify: with the mailer key installed but the company's sending off, a notification email
--    is suppressed with sending_off (mandatory ones too: off means off). The delivery summary counts
--    sending_off as a reason.

INSERT INTO app.application_audit_actions (action) VALUES ('email.sending_updated');
INSERT INTO app.database_audit_actions (action) VALUES ('email.test_requested');

-- 1.
CREATE TABLE email_sender_settings (
  tenant_id       uuid PRIMARY KEY REFERENCES tenants (id),
  sending_enabled boolean NOT NULL DEFAULT false,
  from_name       text CHECK (from_name IS NULL OR (length(btrim(from_name)) BETWEEN 1 AND 80 AND from_name !~ '[[:cntrl:]<>"\\]')),
  from_address    text CHECK (from_address IS NULL OR (length(from_address) <= 254
                                AND from_address ~ '^[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+)*@[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$')),
  reply_to        text CHECK (reply_to IS NULL OR (length(reply_to) <= 254
                                AND reply_to ~ '^[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&''*+/=?^_`{|}~-]+)*@[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$')),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE email_sender_settings IS 'Per company: whether the portal sends notification email, and the sender it uses (IMP-172; owner decision 2026-12-16 item 20). Off by default. The SMTP server and its credentials are the deployment''s secrets, never stored here. Area email.';
COMMENT ON COLUMN email_sender_settings.sending_enabled IS 'Whether notification emails are sent (off by default). Account emails (invitations, password resets) do not depend on it.';
COMMENT ON COLUMN email_sender_settings.from_name IS 'The From name; the company''s name when null.';
COMMENT ON COLUMN email_sender_settings.from_address IS 'The From address, used only at a domain the deployment verified; the deployment''s sender when null or outside them.';
COMMENT ON COLUMN email_sender_settings.reply_to IS 'The Reply-To address, or none.';
SELECT app.apply_tenant_policy('email_sender_settings');
INSERT INTO email_sender_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER email_sender_settings_updated_at BEFORE UPDATE ON email_sender_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER email_sender_settings_no_delete BEFORE DELETE ON email_sender_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_email_sender_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.email_sender_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_email_sender_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_email_sender_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_email_sender_settings();

REVOKE ALL ON email_sender_settings FROM acube_app, acube_platform;
GRANT SELECT ON email_sender_settings TO acube_app;
GRANT UPDATE (sending_enabled, from_name, from_address, reply_to) ON email_sender_settings TO acube_app;
CREATE POLICY email_sender_settings_select ON email_sender_settings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage'));
CREATE POLICY email_sender_settings_update ON email_sender_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage')) WITH CHECK (app.bound_user_all_scope('organization.settings.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('email', 'Email sending', 'email_sender_settings', '{email_sender_settings}', 'organization.settings.manage', 'none', false,
   'Owner decision 2026-12-16 (item 20): email over SMTP set up at deploy time; sending off until the company turns it on (provisional default, IMP-172)',
   '/admin/integrations/email-sending', 17);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'email', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'email'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'email') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON email_sender_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('email');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON email_sender_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('email');

-- 2. The per-type email templates join the notifications area. A covered table without an id
--    column is ordered by its primary key (tenant_id left out); every table covered before has an
--    id, so its versions read exactly as before.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_setting_snapshot(p_tenant uuid, p_area text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_store text;
  v_tables text[];
  v_drop text[] := ARRAY['tenant_id', 'updated_at', 'updated_by', 'version', 'created_at', 'created_by'];
  v_value jsonb;
  v_rows jsonb;
  v_any boolean;
  v_order text;
  t text;
BEGIN
  SELECT a.store_table, a.lock_tables[2:] INTO v_store, v_tables FROM app.policy_setting_areas a WHERE a.key = p_area;
  EXECUTE format('SELECT pg_catalog.to_jsonb(s) - $2 FROM public.%I s WHERE s.tenant_id = $1', v_store) INTO v_value USING p_tenant, v_drop;
  v_any := v_value IS NOT NULL;
  v_value := coalesce(v_value, '{}'::jsonb);
  FOREACH t IN ARRAY coalesce(v_tables, '{}'::text[]) LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
                WHERE a.attrelid = pg_catalog.format('public.%I', t)::regclass AND a.attname = 'id' AND NOT a.attisdropped) THEN
      v_order := 'c.id';
    ELSE
      SELECT pg_catalog.string_agg(pg_catalog.format('c.%I', a.attname), ', ' ORDER BY k.ord) INTO v_order
        FROM pg_catalog.pg_index i
        CROSS JOIN LATERAL pg_catalog.unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
       WHERE i.indrelid = pg_catalog.format('public.%I', t)::regclass AND i.indisprimary AND a.attname <> 'tenant_id';
    END IF;
    EXECUTE format('SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) - $2 ORDER BY %s), ''[]''::jsonb) FROM public.%I c WHERE c.tenant_id = $1', v_order, t)
      INTO v_rows USING p_tenant, v_drop;
    v_any := v_any OR pg_catalog.jsonb_array_length(v_rows) > 0;
    v_value := v_value || pg_catalog.jsonb_build_object(t, v_rows);
  END LOOP;
  IF NOT v_any THEN
    RETURN NULL;
  END IF;
  RETURN v_value;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_setting_snapshot(uuid, text) FROM PUBLIC, acube_app, acube_platform;

UPDATE app.policy_setting_areas SET lock_tables = '{notification_settings,notification_templates}' WHERE key = 'notifications';
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON notification_templates
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('notifications');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON notification_templates
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('notifications');

-- 3.
CREATE TABLE email_test_sends (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  requested_by uuid NOT NULL,
  server       text NOT NULL CHECK (server ~ '^(\[[0-9A-Fa-f:.]{2,45}\]|[A-Za-z0-9.-]{1,253}):[0-9]{1,5}$'),
  created_at   timestamptz NOT NULL DEFAULT now(),
  accepted_at  timestamptz,
  failed_at    timestamptz,
  CHECK (accepted_at IS NULL OR failed_at IS NULL),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE email_test_sends IS 'An org admin''s SMTP test email to their own sign-in address (IMP-172): the server it was meant for (host:port, no credential) and when that server accepted it or the mailer gave up. Written only by app.app_send_email_test and the mailer functions.';
CREATE INDEX email_test_sends_latest_idx ON email_test_sends (tenant_id, server, created_at DESC);
SELECT app.apply_tenant_policy('email_test_sends');
REVOKE ALL ON email_test_sends FROM acube_app, acube_platform;
GRANT SELECT ON email_test_sends TO acube_app;
CREATE POLICY email_test_sends_select ON email_test_sends AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage'));

-- 4. The outbox.
ALTER TABLE app.auth_email_outbox
  ADD COLUMN next_attempt_at timestamptz,
  ADD COLUMN last_error      text CHECK (last_error ~ '^[a-z][a-z0-9_]{0,39}$');
COMMENT ON COLUMN app.auth_email_outbox.next_attempt_at IS 'When a row that failed for a retryable reason may be claimed again (backoff 1, 5, 30, 120 minutes; IMP-173).';
COMMENT ON COLUMN app.auth_email_outbox.last_error IS 'The last failure''s short reason code, such as rcpt_451 or sending_off; never the server''s text (IMP-173).';
ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_kind_known,
  ADD CONSTRAINT auth_email_outbox_kind_known CHECK (kind IN ('invitation', 'first_admin_invitation', 'first_admin_notice',
    'second_admin_invitation', 'email_confirmation', 'email_change_confirmation', 'password_reset', 'notification', 'template_test', 'email_test'));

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

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.mailer_mark_sent(p_id uuid, p_lease uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE o record;
BEGIN
  UPDATE app.auth_email_outbox x SET sent_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL
   WHERE x.id = p_id AND x.lease_id = p_lease AND x.lease_expires_at > clock_timestamp()
     AND x.sent_at IS NULL AND x.failed_at IS NULL
  RETURNING x.tenant_id, x.kind, x.source_id INTO o;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF o.kind = 'notification' THEN
    UPDATE public.notification_deliveries d SET status = 'accepted', last_error = NULL
     WHERE d.tenant_id = o.tenant_id AND d.notification_id = o.source_id AND d.channel = 'email' AND d.status = 'queued';
  ELSIF o.kind = 'email_test' THEN
    UPDATE public.email_test_sends t SET accepted_at = clock_timestamp()
     WHERE t.tenant_id = o.tenant_id AND t.id = o.source_id AND t.accepted_at IS NULL AND t.failed_at IS NULL;
  END IF;
  RETURN true;
END
$$;
-- +goose StatementEnd

-- A failed attempt, under the lease: dead-lettered when permanent or the fifth; otherwise it waits.
-- +goose StatementBegin
CREATE FUNCTION app.mailer_mark_failed(p_id uuid, p_lease uuid, p_reason text, p_permanent boolean) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE o record; v_final boolean;
BEGIN
  IF p_reason IS NULL OR p_reason !~ '^[a-z][a-z0-9_]{0,39}$' OR p_permanent IS NULL THEN
    RAISE EXCEPTION 'a reason code is required' USING ERRCODE = '22023';
  END IF;
  SELECT x.id, x.tenant_id, x.kind, x.source_id, x.attempts INTO o
    FROM app.auth_email_outbox x
   WHERE x.id = p_id AND x.lease_id = p_lease AND x.lease_expires_at > clock_timestamp()
     AND x.sent_at IS NULL AND x.failed_at IS NULL
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  v_final := p_permanent OR o.attempts >= 5;
  UPDATE app.auth_email_outbox x
     SET lease_id = NULL, lease_expires_at = NULL, last_error = p_reason,
         failed_at = CASE WHEN v_final THEN clock_timestamp() END,
         next_attempt_at = CASE WHEN v_final THEN NULL
                                ELSE clock_timestamp() + CASE o.attempts WHEN 1 THEN interval '1 minute' WHEN 2 THEN interval '5 minutes'
                                                                         WHEN 3 THEN interval '30 minutes' ELSE interval '120 minutes' END END
   WHERE x.id = o.id;
  IF v_final AND o.kind = 'notification' THEN
    UPDATE public.notification_deliveries d
       SET status = CASE WHEN p_reason IN ('sending_off', 'suppressed') THEN 'suppressed' ELSE 'failed' END, last_error = p_reason
     WHERE d.tenant_id = o.tenant_id AND d.notification_id = o.source_id AND d.channel = 'email' AND d.status = 'queued';
  ELSIF v_final AND o.kind = 'email_test' THEN
    UPDATE public.email_test_sends t SET failed_at = clock_timestamp()
     WHERE t.tenant_id = o.tenant_id AND t.id = o.source_id AND t.accepted_at IS NULL AND t.failed_at IS NULL;
  END IF;
  RETURN true;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.mailer_mark_failed(uuid, uuid, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.mailer_mark_failed(uuid, uuid, text, boolean) TO acube_mailer;
COMMENT ON FUNCTION app.mailer_mark_failed(uuid, uuid, text, boolean) IS 'The mailer records a failed send under its lease (IMP-173): a permanent failure or the fifth attempt dead-letters the row, otherwise it waits 1, 5, 30 or 120 minutes; a short reason code only. acube_mailer only.';

-- The claimed row's company sender settings, under the lease only. Control characters in a company
-- name become spaces (the name is a header).
-- +goose StatementBegin
CREATE FUNCTION app.mailer_sender_of(p_id uuid, p_lease uuid)
RETURNS TABLE (sending_enabled boolean, from_name text, from_address text, reply_to text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(s.sending_enabled, false),
         coalesce(s.from_name, pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(t.name, '[[:cntrl:]]+', ' ', 'g')), 80)),
         s.from_address, s.reply_to
    FROM app.auth_email_outbox o
    JOIN public.tenants t ON t.id = o.tenant_id
    LEFT JOIN public.email_sender_settings s ON s.tenant_id = o.tenant_id
   WHERE o.id = p_id AND o.lease_id = p_lease AND o.lease_expires_at > clock_timestamp()
     AND o.sent_at IS NULL AND o.failed_at IS NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.mailer_sender_of(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.mailer_sender_of(uuid, uuid) TO acube_mailer;
COMMENT ON FUNCTION app.mailer_sender_of(uuid, uuid) IS 'The claimed outbox row''s company sender settings (IMP-172): whether sending is on, the From name (the company''s name when not set), From address and Reply-To; under the claim''s lease only. acube_mailer only.';

-- The SMTP test send.
-- +goose StatementBegin
CREATE FUNCTION app.app_send_email_test(p_server text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  v_id uuid; v_company text; v_first text;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR NOT app.bound_user_all_scope('organization.settings.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF p_server IS NULL OR p_server !~ '^(\[[0-9A-Fa-f:.]{2,45}\]|[A-Za-z0-9.-]{1,253}):[0-9]{1,5}$' THEN
    RAISE EXCEPTION 'a server is host:port' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    RETURN 'not_configured';
  END IF;
  SELECT pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(x.name, '[[:cntrl:]]+', ' ', 'g')), 100) INTO v_company
    FROM public.tenants x WHERE x.id = v_tenant;
  SELECT coalesce(nullif(pg_catalog.split_part(pg_catalog.btrim(pg_catalog.regexp_replace(u.display_name, '[[:cntrl:]]+', ' ', 'g')), ' ', 1), ''), 'there')
    INTO v_first FROM public.users u WHERE u.tenant_id = v_tenant AND u.id = v_user;
  INSERT INTO public.email_test_sends (tenant_id, requested_by, server) VALUES (v_tenant, v_user, p_server) RETURNING id INTO v_id;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
  VALUES (v_tenant, v_user, 'email_test',
          app.mailer_encrypt(pg_catalog.jsonb_build_object(
            'subject', '[Test] Email from the ' || v_company || ' HR portal',
            'intro', 'Hi ' || v_first || ', this is a test email from the ' || v_company || ' HR portal. If it reached you, outgoing email works.',
            'title', 'Test email',
            'link', '/admin/integrations/email-sending')::text),
          'email_test', v_id);
  PERFORM app.write_audit(v_tenant, 'user', v_user, 'email.test_requested', 'email_test_send', v_id, '{}'::jsonb);
  RETURN 'queued';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_send_email_test(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_send_email_test(text) TO acube_app;
COMMENT ON FUNCTION app.app_send_email_test(text) IS 'Queues one SMTP test email to the caller''s own sign-in email for the server in use (host:port), recording the test send (IMP-172); audited email.test_requested. All-branch organization.settings.manage.';

-- 5.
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

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.notification_delivery_summary(p_days integer)
RETURNS TABLE(status text, reason text, deliveries bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('organization.settings.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 31 THEN
    RAISE EXCEPTION 'days out of range' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT d.status,
         CASE WHEN d.status = 'suppressed' AND d.last_error IN ('company_switch', 'template_switch', 'preference', 'not_configured', 'sending_off')
              THEN d.last_error END,
         count(*)
    FROM public.notification_deliveries d
   -- Email only: the card is the email delivery. Today 00007 allows no other channel (Codex, IMP-150).
   WHERE d.tenant_id = v_tenant AND d.channel = 'email' AND d.created_at >= now() - make_interval(days => p_days)
   GROUP BY 1, 2
   ORDER BY 1, 2 NULLS FIRST;
END
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00082 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- The summary and app.notify as 00070 and 00060 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.notification_delivery_summary(p_days integer)
RETURNS TABLE(status text, reason text, deliveries bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL OR NOT app.bound_user_all_scope('organization.settings.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 31 THEN
    RAISE EXCEPTION 'days out of range' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT d.status,
         CASE WHEN d.status = 'suppressed' AND d.last_error IN ('company_switch', 'template_switch', 'preference', 'not_configured')
              THEN d.last_error END,
         count(*)
    FROM public.notification_deliveries d
   -- Email only: the card is the email delivery. Today 00007 allows no other channel (Codex, IMP-150).
   WHERE d.tenant_id = v_tenant AND d.channel = 'email' AND d.created_at >= now() - make_interval(days => p_days)
   GROUP BY 1, 2
   ORDER BY 1, 2 NULLS FIRST;
END
$$;
-- +goose StatementEnd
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
  v_company_on boolean; v_template_on boolean;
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
DROP FUNCTION app.app_send_email_test(text);
DROP FUNCTION app.mailer_sender_of(uuid, uuid);
DROP FUNCTION app.mailer_mark_failed(uuid, uuid, text, boolean);
-- The mailer functions as 00060 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.mailer_claim_next()
RETURNS TABLE (id uuid, lease_id uuid, kind text, recipient_email text, payload_ciphertext bytea, attempt smallint,
               lease_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  WITH f AS (
    UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts >= 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
    RETURNING o.tenant_id, o.kind, o.source_id
  )
  UPDATE public.notification_deliveries d SET status = 'failed', last_error = 'gave_up'
    FROM f WHERE f.kind = 'notification' AND d.tenant_id = f.tenant_id AND d.notification_id = f.source_id
     AND d.channel = 'email' AND d.status = 'queued';
  RETURN QUERY
  WITH c AS (
    SELECT o.id FROM app.auth_email_outbox o
     WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts < 5
       AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp())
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
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.mailer_mark_sent(p_id uuid, p_lease uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE o record;
BEGIN
  UPDATE app.auth_email_outbox x SET sent_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL
   WHERE x.id = p_id AND x.lease_id = p_lease AND x.lease_expires_at > clock_timestamp()
     AND x.sent_at IS NULL AND x.failed_at IS NULL
  RETURNING x.tenant_id, x.kind, x.source_id INTO o;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF o.kind = 'notification' THEN
    UPDATE public.notification_deliveries d SET status = 'accepted', last_error = NULL
     WHERE d.tenant_id = o.tenant_id AND d.notification_id = o.source_id AND d.channel = 'email' AND d.status = 'queued';
  END IF;
  RETURN true;
END
$$;
-- +goose StatementEnd
DELETE FROM app.auth_email_outbox WHERE kind = 'email_test';
ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_kind_known,
  ADD CONSTRAINT auth_email_outbox_kind_known CHECK (kind IN ('invitation', 'first_admin_invitation', 'first_admin_notice',
    'second_admin_invitation', 'email_confirmation', 'email_change_confirmation', 'password_reset', 'notification', 'template_test'));
ALTER TABLE app.auth_email_outbox DROP COLUMN last_error, DROP COLUMN next_attempt_at;
DROP TABLE email_test_sends;
-- The notifications area as 00071 made it, and the snapshot as 00071 wrote it.
DROP TRIGGER a_policy_setting_lock ON notification_templates;
DROP TRIGGER zz_policy_setting_version ON notification_templates;
UPDATE app.policy_setting_areas SET lock_tables = '{notification_settings}' WHERE key = 'notifications';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_setting_snapshot(p_tenant uuid, p_area text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_store text;
  v_tables text[];
  v_drop text[] := ARRAY['tenant_id', 'updated_at', 'updated_by', 'version', 'created_at', 'created_by'];
  v_value jsonb;
  v_rows jsonb;
  v_any boolean;
  t text;
BEGIN
  SELECT a.store_table, a.lock_tables[2:] INTO v_store, v_tables FROM app.policy_setting_areas a WHERE a.key = p_area;
  EXECUTE format('SELECT pg_catalog.to_jsonb(s) - $2 FROM public.%I s WHERE s.tenant_id = $1', v_store) INTO v_value USING p_tenant, v_drop;
  v_any := v_value IS NOT NULL;
  v_value := coalesce(v_value, '{}'::jsonb);
  FOREACH t IN ARRAY coalesce(v_tables, '{}'::text[]) LOOP
    EXECUTE format('SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) - $2 ORDER BY c.id), ''[]''::jsonb) FROM public.%I c WHERE c.tenant_id = $1', t)
      INTO v_rows USING p_tenant, v_drop;
    v_any := v_any OR pg_catalog.jsonb_array_length(v_rows) > 0;
    v_value := v_value || pg_catalog.jsonb_build_object(t, v_rows);
  END LOOP;
  IF NOT v_any THEN
    RETURN NULL;
  END IF;
  RETURN v_value;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_setting_snapshot(uuid, text) FROM PUBLIC, acube_app, acube_platform;
DROP TRIGGER a_policy_setting_lock ON email_sender_settings;
DROP TRIGGER zz_policy_setting_version ON email_sender_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'email';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'email';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'email';
DROP TRIGGER tenants_email_sender_settings ON tenants;
DROP FUNCTION app.add_email_sender_settings();
DROP TABLE email_sender_settings;
DELETE FROM audit_events WHERE action IN ('email.sending_updated', 'email.test_requested');
DELETE FROM app.database_audit_actions WHERE action = 'email.test_requested';
DELETE FROM app.application_audit_actions WHERE action = 'email.sending_updated';
