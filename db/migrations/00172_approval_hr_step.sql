-- +goose Up
-- Z-31a (owner decision D-21; KL-92 part): an optional HR second step, off by default.
--   1. Settings: each leave type's hr_step, optionally only above hr_step_above_days; and the
--      company's approval settings hr_step_wfh and hr_step_corrections. Claims keep their payroll
--      step; other request types stay one step.
--   2. app.approval_hr_target(tenant, type, request, requester): the all-branch holder of the
--      module's manage code (as escalation picks), never the requester and never anyone who is an
--      approver of, or decided, a step of the request: one person never decides both steps.
--   3. app.approval_add_hr_step(request): called when a first step is approved by the caller. If
--      the request needs a second step, adds it for that HR holder and tells them; returns the
--      holder, or null (no second step, or nobody else to take it: the first step's decision
--      stands, recorded in IMP-300).
--   4. The reminders run counts a later step from the decision before it, and escalates to
--      app.approval_hr_target, so a second step is never escalated to its first step's decider.
--      The second step uses the same reminders, escalation and delegation.
--   5. The notice approval.second_step.

-- 1.
ALTER TABLE leave_types
  ADD COLUMN hr_step boolean NOT NULL DEFAULT false,
  ADD COLUMN hr_step_above_days numeric(4,1) CHECK (hr_step_above_days > 0 AND hr_step_above_days * 2 = trunc(hr_step_above_days * 2)),
  ADD CONSTRAINT leave_types_hr_step_days CHECK (hr_step OR hr_step_above_days IS NULL);
GRANT INSERT (hr_step, hr_step_above_days), UPDATE (hr_step, hr_step_above_days) ON leave_types TO acube_app;
ALTER TABLE approval_settings
  ADD COLUMN hr_step_wfh boolean NOT NULL DEFAULT false,
  ADD COLUMN hr_step_corrections boolean NOT NULL DEFAULT false;
GRANT UPDATE (hr_step_wfh, hr_step_corrections) ON approval_settings TO acube_app;

-- 2.
-- +goose StatementBegin
CREATE FUNCTION app.approval_hr_target(p_tenant uuid, p_type text, p_request uuid, p_requester uuid) RETURNS uuid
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
   WHERE ur.tenant_id = p_tenant AND ur.all_branches AND ur.user_id <> p_requester
     AND NOT EXISTS (SELECT 1 FROM public.approval_steps s
                      WHERE s.tenant_id = p_tenant AND s.approval_request_id = p_request
                        AND (s.approver_user_id = ur.user_id OR s.decided_by_user_id = ur.user_id))
     AND (p_type NOT IN ('employee.bank_change', 'employee.pan_change') OR app.user_has_use(p_tenant, ur.user_id, 'approvals.decide'))
   ORDER BY ur.user_id
   LIMIT 1
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.approval_hr_target(uuid, text, uuid, uuid) FROM PUBLIC, acube_app, acube_platform;

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.approval_add_hr_step(p_request uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id(); v_user uuid := app.current_user_id();
  r record; v_need boolean; v_target uuid;
BEGIN
  SELECT q.id, q.request_type, q.requested_by_user_id, q.status INTO r
    FROM public.approval_requests q WHERE q.tenant_id = v_tenant AND q.id = p_request FOR NO KEY UPDATE;
  IF r.id IS NULL OR r.status <> 'pending' OR v_user IS NULL THEN
    RETURN NULL;
  END IF;
  -- Only once, right after the caller approved the first step and nothing else is open.
  IF EXISTS (SELECT 1 FROM public.approval_steps s WHERE s.tenant_id = v_tenant AND s.approval_request_id = p_request
              AND (s.status = 'pending' OR s.step_number > 1))
     OR NOT EXISTS (SELECT 1 FROM public.approval_steps s WHERE s.tenant_id = v_tenant AND s.approval_request_id = p_request
                     AND s.step_number = 1 AND s.status = 'approved' AND s.decided_by_user_id = v_user) THEN
    RETURN NULL;
  END IF;
  v_need := CASE r.request_type
    WHEN 'leave.request' THEN EXISTS (
      SELECT 1 FROM public.leave_requests l JOIN public.leave_types t ON t.tenant_id = l.tenant_id AND t.id = l.leave_type_id
       WHERE l.tenant_id = v_tenant AND l.approval_request_id = p_request
         AND t.hr_step AND (t.hr_step_above_days IS NULL OR l.days > t.hr_step_above_days))
    WHEN 'wfh.request' THEN coalesce((SELECT x.hr_step_wfh FROM public.approval_settings x WHERE x.tenant_id = v_tenant), false)
    WHEN 'attendance.correction' THEN coalesce((SELECT x.hr_step_corrections FROM public.approval_settings x WHERE x.tenant_id = v_tenant), false)
    ELSE false END;
  IF NOT v_need THEN
    RETURN NULL;
  END IF;
  v_target := app.approval_hr_target(v_tenant, r.request_type, p_request, r.requested_by_user_id);
  IF v_target IS NULL THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES (v_tenant, p_request, 2, v_target);
  PERFORM app.notify_in(v_tenant, 'approval.second_step', ARRAY[v_target], NULL, '{}'::jsonb, true);
  RETURN v_target;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.approval_add_hr_step(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.approval_add_hr_step(uuid) TO acube_app;

-- 4.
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

-- 5.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'approval.second_step', 'approvals', 'A request needs your decision as its second step', '/team/approvals', true, false, 'Approvals', 'Second step',
       'To HR when a first step is approved and the request needs HR''s step', 'A request needs your decision',
       'Hi {first_name}, a request at {company} was approved at its first step and now needs your decision.'
  FROM app.notification_types;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00172 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.notification_types WHERE notification_type = 'approval.second_step';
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
      v_target := app.approval_escalation_target(r.tenant_id, r.request_type, r.approver_user_id, r.requested_by_user_id);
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
DROP FUNCTION app.approval_add_hr_step(uuid);
DROP FUNCTION app.approval_hr_target(uuid, text, uuid, uuid);
REVOKE UPDATE (hr_step_wfh, hr_step_corrections) ON approval_settings FROM acube_app;
ALTER TABLE approval_settings DROP COLUMN hr_step_wfh, DROP COLUMN hr_step_corrections;
REVOKE INSERT (hr_step, hr_step_above_days), UPDATE (hr_step, hr_step_above_days) ON leave_types FROM acube_app;
ALTER TABLE leave_types DROP CONSTRAINT leave_types_hr_step_days, DROP COLUMN hr_step, DROP COLUMN hr_step_above_days;
