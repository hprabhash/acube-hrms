-- +goose Up
-- IMP-158 (owner decision 2026-12-16 item 14; BR-APR-001; APR-003 to APR-005): approval reminders,
-- escalation and delegation. One step per request stays (IMP-066). Every value is a company setting
-- with the owner's answer as its provisional default, versioned, audited and lockable through the
-- IMP-152 framework (area approvals). Nothing here sends email: reminders and escalations are in-app
-- notifications only (their catalogue types send no email).
-- 1. approval_settings (area approvals): reminder_working_days (2), escalation_working_days (5) and
--    delegation_enabled (true); 0 days turns a reminder or an escalation off. An org admin or an
--    all-branch leave.manage holder (HR) changes them.
-- 2. app.approval_working_days(tenant, from, to): the company's working days after one date up to
--    another: not a weekly off day of the company's working week (leave_settings) and not a holiday
--    of a published company-wide calendar.
-- 3. approval_delegations: an approver hands their pending steps to another person holding
--    approvals.decide for a date range, with a reason; never to themselves, no two ranges of one
--    person overlapping; cancelled (never deleted) only before it starts. Bank and PAN change
--    requests are never delegated.
-- 4. approval_step_events: a step's reminder (to its approver) and escalation (to an all-branch HR
--    holder of the module's manage code; bank and PAN changes only to another bank permission holder
--    who decides approvals), each at most once per step. Append-only.
-- 5. app.approval_step_role(step): how the bound user may act on a step: its approver, the HR holder
--    it was escalated to, or an approver's delegate today. app.bound_user_approves, which every module's
--    row security uses for approvers, and the step's update policy follow it; the original approver
--    keeps deciding. The resignation acceptance check (app.exit_case_check) asks who decided the
--    step instead of who it was assigned to.
-- 6. app.approval_reminders_run(now): the worker's hourly job (acube_worker only): reminds and
--    escalates the pending steps that are due, idempotently.

INSERT INTO app.application_audit_actions (action) VALUES
  ('approval.settings_updated'), ('approval.delegation_created'), ('approval.delegation_cancelled');

-- 1.
CREATE TABLE approval_settings (
  tenant_id               uuid PRIMARY KEY REFERENCES tenants (id),
  reminder_working_days   smallint NOT NULL DEFAULT 2 CHECK (reminder_working_days BETWEEN 0 AND 30),
  escalation_working_days smallint NOT NULL DEFAULT 5 CHECK (escalation_working_days BETWEEN 0 AND 60),
  delegation_enabled      boolean NOT NULL DEFAULT true,
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT approval_settings_escalation_after_reminder
    CHECK (reminder_working_days = 0 OR escalation_working_days = 0 OR escalation_working_days > reminder_working_days)
);
COMMENT ON TABLE approval_settings IS 'Per company: approval reminders, escalation and delegation (IMP-158; owner decision 2026-12-16 item 14, BR-APR-001). Provisional defaults: a reminder after 2 working days, escalation to HR after 5, delegation on. 0 days turns a reminder or an escalation off.';
COMMENT ON COLUMN approval_settings.reminder_working_days IS 'Working days after the submission day before the approver is reminded once (0: never).';
COMMENT ON COLUMN approval_settings.escalation_working_days IS 'Working days after the submission day before the step is escalated once to an all-branch HR holder (0: never); the approver can still decide.';
COMMENT ON COLUMN approval_settings.delegation_enabled IS 'Whether approvers may delegate their pending steps for a date range.';
SELECT app.apply_tenant_policy('approval_settings');
INSERT INTO approval_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER approval_settings_updated_at BEFORE UPDATE ON approval_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER approval_settings_no_delete BEFORE DELETE ON approval_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_approval_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.approval_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_approval_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_approval_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_approval_settings();

REVOKE ALL ON approval_settings FROM acube_app, acube_platform;
GRANT SELECT ON approval_settings TO acube_app;
GRANT UPDATE (reminder_working_days, escalation_working_days, delegation_enabled) ON approval_settings TO acube_app;
CREATE POLICY approval_settings_update ON approval_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage') OR app.bound_user_all_scope('leave.manage'))
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage') OR app.bound_user_all_scope('leave.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('approvals', 'Approvals', 'approval_settings', '{approval_settings}', 'organization.settings.manage', 'none', false,
   'Owner decision 2026-12-16 (item 14); provisional default (BR-APR-001)', '/admin/approvals', 11);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'approvals', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'approvals'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'approvals') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON approval_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('approvals');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON approval_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('approvals');

