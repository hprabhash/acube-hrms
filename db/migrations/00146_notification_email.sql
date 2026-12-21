-- +goose Up
-- Z-45 (KL-108, KL-148, KL-130): every notification type can be emailed. The approval reminder and
-- escalation, the two timesheet reminders, the reopened timesheet and the policy notices (D-29 (5))
-- now carry email, under the company's switch, the template switch and each person's choice, as every
-- other type. app.queue_notification_email holds the email rules once; app.notify_in and the two
-- reminder jobs use it. Scheduled report emails stay with Z-40 (D-30: links and attachments).
-- +goose StatementBegin
-- One notification's email, under the rules app.notify_in applied since 00060 and 00082: a type
-- without email, or an email not asked for (unless the type is mandatory), gets no delivery.
-- Otherwise the company switch, the template switch and the person's choice may suppress it (never
-- for a mandatory type), then a missing mailer key or sending off; else an encrypted outbox row is
-- queued. Never twice for one notification. Returns true when queued. Internal: no grant.
CREATE FUNCTION app.queue_notification_email(p_notification uuid, p_email boolean) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  n record; t record; v_why text; v_company text; v_subject text; v_intro text; v_first text;
BEGIN
  SELECT x.* INTO n FROM public.notifications x WHERE x.id = p_notification;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown notification' USING ERRCODE = '22023';
  END IF;
  SELECT nt.* INTO t FROM app.notification_types nt WHERE nt.notification_type = n.notification_type;
  IF NOT t.email OR (NOT coalesce(p_email, false) AND NOT t.mandatory)
     OR EXISTS (SELECT 1 FROM public.notification_deliveries d WHERE d.notification_id = n.id AND d.channel = 'email') THEN
    RETURN false;
  END IF;
  IF NOT t.mandatory THEN
    IF NOT coalesce((SELECT CASE t.category WHEN 'approvals' THEN s.approvals_email WHEN 'payroll' THEN s.payroll_email
                       WHEN 'system' THEN s.system_email WHEN 'announcements' THEN s.announcements_email ELSE s.helpdesk_email END
                       FROM public.notification_settings s WHERE s.tenant_id = n.tenant_id), true) THEN
      v_why := 'company_switch';
    ELSIF EXISTS (SELECT 1 FROM public.notification_templates x
                   WHERE x.tenant_id = n.tenant_id AND x.notification_type = n.notification_type AND NOT x.enabled) THEN
      v_why := 'template_switch';
    ELSIF EXISTS (SELECT 1 FROM public.notification_preferences x WHERE x.tenant_id = n.tenant_id AND x.user_id = n.recipient_user_id
                     AND x.category = t.category AND NOT x.email_enabled) THEN
      v_why := 'preference';
    END IF;
  END IF;
  IF v_why IS NULL AND NOT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') THEN
    v_why := 'not_configured';
  ELSIF v_why IS NULL AND NOT coalesce((SELECT s.sending_enabled FROM public.email_sender_settings s WHERE s.tenant_id = n.tenant_id), false) THEN
    v_why := 'sending_off';
  END IF;
  IF v_why IS NOT NULL THEN
    INSERT INTO public.notification_deliveries (tenant_id, notification_id, channel, status, last_error)
    VALUES (n.tenant_id, n.id, 'email', 'suppressed', v_why);
    RETURN false;
  END IF;
  SELECT x.name INTO v_company FROM public.tenants x WHERE x.id = n.tenant_id;
  SELECT coalesce(x.subject, t.default_subject), coalesce(x.intro, t.default_intro) INTO v_subject, v_intro
    FROM (SELECT 1) one LEFT JOIN public.notification_templates x ON x.tenant_id = n.tenant_id AND x.notification_type = n.notification_type;
  v_first := coalesce((SELECT coalesce(nullif(btrim(e.preferred_name), ''), e.first_name) FROM public.employees e
                        WHERE e.tenant_id = n.tenant_id AND e.user_id = n.recipient_user_id ORDER BY e.joining_date DESC LIMIT 1),
                      (SELECT split_part(btrim(u.display_name), ' ', 1) FROM public.users u WHERE u.id = n.recipient_user_id), '');
  v_subject := replace(replace(replace(v_subject, '{first_name}', v_first), '{company}', v_company), '{link}', n.link_path);
  v_intro := replace(replace(replace(v_intro, '{first_name}', v_first), '{company}', v_company), '{link}', n.link_path);
  v_subject := regexp_replace(v_subject, '[\r\n\t]+', ' ', 'g');
  INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
  VALUES (n.tenant_id, n.recipient_user_id, 'notification',
          app.mailer_encrypt(pg_catalog.jsonb_build_object('subject', v_subject, 'intro', v_intro, 'title', n.title, 'link', n.link_path)::text),
          'notification', n.id);
  INSERT INTO public.notification_deliveries (tenant_id, notification_id, channel, status)
  VALUES (n.tenant_id, n.id, 'email', 'queued');
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION app.queue_notification_email(uuid, boolean) FROM PUBLIC;

