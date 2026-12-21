-- +goose Up
-- Z-31c (KL-133): an approver may end a delegation early, while it runs, as well as cancel it before
-- it starts; the delegate loses the steps at once (approval_step_role reads cancelled_at). One that
-- has already ended is left as it is. The API names an early end "ended".
-- Z-31c (KL-129): the approvals area's owning permission becomes leave.manage, the code that already
-- lets HR change the approval settings (with an org admin), so HR across all branches sees the area,
-- and an org admin's lock on it, on Policy settings before a save is refused. Locking stays the org
-- admin's.
UPDATE app.policy_setting_areas SET owner_permission = 'leave.manage' WHERE key = 'approvals';

-- Z-31c (KL-131): reminder and escalation days, and the inbox's Overdue mark, skip the approver's
-- branch holidays as well as the company's (the approver's position on each day, as leave counts an
-- employee's); an approver with no employee record or position has the company's only. The Overdue
-- mark also counts a later step from the decision before it, as the reminders run does since 00172.
-- The three-argument form stays for its other caller (settlement_due_warnings_run).
-- +goose StatementBegin
CREATE FUNCTION app.approval_working_days(p_tenant uuid, p_user uuid, p_from date, p_to date) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT count(*)::integer
    FROM pg_catalog.generate_series(p_from + 1, p_to, interval '1 day') g(d)
   WHERE p_to > p_from
     AND NOT (extract(isodow FROM g.d)::smallint = ANY (coalesce((SELECT s.weekly_off_days FROM public.leave_settings s WHERE s.tenant_id = p_tenant), '{6,7}'::smallint[])))
     AND NOT EXISTS (SELECT 1 FROM public.holidays h
                       JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
                      WHERE h.tenant_id = p_tenant AND c.status = 'published' AND h.holiday_date = g.d::date
                        AND (c.branch_id IS NULL OR c.branch_id = (
                             SELECT p.branch_id FROM public.employee_positions p
                               JOIN public.employees e ON e.tenant_id = p.tenant_id AND e.id = p.employee_id
                              WHERE p.tenant_id = p_tenant AND e.user_id = p_user
                                AND p.effective_from <= g.d::date AND (p.effective_to IS NULL OR p.effective_to > g.d::date)
                              ORDER BY p.effective_from DESC LIMIT 1)))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.approval_working_days(uuid, uuid, date, date) FROM PUBLIC, acube_app, acube_platform;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_step_overdue(p_step uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT coalesce(
           s.status = 'pending' AND r.status = 'pending'
           AND coalesce(nullif(x.reminder_working_days, 0), nullif(x.escalation_working_days, 0)) IS NOT NULL
           -- Z-31c: over the approver's branch holidays (KL-131), and a later step from the decision before it.
           AND app.approval_working_days(s.tenant_id, s.approver_user_id,
                 (coalesce((SELECT max(p.decided_at) FROM public.approval_steps p WHERE p.tenant_id = s.tenant_id
                             AND p.approval_request_id = s.approval_request_id AND p.step_number < s.step_number), r.submitted_at)
                  AT TIME ZONE t.timezone)::date,
                 app.company_today(s.tenant_id))
               >= coalesce(nullif(x.reminder_working_days, 0), nullif(x.escalation_working_days, 0)),
           false)
    FROM public.approval_steps s
    JOIN public.approval_requests r ON r.tenant_id = s.tenant_id AND r.id = s.approval_request_id
    JOIN public.tenants t ON t.id = s.tenant_id
    LEFT JOIN public.approval_settings x ON x.tenant_id = s.tenant_id
   WHERE s.id = p_step AND s.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
     AND app.bound_user_approves(s.approval_request_id)
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_reminders_run(p_now timestamp with time zone)
 RETURNS TABLE(reminded integer, escalated integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_note uuid;
  r record; v_days integer; v_target uuid; v_id uuid; v_rem integer := 0; v_esc integer := 0;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'give the time of the run' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT s.id AS step_id, s.tenant_id, s.approver_user_id, q.id AS request_id, q.requested_by_user_id, q.request_type, t.timezone,
           -- Z-31a: a later step waits from the decision before it, not from the submission.
           coalesce((SELECT max(p.decided_at) FROM public.approval_steps p WHERE p.tenant_id = s.tenant_id
                      AND p.approval_request_id = s.approval_request_id AND p.step_number < s.step_number), q.submitted_at) AS since,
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
    -- Z-31c (KL-131): the approver's branch holidays count too.
    v_days := app.approval_working_days(r.tenant_id, r.approver_user_id, (r.since AT TIME ZONE r.timezone)::date, (p_now AT TIME ZONE r.timezone)::date);
    IF r.rem > 0 AND NOT r.was_reminded AND v_days >= r.rem THEN
      v_id := NULL; v_note := NULL;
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
        ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
        RETURNING id INTO v_note;
        -- 00146 (Z-45): reminders are emailed under the usual switches and choices.
        IF v_note IS NOT NULL THEN PERFORM app.queue_notification_email(v_note, true); END IF;
      END IF;
    END IF;
    IF r.esc > 0 AND NOT r.was_escalated AND v_days >= r.esc THEN
      v_target := app.approval_hr_target(r.tenant_id, r.request_type, r.request_id, r.requested_by_user_id);
      IF v_target IS NOT NULL THEN
        v_id := NULL; v_note := NULL;
        INSERT INTO public.approval_step_events (tenant_id, approval_step_id, kind, user_id, working_days, created_at)
        VALUES (r.tenant_id, r.step_id, 'escalated', v_target, v_days, p_now)
        ON CONFLICT (approval_step_id, kind) DO NOTHING
        RETURNING id INTO v_id;
        IF v_id IS NOT NULL THEN
          v_esc := v_esc + 1;
          INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key)
          SELECT r.tenant_id, v_target, nt.notification_type, nt.category, nt.title, nt.link_path, 'approval.escalated:' || r.step_id::text
            FROM app.notification_types nt WHERE nt.notification_type = 'approval.escalated'
          ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
          RETURNING id INTO v_note;
          IF v_note IS NOT NULL THEN PERFORM app.queue_notification_email(v_note, true); END IF;
          -- KL-130: the requester is told their request went to another approver (once: the step event).
          IF r.requested_by_user_id IS DISTINCT FROM v_target THEN
            PERFORM app.notify_in(r.tenant_id, 'approval.request_escalated', ARRAY[r.requested_by_user_id], NULL, '{}', true);
          END IF;
        END IF;
      END IF;
    END IF;
  END LOOP;
  RETURN QUERY SELECT v_rem, v_esc;
END
$function$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_delegation_guard() RETURNS trigger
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
  -- Z-31c (KL-133): cancelled before it starts, or ended early while it runs; never once it has ended.
  IF app.current_user_id() IS NOT NULL AND app.company_today(OLD.tenant_id) > OLD.end_date THEN
    RAISE EXCEPTION 'a delegation that has ended is not cancelled' USING ERRCODE = '23514';
  END IF;
  NEW.cancelled_at := now();
  RETURN NEW;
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
    RAISE EXCEPTION '00173 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_reminders_run(p_now timestamp with time zone)
 RETURNS TABLE(reminded integer, escalated integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_note uuid;
  r record; v_days integer; v_target uuid; v_id uuid; v_rem integer := 0; v_esc integer := 0;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'give the time of the run' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT s.id AS step_id, s.tenant_id, s.approver_user_id, q.id AS request_id, q.requested_by_user_id, q.request_type, t.timezone,
           -- Z-31a: a later step waits from the decision before it, not from the submission.
           coalesce((SELECT max(p.decided_at) FROM public.approval_steps p WHERE p.tenant_id = s.tenant_id
                      AND p.approval_request_id = s.approval_request_id AND p.step_number < s.step_number), q.submitted_at) AS since,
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
    v_days := app.approval_working_days(r.tenant_id, (r.since AT TIME ZONE r.timezone)::date, (p_now AT TIME ZONE r.timezone)::date);
    IF r.rem > 0 AND NOT r.was_reminded AND v_days >= r.rem THEN
      v_id := NULL; v_note := NULL;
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
        ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
        RETURNING id INTO v_note;
        -- 00146 (Z-45): reminders are emailed under the usual switches and choices.
        IF v_note IS NOT NULL THEN PERFORM app.queue_notification_email(v_note, true); END IF;
      END IF;
    END IF;
    IF r.esc > 0 AND NOT r.was_escalated AND v_days >= r.esc THEN
      v_target := app.approval_hr_target(r.tenant_id, r.request_type, r.request_id, r.requested_by_user_id);
      IF v_target IS NOT NULL THEN
        v_id := NULL; v_note := NULL;
        INSERT INTO public.approval_step_events (tenant_id, approval_step_id, kind, user_id, working_days, created_at)
        VALUES (r.tenant_id, r.step_id, 'escalated', v_target, v_days, p_now)
        ON CONFLICT (approval_step_id, kind) DO NOTHING
        RETURNING id INTO v_id;
        IF v_id IS NOT NULL THEN
          v_esc := v_esc + 1;
          INSERT INTO public.notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key)
          SELECT r.tenant_id, v_target, nt.notification_type, nt.category, nt.title, nt.link_path, 'approval.escalated:' || r.step_id::text
            FROM app.notification_types nt WHERE nt.notification_type = 'approval.escalated'
          ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
          RETURNING id INTO v_note;
          IF v_note IS NOT NULL THEN PERFORM app.queue_notification_email(v_note, true); END IF;
          -- KL-130: the requester is told their request went to another approver (once: the step event).
          IF r.requested_by_user_id IS DISTINCT FROM v_target THEN
            PERFORM app.notify_in(r.tenant_id, 'approval.request_escalated', ARRAY[r.requested_by_user_id], NULL, '{}', true);
          END IF;
        END IF;
      END IF;
    END IF;
  END LOOP;
  RETURN QUERY SELECT v_rem, v_esc;
END
$function$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_step_overdue(p_step uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
$function$;
-- +goose StatementEnd
DROP FUNCTION app.approval_working_days(uuid, uuid, date, date);
UPDATE app.policy_setting_areas SET owner_permission = 'organization.settings.manage' WHERE key = 'approvals';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.approval_delegation_guard() RETURNS trigger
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
