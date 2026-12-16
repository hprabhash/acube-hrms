-- +goose Up
-- IMP-160 (owner decision 2026-12-16 item 15; BR-TIM-001; TIME-006, TIME-007): the timesheet
-- deadline and rules. Every value is a company setting with the owner's answer as its provisional
-- default, versioned, audited and lockable through the IMP-152 framework (area timesheets). Nothing
-- here sends email: reminders and reopening are in-app notifications only (their types send none).
-- 1. timesheet_settings (area timesheets): a week is due on Monday (deadline_weekday 1, the day of
--    the following week) at 12:00 company time; reminders on the week's Friday at 16:00 and on the
--    following Monday at 10:00 (each can be off; the second comes before the deadline); a day over
--    9 hours needs a note; the approver may reopen an approved week; Done % is off. An org admin or
--    an all-branch leave.manage holder (HR) changes them.
-- 2. The timesheet_week period: a change applies to weeks starting after the company's current
--    week (app.policy_closed_through_of: this week's Sunday), so a week keeps the rules it started
--    under; a submitted week also records the version it was submitted under (rules_version).
-- 3. app.timesheet_rules_of(tenant, week, version) and app.timesheet_rules(week, version) (bound):
--    the rules a week follows, with the version and its deadline as a time.
-- 4. timesheet_weeks gains late (set at the first submission: after the deadline; flagged, never
--    blocked), rules_version and reopened_at/by and reopen_reason; entries gain an optional note
--    and done_percent. A bound user's submission refuses a day over the note threshold without a
--    note on one of its entries (23514).
-- 5. app.reopen_timesheet_week(week, reason): the week's approver (or whoever decided it), never
--    the employee, returns an approved week to draft with a reason (3-500 characters) while the
--    week's rules allow reopening.
-- 6. timesheet_reminders and app.timesheet_reminders_run(now): the worker's job (acube_worker
--    only): this week's reminder and last week's reminder before the deadline, each once per
--    person and week, to employees on a project that week whose week is not submitted.

INSERT INTO app.application_audit_actions (action) VALUES ('timesheet.settings_updated'), ('timesheet.week_reopened');

-- 1.
CREATE TABLE timesheet_settings (
  tenant_id             uuid PRIMARY KEY REFERENCES tenants (id),
  deadline_weekday      smallint NOT NULL DEFAULT 1 CHECK (deadline_weekday BETWEEN 1 AND 7),
  deadline_time         time(0) NOT NULL DEFAULT '12:00',
  week_reminder_enabled boolean NOT NULL DEFAULT true,
  week_reminder_weekday smallint NOT NULL DEFAULT 5 CHECK (week_reminder_weekday BETWEEN 1 AND 7),
  week_reminder_time    time(0) NOT NULL DEFAULT '16:00',
  due_reminder_enabled  boolean NOT NULL DEFAULT true,
  due_reminder_weekday  smallint NOT NULL DEFAULT 1 CHECK (due_reminder_weekday BETWEEN 1 AND 7),
  due_reminder_time     time(0) NOT NULL DEFAULT '10:00',
  note_above_hours      numeric(4, 2) NOT NULL DEFAULT 9
                        CHECK (note_above_hours >= 1 AND note_above_hours <= 12 AND note_above_hours * 4 = trunc(note_above_hours * 4)),
  reopen_enabled        boolean NOT NULL DEFAULT true,
  done_percent_enabled  boolean NOT NULL DEFAULT false,
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT timesheet_settings_whole_minutes
    CHECK (extract(second FROM deadline_time) = 0 AND extract(second FROM week_reminder_time) = 0 AND extract(second FROM due_reminder_time) = 0),
  CONSTRAINT timesheet_settings_due_reminder_before_deadline
    CHECK (NOT due_reminder_enabled OR (due_reminder_weekday, due_reminder_time) < (deadline_weekday, deadline_time))
);
COMMENT ON TABLE timesheet_settings IS 'Per company: the timesheet deadline and rules (IMP-160; owner decision 2026-12-16 item 15, BR-TIM-001). Provisional defaults: due Monday 12:00 for the past week; reminders Friday 16:00 and Monday 10:00; a note for a day over 9 hours; the approver may reopen an approved week with a reason; Done % off.';
COMMENT ON COLUMN timesheet_settings.deadline_weekday IS 'The ISO day of the week after a timesheet week by which it is due (1 Monday to 7 Sunday).';
COMMENT ON COLUMN timesheet_settings.deadline_time IS 'The company time on that day by which the week is due; later submissions are flagged late, never blocked.';
COMMENT ON COLUMN timesheet_settings.week_reminder_weekday IS 'The ISO day of the timesheet week itself on which an unsubmitted week is reminded once.';
COMMENT ON COLUMN timesheet_settings.due_reminder_weekday IS 'The ISO day of the following week, before the deadline, on which an unsubmitted week is reminded once more.';
COMMENT ON COLUMN timesheet_settings.note_above_hours IS 'A day whose actual hours exceed this needs a note on one of its entries before the week is submitted (12: never, the daily limit).';
COMMENT ON COLUMN timesheet_settings.reopen_enabled IS 'Whether the approver may return an approved week to draft, with a reason.';
COMMENT ON COLUMN timesheet_settings.done_percent_enabled IS 'Whether entries show and take a Done % (hidden by default).';
SELECT app.apply_tenant_policy('timesheet_settings');
INSERT INTO timesheet_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER timesheet_settings_updated_at BEFORE UPDATE ON timesheet_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER timesheet_settings_no_delete BEFORE DELETE ON timesheet_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_timesheet_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.timesheet_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_timesheet_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_timesheet_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_timesheet_settings();

