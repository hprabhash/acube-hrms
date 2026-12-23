-- +goose Up
-- Z-92a2 (owner decision D-40, option B; KL-159; ADR-014). A scheduled report's email carries its file
-- for a recipient who needs no two-step verification; anyone else gets the link, as before.
-- 1. sessions.purpose: 'web' (sign-in) or 'report_delivery' (one use by the worker). bind_session
--    binds only web sessions, and the live session lists show only them.
-- 2. report_deliveries: the files app.report_schedules_run queued, one per recipient and run. No
--    runtime role reads the table; only the functions below touch it.
-- 3. app.claim_report_delivery() (acube_worker only): claims a delivery and mints its one-use session,
--    of ten minutes. acube_app cannot mint one, so the API's role alone cannot act as anyone.
-- 4. app.bind_report_delivery(token) (acube_app): binds that session once, after checking again that
--    the recipient is active, still needs no two-step verification and still sees the report.
-- 5. app.queue_report_file(delivery, name, type, bytes) (acube_app, bound to that delivery): puts the
--    file, encrypted to the mailer's key, in the outbox with the notice's text; ends the session; and
--    audits report.schedule_file_sent (a database-only name: no API operation sends it).
-- 6. app.report_delivery_link_only(delivery, reason) (acube_worker): the link email instead.
-- 7. The outbox takes a payload up to 8 MiB for a notification (a 5 MiB file, Base64, encrypted).
-- 8. app.report_schedules_run queues a delivery instead of the link email for those recipients.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

ALTER TABLE sessions ADD COLUMN purpose text NOT NULL DEFAULT 'web' CHECK (purpose IN ('web', 'report_delivery'));
-- acube_app reads the column (its own session list shows sign-ins only), as it reads the others.
GRANT SELECT (purpose) ON sessions TO acube_app;
COMMENT ON COLUMN sessions.purpose IS 'web: a sign-in session. report_delivery: a scheduled report''s one-use session the worker mints and binds to build the file under the recipient''s own access (Z-92a2, D-40, ADR-014); never bound by bind_session.';

ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_payload_ciphertext_check,
  ADD CONSTRAINT auth_email_outbox_payload_ciphertext_check CHECK (length(payload_ciphertext) BETWEEN 1 AND 8192
    OR (kind = 'notification' AND length(payload_ciphertext) <= 8388608));

