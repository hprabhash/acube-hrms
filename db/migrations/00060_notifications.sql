-- Migration 00060 (IMP-135, KL-108; NOTIF-001 to NOTIF-003, NOTIF-005 proposed): in-app
-- notifications for the events that were recorded only or silent, and their email through the
-- encrypted outbox. Provisional defaults under the owner's directives (IMPLEMENTATION_DECISIONS
-- "IMP-135 and IMP-136"; BUSINESS_RULE_DECISIONS "Notifications (IMP-135)"). Nothing here sends
-- real mail: the demo's mailer prints to its console (KL-28).
--
-- 1. app.notification_types: the catalogue of event types (category, fixed title with an
--    allow-listed parameter set, fixed link, whether it emails, whether the email is mandatory,
--    and the email template's default subject and intro). Titles never hold amounts, bank or
--    identity data, or reasons. Read by acube_app (names and titles only).
-- 2. notifications.category (approvals, payroll, system, announcements, helpdesk); the security
--    notifications of 00009 are system.
-- 3. app.notify(...): the one writer. Each module calls it in the event's transaction. It writes
--    one notification per active recipient of the bound company and, when the type emails, one
--    email delivery: queued with an encrypted outbox row of kind notification (payload: subject,
--    intro, title and link; no data), or suppressed (company switch, template switch, the
--    person's choice, or no mailer key). A mandatory email ignores the three switches.
-- 4. notification_settings (the company's email switch per category), notification_templates
--    (the company's subject, intro and on/off per type; placeholders {first_name}, {company} and
--    {link} only), written with organization.settings.manage for all branches;
--    notification_preferences (a person's email choice per category; their own rows only).
-- 5. The mailer: claiming a notification row counts the delivery's attempt; marking it sent sets
--    the delivery accepted; giving up after five attempts sets it failed.
-- 6. Audit action notification.settings_updated.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('notification.settings_updated');

-- Rule 1.
CREATE TABLE app.notification_types (
  notification_type text PRIMARY KEY CHECK (notification_type ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  category          text NOT NULL CHECK (category IN ('approvals', 'payroll', 'system', 'announcements', 'helpdesk')),
  title             text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200
                                         AND regexp_replace(title, '\{(month|date|year|ticket)\}', '', 'g') !~ '[{}0-9]'),
  link_path         text NOT NULL CHECK (link_path ~ '^/[a-z0-9/_-]*$' AND length(link_path) <= 100),
  email             boolean NOT NULL,
  mandatory         boolean NOT NULL DEFAULT false,
  template_group    text NOT NULL,
  template_name     text NOT NULL,
  trigger_text      text NOT NULL,
  default_subject   text NOT NULL CHECK (length(btrim(default_subject)) BETWEEN 1 AND 150
                                         AND regexp_replace(default_subject, '\{(first_name|company|link)\}', '', 'g') !~ '[{}\r\n]'),
  default_intro     text NOT NULL CHECK (length(btrim(default_intro)) BETWEEN 1 AND 1000
                                         AND regexp_replace(default_intro, '\{(first_name|company|link)\}', '', 'g') !~ '[{}]'),
  position          integer NOT NULL UNIQUE,
  CHECK (NOT mandatory OR email)
);
COMMENT ON TABLE app.notification_types IS 'The notification catalogue (IMP-135; NOTIF-005 proposed, provisional): category, fixed title (parameters month, date, year and ticket only), fixed link, email and mandatory flags, and the email template defaults. Titles never hold amounts, bank or identity data, or reasons.';
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (1, 'leave.requested', 'approvals', 'A leave request is waiting for your decision', '/team/approvals', true, false, 'Leave & attendance', 'Leave request', 'To the approver when someone applies for leave or work from home',
     'A leave request is waiting for you', 'Hi {first_name}, a leave request at {company} is waiting for your decision.'),
  (2, 'leave.approved', 'approvals', 'Your leave request was approved', '/leave', true, false, 'Leave & attendance', 'Leave approved', 'When an approver approves leave',
     'Your leave request was approved', 'Hi {first_name}, your leave request was approved.'),
  (3, 'leave.rejected', 'approvals', 'Your leave request was not approved', '/leave', true, false, 'Leave & attendance', 'Leave not approved', 'When an approver rejects leave',
     'Your leave request was not approved', 'Hi {first_name}, your leave request was not approved. Sign in to see the details.'),
  (4, 'attendance.correction_requested', 'approvals', 'An attendance correction is waiting for your decision', '/team/approvals', true, false, 'Leave & attendance', 'Attendance correction', 'To the approver when someone asks to correct attendance',
     'An attendance correction is waiting for you', 'Hi {first_name}, an attendance correction at {company} is waiting for your decision.'),
  (5, 'attendance.correction_approved', 'approvals', 'Your attendance correction was approved', '/attendance', true, false, 'Leave & attendance', 'Correction approved', 'When an approver approves an attendance correction',
     'Your attendance correction was approved', 'Hi {first_name}, your attendance correction was approved.'),
  (6, 'attendance.correction_rejected', 'approvals', 'Your attendance correction was not approved', '/attendance', true, false, 'Leave & attendance', 'Correction not approved', 'When an approver rejects an attendance correction',
     'Your attendance correction was not approved', 'Hi {first_name}, your attendance correction was not approved. Sign in to see the details.'),
  (7, 'timesheet.submitted', 'approvals', 'A timesheet is waiting for your decision', '/team/approvals', true, false, 'Timesheets', 'Timesheet submitted', 'To the approver when someone submits a week',
     'A timesheet is waiting for you', 'Hi {first_name}, a timesheet at {company} is waiting for your decision.'),
  (8, 'timesheet.approved', 'approvals', 'Your timesheet for the week of {date} was approved', '/timesheets', true, false, 'Timesheets', 'Timesheet approved', 'When an approver approves a week',
     'Your timesheet was approved', 'Hi {first_name}, your timesheet was approved.'),
  (9, 'timesheet.rejected', 'approvals', 'Your timesheet for the week of {date} needs changes', '/timesheets', true, false, 'Timesheets', 'Timesheet sent back', 'When an approver sends a week back',
     'Your timesheet needs changes', 'Hi {first_name}, your timesheet was sent back for changes. Sign in to see the details.'),
  (10, 'claim.manager_approved', 'approvals', 'Your reimbursement claim was approved by your manager', '/reimbursements', true, false, 'Payroll', 'Claim approved by the manager', 'When the manager approves a claim, before payroll verifies it',
     'Your claim was approved by your manager', 'Hi {first_name}, your manager approved your reimbursement claim. Payroll verifies it next.'),
  (11, 'exit.resignation_decided', 'system', 'Your resignation was decided', '/me/profile/separation', true, true, 'Onboarding & exit', 'Resignation decided', 'When the approver accepts or declines a resignation',
     'Your resignation was decided', 'Hi {first_name}, a decision was made on your resignation at {company}.'),
  (12, 'claim.submitted', 'approvals', 'A reimbursement claim is waiting for verification', '/payroll/reimbursements', true, false, 'Payroll', 'Claim submitted', 'To payroll when someone submits a claim',
     'A reimbursement claim is waiting for you', 'Hi {first_name}, a reimbursement claim at {company} is waiting for verification.'),
  (13, 'payroll.unlock_requested', 'approvals', 'A payroll run unlock is waiting for your decision', '/payroll', true, false, 'Payroll', 'Run unlock requested', 'To the other payroll approvers when someone asks to unlock an approved run',
     'A payroll run unlock is waiting for you', 'Hi {first_name}, a request to unlock a payroll run at {company} is waiting for your decision.'),
  (14, 'payroll.unlock_decided', 'approvals', 'Your payroll run unlock request was decided', '/payroll', true, false, 'Payroll', 'Run unlock decided', 'When another approver decides an unlock request',
     'Your payroll run unlock request was decided', 'Hi {first_name}, your request to unlock a payroll run was decided.'),
  (15, 'payroll.payslip_ready', 'payroll', 'Your payslip for {month} is ready', '/me/payroll', true, false, 'Payroll', 'Payslip ready', 'When a payroll run is marked paid',
     'Your payslip is ready', 'Hi {first_name}, your new payslip is ready.'),
  (16, 'claim.approved', 'payroll', 'Your reimbursement claim was approved', '/reimbursements', true, false, 'Payroll', 'Claim approved', 'When payroll verifies a claim',
     'Your reimbursement claim was approved', 'Hi {first_name}, your reimbursement claim was approved.'),
  (17, 'claim.rejected', 'payroll', 'Your reimbursement claim was not approved', '/reimbursements', true, false, 'Payroll', 'Claim not approved', 'When payroll rejects a claim',
     'Your reimbursement claim was not approved', 'Hi {first_name}, your reimbursement claim was not approved. Sign in to see the details.'),
  (18, 'loan.approved', 'payroll', 'Your loan request was approved', '/loans', true, false, 'Payroll', 'Loan approved', 'When payroll approves a loan or advance',
     'Your loan request was approved', 'Hi {first_name}, your loan request was approved.'),
  (19, 'loan.rejected', 'payroll', 'Your loan request was not approved', '/loans', true, false, 'Payroll', 'Loan not approved', 'When payroll rejects a loan or advance',
     'Your loan request was not approved', 'Hi {first_name}, your loan request was not approved. Sign in to see the details.'),
  (20, 'tax.declarations_open', 'payroll', 'Tax declarations for the tax year starting {year} are open', '/me/payroll', true, false, 'Payroll', 'Declarations open', 'When payroll sets the declaration window',
     'Your tax declaration is open', 'Hi {first_name}, the tax declaration window at {company} is open.'),
  (21, 'asset.assigned', 'system', 'An asset was assigned to you', '/me/assets', true, false, 'Assets & help desk', 'Asset assigned', 'When IT assigns an asset',
     'An asset was assigned to you', 'Hi {first_name}, an asset was assigned to you. Please confirm you have it.'),
  (22, 'asset.returned', 'system', 'An asset return was recorded', '/me/assets', true, false, 'Assets & help desk', 'Asset returned', 'When IT records an asset return',
     'An asset return was recorded', 'Hi {first_name}, the return of an asset you held was recorded.'),
  (23, 'asset.request_updated', 'system', 'Your asset request was updated', '/me/assets', true, false, 'Assets & help desk', 'Asset request updated', 'When IT moves an asset request on',
     'Your asset request was updated', 'Hi {first_name}, your asset request was updated.'),
  (24, 'exit.resignation_submitted', 'system', 'A resignation was submitted', '/hr/exits', true, false, 'Onboarding & exit', 'Resignation submitted', 'To the manager and HR when someone resigns',
     'A resignation was submitted', 'Hi {first_name}, a resignation at {company} was submitted.'),
  (25, 'exit.started', 'system', 'Your exit process has started', '/me/profile/separation', true, true, 'Onboarding & exit', 'Exit started', 'When HR starts an exit case',
     'Your exit process has started', 'Hi {first_name}, your exit process at {company} has started.'),
  (26, 'exit.confirmed', 'system', 'Your exit was confirmed', '/me/profile/separation', true, true, 'Onboarding & exit', 'Exit confirmed', 'When HR confirms an exit case',
     'Your exit was confirmed', 'Hi {first_name}, your exit at {company} was confirmed.'),
  (27, 'onboarding.welcome', 'system', 'Welcome! Your joining checklist is ready', '/onboarding', true, false, 'Onboarding & exit', 'Joiner welcome', 'When HR sends the welcome to a joiner with an account',
     'Welcome to {company}, {first_name}!', 'Hi {first_name}, welcome to {company}. Your joining checklist is ready.'),
  (28, 'onboarding.reminder', 'system', 'You have onboarding items to finish', '/onboarding', true, false, 'Onboarding & exit', 'Checklist reminder', 'When HR reminds a joiner with an account',
     'You have onboarding items to finish', 'Hi {first_name}, some onboarding items are still pending.'),
  (29, 'holiday_calendar.published', 'system', 'The {year} holiday calendar is published', '/holidays', true, false, 'Company', 'Holiday calendar published', 'When HR publishes a branch holiday calendar',
     'The holiday calendar is out', 'Hi {first_name}, a new holiday calendar at {company} is published.'),
  (30, 'announcement.published', 'announcements', 'A new announcement is published', '/announcements', true, false, 'Company', 'Announcement', 'When HR publishes an announcement (email only when HR asks for it)',
     'A new announcement from {company}', 'Hi {first_name}, {company} published a new announcement.'),
  (31, 'helpdesk.ticket_raised', 'helpdesk', 'Help desk ticket {ticket} was raised', '/helpdesk/queue', true, false, 'Assets & help desk', 'Ticket raised', 'To the help desk team when someone raises a ticket',
     'A new help desk ticket', 'Hi {first_name}, a new help desk ticket at {company} was raised.'),
  (32, 'helpdesk.ticket_assigned', 'helpdesk', 'Your ticket {ticket} is being handled', '/helpdesk', true, false, 'Assets & help desk', 'Ticket picked up', 'To the requester when someone on the help desk takes the ticket',
     'Your help desk ticket is being handled', 'Hi {first_name}, someone on the help desk is handling your ticket.'),
  (33, 'helpdesk.ticket_replied', 'helpdesk', 'There is a new reply on your ticket {ticket}', '/helpdesk', true, false, 'Assets & help desk', 'Reply to the requester', 'When the help desk replies to the requester',
     'There is a new reply on your ticket', 'Hi {first_name}, the help desk replied to your ticket.'),
  (34, 'helpdesk.requester_replied', 'helpdesk', 'The requester replied on ticket {ticket}', '/helpdesk/queue', true, false, 'Assets & help desk', 'Reply to the agent', 'When the requester replies on an assigned ticket',
     'The requester replied on a ticket', 'Hi {first_name}, the requester replied on a ticket assigned to you.'),
  (35, 'helpdesk.info_requested', 'helpdesk', 'The help desk needs more details on ticket {ticket}', '/helpdesk', true, false, 'Assets & help desk', 'Details requested', 'When the help desk asks the requester for details',
     'The help desk needs more details', 'Hi {first_name}, the help desk needs more details on your ticket.'),
  (36, 'helpdesk.ticket_resolved', 'helpdesk', 'Your ticket {ticket} was resolved', '/helpdesk', true, false, 'Assets & help desk', 'Ticket resolved', 'When the help desk resolves a ticket',
     'Your help desk ticket was resolved', 'Hi {first_name}, your help desk ticket was resolved.'),
  (37, 'helpdesk.ticket_closed', 'helpdesk', 'Ticket {ticket} was closed by the requester', '/helpdesk/queue', true, false, 'Assets & help desk', 'Ticket closed', 'To the agent when the requester closes the ticket',
     'A help desk ticket was closed', 'Hi {first_name}, the requester closed a help desk ticket assigned to you.'),
  (38, 'helpdesk.ticket_reopened', 'helpdesk', 'Ticket {ticket} was reopened', '/helpdesk/queue', true, false, 'Assets & help desk', 'Ticket reopened', 'To the agent when the requester reopens a ticket',
     'A help desk ticket was reopened', 'Hi {first_name}, a help desk ticket assigned to you was reopened.'),
  (39, 'claim.approval_requested', 'approvals', 'A reimbursement claim is waiting for your decision', '/team/approvals', true, false, 'Payroll', 'Claim to approve', 'To the manager when someone submits a claim that needs their approval',
     'A reimbursement claim is waiting for you', 'Hi {first_name}, a reimbursement claim at {company} is waiting for your decision.');
REVOKE ALL ON app.notification_types FROM PUBLIC;
GRANT SELECT ON app.notification_types TO acube_app;

-- Rule 2.
ALTER TABLE notifications
  ADD COLUMN category text NOT NULL DEFAULT 'system' CHECK (category IN ('approvals', 'payroll', 'system', 'announcements', 'helpdesk'));
COMMENT ON COLUMN notifications.category IS 'approvals, payroll, system, announcements or helpdesk (IMP-135); the security notifications are system.';
CREATE INDEX notifications_category_idx ON notifications (tenant_id, recipient_user_id, category, created_at DESC);

-- Rule 4.
CREATE TABLE notification_settings (
  tenant_id           uuid PRIMARY KEY REFERENCES tenants (id),
  approvals_email     boolean NOT NULL DEFAULT true,
  payroll_email       boolean NOT NULL DEFAULT true,
  system_email        boolean NOT NULL DEFAULT true,
  announcements_email boolean NOT NULL DEFAULT true,
  helpdesk_email      boolean NOT NULL DEFAULT true,
  updated_by          uuid NOT NULL,
  version             integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE notification_settings IS 'A company''s email switch per notification category (IMP-135). Off stops that category''s emails for everyone, except mandatory ones. Every switch is on without a row.';
SELECT app.apply_tenant_policy('notification_settings');

CREATE TABLE notification_templates (
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  notification_type text NOT NULL REFERENCES app.notification_types (notification_type),
  subject           text NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 150
                                         AND regexp_replace(subject, '\{(first_name|company|link)\}', '', 'g') !~ '[{}\r\n\t]'),
  intro             text NOT NULL CHECK (length(btrim(intro)) BETWEEN 1 AND 1000
                                         AND regexp_replace(intro, '\{(first_name|company|link)\}', '', 'g') !~ '[{}\r\t]'),
  enabled           boolean NOT NULL DEFAULT true,
  updated_by        uuid NOT NULL,
  version           integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, notification_type),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE notification_templates IS 'A company''s email template for a notification type (IMP-135): the subject and intro over a fixed body, and whether it is sent. Placeholders {first_name}, {company} and {link} only; a mandatory email cannot be turned off. The catalogue defaults apply without a row.';
SELECT app.apply_tenant_policy('notification_templates');

CREATE TABLE notification_preferences (
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  user_id       uuid NOT NULL,
  category      text NOT NULL CHECK (category IN ('approvals', 'payroll', 'system', 'announcements', 'helpdesk')),
  email_enabled boolean NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, category),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE notification_preferences IS 'A person''s email choice per notification category (IMP-135). In-app notifications are always on; mandatory emails ignore it. Email is on without a row.';
SELECT app.apply_tenant_policy('notification_preferences');

-- Who and when are stamped; each change counts a version. The owner (migrations, seeds) binds
-- nobody and is not checked.
-- +goose StatementBegin
CREATE FUNCTION app.notification_settings_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  NEW.updated_by := app.current_user_id();
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1; NEW.updated_at := now();
  ELSE
    NEW.tenant_id := OLD.tenant_id; NEW.version := OLD.version + 1; NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.notification_settings_guard() FROM PUBLIC;
CREATE TRIGGER notification_settings_guard BEFORE INSERT OR UPDATE ON notification_settings FOR EACH ROW EXECUTE FUNCTION app.notification_settings_guard();
CREATE TRIGGER notification_settings_no_delete BEFORE DELETE ON notification_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER notification_settings_no_truncate BEFORE TRUNCATE ON notification_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- A template: only a type that emails; a mandatory email stays on (23514). Stamped as above.
-- +goose StatementBegin
CREATE FUNCTION app.notification_template_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE t record;
BEGIN
  SELECT nt.email, nt.mandatory INTO t FROM app.notification_types nt WHERE nt.notification_type = NEW.notification_type;
  IF NOT FOUND OR NOT t.email THEN
    RAISE EXCEPTION 'this notification sends no email' USING ERRCODE = '22023';
  END IF;
  IF t.mandatory AND NOT NEW.enabled THEN
    RAISE EXCEPTION 'a mandatory email cannot be turned off' USING ERRCODE = '23514';
  END IF;
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  NEW.updated_by := app.current_user_id();
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1; NEW.updated_at := now();
  ELSE
    NEW.tenant_id := OLD.tenant_id; NEW.notification_type := OLD.notification_type;
    NEW.version := OLD.version + 1; NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.notification_template_guard() FROM PUBLIC;
CREATE TRIGGER notification_template_guard BEFORE INSERT OR UPDATE ON notification_templates FOR EACH ROW EXECUTE FUNCTION app.notification_template_guard();
CREATE TRIGGER notification_templates_no_delete BEFORE DELETE ON notification_templates FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER notification_templates_no_truncate BEFORE TRUNCATE ON notification_templates FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER notification_preferences_updated_at BEFORE UPDATE ON notification_preferences FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

REVOKE ALL ON notification_settings, notification_templates, notification_preferences FROM acube_app;
GRANT SELECT ON notification_settings, notification_templates TO acube_app;
GRANT INSERT (tenant_id, approvals_email, payroll_email, system_email, announcements_email, helpdesk_email),
  UPDATE (approvals_email, payroll_email, system_email, announcements_email, helpdesk_email)
  ON notification_settings TO acube_app;
GRANT INSERT (tenant_id, notification_type, subject, intro, enabled), UPDATE (subject, intro, enabled)
  ON notification_templates TO acube_app;
GRANT SELECT, INSERT (tenant_id, user_id, category, email_enabled), UPDATE (email_enabled) ON notification_preferences TO acube_app;
CREATE POLICY notification_settings_select ON notification_settings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage'));
CREATE POLICY notification_settings_insert ON notification_settings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'));
CREATE POLICY notification_settings_update ON notification_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage')) WITH CHECK (app.bound_user_all_scope('organization.settings.manage'));
CREATE POLICY notification_templates_select ON notification_templates AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage'));
CREATE POLICY notification_templates_insert ON notification_templates AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'));
CREATE POLICY notification_templates_update ON notification_templates AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage')) WITH CHECK (app.bound_user_all_scope('organization.settings.manage'));
CREATE POLICY notification_preferences_own ON notification_preferences AS RESTRICTIVE FOR ALL TO acube_app
  USING (user_id = (SELECT app.current_user_id())) WITH CHECK (user_id = (SELECT app.current_user_id()));

-- Recipient helpers for the modules (definer, so the caller's row security on people and grants
-- does not narrow an audience). An audience: 'everyone' is every active user of the company (an
-- announcement to all, as its feed shows it); 'employees' the users of employees (not joiners not
-- yet joined, nor leavers who have gone); 'branch' and 'department' those of them whose position
-- today is there. The holders: the active users holding a permission for use in a branch (null:
-- all-branch holders only). Identifiers of the bound company only.
-- +goose StatementBegin
CREATE FUNCTION app.notification_audience(p_kind text, p_id uuid) RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_out uuid[];
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'an audience needs a bound user' USING ERRCODE = '42501';
  END IF;
  IF p_kind = 'everyone' THEN
    SELECT coalesce(array_agg(u.id ORDER BY u.id), '{}'::uuid[]) INTO v_out
      FROM public.users u WHERE u.tenant_id = v_tenant AND u.status = 'active';
  ELSIF p_kind = 'employees' THEN
    SELECT coalesce(array_agg(DISTINCT e.user_id ORDER BY e.user_id), '{}'::uuid[]) INTO v_out
      FROM public.employees e
      JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
     WHERE e.tenant_id = v_tenant AND e.status NOT IN ('onboarding', 'exited');
  ELSIF p_kind IN ('branch', 'department') AND p_id IS NOT NULL THEN
    SELECT coalesce(array_agg(DISTINCT e.user_id ORDER BY e.user_id), '{}'::uuid[]) INTO v_out
      FROM public.employees e
      JOIN public.employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
      JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id AND u.status = 'active'
     WHERE e.tenant_id = v_tenant AND e.status NOT IN ('onboarding', 'exited')
       AND p.effective_from <= app.company_today(v_tenant)
       AND (p.effective_to IS NULL OR p.effective_to > app.company_today(v_tenant))
       AND ((p_kind = 'branch' AND p.branch_id = p_id) OR (p_kind = 'department' AND p.department_id = p_id));
  ELSE
    RAISE EXCEPTION 'unknown audience %', p_kind USING ERRCODE = '22023';
  END IF;
  RETURN v_out;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.notification_audience(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.notification_audience(text, uuid) TO acube_app;
COMMENT ON FUNCTION app.notification_audience(text, uuid) IS 'The users of a notification audience (IMP-135): everyone, the employees in post, or those of a branch or department.';

-- +goose StatementBegin
CREATE FUNCTION app.notification_holders(p_code text, p_branch uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(array_agg(DISTINCT ur.user_id ORDER BY ur.user_id), '{}'::uuid[])
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
     AND rp.grant_kind = 'use' AND rp.permission_code = p_code
    JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
   WHERE ur.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
     AND (ur.all_branches OR (p_branch IS NOT NULL AND EXISTS (
           SELECT 1 FROM public.user_role_branches urb
            WHERE urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id AND urb.branch_id = p_branch)))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.notification_holders(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.notification_holders(text, uuid) TO acube_app;
COMMENT ON FUNCTION app.notification_holders(text, uuid) IS 'The active users who hold a permission for use in a branch, or all-branch holders (IMP-135): notification recipients such as the help desk team.';

-- Whether notification email can be queued: a mailer key is installed (the settings page shows
-- it; app.mailer_keys itself has no runtime privilege).
-- +goose StatementBegin
CREATE FUNCTION app.notification_email_configured() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT EXISTS (SELECT 1 FROM app.mailer_keys m WHERE m.status = 'active') $$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.notification_email_configured() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.notification_email_configured() TO acube_app;
COMMENT ON FUNCTION app.notification_email_configured() IS 'Whether a mailer key is installed, so notification email is queued (IMP-135).';

-- Rule 3. The only writer of notifications for the catalogue's types. Recipients: the listed
-- users and the users of the listed employees; active users of the bound company only, each once.
-- Title parameters: month ("November 2026"), date ("24 Dec 2026"), year ("2026") and ticket
-- ("HD-2026-0123") only, each checked. Returns the number of notifications written.
-- +goose StatementBegin
CREATE FUNCTION app.notify(p_type text, p_users uuid[], p_employees uuid[], p_params jsonb, p_email boolean) RETURNS integer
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
REVOKE EXECUTE ON FUNCTION app.notify(text, uuid[], uuid[], jsonb, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.notify(text, uuid[], uuid[], jsonb, boolean) TO acube_app;
COMMENT ON FUNCTION app.notify(text, uuid[], uuid[], jsonb, boolean) IS 'The one notification writer (IMP-135): a catalogue type, its recipients in the bound company, allow-listed title parameters, and whether to email; queues or suppresses the email delivery.';

-- Rule 5. The outbox learns the kind notification; the mailer functions keep their signatures,
-- settings and grants and now keep a notification's delivery in step.
ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_kind_known,
  ADD CONSTRAINT auth_email_outbox_kind_known CHECK (kind IN ('invitation', 'first_admin_invitation', 'first_admin_notice',
    'second_admin_invitation', 'email_confirmation', 'email_change_confirmation', 'password_reset', 'notification'));
ALTER TABLE app.auth_email_outbox
  ADD CONSTRAINT auth_email_outbox_notification_source CHECK ((kind = 'notification') = (source_kind = 'notification'));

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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00060 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- The mailer functions as 00012 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.mailer_claim_next()
RETURNS TABLE (id uuid, lease_id uuid, kind text, recipient_email text, payload_ciphertext bytea, attempt smallint,
               lease_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
#variable_conflict use_column
BEGIN
  UPDATE app.auth_email_outbox o SET failed_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL
   WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.attempts >= 5
     AND (o.lease_expires_at IS NULL OR o.lease_expires_at <= clock_timestamp());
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
    RETURNING o.id, o.lease_id, o.kind, o.tenant_id, o.user_id, o.payload_ciphertext, o.attempts, o.lease_expires_at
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
BEGIN
  UPDATE app.auth_email_outbox o SET sent_at = clock_timestamp(), lease_id = NULL, lease_expires_at = NULL
   WHERE o.id = p_id AND o.lease_id = p_lease AND o.lease_expires_at > clock_timestamp()
     AND o.sent_at IS NULL AND o.failed_at IS NULL;
  RETURN FOUND;
END
$$;
-- +goose StatementEnd
DELETE FROM app.auth_email_outbox WHERE kind = 'notification';
ALTER TABLE app.auth_email_outbox DROP CONSTRAINT auth_email_outbox_notification_source, DROP CONSTRAINT auth_email_outbox_kind_known,
  ADD CONSTRAINT auth_email_outbox_kind_known CHECK (kind IN ('invitation', 'first_admin_invitation', 'first_admin_notice',
    'second_admin_invitation', 'email_confirmation', 'email_change_confirmation', 'password_reset'));
DROP FUNCTION app.notify(text, uuid[], uuid[], jsonb, boolean);
DROP FUNCTION app.notification_holders(text, uuid);
DROP FUNCTION app.notification_audience(text, uuid);
DROP FUNCTION app.notification_email_configured();
DROP TABLE notification_preferences;
DROP TABLE notification_templates;
DROP TABLE notification_settings;
DROP FUNCTION app.notification_template_guard();
DROP FUNCTION app.notification_settings_guard();
DROP INDEX notifications_category_idx;
ALTER TABLE notifications DROP COLUMN category;
DROP TABLE app.notification_types;
DELETE FROM app.application_audit_actions WHERE action = 'notification.settings_updated';