-- 2. Working days after p_from up to p_to (both company dates): the company's working week and its
--    company-wide published holidays (owner only; the job and app.approval_step_overdue use it).
-- +goose StatementBegin
CREATE FUNCTION app.approval_working_days(p_tenant uuid, p_from date, p_to date) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT count(*)::integer
    FROM pg_catalog.generate_series(p_from + 1, p_to, interval '1 day') g(d)
   WHERE p_to > p_from
     AND NOT (extract(isodow FROM g.d)::smallint = ANY (coalesce((SELECT s.weekly_off_days FROM public.leave_settings s WHERE s.tenant_id = p_tenant), '{6,7}'::smallint[])))
     AND NOT EXISTS (SELECT 1 FROM public.holidays h
                       JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
                      WHERE h.tenant_id = p_tenant AND c.branch_id IS NULL AND c.status = 'published' AND h.holiday_date = g.d::date)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.approval_working_days(uuid, date, date) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.approval_working_days(uuid, date, date) IS 'The company''s working days after one date up to another (IMP-158): not a weekly off day (leave_settings) and not a company-wide published holiday. Owner only.';

-- 3.
CREATE TABLE approval_delegations (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  from_user_id uuid NOT NULL,
  to_user_id   uuid NOT NULL,
  start_date   date NOT NULL,
  end_date     date NOT NULL,
  reason       text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  created_at   timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, from_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, to_user_id) REFERENCES users (tenant_id, id),
  CONSTRAINT approval_delegations_not_self CHECK (from_user_id <> to_user_id),
  CONSTRAINT approval_delegations_dates CHECK (end_date >= start_date),
  CONSTRAINT approval_delegations_no_overlap EXCLUDE USING gist (tenant_id WITH =, from_user_id WITH =, daterange(start_date, end_date, '[]') WITH &&)
    WHERE (cancelled_at IS NULL)
);
COMMENT ON TABLE approval_delegations IS 'An approver''s delegation of their pending approval steps to another person holding approvals.decide, for a date range with a reason (IMP-158; owner decision 2026-12-16 item 14). Never to oneself; one person''s ranges never overlap; cancelled only before it starts; never deleted. Bank and PAN change requests are never delegated.';
CREATE INDEX approval_delegations_to_idx ON approval_delegations (tenant_id, to_user_id, start_date) WHERE cancelled_at IS NULL;
SELECT app.apply_tenant_policy('approval_delegations');

-- Who may receive and when: a delegate holding approvals.decide, active, from today on, while the
-- company allows delegation. Only cancelled_at changes, once, before the start. The owner (seeds and
-- tests) binds nobody and is not checked.
-- +goose StatementBegin
CREATE FUNCTION app.approval_delegation_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_today date;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.cancelled_at := NULL;
    NEW.created_at := now();
    IF app.current_user_id() IS NULL THEN
      RETURN NEW;
    END IF;
    v_today := app.company_today(NEW.tenant_id);
    IF NOT coalesce((SELECT s.delegation_enabled FROM public.approval_settings s WHERE s.tenant_id = NEW.tenant_id), true) THEN
      RAISE EXCEPTION 'delegation is turned off' USING ERRCODE = '23514';
    END IF;
    IF NEW.start_date < v_today THEN
      RAISE EXCEPTION 'a delegation starts today or later' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.tenant_id = NEW.tenant_id AND u.id = NEW.to_user_id AND u.status = 'active')
       OR NOT app.user_has_use(NEW.tenant_id, NEW.to_user_id, 'approvals.decide') THEN
      RAISE EXCEPTION 'the delegate must be an active user who decides approvals' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.from_user_id <> OLD.from_user_id OR NEW.to_user_id <> OLD.to_user_id
     OR NEW.start_date <> OLD.start_date OR NEW.end_date <> OLD.end_date OR NEW.reason <> OLD.reason OR NEW.created_at <> OLD.created_at
     OR OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL THEN
    RAISE EXCEPTION 'a delegation is only cancelled, once' USING ERRCODE = '23514';
  END IF;
  IF app.current_user_id() IS NOT NULL AND app.company_today(OLD.tenant_id) >= OLD.start_date THEN
    RAISE EXCEPTION 'a delegation is cancelled only before it starts' USING ERRCODE = '23514';
  END IF;
  NEW.cancelled_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.approval_delegation_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER approval_delegations_guard BEFORE INSERT OR UPDATE ON approval_delegations FOR EACH ROW EXECUTE FUNCTION app.approval_delegation_guard();