REVOKE ALL ON timesheet_settings FROM acube_app, acube_platform;
GRANT SELECT ON timesheet_settings TO acube_app;
GRANT UPDATE (deadline_weekday, deadline_time, week_reminder_enabled, week_reminder_weekday, week_reminder_time,
              due_reminder_enabled, due_reminder_weekday, due_reminder_time, note_above_hours, reopen_enabled, done_percent_enabled)
  ON timesheet_settings TO acube_app;
CREATE POLICY timesheet_settings_update ON timesheet_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage') OR app.bound_user_all_scope('leave.manage'))
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage') OR app.bound_user_all_scope('leave.manage'));

-- 2. The timesheet_week period: a change takes effect from the Monday after the company's current
--    week (closed through this week's Sunday). The other kinds are unchanged.
ALTER TABLE app.policy_setting_areas DROP CONSTRAINT policy_setting_areas_period_kind_check;
ALTER TABLE app.policy_setting_areas ADD CONSTRAINT policy_setting_areas_period_kind_check CHECK (period_kind IN ('payroll_month', 'leave_year', 'timesheet_week', 'none'));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_closed_through_of(p_tenant uuid, p_area text) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE a.period_kind
           WHEN 'payroll_month' THEN
             (SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                FROM public.payroll_runs r
               WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed'))
           WHEN 'leave_year' THEN
             (SELECT max(x) FROM (
                SELECT max(make_date(c.year, 12, 31)) AS x FROM public.leave_year_closings c WHERE c.tenant_id = p_tenant
                UNION ALL
                SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                  FROM public.payroll_runs r
                 WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed')) y)
           WHEN 'timesheet_week' THEN
             app.company_today(p_tenant) - extract(isodow FROM app.company_today(p_tenant))::integer + 7
         END
    FROM app.policy_setting_areas a
   WHERE a.key = p_area
$$;
-- +goose StatementEnd

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('timesheets', 'Timesheets', 'timesheet_settings', '{timesheet_settings}', 'organization.settings.manage', 'timesheet_week', false,
   'Owner decision 2026-12-16 (item 15); provisional default (BR-TIM-001)', '/timesheets/settings', 12);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'timesheets', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'timesheets'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'timesheets') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON timesheet_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('timesheets');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON timesheet_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('timesheets');

-- 3. The rules a week follows: the given version (a submitted week's), else the version in force on
--    its Monday, else the first version, else the company's row (before its first version commits);
--    with the version (0 for the row) and the deadline as a time in the company's zone.
-- +goose StatementBegin
CREATE FUNCTION app.timesheet_rules_of(p_tenant uuid, p_week date, p_version integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_value jsonb; v_version integer; v_tz text;
BEGIN
  IF p_version IS NOT NULL THEN
    SELECT v.value, v.version INTO v_value, v_version FROM public.policy_setting_versions v
     WHERE v.tenant_id = p_tenant AND v.area = 'timesheets' AND v.version = p_version;
  END IF;
  IF v_value IS NULL THEN
    SELECT v.value, v.version INTO v_value, v_version FROM public.policy_setting_versions v
     WHERE v.tenant_id = p_tenant AND v.area = 'timesheets' AND (v.effective_from IS NULL OR v.effective_from <= p_week)
     ORDER BY v.version DESC LIMIT 1;
  END IF;
  IF v_value IS NULL THEN
    SELECT v.value, v.version INTO v_value, v_version FROM public.policy_setting_versions v
     WHERE v.tenant_id = p_tenant AND v.area = 'timesheets' ORDER BY v.version LIMIT 1;
  END IF;
  IF v_value IS NULL THEN
    SELECT pg_catalog.to_jsonb(s) - ARRAY['tenant_id', 'updated_at'], 0 INTO v_value, v_version
      FROM public.timesheet_settings s WHERE s.tenant_id = p_tenant;
  END IF;
  SELECT t.timezone INTO v_tz FROM public.tenants t WHERE t.id = p_tenant;
  IF v_value IS NULL OR v_tz IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN v_value || pg_catalog.jsonb_build_object('version', v_version,
    'deadline_at', ((p_week + 6 + (v_value->>'deadline_weekday')::integer) + (v_value->>'deadline_time')::time) AT TIME ZONE v_tz);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.timesheet_rules_of(uuid, date, integer) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.timesheet_rules_of(uuid, date, integer) IS 'The timesheet rules a company''s week follows (IMP-160): the given version, else the version in force on its Monday, else the first; with version and deadline_at. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.timesheet_rules(p_week date, p_version integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.timesheet_rules_of(app.current_tenant_id(), p_week, p_version) WHERE app.current_tenant_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.timesheet_rules(date, integer) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.timesheet_rules(date, integer) TO acube_app;
COMMENT ON FUNCTION app.timesheet_rules(date, integer) IS 'The timesheet rules a week of the bound company follows (IMP-160), as app.timesheet_rules_of.';

-- 4.
ALTER TABLE timesheet_weeks
  ADD COLUMN late          boolean,
  ADD COLUMN rules_version integer CHECK (rules_version >= 0),
  ADD COLUMN reopened_at   timestamptz,
  ADD COLUMN reopened_by   uuid,
  ADD COLUMN reopen_reason text CHECK (length(btrim(reopen_reason)) BETWEEN 3 AND 500),
  ADD CONSTRAINT timesheet_weeks_reopened_by_fkey FOREIGN KEY (tenant_id, reopened_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT timesheet_weeks_reopen_whole CHECK ((reopened_at IS NULL) = (reopened_by IS NULL) AND (reopened_at IS NULL) = (reopen_reason IS NULL));
COMMENT ON COLUMN timesheet_weeks.late IS 'Whether the first submission came after the deadline of the week''s rules (IMP-160); null until submitted. Flagged, never blocked.';
COMMENT ON COLUMN timesheet_weeks.rules_version IS 'The timesheets settings version the week was last submitted under (IMP-160).';
COMMENT ON COLUMN timesheet_weeks.reopen_reason IS 'Why the approver last returned the approved week to draft (IMP-160).';
ALTER TABLE timesheet_entries
  ADD COLUMN note         text CHECK (length(btrim(note)) BETWEEN 1 AND 500),
  ADD COLUMN done_percent smallint CHECK (done_percent BETWEEN 0 AND 100);
COMMENT ON COLUMN timesheet_entries.note IS 'Why the day ran long, or anything else; a day over the note threshold needs one before the week is submitted (IMP-160).';
COMMENT ON COLUMN timesheet_entries.done_percent IS 'How much of the task is done (0-100), when the company shows Done % (IMP-160).';
GRANT INSERT (note, done_percent), UPDATE (note, done_percent) ON timesheet_entries TO acube_app;

-- The weeks already submitted: late against the baseline rules, recorded without touching updated_at.
ALTER TABLE timesheet_weeks DISABLE TRIGGER timesheet_weeks_updated_at;
UPDATE timesheet_weeks w
   SET late = w.submitted_at > (app.timesheet_rules_of(w.tenant_id, w.week_start, NULL)->>'deadline_at')::timestamptz,
       rules_version = (app.timesheet_rules_of(w.tenant_id, w.week_start, NULL)->>'version')::integer
 WHERE w.status <> 'draft' AND w.submitted_at IS NOT NULL;
ALTER TABLE timesheet_weeks ENABLE TRIGGER timesheet_weeks_updated_at;

-- An approved week returns to draft only through app.reopen_timesheet_week (it alone sets
-- reopened_at; acube_app holds no privilege on that column). Otherwise as 00026.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_timesheet_week() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.employee_id <> OLD.employee_id OR NEW.week_start <> OLD.week_start THEN
    RAISE EXCEPTION 'a timesheet week keeps its employee and dates' USING ERRCODE = '23514';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status IN ('draft', 'rejected') AND NEW.status = 'submitted')
       OR (OLD.status = 'submitted' AND NEW.status IN ('approved', 'rejected'))
       OR (OLD.status = 'approved' AND NEW.status = 'draft' AND NEW.reopened_at IS NOT NULL AND NEW.reopened_at IS DISTINCT FROM OLD.reopened_at)) THEN
    RAISE EXCEPTION 'timesheet week % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'submitted' AND OLD.status <> 'submitted' AND NOT EXISTS (
       SELECT 1 FROM public.approval_requests r
        WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.approval_request_id
          AND r.request_type = 'timesheet.week' AND r.subject_id = NEW.id AND r.status = 'pending') THEN
    RAISE EXCEPTION 'timesheet week % is submitted only with its own pending request', OLD.id USING ERRCODE = '23514';
  END IF;
  IF NEW.status = OLD.status AND (NEW.decision_comment IS DISTINCT FROM OLD.decision_comment
                                  OR NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id) THEN
    RAISE EXCEPTION 'timesheet week % changes its decision only with its status', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- At each submission: the rules' version, the late flag (kept from the first submission) and, for
-- a bound user, the submission time and the note check. Otherwise both columns stay.
-- +goose StatementBegin
CREATE FUNCTION app.timesheet_week_rules_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_rules jsonb; v_day date;
BEGIN
  IF NEW.status = 'submitted' AND OLD.status IN ('draft', 'rejected') THEN
    IF app.current_user_id() IS NOT NULL THEN
      NEW.submitted_at := now();
    END IF;
    v_rules := app.timesheet_rules_of(NEW.tenant_id, NEW.week_start, NULL);
    NEW.rules_version := (v_rules->>'version')::integer;
    NEW.late := coalesce(OLD.late, NEW.submitted_at > (v_rules->>'deadline_at')::timestamptz);
    IF app.current_user_id() IS NOT NULL THEN
      SELECT e.work_date INTO v_day FROM public.timesheet_entries e
       WHERE e.tenant_id = NEW.tenant_id AND e.week_id = NEW.id
       GROUP BY e.work_date
      HAVING sum(e.actual_hours) > (v_rules->>'note_above_hours')::numeric AND NOT bool_or(e.note IS NOT NULL)
       ORDER BY e.work_date LIMIT 1;
      IF v_day IS NOT NULL THEN
        RAISE EXCEPTION 'a day over % hours needs a note (%)', v_rules->>'note_above_hours', v_day USING ERRCODE = '23514';
      END IF;
    END IF;
  ELSE
    NEW.late := OLD.late;
    NEW.rules_version := OLD.rules_version;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.timesheet_week_rules_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER timesheet_weeks_rules BEFORE UPDATE ON timesheet_weeks FOR EACH ROW EXECUTE FUNCTION app.timesheet_week_rules_guard();

-- 5. Reopening: not_found (no such week in the company), not_approved, not_approver (only the
--    week's approver or whoever decided it, never the employee), reopen_off (the week's rules),
--    reason (3-500 characters), or reopened.
-- +goose StatementBegin
CREATE FUNCTION app.reopen_timesheet_week(p_week uuid, p_reason text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  v_reason text := btrim(p_reason);
  w record;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  SELECT x.id, x.employee_id, x.week_start, x.status, x.approval_request_id, x.rules_version INTO w
    FROM public.timesheet_weeks x WHERE x.tenant_id = v_tenant AND x.id = p_week FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF w.status <> 'approved' THEN
    RETURN 'not_approved';
  END IF;
  IF app.bound_user_is_employee(w.employee_id) OR NOT EXISTS (
       SELECT 1 FROM public.approval_steps s
        WHERE s.tenant_id = v_tenant AND s.approval_request_id = w.approval_request_id
          AND (s.approver_user_id = v_user OR s.decided_by_user_id = v_user)) THEN
    RETURN 'not_approver';
  END IF;
  IF NOT coalesce((app.timesheet_rules_of(v_tenant, w.week_start, w.rules_version)->>'reopen_enabled')::boolean, false) THEN
    RETURN 'reopen_off';
  END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 3 AND 500 THEN
    RETURN 'reason';
  END IF;
  UPDATE public.timesheet_weeks
     SET status = 'draft', approval_request_id = NULL, decision_comment = NULL,
         reopened_at = now(), reopened_by = v_user, reopen_reason = v_reason
   WHERE tenant_id = v_tenant AND id = w.id;
  RETURN 'reopened';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.reopen_timesheet_week(uuid, text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.reopen_timesheet_week(uuid, text) TO acube_app;
COMMENT ON FUNCTION app.reopen_timesheet_week(uuid, text) IS 'Returns an approved timesheet week of the bound company to draft with a reason (IMP-160): its approver or whoever decided it, never the employee, while the week''s rules allow reopening. not_found, not_approved, not_approver, reopen_off, reason or reopened.';

-- 6.
CREATE TABLE timesheet_reminders (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  employee_id uuid NOT NULL,
  week_start  date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  kind        text NOT NULL CHECK (kind IN ('week', 'due')),
  user_id     uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, employee_id, week_start, kind),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE timesheet_reminders IS 'A timesheet week''s reminder to an employee (IMP-160): week (during the week) or due (before the deadline), each at most once per person and week. Written by the worker''s job only; append-only.';
SELECT app.apply_tenant_policy('timesheet_reminders');
CREATE TRIGGER timesheet_reminders_append_only BEFORE UPDATE OR DELETE ON timesheet_reminders FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER timesheet_reminders_no_truncate BEFORE TRUNCATE ON timesheet_reminders FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON timesheet_reminders FROM acube_app, acube_platform;
GRANT SELECT ON timesheet_reminders TO acube_app;
CREATE POLICY timesheet_reminders_select ON timesheet_reminders AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id));

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (47, 'timesheet.reminder_week', 'approvals', 'Submit your timesheet for the week of {date}', '/timesheets', false, false, 'Timesheets', 'Timesheet reminder',
     'To an employee on a project whose week is not submitted, on the week''s reminder day', 'Your timesheet is waiting', 'Hi {first_name}, your timesheet at {company} is waiting to be submitted.'),
  (48, 'timesheet.reminder_due', 'approvals', 'Your timesheet for the week of {date} is due soon', '/timesheets', false, false, 'Timesheets', 'Timesheet due',
     'To an employee whose last week is not submitted, before the deadline', 'Your timesheet is due soon', 'Hi {first_name}, your timesheet at {company} is due soon.'),
  (49, 'timesheet.reopened', 'approvals', 'Your timesheet for the week of {date} was reopened for correction', '/timesheets', false, false, 'Timesheets', 'Timesheet reopened',
     'When the approver reopens an approved week', 'Your timesheet was reopened', 'Hi {first_name}, your approver reopened a timesheet at {company} for correction.');

-- Reminds a company's unsubmitted week once per person (owner only): the active users of employees
-- (not exited) on a project (not closed) during the week whose week is not submitted or approved.
-- +goose StatementBegin
CREATE FUNCTION app.timesheet_remind(p_tenant uuid, p_week date, p_kind text, p_now timestamptz) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_n integer;
BEGIN
  WITH due AS (
    SELECT e.id AS employee_id, e.user_id
      FROM public.employees e
      JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
     WHERE e.tenant_id = p_tenant AND e.status <> 'exited'
       AND EXISTS (SELECT 1 FROM public.project_assignments a
                     JOIN public.projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id AND p.status <> 'closed'
                    WHERE a.tenant_id = e.tenant_id AND a.employee_id = e.id
                      AND a.start_date <= p_week + 6 AND (a.end_date IS NULL OR a.end_date >= p_week))
       AND NOT EXISTS (SELECT 1 FROM public.timesheet_weeks w
                        WHERE w.tenant_id = e.tenant_id AND w.employee_id = e.id AND w.week_start = p_week AND w.status IN ('submitted', 'approved'))
  ), ins AS (
    INSERT INTO public.timesheet_reminders (tenant_id, employee_id, week_start, kind, user_id, created_at)
    SELECT p_tenant, d.employee_id, p_week, p_kind, d.user_id, p_now FROM due d
    ON CONFLICT (tenant_id, employee_id, week_start, kind) DO NOTHING
    RETURNING user_id
  ), note AS (
    INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key)
    SELECT p_tenant, i.user_id, nt.notification_type, nt.category, replace(nt.title, '{date}', to_char(p_week, 'FMDD Mon YYYY')), nt.link_path,
           nt.notification_type || ':' || p_week::text
      FROM ins i, app.notification_types nt
     WHERE nt.notification_type = 'timesheet.reminder_' || p_kind
    ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_n FROM ins, (SELECT count(*) FROM note) x;
  RETURN v_n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.timesheet_remind(uuid, date, text, timestamptz) FROM PUBLIC, acube_app, acube_platform;

-- The job: for each active company, this week's reminder once its day and time have come (until
-- the deadline), and last week's reminder before the deadline once its day and time have come;
-- each by the rules that week follows, in the company's time zone.
-- +goose StatementBegin
CREATE FUNCTION app.timesheet_reminders_run(p_now timestamptz) RETURNS TABLE (week_reminders integer, due_reminders integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  t record; v_local timestamp; v_mon date; v_rules jsonb; v_w integer := 0; v_d integer := 0;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'give the time of the run' USING ERRCODE = '22023';
  END IF;
  FOR t IN
    SELECT tn.id, tn.timezone FROM public.tenants tn JOIN public.timesheet_settings s ON s.tenant_id = tn.id
     WHERE tn.status = 'active' ORDER BY tn.id
  LOOP
    v_local := p_now AT TIME ZONE t.timezone;
    v_mon := v_local::date - (extract(isodow FROM v_local)::integer - 1);
    v_rules := app.timesheet_rules_of(t.id, v_mon, NULL);
    IF (v_rules->>'week_reminder_enabled')::boolean
       AND v_local >= (v_mon + (v_rules->>'week_reminder_weekday')::integer - 1) + (v_rules->>'week_reminder_time')::time
       AND p_now < (v_rules->>'deadline_at')::timestamptz THEN
      v_w := v_w + app.timesheet_remind(t.id, v_mon, 'week', p_now);
    END IF;
    v_rules := app.timesheet_rules_of(t.id, v_mon - 7, NULL);
    IF (v_rules->>'due_reminder_enabled')::boolean
       AND v_local >= (v_mon + (v_rules->>'due_reminder_weekday')::integer - 1) + (v_rules->>'due_reminder_time')::time
       AND p_now < (v_rules->>'deadline_at')::timestamptz THEN
      v_d := v_d + app.timesheet_remind(t.id, v_mon - 7, 'due', p_now);
    END IF;
  END LOOP;
  RETURN QUERY SELECT v_w, v_d;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.timesheet_reminders_run(timestamptz) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.timesheet_reminders_run(timestamptz) TO acube_worker;
COMMENT ON FUNCTION app.timesheet_reminders_run(timestamptz) IS 'The worker''s timesheet reminder job (IMP-160): for each active company, this week''s reminder and last week''s reminder before the deadline, each once per person and week, by the week''s rules in the company''s time zone; in-app notifications only. Returns how many of each. acube_worker only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00075 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.timesheet_reminders_run(timestamptz);
DROP FUNCTION app.timesheet_remind(uuid, date, text, timestamptz);
DELETE FROM notifications WHERE notification_type IN ('timesheet.reminder_week', 'timesheet.reminder_due', 'timesheet.reopened');
DELETE FROM app.notification_types WHERE notification_type IN ('timesheet.reminder_week', 'timesheet.reminder_due', 'timesheet.reopened');
DROP TABLE timesheet_reminders;
DROP FUNCTION app.reopen_timesheet_week(uuid, text);
DROP TRIGGER timesheet_weeks_rules ON timesheet_weeks;
DROP FUNCTION app.timesheet_week_rules_guard();
-- A reopened week goes back to approved only by rebuilding; local teardown drops the columns.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_timesheet_week() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.employee_id <> OLD.employee_id OR NEW.week_start <> OLD.week_start THEN
    RAISE EXCEPTION 'a timesheet week keeps its employee and dates' USING ERRCODE = '23514';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status IN ('draft', 'rejected') AND NEW.status = 'submitted')
       OR (OLD.status = 'submitted' AND NEW.status IN ('approved', 'rejected'))) THEN
    RAISE EXCEPTION 'timesheet week % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'submitted' AND OLD.status <> 'submitted' AND NOT EXISTS (
       SELECT 1 FROM public.approval_requests r
        WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.approval_request_id
          AND r.request_type = 'timesheet.week' AND r.subject_id = NEW.id AND r.status = 'pending') THEN
    RAISE EXCEPTION 'timesheet week % is submitted only with its own pending request', OLD.id USING ERRCODE = '23514';
  END IF;
  IF NEW.status = OLD.status AND (NEW.decision_comment IS DISTINCT FROM OLD.decision_comment
                                  OR NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id) THEN
    RAISE EXCEPTION 'timesheet week % changes its decision only with its status', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE INSERT (note, done_percent), UPDATE (note, done_percent) ON timesheet_entries FROM acube_app;
