-- +goose Up
-- IMP-180 (owner decision 2026-12-16 item 23; RPT-002): saved report views and their scheduled email.
-- A saved report is a report of IMP-070 (headcount, joiners and leavers, leave, attendance, timesheet
-- hours) with its period and filters, named by the person who saved it and optionally shared with roles
-- of the company. It keeps no figures: whoever opens it runs the report again under their own
-- permissions and branch scope (the report's module codes included), so sharing never widens what a
-- viewer sees. A schedule tells chosen people of the company, by email with a link and never the data,
-- that the report is ready to open; it waits until the company sends email (IMP-172). Nothing here is
-- an HR rule or a compliance claim.
-- 1. Audit actions report.saved_created, .saved_updated, .saved_deleted, .saved_exported,
--    .schedule_set and .schedule_removed (the application's); report.schedule_sent (the database's).
-- 2. saved_reports: owner (the database's: whoever saves it), report key (fixed once saved), name
--    (unique per owner whatever the case), period (a rolling period or fixed dates of at most 366 days),
--    branch and department filters. Read by its owner and by holders of a role it is shared with, each
--    holding reports.view; written and deleted by its owner only.
-- 3. saved_report_shares: the roles a saved report is shared with; written by the owner.
-- 4. report_schedules: one per saved report: weekly (a weekday), monthly or quarterly (a day 1 to 28),
--    a time of day in the company's time zone, the next day it is due and when it was last sent; written
--    by the owner; the next day is the database's.
-- 5. report_schedule_recipients: users of the company who can open the saved report (checked when added
--    and again at each send).
-- 6. app.user_sees_saved_report, app.bound_user_sees_saved_report, app.saved_report_audience,
--    app.report_email_ready and app.report_schedule_next.
-- 7. Notification type report.scheduled (category system, emails, link /reports/saved: no figures,
--    no report name) and app.report_schedules_run, the worker's job (acube_worker only).

-- 1.
INSERT INTO app.application_audit_actions (action) VALUES
  ('report.saved_created'), ('report.saved_updated'), ('report.saved_deleted'), ('report.saved_exported'),
  ('report.schedule_set'), ('report.schedule_removed');
-- Written by the worker's job (app.report_schedules_run), reserved for the database.
INSERT INTO app.database_audit_actions (action) VALUES ('report.schedule_sent');

-- 2.
CREATE TABLE saved_reports (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  owner_user_id uuid NOT NULL,
  report_key    text NOT NULL CHECK (report_key IN ('headcount', 'movement', 'leave', 'attendance', 'timesheets')),
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100 AND name = btrim(name) AND name !~ '[[:cntrl:]]'),
  period        text NOT NULL CHECK (period IN ('this_month', 'last_month', 'this_quarter', 'last_quarter',
                                                'this_financial_year', 'last_financial_year', 'fixed_dates')),
  from_date     date,
  to_date       date,
  branch_id     uuid,
  department_id uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  version       integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  UNIQUE (tenant_id, id),
  CHECK ((period = 'fixed_dates') = (from_date IS NOT NULL) AND (period = 'fixed_dates') = (to_date IS NOT NULL)),
  CHECK (to_date IS NULL OR (to_date >= from_date AND to_date - from_date < 366)),
  FOREIGN KEY (tenant_id, owner_user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments (tenant_id, id)
);
COMMENT ON TABLE saved_reports IS 'A saved report view (IMP-180; owner decision 2026-12-16 item 23, RPT-002): a report with its period and filters, named by its owner and optionally shared with roles. It keeps no figures: each viewer runs it again under their own permissions.';
COMMENT ON COLUMN saved_reports.period IS 'A rolling period resolved on the company''s today when the report is run (this or last month, quarter or financial year from 1 April; "this" ones end today), or fixed dates (from_date, to_date, at most 366 days). Headcount counts on the period''s last day.';
COMMENT ON COLUMN saved_reports.version IS 'The row version for If-Match; counts every change.';
CREATE UNIQUE INDEX saved_reports_name ON saved_reports (tenant_id, owner_user_id, lower(name));
SELECT app.apply_tenant_policy('saved_reports');

-- 3.
CREATE TABLE saved_report_shares (
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  saved_report_id uuid NOT NULL,
  role_id         uuid NOT NULL,
  PRIMARY KEY (tenant_id, saved_report_id, role_id),
  FOREIGN KEY (tenant_id, saved_report_id) REFERENCES saved_reports (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE saved_report_shares IS 'The roles a saved report is shared with (IMP-180): their holders with reports.view list it and run it under their own permissions. Written by the report''s owner.';
CREATE INDEX saved_report_shares_by_role ON saved_report_shares (tenant_id, role_id);
SELECT app.apply_tenant_policy('saved_report_shares');

-- 6. Who sees a saved report: an active user of its company holding reports.view, who owns it or holds
--    a role it is shared with. Internal (the worker's job and the functions below).
-- +goose StatementBegin
CREATE FUNCTION app.user_sees_saved_report(p_tenant uuid, p_user uuid, p_report uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.saved_reports r
      JOIN public.users u ON u.tenant_id = r.tenant_id AND u.id = p_user AND u.status = 'active'
     WHERE r.tenant_id = p_tenant AND r.id = p_report
       AND EXISTS (SELECT 1 FROM public.user_roles ur
                     JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
                    WHERE ur.tenant_id = p_tenant AND ur.user_id = p_user
                      AND rp.permission_code = 'reports.view' AND rp.grant_kind = 'use')
       AND (r.owner_user_id = p_user
            OR EXISTS (SELECT 1 FROM public.saved_report_shares s
                         JOIN public.user_roles ur ON ur.tenant_id = s.tenant_id AND ur.role_id = s.role_id AND ur.user_id = p_user
                        WHERE s.tenant_id = p_tenant AND s.saved_report_id = r.id)))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.user_sees_saved_report(uuid, uuid, uuid) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.user_sees_saved_report(uuid, uuid, uuid) IS 'Whether an active user of the company may open a saved report (IMP-180): holds reports.view and owns it or holds a role it is shared with. Internal.';

-- The bound user may open the saved report now (their session's permissions, two-step included).
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_sees_saved_report(p_report uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND app.current_tenant_id() IS NOT NULL
     AND app.current_user_has_permission('reports.view')
     AND app.user_sees_saved_report(app.current_tenant_id(), app.current_user_id(), p_report)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_sees_saved_report(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.bound_user_sees_saved_report(uuid) TO acube_app;
COMMENT ON FUNCTION app.bound_user_sees_saved_report(uuid) IS 'Whether the bound user may open the saved report now (IMP-180): reports.view in the session and the owner or a holder of a role it is shared with.';

-- The bound user holds a role the saved report is shared with (the row-level policies' second way in;
-- the owner's is the row's own owner column, so a row being inserted needs no lookup of itself).
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_holds_report_share(p_report uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.saved_report_shares s
                   JOIN public.user_roles ur ON ur.tenant_id = s.tenant_id AND ur.role_id = s.role_id AND ur.user_id = app.current_user_id()
                  WHERE s.tenant_id = app.current_tenant_id() AND s.saved_report_id = p_report)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_holds_report_share(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.bound_user_holds_report_share(uuid) TO acube_app;
COMMENT ON FUNCTION app.bound_user_holds_report_share(uuid) IS 'Whether the bound user holds a role the saved report is shared with (IMP-180).';

-- The bound user owns the saved report and holds reports.view now.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_owns_saved_report(p_report uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND app.current_user_has_permission('reports.view')
     AND EXISTS (SELECT 1 FROM public.saved_reports r
                  WHERE r.tenant_id = app.current_tenant_id() AND r.id = p_report AND r.owner_user_id = app.current_user_id())
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_owns_saved_report(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.bound_user_owns_saved_report(uuid) TO acube_app;
COMMENT ON FUNCTION app.bound_user_owns_saved_report(uuid) IS 'Whether the bound user owns the saved report and holds reports.view now (IMP-180): only the owner changes, shares, schedules or deletes it.';

-- 2. (continued) The owner is whoever saves it; the key never changes; the version counts each change.
-- +goose StatementBegin
CREATE FUNCTION app.saved_report_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.owner_user_id <> OLD.owner_user_id OR NEW.report_key <> OLD.report_key THEN
      RAISE EXCEPTION 'a saved report keeps its identity, owner and report' USING ERRCODE = '23514';
    END IF;
    NEW.created_at := OLD.created_at;
    NEW.version := OLD.version + 1;
  ELSE
    NEW.created_at := now();
    NEW.version := 1;
    IF app.current_user_id() IS NOT NULL THEN
      NEW.owner_user_id := app.current_user_id();
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.saved_report_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER saved_reports_guard BEFORE INSERT OR UPDATE ON saved_reports FOR EACH ROW EXECUTE FUNCTION app.saved_report_guard();

REVOKE ALL ON saved_reports FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON saved_reports TO acube_app;
GRANT INSERT (tenant_id, report_key, name, period, from_date, to_date, branch_id, department_id),
  UPDATE (name, period, from_date, to_date, branch_id, department_id) ON saved_reports TO acube_app;
-- Row-based for the owner (a row being inserted or returned needs no lookup of itself), with the shares
-- as the second way to read.
CREATE POLICY saved_reports_select ON saved_reports AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_has_permission('reports.view')
         AND (owner_user_id = app.current_user_id() OR app.bound_user_holds_report_share(id)));
CREATE POLICY saved_reports_insert ON saved_reports AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (owner_user_id = app.current_user_id() AND app.current_user_has_permission('reports.view'));
CREATE POLICY saved_reports_update ON saved_reports AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (owner_user_id = app.current_user_id() AND app.current_user_has_permission('reports.view'))
  WITH CHECK (owner_user_id = app.current_user_id());
CREATE POLICY saved_reports_delete ON saved_reports AS RESTRICTIVE FOR DELETE TO acube_app
  USING (owner_user_id = app.current_user_id() AND app.current_user_has_permission('reports.view'));

-- 3. (continued)
REVOKE ALL ON saved_report_shares FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON saved_report_shares TO acube_app;
GRANT INSERT (tenant_id, saved_report_id, role_id) ON saved_report_shares TO acube_app;
CREATE POLICY saved_report_shares_select ON saved_report_shares AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_sees_saved_report(saved_report_id));
CREATE POLICY saved_report_shares_insert ON saved_report_shares AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_owns_saved_report(saved_report_id));
CREATE POLICY saved_report_shares_delete ON saved_report_shares AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_owns_saved_report(saved_report_id));

-- 6. (continued) The first day on or after p_on that a schedule is due: the weekday (ISO, 1 Monday) of
--    a weekly one; the day of the month (1 to 28) of a monthly one, or of January, April, July and
--    October for a quarterly one.
-- +goose StatementBegin
CREATE FUNCTION app.report_schedule_next(p_cadence text, p_weekday integer, p_day integer, p_on date) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_month date; v_d date;
BEGIN
  IF p_on IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_cadence = 'weekly' THEN
    RETURN p_on + ((p_weekday - extract(isodow FROM p_on)::integer + 7) % 7);
  END IF;
  v_month := date_trunc('month', p_on)::date;
  LOOP
    IF p_cadence = 'monthly' OR extract(month FROM v_month)::integer IN (1, 4, 7, 10) THEN
      v_d := v_month + (p_day - 1);
      IF v_d >= p_on THEN
        RETURN v_d;
      END IF;
    END IF;
    v_month := (v_month + interval '1 month')::date;
  END LOOP;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.report_schedule_next(text, integer, integer, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.report_schedule_next(text, integer, integer, date) TO acube_app;
COMMENT ON FUNCTION app.report_schedule_next(text, integer, integer, date) IS 'The first day on or after a date that a report schedule is due (IMP-180): weekly on a weekday (ISO), monthly on a day 1 to 28, quarterly on that day of January, April, July and October.';

-- 4.
CREATE TABLE report_schedules (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  saved_report_id uuid NOT NULL,
  cadence         text NOT NULL CHECK (cadence IN ('weekly', 'monthly', 'quarterly')),
  weekday         smallint CHECK (weekday BETWEEN 1 AND 7),
  day_of_month    smallint CHECK (day_of_month BETWEEN 1 AND 28),
  send_time       time NOT NULL DEFAULT '09:00' CHECK (send_time = date_trunc('minute', send_time)),
  next_run_on     date NOT NULL,
  last_sent_at    timestamptz,
  last_sent_on    date,
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, saved_report_id),
  CHECK ((cadence = 'weekly') = (weekday IS NOT NULL) AND (cadence = 'weekly') <> (day_of_month IS NOT NULL)),
  FOREIGN KEY (tenant_id, saved_report_id) REFERENCES saved_reports (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id) ON DELETE SET NULL (created_by)
);
COMMENT ON TABLE report_schedules IS 'A saved report''s schedule (IMP-180; item 23, RPT-002): weekly, monthly or quarterly at a time in the company''s time zone. The worker tells the recipients by email, with a link and never the figures, once the company sends email (IMP-172); until then it waits.';
COMMENT ON COLUMN report_schedules.next_run_on IS 'The next day it is due, the database''s: the first matching day on or after the company''s today when set, then after each send.';
SELECT app.apply_tenant_policy('report_schedules');

-- The owner sets it; the next day and who set it are the database's. The worker (no bound user) moves
-- the next day on after each send.
-- +goose StatementBegin
CREATE FUNCTION app.report_schedule_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW; -- the owner: migrations, seeds and the worker's job
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.saved_report_id <> OLD.saved_report_id THEN
      RAISE EXCEPTION 'a schedule keeps its saved report' USING ERRCODE = '23514';
    END IF;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.last_sent_at := OLD.last_sent_at;
    NEW.last_sent_on := OLD.last_sent_on;
  ELSE
    NEW.created_by := app.current_user_id();
    NEW.created_at := now();
    NEW.last_sent_at := NULL;
    NEW.last_sent_on := NULL;
  END IF;
  -- A schedule changed on a day it already went is next due after that day, never twice the same day.
  NEW.next_run_on := app.report_schedule_next(NEW.cadence, NEW.weekday, NEW.day_of_month,
                       greatest(app.company_today(NEW.tenant_id), NEW.last_sent_on + 1));
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.report_schedule_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER report_schedules_guard BEFORE INSERT OR UPDATE ON report_schedules FOR EACH ROW EXECUTE FUNCTION app.report_schedule_guard();

REVOKE ALL ON report_schedules FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON report_schedules TO acube_app;
GRANT INSERT (tenant_id, saved_report_id, cadence, weekday, day_of_month, send_time),
  UPDATE (cadence, weekday, day_of_month, send_time) ON report_schedules TO acube_app;
CREATE POLICY report_schedules_select ON report_schedules AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_sees_saved_report(saved_report_id));
CREATE POLICY report_schedules_insert ON report_schedules AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_owns_saved_report(saved_report_id));
CREATE POLICY report_schedules_update ON report_schedules AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_owns_saved_report(saved_report_id)) WITH CHECK (app.bound_user_owns_saved_report(saved_report_id));
CREATE POLICY report_schedules_delete ON report_schedules AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_owns_saved_report(saved_report_id));

-- 5.
CREATE TABLE report_schedule_recipients (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  schedule_id uuid NOT NULL,
  user_id     uuid NOT NULL,
  PRIMARY KEY (tenant_id, schedule_id, user_id),
  FOREIGN KEY (tenant_id, schedule_id) REFERENCES report_schedules (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE report_schedule_recipients IS 'Who a report schedule tells (IMP-180): users of the company who can open the saved report, checked when added and again at each send. Read and written by the report''s owner.';
SELECT app.apply_tenant_policy('report_schedule_recipients');

-- +goose StatementBegin
CREATE FUNCTION app.report_recipient_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_report uuid;
BEGIN
  SELECT s.saved_report_id INTO v_report FROM public.report_schedules s WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.schedule_id;
  IF NOT app.user_sees_saved_report(NEW.tenant_id, NEW.user_id, v_report) THEN
    RAISE EXCEPTION 'a recipient must be able to open the saved report' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.report_recipient_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER report_schedule_recipients_guard BEFORE INSERT ON report_schedule_recipients FOR EACH ROW EXECUTE FUNCTION app.report_recipient_guard();
CREATE TRIGGER report_schedule_recipients_no_update BEFORE UPDATE ON report_schedule_recipients FOR EACH ROW EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON report_schedule_recipients FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON report_schedule_recipients TO acube_app;
GRANT INSERT (tenant_id, schedule_id, user_id) ON report_schedule_recipients TO acube_app;
CREATE POLICY report_schedule_recipients_select ON report_schedule_recipients AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM report_schedules s WHERE s.tenant_id = report_schedule_recipients.tenant_id AND s.id = report_schedule_recipients.schedule_id
                   AND app.bound_user_owns_saved_report(s.saved_report_id)));
CREATE POLICY report_schedule_recipients_insert ON report_schedule_recipients AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM report_schedules s WHERE s.tenant_id = report_schedule_recipients.tenant_id AND s.id = report_schedule_recipients.schedule_id
                        AND app.bound_user_owns_saved_report(s.saved_report_id)));
CREATE POLICY report_schedule_recipients_delete ON report_schedule_recipients AS RESTRICTIVE FOR DELETE TO acube_app
  USING (EXISTS (SELECT 1 FROM report_schedules s WHERE s.tenant_id = report_schedule_recipients.tenant_id AND s.id = report_schedule_recipients.schedule_id
                   AND app.bound_user_owns_saved_report(s.saved_report_id)));

-- 6. (continued) Who the owner may choose as recipients: every active user of the company who can open
--    the saved report, by name. The owner only.
-- +goose StatementBegin
CREATE FUNCTION app.saved_report_audience(p_report uuid) RETURNS TABLE(user_id uuid, display_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NULL OR NOT app.bound_user_owns_saved_report(p_report) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT u.id, u.display_name FROM public.users u
   WHERE u.tenant_id = v_tenant AND u.status = 'active' AND app.user_sees_saved_report(v_tenant, u.id, p_report)
   ORDER BY lower(u.display_name), u.id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.saved_report_audience(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.saved_report_audience(uuid) TO acube_app;
COMMENT ON FUNCTION app.saved_report_audience(uuid) IS 'For a saved report''s owner (IMP-180): the active users of the company who can open it (reports.view, and the owner or a holder of a role it is shared with), who may be a schedule''s recipients.';

-- Whether the bound company sends email now: its sending switch is on and the mailer key is active
-- (IMP-172). A schedule waits until it does.
-- +goose StatementBegin
CREATE FUNCTION app.report_email_ready() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL
     AND coalesce((SELECT s.sending_enabled FROM public.email_sender_settings s WHERE s.tenant_id = app.current_tenant_id()), false)
     AND EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.report_email_ready() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.report_email_ready() TO acube_app;
COMMENT ON FUNCTION app.report_email_ready() IS 'Whether the bound company sends email now (IMP-180 on IMP-172): its sending switch is on and a mailer key is active. Scheduled reports wait until it does.';

-- 7.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'report.scheduled', 'system', 'A scheduled report is ready to open ({date})', '/reports/saved', true, false, 'Reports', 'Scheduled report',
       'To the people a saved report is scheduled for, on its day, once the company sends email', 'A scheduled report is ready',
       'Hi {first_name}, a report scheduled for you at {company} is ready. Open it in ACUBE HRMS to see the figures your access allows.'
  FROM app.notification_types;

-- The job: for each active company that sends email, each schedule due by now in the company's time
-- zone tells each recipient who can still open the saved report, once per day due (the dedupe key),
-- in the app and by email unless the company, the template or the person turns that category's email
-- off; then it moves to its next day. A company that does not send email keeps its schedules waiting.
-- The email carries the fixed title and the link only: never the report's name or figures.
-- +goose StatementBegin
CREATE FUNCTION app.report_schedules_run(p_now timestamptz) RETURNS TABLE (sent integer, notified integer, waiting integer)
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00086 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.report_schedules_run(timestamptz);
DELETE FROM app.auth_email_outbox o USING notifications n WHERE o.source_kind = 'notification' AND o.source_id = n.id AND n.notification_type = 'report.scheduled';
DELETE FROM notification_deliveries d USING notifications n WHERE d.notification_id = n.id AND n.notification_type = 'report.scheduled';
DELETE FROM notifications WHERE notification_type = 'report.scheduled';
DELETE FROM notification_templates WHERE notification_type = 'report.scheduled';
DELETE FROM app.notification_types WHERE notification_type = 'report.scheduled';
DROP FUNCTION app.report_email_ready();
DROP FUNCTION app.saved_report_audience(uuid);
DROP TABLE report_schedule_recipients;
DROP FUNCTION app.report_recipient_guard();
DROP TABLE report_schedules;
DROP FUNCTION app.report_schedule_guard();
DROP FUNCTION app.report_schedule_next(text, integer, integer, date);
DROP TABLE saved_report_shares;
DROP TABLE saved_reports;
DROP FUNCTION app.saved_report_guard();
DROP FUNCTION app.bound_user_owns_saved_report(uuid);
DROP FUNCTION app.bound_user_holds_report_share(uuid);
DROP FUNCTION app.bound_user_sees_saved_report(uuid);
DROP FUNCTION app.user_sees_saved_report(uuid, uuid, uuid);
DELETE FROM app.application_audit_actions WHERE action IN ('report.saved_created', 'report.saved_updated', 'report.saved_deleted',
  'report.saved_exported', 'report.schedule_set', 'report.schedule_removed');
DELETE FROM app.database_audit_actions WHERE action = 'report.schedule_sent';