CREATE TRIGGER approval_delegations_no_delete BEFORE DELETE ON approval_delegations FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER approval_delegations_no_truncate BEFORE TRUNCATE ON approval_delegations FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON approval_delegations FROM acube_app, acube_platform;
GRANT SELECT ON approval_delegations TO acube_app;
GRANT INSERT (tenant_id, from_user_id, to_user_id, start_date, end_date, reason) ON approval_delegations TO acube_app;
GRANT UPDATE (cancelled_at) ON approval_delegations TO acube_app;
CREATE POLICY approval_delegations_select ON approval_delegations AS RESTRICTIVE FOR SELECT TO acube_app
  USING (from_user_id = (SELECT app.current_user_id()) OR to_user_id = (SELECT app.current_user_id()));
CREATE POLICY approval_delegations_insert ON approval_delegations AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (from_user_id = (SELECT app.current_user_id())
              AND (app.current_user_has_permission('approvals.decide') OR app.current_user_has_permission('leave.manage')));
CREATE POLICY approval_delegations_update ON approval_delegations AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (from_user_id = (SELECT app.current_user_id())) WITH CHECK (from_user_id = (SELECT app.current_user_id()));

-- Whom the bound user may delegate to: the company's active users holding approvals.decide, other
-- than themselves (definer, so the caller's view of people and grants does not narrow the list).
-- +goose StatementBegin
CREATE FUNCTION app.approval_delegates() RETURNS TABLE (id uuid, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT u.id, u.display_name FROM public.users u
   WHERE u.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
     AND u.id <> app.current_user_id() AND u.status = 'active'
     AND app.user_has_use(u.tenant_id, u.id, 'approvals.decide')
   ORDER BY lower(u.display_name), u.id
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.approval_delegates() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.approval_delegates() TO acube_app;
COMMENT ON FUNCTION app.approval_delegates() IS 'The bound company''s active users holding approvals.decide, other than the bound user: whom they may delegate approvals to (IMP-158).';

-- 4.
CREATE TABLE approval_step_events (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id        uuid NOT NULL REFERENCES tenants (id),
  approval_step_id uuid NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('reminded', 'escalated')),
  user_id          uuid NOT NULL,
  working_days     smallint NOT NULL CHECK (working_days >= 0),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (approval_step_id, kind),
  FOREIGN KEY (tenant_id, approval_step_id) REFERENCES approval_steps (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE approval_step_events IS 'A pending approval step''s reminder (to its approver) or escalation (to an all-branch HR holder), each at most once per step, with the working days counted (IMP-158). Written by the worker''s job only; append-only.';
COMMENT ON COLUMN approval_step_events.user_id IS 'reminded: the approver reminded; escalated: the HR holder the step was escalated to, who may then decide it.';
CREATE INDEX approval_step_events_user_idx ON approval_step_events (tenant_id, user_id, kind);
SELECT app.apply_tenant_policy('approval_step_events');
CREATE TRIGGER approval_step_events_append_only BEFORE UPDATE OR DELETE ON approval_step_events FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER approval_step_events_no_truncate BEFORE TRUNCATE ON approval_step_events FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON approval_step_events FROM acube_app, acube_platform;
GRANT SELECT ON approval_step_events TO acube_app;
CREATE POLICY approval_step_events_select ON approval_step_events AS RESTRICTIVE FOR SELECT TO acube_app
  USING (user_id = (SELECT app.current_user_id())
         OR EXISTS (SELECT 1 FROM approval_steps s WHERE s.tenant_id = approval_step_events.tenant_id AND s.id = approval_step_events.approval_step_id));

-- 5. How the bound user may act on a step: 'approver' (always theirs), or on a pending step of a
--    request they did not make: 'escalated' (the HR holder it was escalated to) or 'delegate' (an
--    active delegation of its approver covering the company's today, delegation on, the delegate
--    still deciding approvals; never a bank or PAN change). Null otherwise.
-- +goose StatementBegin
CREATE FUNCTION app.approval_step_role(p_step uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE
           -- Never the requester, even one named as the approver (APR-006; Codex, IMP-158).
           WHEN r.requested_by_user_id = app.current_user_id() THEN NULL
           WHEN s.approver_user_id = app.current_user_id() THEN 'approver'
           WHEN s.status <> 'pending' OR r.status <> 'pending' THEN NULL
           WHEN EXISTS (SELECT 1 FROM public.approval_step_events e
                         WHERE e.tenant_id = s.tenant_id AND e.approval_step_id = s.id AND e.kind = 'escalated'
                           AND e.user_id = app.current_user_id()) THEN 'escalated'
           WHEN r.request_type NOT IN ('employee.bank_change', 'employee.pan_change')
                AND coalesce((SELECT x.delegation_enabled FROM public.approval_settings x WHERE x.tenant_id = s.tenant_id), true)
                AND EXISTS (SELECT 1 FROM public.approval_delegations d
                             WHERE d.tenant_id = s.tenant_id AND d.from_user_id = s.approver_user_id AND d.to_user_id = app.current_user_id()
                               AND d.cancelled_at IS NULL AND app.company_today(s.tenant_id) BETWEEN d.start_date AND d.end_date)
                AND app.user_has_use(s.tenant_id, app.current_user_id(), 'approvals.decide') THEN 'delegate'
         END
    FROM public.approval_steps s
    JOIN public.approval_requests r ON r.tenant_id = s.tenant_id AND r.id = s.approval_request_id
   WHERE s.id = p_step AND s.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.approval_step_role(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.approval_step_role(uuid) TO acube_app;
COMMENT ON FUNCTION app.approval_step_role(uuid) IS 'How the bound user may act on an approval step (IMP-158): approver, escalated (the HR holder it was escalated to), delegate (an approver''s delegate today; never bank or PAN changes) or null.';

-- Every module's approver row security goes through this: the step's approver, whoever decided a
-- step, and whoever may act on a pending step now (escalation or delegation).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_approves(p_request uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.approval_steps s
     WHERE s.approval_request_id = p_request AND s.tenant_id = app.current_tenant_id()
       AND (s.approver_user_id = app.current_user_id() OR s.decided_by_user_id = app.current_user_id()
            OR app.approval_step_role(s.id) IS NOT NULL))
$$;
-- +goose StatementEnd

DROP POLICY approval_steps_update ON approval_steps;
CREATE POLICY approval_steps_update ON approval_steps AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (status = 'pending' AND app.approval_step_role(id) IS NOT NULL)
  WITH CHECK (decided_by_user_id = (SELECT app.current_user_id()));

-- Whether a pending step is overdue now: its working days since the submission day have reached the
-- reminder's (or, with reminders off, the escalation's). For the inbox's "Overdue" badge.
-- +goose StatementBegin
CREATE FUNCTION app.approval_step_overdue(p_step uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(
           s.status = 'pending' AND r.status = 'pending'
           AND coalesce(nullif(x.reminder_working_days, 0), nullif(x.escalation_working_days, 0)) IS NOT NULL
           AND app.approval_working_days(s.tenant_id, (r.submitted_at AT TIME ZONE t.timezone)::date, app.company_today(s.tenant_id))
               >= coalesce(nullif(x.reminder_working_days, 0), nullif(x.escalation_working_days, 0)),
           false)
    FROM public.approval_steps s
    JOIN public.approval_requests r ON r.tenant_id = s.tenant_id AND r.id = s.approval_request_id
    JOIN public.tenants t ON t.id = s.tenant_id
    LEFT JOIN public.approval_settings x ON x.tenant_id = s.tenant_id
   WHERE s.id = p_step AND s.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
     AND app.bound_user_approves(s.approval_request_id)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.approval_step_overdue(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.approval_step_overdue(uuid) TO acube_app;
COMMENT ON FUNCTION app.approval_step_overdue(uuid) IS 'Whether a pending approval step the bound user may see has waited the reminder''s working days (or the escalation''s with reminders off) (IMP-158).';

-- A resignation is accepted by whoever decided its manager step (the approver, their delegate or the
-- HR holder it was escalated to), not only by the person it was assigned to. The check is replaced in
-- place: one condition changes.
-- +goose StatementBegin
DO $$
DECLARE v_def text; v_new text;
BEGIN
  v_def := pg_catalog.pg_get_functiondef('app.exit_case_check()'::regprocedure);
  v_new := replace(v_def, 'AND s.approver_user_id = v_user AND s.status = ''approved''', 'AND s.decided_by_user_id = v_user AND s.status = ''approved''');
  IF v_new = v_def OR (length(v_def) - length(replace(v_def, 'AND s.approver_user_id = v_user AND s.status = ''approved''', ''))) <> length('AND s.approver_user_id = v_user AND s.status = ''approved''') THEN
    RAISE EXCEPTION 'app.exit_case_check: the approver condition was not found exactly once';
  END IF;
  EXECUTE v_new;
END
$$;
-- +goose StatementEnd

-- 6. The job. Recipients get an in-app notification (no email; the types send none), once per step
--    and kind (the event's uniqueness and the notification's dedupe key).
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (45, 'approval.reminder', 'approvals', 'A request is still waiting for your decision', '/team/approvals', false, false, 'Approvals', 'Approval reminder',
     'To the approver when a request has waited the reminder''s working days', 'A request is still waiting for you', 'Hi {first_name}, a request at {company} is still waiting for your decision.'),
  (46, 'approval.escalated', 'approvals', 'An overdue request was passed to you to decide', '/team/approvals', false, false, 'Approvals', 'Approval escalated',
     'To HR when a request has waited the escalation''s working days', 'An overdue request was passed to you', 'Hi {first_name}, an overdue request at {company} was passed to you to decide.');

-- The HR holder a step escalates to: an active all-branch holder of the module's manage code (leave,
-- work from home, timesheets and claims: leave.manage; attendance corrections: attendance.manage;
-- resignations: exits.manage; bank and PAN changes: employees.bank.manage, also deciding approvals),
-- never the approver or the requester; the first by user ID. Null when there is none.
-- +goose StatementBegin
CREATE FUNCTION app.approval_escalation_target(p_tenant uuid, p_type text, p_approver uuid, p_requester uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT ur.user_id
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id AND rp.grant_kind = 'use'
     AND rp.permission_code = CASE p_type WHEN 'attendance.correction' THEN 'attendance.manage'
                                          WHEN 'exit.resignation' THEN 'exits.manage'
                                          WHEN 'employee.bank_change' THEN 'employees.bank.manage'
                                          WHEN 'employee.pan_change' THEN 'employees.bank.manage'
                                          ELSE 'leave.manage' END
    JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
   WHERE ur.tenant_id = p_tenant AND ur.all_branches AND ur.user_id <> p_approver AND ur.user_id <> p_requester
     AND (p_type NOT IN ('employee.bank_change', 'employee.pan_change') OR app.user_has_use(p_tenant, ur.user_id, 'approvals.decide'))
   ORDER BY ur.user_id
   LIMIT 1
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.approval_escalation_target(uuid, text, uuid, uuid) FROM PUBLIC, acube_app, acube_platform;

-- +goose StatementBegin
CREATE FUNCTION app.approval_reminders_run(p_now timestamptz) RETURNS TABLE (reminded integer, escalated integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r record; v_days integer; v_target uuid; v_id uuid; v_rem integer := 0; v_esc integer := 0;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'give the time of the run' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT s.id AS step_id, s.tenant_id, s.approver_user_id, q.requested_by_user_id, q.request_type, q.submitted_at, t.timezone,
           x.reminder_working_days AS rem, x.escalation_working_days AS esc,
           EXISTS (SELECT 1 FROM public.approval_step_events e WHERE e.approval_step_id = s.id AND e.kind = 'reminded') AS was_reminded,
           EXISTS (SELECT 1 FROM public.approval_step_events e WHERE e.approval_step_id = s.id AND e.kind = 'escalated') AS was_escalated
      FROM public.approval_steps s
      JOIN public.approval_requests q ON q.tenant_id = s.tenant_id AND q.id = s.approval_request_id
      JOIN public.tenants t ON t.id = s.tenant_id AND t.status = 'active'
      JOIN public.approval_settings x ON x.tenant_id = s.tenant_id
     WHERE s.status = 'pending' AND q.status = 'pending'
     ORDER BY s.tenant_id, s.id
  LOOP
    IF (r.rem = 0 OR r.was_reminded) AND (r.esc = 0 OR r.was_escalated) THEN
      CONTINUE;
    END IF;
    v_days := app.approval_working_days(r.tenant_id, (r.submitted_at AT TIME ZONE r.timezone)::date, (p_now AT TIME ZONE r.timezone)::date);
    IF r.rem > 0 AND NOT r.was_reminded AND v_days >= r.rem THEN
      v_id := NULL;
      INSERT INTO public.approval_step_events (tenant_id, approval_step_id, kind, user_id, working_days, created_at)
      VALUES (r.tenant_id, r.step_id, 'reminded', r.approver_user_id, v_days, p_now)
      ON CONFLICT (approval_step_id, kind) DO NOTHING
      RETURNING id INTO v_id;
      IF v_id IS NOT NULL THEN
        v_rem := v_rem + 1;
        INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key)
        SELECT r.tenant_id, u.id, nt.notification_type, nt.category, nt.title, nt.link_path, 'approval.reminder:' || r.step_id::text
          FROM public.users u, app.notification_types nt
         WHERE u.tenant_id = r.tenant_id AND u.id = r.approver_user_id AND u.status = 'active' AND nt.notification_type = 'approval.reminder'
        ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
      END IF;
    END IF;
    IF r.esc > 0 AND NOT r.was_escalated AND v_days >= r.esc THEN
      v_target := app.approval_escalation_target(r.tenant_id, r.request_type, r.approver_user_id, r.requested_by_user_id);
      IF v_target IS NOT NULL THEN
        v_id := NULL;
        INSERT INTO public.approval_step_events (tenant_id, approval_step_id, kind, user_id, working_days, created_at)
        VALUES (r.tenant_id, r.step_id, 'escalated', v_target, v_days, p_now)
        ON CONFLICT (approval_step_id, kind) DO NOTHING
        RETURNING id INTO v_id;
        IF v_id IS NOT NULL THEN
          v_esc := v_esc + 1;
          INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key)
          SELECT r.tenant_id, v_target, nt.notification_type, nt.category, nt.title, nt.link_path, 'approval.escalated:' || r.step_id::text
            FROM app.notification_types nt WHERE nt.notification_type = 'approval.escalated'
          ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
        END IF;
      END IF;
    END IF;
  END LOOP;
  RETURN QUERY SELECT v_rem, v_esc;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.approval_reminders_run(timestamptz) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.approval_reminders_run(timestamptz) TO acube_worker;
COMMENT ON FUNCTION app.approval_reminders_run(timestamptz) IS 'The worker''s hourly approval job (IMP-158): for each pending step of an active company, a reminder to its approver after the reminder''s working days and an escalation to an all-branch HR holder after the escalation''s, each once per step; in-app notifications only. Returns how many of each. acube_worker only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00074 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.approval_reminders_run(timestamptz);
DROP FUNCTION app.approval_escalation_target(uuid, text, uuid, uuid);
DELETE FROM notifications WHERE notification_type IN ('approval.reminder', 'approval.escalated');
DELETE FROM app.notification_types WHERE notification_type IN ('approval.reminder', 'approval.escalated');
-- +goose StatementBegin
DO $$
DECLARE v_def text;
BEGIN
  v_def := pg_catalog.pg_get_functiondef('app.exit_case_check()'::regprocedure);
  EXECUTE replace(v_def, 'AND s.decided_by_user_id = v_user AND s.status = ''approved''', 'AND s.approver_user_id = v_user AND s.status = ''approved''');
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.approval_step_overdue(uuid);
DROP POLICY approval_steps_update ON approval_steps;
CREATE POLICY approval_steps_update ON approval_steps AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (approver_user_id = (SELECT app.current_user_id()) AND status = 'pending')
  WITH CHECK (approver_user_id = (SELECT app.current_user_id()) AND decided_by_user_id = (SELECT app.current_user_id()));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_approves(p_request uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.approval_steps s
     WHERE s.approval_request_id = p_request AND s.tenant_id = app.current_tenant_id() AND s.approver_user_id = app.current_user_id())
$$;
-- +goose StatementEnd
DROP FUNCTION app.approval_step_role(uuid);
DROP TABLE approval_step_events;
DROP FUNCTION app.approval_delegates();
DROP TABLE approval_delegations;
DROP FUNCTION app.approval_delegation_guard();
DROP FUNCTION app.approval_working_days(uuid, date, date);
DROP TRIGGER a_policy_setting_lock ON approval_settings;
DROP TRIGGER zz_policy_setting_version ON approval_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'approvals';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'approvals';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'approvals';
DROP TRIGGER tenants_approval_settings ON tenants;
DROP FUNCTION app.add_approval_settings();
DROP TABLE approval_settings;
DELETE FROM app.application_audit_actions WHERE action IN ('approval.settings_updated', 'approval.delegation_created', 'approval.delegation_cancelled');