UPDATE app.notification_types SET email = true WHERE notification_type IN ('approval.reminder', 'approval.escalated', 'timesheet.reminder_week', 'timesheet.reminder_due', 'timesheet.reopened', 'policy.published', 'policy.reminder');
-- KL-130: the delegate is told of a delegation and of its cancellation; the requester of an escalation.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (72, 'approval.delegation_received', 'approvals', 'Someone delegated their approvals to you', '/team/approvals', true, false, 'Approvals', 'Delegation received',
     'To the delegate when someone delegates their approvals to them', 'Approvals were delegated to you', 'Hi {first_name}, a colleague at {company} delegated their approvals to you for a period. See the approvals page for the dates.'),
  (73, 'approval.delegation_withdrawn', 'approvals', 'A delegation of approvals to you was cancelled', '/team/approvals', true, false, 'Approvals', 'Delegation cancelled',
     'To the delegate when a delegation that had not started is cancelled', 'A delegation to you was cancelled', 'Hi {first_name}, a delegation of approvals to you at {company} was cancelled before it started.'),
  (74, 'approval.request_escalated', 'approvals', 'Your request was passed to another approver', '/', true, false, 'Approvals', 'Request escalated',
     'To the requester when an overdue request is escalated', 'Your request was passed to another approver', 'Hi {first_name}, your request at {company} waited too long and was passed to another approver.'),
-- KL-108: a released salary hold and a handler reopening a ticket now tell the person concerned.
  (75, 'payroll.hold_released', 'payroll', 'Your held payment was released', '/me/payroll', true, false, 'Payroll', 'Held pay released',
     'To the employee when a held salary is released for payment', 'Your held payment was released', 'Hi {first_name}, a held payment to you at {company} was released and is paid in the next bank transfer.'),
  (76, 'helpdesk.ticket_reopened_for_you', 'helpdesk', 'Your ticket {ticket} was reopened by the help desk', '/helpdesk', true, false, 'Help desk', 'Ticket reopened by the help desk',
     'To the requester when a handler reopens their ticket', 'Your ticket was reopened', 'Hi {first_name}, the help desk at {company} reopened your ticket to work on it again.');
CREATE OR REPLACE FUNCTION app.notify_in(p_tenant uuid, p_type text, p_users uuid[], p_employees uuid[], p_params jsonb, p_email boolean) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := p_tenant;
  t record; k text; v text; r record;
  v_title text; v_id uuid; v_n integer := 0;
  v_ok boolean;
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
    -- 00146 (Z-45): the email rules live in app.queue_notification_email, shared with the jobs.
    PERFORM app.queue_notification_email(v_id, p_email);
  END LOOP;
  RETURN v_n;
END
$$;