CREATE TABLE report_deliveries (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  saved_report_id uuid NOT NULL,
  user_id         uuid NOT NULL,
  notification_id uuid NOT NULL,
  attach_format   text NOT NULL CHECK (attach_format IN ('csv', 'xlsx', 'pdf')),
  subject         text NOT NULL CHECK (length(subject) BETWEEN 1 AND 300),
  intro           text NOT NULL CHECK (length(intro) BETWEEN 1 AND 2000),
  title           text NOT NULL CHECK (length(title) <= 200),
  link_path       text NOT NULL CHECK (link_path ~ '^/[a-z0-9/_-]*$'),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'claimed', 'file_sent', 'link_sent')),
  attempts        smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  session_id      uuid,
  claimed_at      timestamptz,
  bound_at        timestamptz,
  finished_at     timestamptz,
  link_reason     text CHECK (link_reason IN ('refused', 'no_export', 'too_large', 'not_configured', 'failed')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, notification_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  CHECK ((status = 'claimed') = (session_id IS NOT NULL AND claimed_at IS NOT NULL AND finished_at IS NULL)),
  CHECK ((status IN ('file_sent', 'link_sent')) = (finished_at IS NOT NULL)),
  CHECK ((status = 'link_sent') = (link_reason IS NOT NULL))
);
COMMENT ON TABLE report_deliveries IS 'Scheduled report files to build and send (Z-92a2, D-40, ADR-014): one per recipient and run, for a recipient who needs no two-step verification. Holds the notice''s text, never the figures; no runtime role reads it.';
CREATE INDEX report_deliveries_open_idx ON report_deliveries (created_at) WHERE status IN ('pending', 'claimed');
SELECT app.apply_tenant_policy('report_deliveries');
REVOKE ALL ON report_deliveries FROM acube_app, acube_worker;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bind_session(p_token text)
RETURNS TABLE (tenant_id uuid, user_id uuid, session_id uuid, mfa_verified_at timestamptz,
               keep_signed_in boolean, idle_expires_at timestamptz, absolute_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s record; n integer;
BEGIN
  IF pg_current_xact_id_if_assigned() IS NOT NULL THEN
    RAISE EXCEPTION 'bind_session must be the first statement of a fresh transaction' USING ERRCODE = 'ACB01';
  END IF;
  SELECT x.id, x.tenant_id, x.user_id, x.mfa_verified_at, x.keep_signed_in, x.idle_expires_at, x.absolute_expires_at
    INTO s
    FROM public.sessions x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.token_hash = app.token_hash(p_token)
     AND x.purpose = 'web'
     AND x.revoked_at IS NULL
     AND x.idle_expires_at > now()
     AND x.absolute_expires_at > now();
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF app.user_access_ended(s.tenant_id, s.user_id) THEN
    UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = s.tenant_id AND x.user_id = s.user_id AND x.revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN
      PERFORM app.write_audit(s.tenant_id, 'system', NULL, 'auth.session_ended_exited', 'user', s.user_id, pg_catalog.jsonb_build_object('sessions', n));
    END IF;
    RETURN;
  END IF;
  INSERT INTO app.tenant_bindings AS b (backend_pid, postmaster_start, xact_id, tenant_id, user_id, session_id, bound_at)
  VALUES (pg_backend_pid(), pg_postmaster_start_time(), pg_current_xact_id(), s.tenant_id, s.user_id, s.id, now())
  ON CONFLICT (backend_pid) DO UPDATE
     SET postmaster_start = EXCLUDED.postmaster_start, xact_id = EXCLUDED.xact_id,
         tenant_id = EXCLUDED.tenant_id, user_id = EXCLUDED.user_id,
         session_id = EXCLUDED.session_id, bound_at = EXCLUDED.bound_at;
  RETURN QUERY SELECT s.tenant_id, s.user_id, s.id, s.mfa_verified_at, s.keep_signed_in,
                      s.idle_expires_at, s.absolute_expires_at;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.list_live_sessions()
RETURNS TABLE (id uuid, user_id uuid, display_name text, email text, created_at timestamptz,
               last_seen_at timestamptz, ip text, user_agent text, is_current boolean, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('users.view') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY
  SELECT s.id, u.id, u.display_name, u.email, s.created_at, s.last_seen_at, host(s.ip), s.user_agent,
         s.id = b.session_id, count(*) OVER ()
    FROM public.sessions s
    JOIN public.users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
   WHERE s.tenant_id = b.tenant_id AND s.revoked_at IS NULL AND s.purpose = 'web'
     AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
     AND app.current_user_covers_user('users.view', u.id)
   ORDER BY s.last_seen_at DESC, s.id DESC
   LIMIT 200;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
-- The link email of a delivery, as app.report_schedules_run would have sent it.
CREATE FUNCTION app.report_delivery_link_only(p_delivery uuid, p_reason text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE d record;
BEGIN
  UPDATE public.report_deliveries x SET status = 'link_sent', link_reason = p_reason, finished_at = clock_timestamp(), session_id = NULL, claimed_at = NULL
   WHERE x.id = p_delivery AND x.status IN ('pending', 'claimed')
  RETURNING x.*, (SELECT y.session_id FROM public.report_deliveries y WHERE y.id = x.id) AS old_session INTO d;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE public.sessions s SET revoked_at = now() WHERE s.tenant_id = d.tenant_id AND s.id = d.old_session AND s.purpose = 'report_delivery' AND s.revoked_at IS NULL;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
  VALUES (d.tenant_id, d.user_id, 'notification',
          app.mailer_encrypt(pg_catalog.jsonb_build_object('subject', d.subject, 'intro', d.intro, 'title', d.title, 'link', d.link_path)::text),
          'notification', d.notification_id);
  RETURN true;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.report_delivery_link_only(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.report_delivery_link_only(uuid, text) TO acube_worker;
COMMENT ON FUNCTION app.report_delivery_link_only(uuid, text) IS 'Sends a scheduled report delivery as the link email instead of its file (Z-92a2, ADR-014), ending its session; the worker''s only, false when the delivery is already done.';

-- +goose StatementBegin
CREATE FUNCTION app.claim_report_delivery()
RETURNS TABLE (delivery_id uuid, token text, saved_report_id uuid, attach_format text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE d record; v_token text; v_session uuid;
BEGIN
  -- A delivery claimed three times without a file (the worker stopped each time) goes as the link.
  FOR d IN SELECT x.id FROM public.report_deliveries x
            WHERE x.status = 'claimed' AND x.claimed_at < now() - interval '15 minutes' AND x.attempts >= 3
            ORDER BY x.created_at LIMIT 50 FOR UPDATE SKIP LOCKED LOOP
    PERFORM app.report_delivery_link_only(d.id, 'failed');
  END LOOP;
  SELECT x.* INTO d FROM public.report_deliveries x
   WHERE x.status = 'pending' OR (x.status = 'claimed' AND x.claimed_at < now() - interval '15 minutes')
   ORDER BY x.created_at, x.id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF d.session_id IS NOT NULL THEN
    UPDATE public.sessions s SET revoked_at = now() WHERE s.tenant_id = d.tenant_id AND s.id = d.session_id AND s.revoked_at IS NULL;
  END IF;
  -- The session's token: 32 random bytes, as hex; only its hash is stored (ADR-007).
  v_token := encode(ext.gen_random_bytes(32), 'hex');
  INSERT INTO public.sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at, purpose)
  VALUES (d.tenant_id, d.user_id, app.token_hash(v_token), now() + interval '10 minutes', now() + interval '10 minutes', 'report_delivery')
  RETURNING id INTO v_session;
  UPDATE public.report_deliveries x SET status = 'claimed', session_id = v_session, claimed_at = now(), attempts = x.attempts + 1
   WHERE x.id = d.id;
  RETURN QUERY SELECT d.id, v_token, d.saved_report_id, d.attach_format;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.claim_report_delivery() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.claim_report_delivery() TO acube_worker;
COMMENT ON FUNCTION app.claim_report_delivery() IS 'Claims the oldest scheduled report delivery and mints its one-use, ten-minute session (Z-92a2, ADR-014); the worker''s only, so the API''s role cannot mint one. A delivery claimed three times without a file goes as the link.';

-- +goose StatementBegin
CREATE FUNCTION app.bind_report_delivery(p_token text)
RETURNS TABLE (tenant_id uuid, user_id uuid, session_id uuid, mfa_verified_at timestamptz,
               keep_signed_in boolean, idle_expires_at timestamptz, absolute_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s record;
BEGIN
  IF pg_current_xact_id_if_assigned() IS NOT NULL THEN
    RAISE EXCEPTION 'bind_report_delivery must be the first statement of a fresh transaction' USING ERRCODE = 'ACB01';
  END IF;
  SELECT x.id, x.tenant_id, x.user_id, x.mfa_verified_at, x.keep_signed_in, x.idle_expires_at, x.absolute_expires_at, d.id AS delivery, d.saved_report_id
    INTO s
    FROM public.sessions x
    JOIN public.report_deliveries d ON d.tenant_id = x.tenant_id AND d.session_id = x.id AND d.status = 'claimed' AND d.bound_at IS NULL
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.token_hash = app.token_hash(p_token)
     AND x.purpose = 'report_delivery'
     AND x.revoked_at IS NULL
     AND x.idle_expires_at > now()
     AND x.absolute_expires_at > now()
   FOR UPDATE OF d;
  -- Checked again at the moment of use: a recipient who now needs two-step verification, whose
  -- access ended, or who no longer sees the report gets the link instead.
  IF NOT FOUND OR app.user_access_ended(s.tenant_id, s.user_id) OR app.user_is_privileged(s.tenant_id, s.user_id)
     OR NOT app.user_sees_saved_report(s.tenant_id, s.user_id, s.saved_report_id) THEN
    RETURN;
  END IF;
  UPDATE public.report_deliveries d SET bound_at = now() WHERE d.id = s.delivery;
  INSERT INTO app.tenant_bindings AS b (backend_pid, postmaster_start, xact_id, tenant_id, user_id, session_id, bound_at)
  VALUES (pg_backend_pid(), pg_postmaster_start_time(), pg_current_xact_id(), s.tenant_id, s.user_id, s.id, now())
  ON CONFLICT (backend_pid) DO UPDATE
     SET postmaster_start = EXCLUDED.postmaster_start, xact_id = EXCLUDED.xact_id,
         tenant_id = EXCLUDED.tenant_id, user_id = EXCLUDED.user_id,
         session_id = EXCLUDED.session_id, bound_at = EXCLUDED.bound_at;
  RETURN QUERY SELECT s.tenant_id, s.user_id, s.id, s.mfa_verified_at, s.keep_signed_in,
                      s.idle_expires_at, s.absolute_expires_at;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bind_report_delivery(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bind_report_delivery(text) TO acube_app;
COMMENT ON FUNCTION app.bind_report_delivery(text) IS 'Binds a scheduled report delivery''s one-use session (Z-92a2, ADR-014) as bind_session binds a sign-in, after checking that the recipient is active, needs no two-step verification and sees the saved report; empty otherwise. Never binds a sign-in session.';

-- +goose StatementBegin
CREATE FUNCTION app.queue_report_file(p_delivery uuid, p_name text, p_type text, p_data bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; d record; v_type text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  SELECT x.* INTO d FROM public.report_deliveries x
   WHERE x.id = p_delivery AND x.tenant_id = b.tenant_id AND x.user_id = b.user_id AND x.session_id = b.session_id
     AND x.status = 'claimed' AND x.bound_at IS NOT NULL
   FOR UPDATE;
  IF b.session_id IS NULL OR NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  v_type := CASE d.attach_format WHEN 'csv' THEN 'text/csv' WHEN 'pdf' THEN 'application/pdf'
              ELSE 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' END;
  IF p_data IS NULL OR length(p_data) NOT BETWEEN 1 AND 5242880
     OR p_name !~ ('^[A-Za-z0-9][A-Za-z0-9 ._(),&-]{0,150}\.' || d.attach_format || '$') OR p_name ~ '\.\.'
     OR p_type IS DISTINCT FROM v_type THEN
    RAISE EXCEPTION 'not a report file' USING ERRCODE = '22023';
  END IF;
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
  VALUES (d.tenant_id, d.user_id, 'notification',
          app.mailer_encrypt(pg_catalog.jsonb_build_object('subject', d.subject, 'intro', d.intro, 'title', d.title, 'link', d.link_path,
                             'file_name', p_name, 'file_type', p_type, 'file_base64', translate(encode(p_data, 'base64'), E'\n', ''))::text),
          'notification', d.notification_id);
  UPDATE public.report_deliveries x SET status = 'file_sent', finished_at = clock_timestamp(), session_id = NULL, claimed_at = NULL
   WHERE x.id = d.id;
  UPDATE public.sessions s SET revoked_at = now() WHERE s.tenant_id = d.tenant_id AND s.id = d.session_id;
  -- Who was sent which report's file, when and in what form; never the figures.
  PERFORM app.write_audit(d.tenant_id, 'user', d.user_id, 'report.schedule_file_sent', 'saved_report', d.saved_report_id,
                          pg_catalog.jsonb_build_object('format', d.attach_format, 'fileName', p_name, 'bytes', length(p_data)));
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.queue_report_file(uuid, text, text, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.queue_report_file(uuid, text, text, bytea) TO acube_app;
COMMENT ON FUNCTION app.queue_report_file(uuid, text, text, bytea) IS 'Queues a scheduled report''s file, encrypted to the mailer''s key, for the recipient bound to its delivery session (Z-92a2, ADR-014); one CSV, Excel or PDF file of at most 5 MiB; ends the session.';

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.report_schedules_run(p_now timestamptz) RETURNS TABLE (sent integer, notified integer, waiting integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  t record; s record; r record; nt record; sr record; v_from date; v_to date; v_link text;
  v_local timestamp; v_sent integer := 0; v_notified integer := 0; v_waiting integer := 0;
  v_ready boolean; v_company_on boolean; v_template_on boolean; v_title text; v_id uuid; v_why text;
  v_subject text; v_intro text; v_n integer; v_files boolean;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'give the time of the run' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO nt FROM app.notification_types x WHERE x.notification_type = 'report.scheduled';
  FOR t IN SELECT tn.id, tn.name, tn.timezone FROM public.tenants tn WHERE tn.status = 'active' ORDER BY tn.id LOOP
    v_local := p_now AT TIME ZONE t.timezone;
    v_ready := coalesce((SELECT x.sending_enabled FROM public.email_sender_settings x WHERE x.tenant_id = t.id), false)
               AND EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active');
    IF NOT v_ready THEN
      v_waiting := v_waiting + (SELECT count(*)::integer FROM public.report_schedules x
                                 WHERE x.tenant_id = t.id AND x.next_run_on + x.send_time <= v_local);
      CONTINUE;
    END IF;
    v_company_on := coalesce((SELECT x.system_email FROM public.notification_settings x WHERE x.tenant_id = t.id), true);
    -- Z-92a2 (D-40): the company still allows a file with its scheduled reports.
    v_files := coalesce((SELECT x.report_attachments FROM public.notification_settings x WHERE x.tenant_id = t.id), false);
    v_template_on := NOT EXISTS (SELECT 1 FROM public.notification_templates x WHERE x.tenant_id = t.id
                                    AND x.notification_type = 'report.scheduled' AND NOT x.enabled);
    FOR s IN SELECT x.* FROM public.report_schedules x
              WHERE x.tenant_id = t.id AND x.next_run_on + x.send_time <= v_local
              ORDER BY x.next_run_on, x.id FOR UPDATE SKIP LOCKED LOOP
      -- Z-40e1 (D-30 (1)): the notice and the email name the report and its period, and link to it.
      SELECT x.name, x.report_key, x.period, x.from_date, x.to_date INTO sr
        FROM public.saved_reports x WHERE x.tenant_id = t.id AND x.id = s.saved_report_id;
      SELECT p.from_date, p.to_date INTO v_from, v_to FROM app.saved_report_period(sr.period, sr.from_date, sr.to_date, v_local::date) p;
      v_title := left(sr.name || CASE WHEN sr.report_key IN ('headcount', 'access_review') THEN ', on ' || to_char(v_to, 'FMDD Mon YYYY')
                      ELSE ', ' || to_char(v_from, 'FMDD Mon YYYY') || ' to ' || to_char(v_to, 'FMDD Mon YYYY') END, 200);
      v_link := '/reports/saved/' || s.saved_report_id::text;
      v_n := 0;
      FOR r IN
        SELECT u.id, coalesce((SELECT coalesce(nullif(btrim(e.preferred_name), ''), e.first_name) FROM public.employees e
                                WHERE e.tenant_id = u.tenant_id AND e.user_id = u.id ORDER BY e.joining_date DESC LIMIT 1),
                             split_part(btrim(u.display_name), ' ', 1)) AS first_name
          FROM public.report_schedule_recipients x
          JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id
         WHERE x.tenant_id = t.id AND x.schedule_id = s.id AND app.user_sees_saved_report(t.id, u.id, s.saved_report_id)
         ORDER BY u.id
      LOOP
        v_id := NULL;
        INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key, created_at)
        VALUES (t.id, r.id, nt.notification_type, nt.category, v_title, v_link,
                'report.scheduled:' || s.id::text || ':' || s.next_run_on::text, p_now)
        ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
          CONTINUE;
        END IF;
        v_n := v_n + 1;
        v_why := NULL;
        IF NOT v_company_on THEN
          v_why := 'company_switch';
        ELSIF NOT v_template_on THEN
          v_why := 'template_switch';
        ELSIF EXISTS (SELECT 1 FROM public.notification_preferences x WHERE x.tenant_id = t.id AND x.user_id = r.id
                         AND x.category = nt.category AND NOT x.email_enabled) THEN
          v_why := 'preference';
        END IF;
        IF v_why IS NOT NULL THEN
          INSERT INTO public.notification_deliveries (tenant_id, notification_id, channel, status, last_error)
          VALUES (t.id, v_id, 'email', 'suppressed', v_why);
          CONTINUE;
        END IF;
        SELECT coalesce(x.subject, nt.default_subject), coalesce(x.intro, nt.default_intro) INTO v_subject, v_intro
          FROM (SELECT 1) one LEFT JOIN public.notification_templates x ON x.tenant_id = t.id AND x.notification_type = nt.notification_type;
        v_subject := replace(replace(replace(v_subject, '{first_name}', coalesce(r.first_name, '')), '{company}', t.name), '{link}', v_link);
        v_intro := replace(replace(replace(v_intro, '{first_name}', coalesce(r.first_name, '')), '{company}', t.name), '{link}', v_link);
        v_subject := regexp_replace(v_subject, '[\r\n\t]+', ' ', 'g');
        -- Z-92a2 (owner decision D-40; ADR-014): a recipient who needs no two-step verification gets
        -- the file of an aggregate report while its schedule and the company still attach one; the
        -- worker builds it under their own access. Anyone else gets the link, as before.
        IF v_files AND s.attach_format IS NOT NULL AND sr.report_key IN ('headcount', 'movement', 'leave', 'attendance', 'timesheets', 'helpdesk')
           AND NOT app.user_is_privileged(t.id, r.id) THEN
          INSERT INTO public.report_deliveries (tenant_id, saved_report_id, user_id, notification_id, attach_format, subject, intro, title, link_path)
          VALUES (t.id, s.saved_report_id, r.id, v_id, s.attach_format, v_subject, v_intro, v_title, v_link);
        ELSE
          INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
          VALUES (t.id, r.id, 'notification',
                  app.mailer_encrypt(pg_catalog.jsonb_build_object('subject', v_subject, 'intro', v_intro, 'title', v_title, 'link', v_link)::text),
                  'notification', v_id);
        END IF;
        INSERT INTO public.notification_deliveries (tenant_id, notification_id, channel, status)
        VALUES (t.id, v_id, 'email', 'queued');
      END LOOP;
      UPDATE public.report_schedules
         SET last_sent_at = p_now, last_sent_on = s.next_run_on,
             next_run_on = app.report_schedule_next(s.cadence, s.weekday, s.day_of_month, v_local::date + 1), updated_at = p_now
       WHERE tenant_id = t.id AND id = s.id;
      -- The schedule is part of the saved report: its version (the ETag) counts the move (the guard).
      UPDATE public.saved_reports SET updated_at = p_now WHERE tenant_id = t.id AND id = s.saved_report_id;
      PERFORM app.write_audit(t.id, 'system', NULL, 'report.schedule_sent', 'saved_report', s.saved_report_id,
                              pg_catalog.jsonb_build_object('dueOn', s.next_run_on::text, 'recipients', v_n));
      v_sent := v_sent + 1;
      v_notified := v_notified + v_n;
    END LOOP;
  END LOOP;
  RETURN QUERY SELECT v_sent, v_notified, v_waiting;
END
$$;
-- +goose StatementEnd

INSERT INTO app.database_audit_actions (action) VALUES ('report.schedule_file_sent');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00237 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.database_audit_actions WHERE action = 'report.schedule_file_sent';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.report_schedules_run(p_now timestamptz) RETURNS TABLE (sent integer, notified integer, waiting integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  t record; s record; r record; nt record; sr record; v_from date; v_to date; v_link text;
  v_local timestamp; v_sent integer := 0; v_notified integer := 0; v_waiting integer := 0;
  v_ready boolean; v_company_on boolean; v_template_on boolean; v_title text; v_id uuid; v_why text;
  v_subject text; v_intro text; v_n integer;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'give the time of the run' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO nt FROM app.notification_types x WHERE x.notification_type = 'report.scheduled';
  FOR t IN SELECT tn.id, tn.name, tn.timezone FROM public.tenants tn WHERE tn.status = 'active' ORDER BY tn.id LOOP
    v_local := p_now AT TIME ZONE t.timezone;
    v_ready := coalesce((SELECT x.sending_enabled FROM public.email_sender_settings x WHERE x.tenant_id = t.id), false)
               AND EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active');
    IF NOT v_ready THEN
      v_waiting := v_waiting + (SELECT count(*)::integer FROM public.report_schedules x
                                 WHERE x.tenant_id = t.id AND x.next_run_on + x.send_time <= v_local);
      CONTINUE;
    END IF;
    v_company_on := coalesce((SELECT x.system_email FROM public.notification_settings x WHERE x.tenant_id = t.id), true);
    v_template_on := NOT EXISTS (SELECT 1 FROM public.notification_templates x WHERE x.tenant_id = t.id
                                    AND x.notification_type = 'report.scheduled' AND NOT x.enabled);
    FOR s IN SELECT x.* FROM public.report_schedules x
              WHERE x.tenant_id = t.id AND x.next_run_on + x.send_time <= v_local
              ORDER BY x.next_run_on, x.id FOR UPDATE SKIP LOCKED LOOP
      -- Z-40e1 (D-30 (1)): the notice and the email name the report and its period, and link to it.
      SELECT x.name, x.report_key, x.period, x.from_date, x.to_date INTO sr
        FROM public.saved_reports x WHERE x.tenant_id = t.id AND x.id = s.saved_report_id;
      SELECT p.from_date, p.to_date INTO v_from, v_to FROM app.saved_report_period(sr.period, sr.from_date, sr.to_date, v_local::date) p;
      v_title := left(sr.name || CASE WHEN sr.report_key IN ('headcount', 'access_review') THEN ', on ' || to_char(v_to, 'FMDD Mon YYYY')
                      ELSE ', ' || to_char(v_from, 'FMDD Mon YYYY') || ' to ' || to_char(v_to, 'FMDD Mon YYYY') END, 200);
      v_link := '/reports/saved/' || s.saved_report_id::text;
      v_n := 0;
      FOR r IN
        SELECT u.id, coalesce((SELECT coalesce(nullif(btrim(e.preferred_name), ''), e.first_name) FROM public.employees e
                                WHERE e.tenant_id = u.tenant_id AND e.user_id = u.id ORDER BY e.joining_date DESC LIMIT 1),
                             split_part(btrim(u.display_name), ' ', 1)) AS first_name
          FROM public.report_schedule_recipients x
          JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id
         WHERE x.tenant_id = t.id AND x.schedule_id = s.id AND app.user_sees_saved_report(t.id, u.id, s.saved_report_id)
         ORDER BY u.id
      LOOP
        v_id := NULL;
        INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key, created_at)
        VALUES (t.id, r.id, nt.notification_type, nt.category, v_title, v_link,
                'report.scheduled:' || s.id::text || ':' || s.next_run_on::text, p_now)
        ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
          CONTINUE;
        END IF;
        v_n := v_n + 1;
        v_why := NULL;
        IF NOT v_company_on THEN
          v_why := 'company_switch';
        ELSIF NOT v_template_on THEN
          v_why := 'template_switch';
        ELSIF EXISTS (SELECT 1 FROM public.notification_preferences x WHERE x.tenant_id = t.id AND x.user_id = r.id
                         AND x.category = nt.category AND NOT x.email_enabled) THEN
          v_why := 'preference';
        END IF;
        IF v_why IS NOT NULL THEN
          INSERT INTO public.notification_deliveries (tenant_id, notification_id, channel, status, last_error)
          VALUES (t.id, v_id, 'email', 'suppressed', v_why);
          CONTINUE;
        END IF;
        SELECT coalesce(x.subject, nt.default_subject), coalesce(x.intro, nt.default_intro) INTO v_subject, v_intro
          FROM (SELECT 1) one LEFT JOIN public.notification_templates x ON x.tenant_id = t.id AND x.notification_type = nt.notification_type;
        v_subject := replace(replace(replace(v_subject, '{first_name}', coalesce(r.first_name, '')), '{company}', t.name), '{link}', v_link);
        v_intro := replace(replace(replace(v_intro, '{first_name}', coalesce(r.first_name, '')), '{company}', t.name), '{link}', v_link);
        v_subject := regexp_replace(v_subject, '[\r\n\t]+', ' ', 'g');
        INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
        VALUES (t.id, r.id, 'notification',
                app.mailer_encrypt(pg_catalog.jsonb_build_object('subject', v_subject, 'intro', v_intro, 'title', v_title, 'link', v_link)::text),
                'notification', v_id);
        INSERT INTO public.notification_deliveries (tenant_id, notification_id, channel, status)
        VALUES (t.id, v_id, 'email', 'queued');
      END LOOP;
      UPDATE public.report_schedules
         SET last_sent_at = p_now, last_sent_on = s.next_run_on,
             next_run_on = app.report_schedule_next(s.cadence, s.weekday, s.day_of_month, v_local::date + 1), updated_at = p_now
       WHERE tenant_id = t.id AND id = s.id;
      -- The schedule is part of the saved report: its version (the ETag) counts the move (the guard).
      UPDATE public.saved_reports SET updated_at = p_now WHERE tenant_id = t.id AND id = s.saved_report_id;
      PERFORM app.write_audit(t.id, 'system', NULL, 'report.schedule_sent', 'saved_report', s.saved_report_id,
                              pg_catalog.jsonb_build_object('dueOn', s.next_run_on::text, 'recipients', v_n));
      v_sent := v_sent + 1;
      v_notified := v_notified + v_n;
    END LOOP;
  END LOOP;
  RETURN QUERY SELECT v_sent, v_notified, v_waiting;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.queue_report_file(uuid, text, text, bytea);
DROP FUNCTION app.bind_report_delivery(text);
DROP FUNCTION app.claim_report_delivery();
DROP FUNCTION app.report_delivery_link_only(uuid, text);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.list_live_sessions()
RETURNS TABLE (id uuid, user_id uuid, display_name text, email text, created_at timestamptz,
               last_seen_at timestamptz, ip text, user_agent text, is_current boolean, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('users.view') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  RETURN QUERY
  SELECT s.id, u.id, u.display_name, u.email, s.created_at, s.last_seen_at, host(s.ip), s.user_agent,
         s.id = b.session_id, count(*) OVER ()
    FROM public.sessions s
    JOIN public.users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
   WHERE s.tenant_id = b.tenant_id AND s.revoked_at IS NULL
     AND s.idle_expires_at > now() AND s.absolute_expires_at > now()
     AND app.current_user_covers_user('users.view', u.id)
   ORDER BY s.last_seen_at DESC, s.id DESC
   LIMIT 200;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bind_session(p_token text)
RETURNS TABLE (tenant_id uuid, user_id uuid, session_id uuid, mfa_verified_at timestamptz,
               keep_signed_in boolean, idle_expires_at timestamptz, absolute_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s record; n integer;
BEGIN
  IF pg_current_xact_id_if_assigned() IS NOT NULL THEN
    RAISE EXCEPTION 'bind_session must be the first statement of a fresh transaction' USING ERRCODE = 'ACB01';
  END IF;
  SELECT x.id, x.tenant_id, x.user_id, x.mfa_verified_at, x.keep_signed_in, x.idle_expires_at, x.absolute_expires_at
    INTO s
    FROM public.sessions x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.token_hash = app.token_hash(p_token)
     AND x.revoked_at IS NULL
     AND x.idle_expires_at > now()
     AND x.absolute_expires_at > now();
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF app.user_access_ended(s.tenant_id, s.user_id) THEN
    UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = s.tenant_id AND x.user_id = s.user_id AND x.revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN
      PERFORM app.write_audit(s.tenant_id, 'system', NULL, 'auth.session_ended_exited', 'user', s.user_id, pg_catalog.jsonb_build_object('sessions', n));
    END IF;
    RETURN;
  END IF;
  INSERT INTO app.tenant_bindings AS b (backend_pid, postmaster_start, xact_id, tenant_id, user_id, session_id, bound_at)
  VALUES (pg_backend_pid(), pg_postmaster_start_time(), pg_current_xact_id(), s.tenant_id, s.user_id, s.id, now())
  ON CONFLICT (backend_pid) DO UPDATE
     SET postmaster_start = EXCLUDED.postmaster_start, xact_id = EXCLUDED.xact_id,
         tenant_id = EXCLUDED.tenant_id, user_id = EXCLUDED.user_id,
         session_id = EXCLUDED.session_id, bound_at = EXCLUDED.bound_at;
  RETURN QUERY SELECT s.tenant_id, s.user_id, s.id, s.mfa_verified_at, s.keep_signed_in,
                      s.idle_expires_at, s.absolute_expires_at;
END
$$;
-- +goose StatementEnd
DROP TABLE report_deliveries;
DELETE FROM app.auth_email_outbox WHERE length(payload_ciphertext) > 8192;
ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_payload_ciphertext_check,
  ADD CONSTRAINT auth_email_outbox_payload_ciphertext_check CHECK (length(payload_ciphertext) BETWEEN 1 AND 8192);
DELETE FROM sessions WHERE purpose <> 'web';
ALTER TABLE sessions DROP COLUMN purpose;
