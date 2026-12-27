-- Migration 00278 (UX-D-032; owner decision D-81 (2)): a payroll report's "Schedule email".
--   1. payroll_report_schedules: a person's own schedule of one payroll report tab, weekly on a weekday
--      or monthly on a day (1 to 28), with the next day it goes. Each person sees and changes only
--      their own; the API checks they may read the report when they set it.
--   2. Notification type payroll.report_reminder: a sign-in link to the payroll reports, never the
--      figures; an email, not mandatory (the person may switch it off).
--   3. app.payroll_report_schedules_run(now), the worker's: each schedule due on its company's date
--      tells its owner once, while they are active and still read that report for every branch; then
--      moves to the next weekday or month day. A schedule whose owner lost access goes on without a
--      notice, so it resumes if access returns.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
CREATE TABLE payroll_report_schedules (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  user_id      uuid NOT NULL DEFAULT app.current_user_id(),
  report       text NOT NULL CHECK (report IN ('register', 'department', 'structure', 'declarations', 'ytd', 'gratuity')),
  frequency    text NOT NULL CHECK (frequency IN ('weekly', 'monthly')),
  weekday      smallint CHECK (weekday BETWEEN 1 AND 7),
  month_day    smallint CHECK (month_day BETWEEN 1 AND 28),
  next_run_on  date NOT NULL,
  last_sent_on date,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((frequency = 'weekly') = (weekday IS NOT NULL) AND (frequency = 'monthly') = (month_day IS NOT NULL)),
  UNIQUE (tenant_id, user_id, report),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE payroll_report_schedules IS 'A person''s own schedule of a payroll report''s reminder email (UX-D-032; D-81 (2)): weekly on a weekday (1 Monday to 7 Sunday) or monthly on a day (1 to 28); the email is a sign-in link, never the figures.';
SELECT app.apply_tenant_policy('payroll_report_schedules');
CREATE POLICY payroll_report_schedules_own ON payroll_report_schedules AS RESTRICTIVE FOR ALL TO acube_app
  USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
GRANT SELECT, DELETE ON payroll_report_schedules TO acube_app;
GRANT INSERT (tenant_id, report, frequency, weekday, month_day, next_run_on),
      UPDATE (frequency, weekday, month_day, next_run_on, updated_at) ON payroll_report_schedules TO acube_app;

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (109, 'payroll.report_reminder', 'payroll', 'Your scheduled payroll report for {date}: sign in to open it', '/payroll/reports', true, false, 'Payroll', 'Scheduled payroll report',
     'On the day a person scheduled a payroll report for (Schedule email)', 'Your scheduled payroll report',
     'Hi {first_name}, your scheduled payroll report is ready. Sign in to {company} to open it; the email holds no figures.');

INSERT INTO app.application_audit_actions (action) VALUES ('payroll_report.schedule_set'), ('payroll_report.schedule_removed');

-- The next day a schedule goes after a day: the next given weekday, or the given day of the next month
-- it has not passed.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_report_next_run(p_frequency text, p_weekday smallint, p_month_day smallint, p_after date) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE p_frequency
    WHEN 'weekly' THEN p_after + 1 + ((p_weekday - extract(isodow FROM p_after + 1)::int + 7) % 7)
    ELSE CASE WHEN extract(day FROM p_after)::int < p_month_day
              THEN make_date(extract(year FROM p_after)::int, extract(month FROM p_after)::int, p_month_day)
              ELSE (date_trunc('month', p_after) + interval '1 month')::date + (p_month_day - 1) END
  END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_report_next_run(text, smallint, smallint, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payroll_report_next_run(text, smallint, smallint, date) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.payroll_report_schedules_run(p_now timestamptz) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s record; v_today date; v_codes text[]; v_sent integer := 0;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'give the time of the run' USING ERRCODE = '22023';
  END IF;
  FOR s IN
    SELECT x.*, t.timezone FROM public.payroll_report_schedules x
      JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
     WHERE x.next_run_on <= (p_now AT TIME ZONE t.timezone)::date
     ORDER BY x.tenant_id, x.next_run_on, x.id
       FOR UPDATE OF x SKIP LOCKED
  LOOP
    v_today := (p_now AT TIME ZONE s.timezone)::date;
    v_codes := CASE WHEN s.report IN ('register', 'department', 'ytd')
                    THEN ARRAY['payroll.runs.view', 'payroll.runs.manage', 'payroll.runs.approve']
                    ELSE ARRAY['payroll.salary.view', 'payroll.salary.manage', 'payroll.settings.manage'] END;
    IF EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = s.tenant_id AND u.id = s.user_id AND u.status = 'active')
       AND EXISTS (SELECT 1 FROM public.user_roles ur
                     JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                      AND rp.grant_kind = 'use' AND rp.permission_code = ANY (v_codes)
                    WHERE ur.tenant_id = s.tenant_id AND ur.user_id = s.user_id AND ur.all_branches) THEN
      PERFORM app.notify_in(s.tenant_id, 'payroll.report_reminder', ARRAY[s.user_id], NULL,
                            jsonb_build_object('date', to_char(v_today, 'FMDD Mon YYYY')), true);
      UPDATE public.payroll_report_schedules SET last_sent_on = v_today WHERE id = s.id;
      v_sent := v_sent + 1;
    END IF;
    UPDATE public.payroll_report_schedules
       SET next_run_on = app.payroll_report_next_run(s.frequency, s.weekday, s.month_day, v_today)
     WHERE id = s.id;
  END LOOP;
  RETURN v_sent;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_report_schedules_run(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payroll_report_schedules_run(timestamptz) TO acube_worker;
COMMENT ON FUNCTION app.payroll_report_schedules_run(timestamptz) IS 'Sends each due payroll report schedule''s sign-in link to its owner while they read that report for every branch (UX-D-032; D-81 (2)), then moves it on; the worker''s only. Returns how many were sent.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00278 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.payroll_report_schedules_run(timestamptz);
DROP FUNCTION app.payroll_report_next_run(text, smallint, smallint, date);
DELETE FROM app.application_audit_actions WHERE action IN ('payroll_report.schedule_set', 'payroll_report.schedule_removed');
DELETE FROM public.notifications WHERE notification_type = 'payroll.report_reminder';
DELETE FROM app.notification_types WHERE notification_type = 'payroll.report_reminder';
DROP TABLE payroll_report_schedules;
