-- +goose Up
-- Z-40e1 (owner decision D-30 (1), (2); KL-159; IMP-338). Scheduled report emails:
-- 1. notification_settings.report_attachments: the company's switch (an org admin's, off by default)
--    that lets a schedule of an aggregate report attach a file (D-30 (2)). Part of the notifications
--    policy area, so it is versioned, audited and lockable with it.
-- 2. report_schedules.attach_format: the file a schedule attaches (csv, xlsx or pdf), or null for a
--    link only. The application sets it only for aggregate reports while the switch is on; the
--    worker attaches it only while both still hold (Z-40e2).
-- 3. app.saved_report_period: a saved period's first and last day on a day, as the application's
--    Resolve.
-- 4. app.report_attachments_on(): whether the bound company allows attachments, for any of its
--    users (the settings table is the org admin's).
-- 5. app.report_schedules_run: the notice and the email name the report and its period and link to
--    the saved report (D-30 (1)); still never the figures.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

ALTER TABLE notification_settings ADD COLUMN report_attachments boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN notification_settings.report_attachments IS 'Whether schedules of aggregate reports may attach a CSV, Excel or PDF file to their email (Z-40e, owner decision D-30 (2)). Off by default; an org admin switches it on.';
GRANT INSERT (report_attachments), UPDATE (report_attachments) ON notification_settings TO acube_app;

ALTER TABLE report_schedules ADD COLUMN attach_format text CHECK (attach_format IN ('csv', 'xlsx', 'pdf'));
COMMENT ON COLUMN report_schedules.attach_format IS 'The file the schedule attaches to its email (Z-40e, D-30 (2)): csv, xlsx or pdf, or null for a link only. Set only for an aggregate report while the company allows attachments; attached only while both still hold and the recipient can open the report.';
GRANT INSERT (attach_format), UPDATE (attach_format) ON report_schedules TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.saved_report_period(p_period text, p_from date, p_to date, p_today date)
RETURNS TABLE (from_date date, to_date date)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE p_period
           WHEN 'this_month' THEN date_trunc('month', p_today)::date
           WHEN 'last_month' THEN (date_trunc('month', p_today) - interval '1 month')::date
           WHEN 'this_quarter' THEN date_trunc('quarter', p_today)::date
           WHEN 'last_quarter' THEN (date_trunc('quarter', p_today) - interval '3 months')::date
           WHEN 'this_financial_year' THEN make_date(extract(year FROM p_today)::int - CASE WHEN extract(month FROM p_today) < 4 THEN 1 ELSE 0 END, 4, 1)
           WHEN 'last_financial_year' THEN make_date(extract(year FROM p_today)::int - CASE WHEN extract(month FROM p_today) < 4 THEN 2 ELSE 1 END, 4, 1)
           ELSE p_from END,
         CASE p_period
           WHEN 'last_month' THEN (date_trunc('month', p_today) - interval '1 day')::date
           WHEN 'last_quarter' THEN (date_trunc('quarter', p_today) - interval '1 day')::date
           WHEN 'last_financial_year' THEN make_date(extract(year FROM p_today)::int - CASE WHEN extract(month FROM p_today) < 4 THEN 1 ELSE 0 END, 3, 31)
           WHEN 'fixed_dates' THEN p_to
           ELSE p_today END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.saved_report_period(text, date, date, date) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.saved_report_period(text, date, date, date) IS 'A saved report period''s first and last day on a day (Z-40e1), as the application resolves it: this month, quarter or financial year end that day; last ones are whole; financial years start on 1 April; fixed dates are as saved.';

-- +goose StatementBegin
CREATE FUNCTION app.report_attachments_on() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL
     AND coalesce((SELECT s.report_attachments FROM public.notification_settings s WHERE s.tenant_id = app.current_tenant_id()), false)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.report_attachments_on() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.report_attachments_on() TO acube_app;
COMMENT ON FUNCTION app.report_attachments_on() IS 'Whether the bound company lets schedules of aggregate reports attach a file (Z-40e1, owner decision D-30 (2)), for any of its users; false without a bound user.';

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
REVOKE EXECUTE ON FUNCTION app.report_schedules_run(timestamptz) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.report_schedules_run(timestamptz) TO acube_worker;
COMMENT ON FUNCTION app.report_schedules_run(timestamptz) IS 'The worker''s scheduled report job (IMP-180; Z-40e1, D-30): for each active company that sends email, each schedule due by now in its time zone tells each recipient who can still open the saved report once (in the app, and by email unless turned off), naming the report and its period and linking to it, never with the figures, then moves to its next day; audited report.schedule_sent. Companies that do not send email keep their schedules waiting. Returns schedules sent, notifications written and schedules waiting. acube_worker only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00208 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.report_schedules_run(p_now timestamptz) RETURNS TABLE (sent integer, notified integer, waiting integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  t record; s record; r record; nt record;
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
      v_title := replace(nt.title, '{date}', to_char(s.next_run_on, 'FMDD Mon YYYY'));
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
        VALUES (t.id, r.id, nt.notification_type, nt.category, v_title, nt.link_path,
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
        v_subject := replace(replace(replace(v_subject, '{first_name}', coalesce(r.first_name, '')), '{company}', t.name), '{link}', nt.link_path);
        v_intro := replace(replace(replace(v_intro, '{first_name}', coalesce(r.first_name, '')), '{company}', t.name), '{link}', nt.link_path);
        v_subject := regexp_replace(v_subject, '[\r\n\t]+', ' ', 'g');
        INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
        VALUES (t.id, r.id, 'notification',
                app.mailer_encrypt(pg_catalog.jsonb_build_object('subject', v_subject, 'intro', v_intro, 'title', v_title, 'link', nt.link_path)::text),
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
REVOKE EXECUTE ON FUNCTION app.report_schedules_run(timestamptz) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.report_schedules_run(timestamptz) TO acube_worker;
COMMENT ON FUNCTION app.report_schedules_run(timestamptz) IS 'The worker''s scheduled report job (IMP-180): for each active company that sends email, each schedule due by now in its time zone tells each recipient who can still open the saved report once (in the app, and by email unless turned off), with a link and never the figures, then moves to its next day; audited report.schedule_sent. Companies that do not send email keep their schedules waiting. Returns schedules sent, notifications written and schedules waiting. acube_worker only.';
DROP FUNCTION app.report_attachments_on();
DROP FUNCTION app.saved_report_period(text, date, date, date);
REVOKE INSERT (attach_format), UPDATE (attach_format) ON report_schedules FROM acube_app;
ALTER TABLE report_schedules DROP COLUMN attach_format;
REVOKE INSERT (report_attachments), UPDATE (report_attachments) ON notification_settings FROM acube_app;
ALTER TABLE notification_settings DROP COLUMN report_attachments;