ALTER TABLE timesheet_entries DROP COLUMN done_percent, DROP COLUMN note;
ALTER TABLE timesheet_weeks DROP CONSTRAINT timesheet_weeks_reopen_whole, DROP CONSTRAINT timesheet_weeks_reopened_by_fkey,
  DROP COLUMN reopen_reason, DROP COLUMN reopened_by, DROP COLUMN reopened_at, DROP COLUMN rules_version, DROP COLUMN late;
DROP FUNCTION app.timesheet_rules(date, integer);
DROP FUNCTION app.timesheet_rules_of(uuid, date, integer);
DROP TRIGGER a_policy_setting_lock ON timesheet_settings;
DROP TRIGGER zz_policy_setting_version ON timesheet_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'timesheets';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'timesheets';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'timesheets';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_closed_through_of(p_tenant uuid, p_area text) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE a.period_kind
           WHEN 'payroll_month' THEN
             (SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                FROM public.payroll_runs r
               WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed'))
           WHEN 'leave_year' THEN
             (SELECT max(x) FROM (
                SELECT max(make_date(c.year, 12, 31)) AS x FROM public.leave_year_closings c WHERE c.tenant_id = p_tenant
                UNION ALL
                SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                  FROM public.payroll_runs r
                 WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed')) y)
         END
    FROM app.policy_setting_areas a
   WHERE a.key = p_area
$$;
-- +goose StatementEnd
ALTER TABLE app.policy_setting_areas DROP CONSTRAINT policy_setting_areas_period_kind_check;
ALTER TABLE app.policy_setting_areas ADD CONSTRAINT policy_setting_areas_period_kind_check CHECK (period_kind IN ('payroll_month', 'leave_year', 'none'));
DROP TRIGGER tenants_timesheet_settings ON tenants;
DROP FUNCTION app.add_timesheet_settings();
DROP TABLE timesheet_settings;
DELETE FROM app.application_audit_actions WHERE action IN ('timesheet.settings_updated', 'timesheet.week_reopened');