CREATE OR REPLACE FUNCTION app.approval_reminders_run(p_now timestamptz) RETURNS TABLE (reminded integer, escalated integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
$$;

CREATE OR REPLACE FUNCTION app.timesheet_remind(p_tenant uuid, p_week date, p_kind text, p_now timestamptz) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_n integer; v_notes uuid[];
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
       -- KL-136: a working day is left for them this week (not a weekly off, a published holiday
       -- of their branch or approved full-day leave; a half day counts as working).
       AND EXISTS (SELECT 1 FROM generate_series(p_week, p_week + 6, interval '1 day') g(d)
                    WHERE NOT extract(isodow FROM g.d)::smallint = ANY (coalesce(
                            (SELECT ls.weekly_off_days FROM public.leave_settings ls WHERE ls.tenant_id = e.tenant_id), '{}'::smallint[]))
                      AND NOT EXISTS (SELECT 1 FROM public.holidays h
                            JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
                           WHERE h.tenant_id = e.tenant_id AND c.status = 'published' AND h.holiday_date = g.d::date
                             AND (c.branch_id IS NULL OR c.branch_id = (
                                  SELECT p.branch_id FROM public.employee_positions p
                                   WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
                                     AND p.effective_from <= g.d::date AND (p.effective_to IS NULL OR p.effective_to > g.d::date)
                                   ORDER BY p.effective_from DESC LIMIT 1)))
                      AND NOT EXISTS (SELECT 1 FROM public.leave_requests l
                           WHERE l.tenant_id = e.tenant_id AND l.employee_id = e.id AND l.status = 'approved'
                             AND l.start_date <= g.d::date AND l.end_date >= g.d::date
                             AND NOT (l.start_date = g.d::date AND l.start_half = 'second_half')
                             AND NOT (l.end_date = g.d::date AND l.end_half = 'first_half')))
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
    RETURNING id
  )
  SELECT (SELECT count(*) FROM ins)::integer, coalesce((SELECT array_agg(id) FROM note), '{}') INTO v_n, v_notes;
  -- 00146 (Z-45): each new reminder is emailed (a separate statement, so its row is visible).
  PERFORM app.queue_notification_email(x, true) FROM unnest(v_notes) x;
  RETURN v_n;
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
    RAISE EXCEPTION '00146 Down is for local test databases only';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION app.notify_in(p_tenant uuid, p_type text, p_users uuid[], p_employees uuid[], p_params jsonb, p_email boolean) RETURNS integer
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

CREATE OR REPLACE FUNCTION app.approval_reminders_run(p_now timestamptz) RETURNS TABLE (reminded integer, escalated integer)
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

CREATE OR REPLACE FUNCTION app.timesheet_remind(p_tenant uuid, p_week date, p_kind text, p_now timestamptz) RETURNS integer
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
       -- KL-136: a working day is left for them this week (not a weekly off, a published holiday
       -- of their branch or approved full-day leave; a half day counts as working).
       AND EXISTS (SELECT 1 FROM generate_series(p_week, p_week + 6, interval '1 day') g(d)
                    WHERE NOT extract(isodow FROM g.d)::smallint = ANY (coalesce(
                            (SELECT ls.weekly_off_days FROM public.leave_settings ls WHERE ls.tenant_id = e.tenant_id), '{}'::smallint[]))
                      AND NOT EXISTS (SELECT 1 FROM public.holidays h
                            JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
                           WHERE h.tenant_id = e.tenant_id AND c.status = 'published' AND h.holiday_date = g.d::date
                             AND (c.branch_id IS NULL OR c.branch_id = (
                                  SELECT p.branch_id FROM public.employee_positions p
                                   WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
                                     AND p.effective_from <= g.d::date AND (p.effective_to IS NULL OR p.effective_to > g.d::date)
                                   ORDER BY p.effective_from DESC LIMIT 1)))
                      AND NOT EXISTS (SELECT 1 FROM public.leave_requests l
                           WHERE l.tenant_id = e.tenant_id AND l.employee_id = e.id AND l.status = 'approved'
                             AND l.start_date <= g.d::date AND l.end_date >= g.d::date
                             AND NOT (l.start_date = g.d::date AND l.start_half = 'second_half')
                             AND NOT (l.end_date = g.d::date AND l.end_half = 'first_half')))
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

DELETE FROM public.notifications WHERE notification_type IN ('approval.delegation_received', 'approval.delegation_withdrawn', 'approval.request_escalated', 'payroll.hold_released', 'helpdesk.ticket_reopened_for_you');
DELETE FROM app.notification_types WHERE notification_type IN ('approval.delegation_received', 'approval.delegation_withdrawn', 'approval.request_escalated', 'payroll.hold_released', 'helpdesk.ticket_reopened_for_you');
UPDATE app.notification_types SET email = false WHERE notification_type IN ('approval.reminder', 'approval.escalated', 'timesheet.reminder_week', 'timesheet.reminder_due', 'timesheet.reopened', 'policy.published', 'policy.reminder');
DROP FUNCTION app.queue_notification_email(uuid, boolean);
-- +goose StatementEnd
