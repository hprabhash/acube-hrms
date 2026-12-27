-- Migration 00060 (IMP-135, KL-108): notifications for the events that were recorded only or
-- silent, and their email. app.notify is the one writer: a catalogue type (fixed title with
-- allow-listed parameters, fixed link, category), active recipients of the bound company only,
-- each once; an email delivery is queued with an encrypted outbox row of kind notification, or
-- suppressed by the company switch, the template switch or the person's choice, in that order,
-- or when no mailer key is installed. Mandatory emails ignore the three switches. Templates keep
-- placeholders to {first_name}, {company} and {link}. The mailer keeps the delivery in step.
-- Red first: before 00060 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a1'''
\set bala '''00000000-0000-7000-8000-0000000000b1'''
\set uMgr '''00000000-0000-7000-8000-0000000084a1'''
\set uX '''00000000-0000-7000-8000-0000000084a2'''
\set uInv '''00000000-0000-7000-8000-0000000084a3'''
\set eX '''00000000-0000-7000-8000-0000000084b2'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uMgr, :A, 'notif-admin@tenant-a.example', 'Notif Admin', 'active'),
  (:uX, :A, 'xena@tenant-a.example', 'Xena Example', 'active'),
  (:uInv, :A, 'invited-notif@tenant-a.example', 'Invited Person', 'invited');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:eX, :A, :uX, 'ATS-000184', 'Xena', 'Example', '2025-01-06', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :eX, '2025-01-06', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000084d1', :A, 'notif_settings_test', 'Notification settings test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000084d1', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000084e1', :A, :uMgr, '00000000-0000-7000-8000-0000000084d1', true, :uMgr);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uMgr, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uX, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set ashaTok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set mgr '''4444444444444444444444444444444444444444444444444444444444444444'''
\set xena '''5555555555555555555555555555555555555555555555555555555555555555'''

-- The catalogue: categories, fixed links, and titles with no figures, amounts or identity data.
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT category, ',' ORDER BY category) FROM app.notification_types),
  'announcements,approvals,helpdesk,payroll,system', 'five categories');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.notification_types
  WHERE title ~* '(₹|rs\.|inr|amount|salary|net pay|ctc|bank|account|ifsc|pan|aadhaar|reason|[0-9])'), 0::bigint,
  'no title template carries amounts, bank or identity data, reasons or figures');
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type, ',' ORDER BY notification_type) FROM app.notification_types WHERE mandatory),
  -- 00069 (IMP-148): a Google link or unlink is told by a mandatory email, like the exit-case decisions.
  -- 00105 (D-04): turning on two-step verification is told by a mandatory email too.
  -- 00108 (D-03): so are an administrator's email change and authenticator reset.
  -- 00111 (D-07 (9)): and an approved containment, to the person it was taken on.
  -- 00117 (Z-09c, D-08): and the security alerts to the company's admins.
  'exit.confirmed,exit.resignation_decided,exit.started,payroll.payslip_link,security.account_contained,security.authenticator_reset,security.denials_alert,security.email_changed,security.exports_alert,security.google_linked,security.google_unlinked,security.lockouts_alert,security.two_step_enabled',
  'the exit-case decisions and the sign-in security changes are the mandatory emails');
SELECT pg_temp.assert_eq(has_function_privilege('acube_auth', 'app.notify(text, uuid[], uuid[], jsonb, boolean)', 'EXECUTE'), false,
  'only acube_app runs app.notify');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.notify(text, uuid[], uuid[], jsonb, boolean)', 'EXECUTE'), true,
  'acube_app runs app.notify');
SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'app' AND table_name = 'notification_types'
  AND grantee = 'acube_app' AND privilege_type <> 'SELECT'), 0::bigint, 'the catalogue is read-only to the application');

-- app.notify: recipients are active users of the bound company, each once; employees map to users.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format($q$SELECT app.notify('leave.requested', ARRAY[%L, %L, %L, %L]::uuid[], ARRAY[%L]::uuid[], '{}', true)::text$q$,
  '00000000-0000-7000-8000-0000000084a2', '00000000-0000-7000-8000-0000000084a3', '00000000-0000-7000-8000-0000000000b1',
  '00000000-0000-7000-8000-0000000084a2', '00000000-0000-7000-8000-0000000084b2')), '1',
  'one notification: Xena once (by user and by employee), never the invited user or another company''s user');
SELECT pg_temp.assert_eq((SELECT recipient_user_id::text || ' ' || category || ' ' || title || ' ' || link_path FROM notifications WHERE notification_type = 'leave.requested'),
  '00000000-0000-7000-8000-0000000084a2 approvals A leave request is waiting for your decision /team/approvals', 'category, fixed title and link');
SELECT pg_temp.assert_eq((SELECT status || ' ' || last_error FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
  WHERE n.notification_type = 'leave.requested'), 'suppressed not_configured', 'without a mailer key the email is suppressed, the notification still written');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT app.notify('nothing.here', NULL, NULL, '{}', true)::text$q$), 'error 22023', 'an unknown type');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT app.notify('payroll.payslip_ready', NULL, NULL, '{"month": "₹1,22,280"}', true)::text$q$),
  'error 22023', 'a parameter outside its pattern');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT app.notify('payroll.payslip_ready', NULL, NULL, '{"amount": "1000"}', true)::text$q$),
  'error 22023', 'a parameter outside the allow-list');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT app.notify('payroll.payslip_ready', NULL, NULL, '{}', true)::text$q$),
  'error 22023', 'a missing parameter');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format($q$SELECT app.notify('payroll.payslip_ready', ARRAY[%L]::uuid[], NULL, '{"month": "November 2026"}', false)::text$q$,
  '00000000-0000-7000-8000-0000000084a2')), '1', 'a month parameter');
SELECT pg_temp.assert_eq((SELECT title || ' ' || (SELECT count(*) FROM notification_deliveries d WHERE d.notification_id = n.id)::text
  FROM notifications n WHERE notification_type = 'payroll.payslip_ready'), 'Your payslip for November 2026 is ready 0', 'no email asked, no delivery');
SELECT pg_temp.assert_fails($$SELECT app.notify('leave.requested', NULL, NULL, '{}', true)$$, '42501', 'no bound session');

-- Tenant isolation: Bala's company sees none of it; Xena reads only her own.
SELECT pg_temp.assert_eq((SELECT count(*) FROM notifications WHERE tenant_id = :B), 0::bigint, 'nothing written to another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT count(*)::text FROM notifications WHERE notification_type IN ('leave.requested', 'payroll.payslip_ready')$q$),
  '0', 'Asha does not read Xena''s notifications');
SELECT pg_temp.assert_eq(pg_temp.as_app(:xena, $q$SELECT count(*)::text FROM notifications$q$), '2', 'Xena reads her own');

-- With a mailer key, an email is queued: an encrypted outbox row of kind notification whose
-- source is the notification.
\i db/tests/_mailer_key.sql
-- 00082 (IMP-172): a company's email sending is off by default (106 tests that); this company turns it on.
RESET ROLE;
UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format($q$SELECT app.notify('loan.approved', ARRAY[%L]::uuid[], NULL, '{}', true)::text$q$, '00000000-0000-7000-8000-0000000084a2')), '1', 'loan approved');
SELECT pg_temp.assert_eq((SELECT d.status || ' ' || o.kind || ' ' || o.source_kind || ' ' || (o.source_id = n.id)::text || ' ' || (o.user_id = n.recipient_user_id)::text
  FROM notifications n JOIN notification_deliveries d ON d.notification_id = n.id JOIN app.auth_email_outbox o ON o.source_id = n.id
  WHERE n.notification_type = 'loan.approved'), 'queued notification notification true true', 'queued with its outbox row');
SELECT pg_temp.assert_fails(format($q$INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id) VALUES (%L, %L, 'notification', '\x01', 'invitation', %L)$q$,
  '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000084a2', '00000000-0000-7000-8000-0000000084a2'), '23514', 'a notification email names its notification');

-- The person's choice: Xena turns payroll email off; her own row only.
SELECT pg_temp.assert_eq(pg_temp.as_app(:xena, format($q$INSERT INTO notification_preferences (tenant_id, user_id, category, email_enabled) VALUES (%L, %L, 'payroll', false) RETURNING category$q$,
  '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000084a2')), 'payroll', 'Xena sets her own preference');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format($q$INSERT INTO notification_preferences (tenant_id, user_id, category, email_enabled) VALUES (%L, %L, 'system', false) RETURNING category$q$,
  '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000084a2')), 'error 42501', 'never another person''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT count(*)::text FROM notification_preferences$q$), '0', 'nor reads them');
SELECT pg_temp.as_app(:ashaTok, format($q$SELECT app.notify('loan.rejected', ARRAY[%L]::uuid[], NULL, '{}', true)::text$q$, '00000000-0000-7000-8000-0000000084a2')) AS ignored \gset
SELECT pg_temp.assert_eq((SELECT d.status || ' ' || d.last_error FROM notifications n JOIN notification_deliveries d ON d.notification_id = n.id
  WHERE n.notification_type = 'loan.rejected'), 'suppressed preference', 'the person turned payroll email off');

-- Mandatory: an exit decision is emailed whatever the switches say.
SELECT pg_temp.assert_eq(pg_temp.as_app(:xena, format($q$INSERT INTO notification_preferences (tenant_id, user_id, category, email_enabled) VALUES (%L, %L, 'system', false) RETURNING category$q$,
  '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000084a2')), 'system', 'Xena turns system email off');

-- The company switch and the template switch need organization.settings.manage for all branches.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO notification_settings (tenant_id, system_email) VALUES ('00000000-0000-7000-8000-00000000000a', false) RETURNING 'x'$q$),
  'error 42501', 'Asha cannot change the company switches');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO notification_settings (tenant_id, system_email, approvals_email) VALUES ('00000000-0000-7000-8000-00000000000a', false, false) RETURNING version::text$q$),
  '1', 'the settings manager turns system and approvals email off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO notification_templates (tenant_id, notification_type, subject, intro, enabled) VALUES ('00000000-0000-7000-8000-00000000000a', 'exit.started', 'Hi', 'Hi', false) RETURNING 'x'$q$),
  'error 23514', 'a mandatory email cannot be turned off');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO notification_templates (tenant_id, notification_type, subject, intro) VALUES ('00000000-0000-7000-8000-00000000000a', 'loan.approved', 'Your pay {net_pay}', 'Hi') RETURNING 'x'$q$),
  'error 23514', 'a placeholder outside the allow-list');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO notification_templates (tenant_id, notification_type, subject, intro) VALUES ('00000000-0000-7000-8000-00000000000a', 'loan.approved', E'Hi\r\nBcc: x', 'Hi') RETURNING 'x'$q$),
  'error 23514', 'no line break in a subject');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO notification_templates (tenant_id, notification_type, subject, intro) VALUES ('00000000-0000-7000-8000-00000000000a', 'loan.approved', 'Hi', 'Hi') RETURNING 'x'$q$),
  'error 42501', 'Asha cannot edit a template');
SELECT pg_temp.assert_eq(pg_temp.as_app(:mgr, $q$INSERT INTO notification_templates (tenant_id, notification_type, subject, intro, enabled) VALUES ('00000000-0000-7000-8000-00000000000a', 'helpdesk.ticket_resolved', 'Resolved for {first_name} at {company}', 'Open {link}', false) RETURNING version::text$q$),
  '1', 'the settings manager edits a template with allowed placeholders and turns it off');
SELECT pg_temp.as_app(:ashaTok, format($q$SELECT app.notify('exit.started', ARRAY[%L]::uuid[], NULL, '{}', true)::text$q$, '00000000-0000-7000-8000-0000000084a2')) AS ignored \gset
SELECT pg_temp.assert_eq((SELECT d.status FROM notifications n JOIN notification_deliveries d ON d.notification_id = n.id
  WHERE n.notification_type = 'exit.started'), 'queued', 'a mandatory email ignores the company switch and the person''s choice');
-- Codex review (IMP-135): a mandatory email does not depend on the caller asking for it.
SELECT pg_temp.as_app(:ashaTok, format($q$SELECT app.notify('exit.confirmed', ARRAY[%L]::uuid[], NULL, '{}', false)::text$q$, '00000000-0000-7000-8000-0000000084a2')) AS ignored \gset
SELECT pg_temp.assert_eq((SELECT coalesce(string_agg(d.status, ','), 'none') FROM notifications n JOIN notification_deliveries d ON d.notification_id = n.id
  WHERE n.notification_type = 'exit.confirmed'), 'queued', 'a mandatory email is sent even when the caller does not ask');
SELECT pg_temp.as_app(:ashaTok, format($q$SELECT app.notify('asset.assigned', ARRAY[%L]::uuid[], NULL, '{}', true)::text$q$, '00000000-0000-7000-8000-0000000084a2')) AS ignored \gset
SELECT pg_temp.assert_eq((SELECT d.status || ' ' || d.last_error FROM notifications n JOIN notification_deliveries d ON d.notification_id = n.id
  WHERE n.notification_type = 'asset.assigned'), 'suppressed company_switch', 'the company switch comes first');
SELECT pg_temp.as_app(:ashaTok, format($q$SELECT app.notify('helpdesk.ticket_resolved', ARRAY[%L]::uuid[], NULL, '{"ticket": "HD-2026-0042"}', true)::text$q$, '00000000-0000-7000-8000-0000000084a2')) AS ignored \gset
SELECT pg_temp.assert_eq((SELECT n.title || ' / ' || d.status || ' ' || d.last_error FROM notifications n JOIN notification_deliveries d ON d.notification_id = n.id
  WHERE n.notification_type = 'helpdesk.ticket_resolved'), 'Your ticket HD-2026-0042 was resolved / suppressed template_switch', 'then the template switch');

-- Recipient helpers.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT array_to_string(app.notification_holders('organization.settings.manage', NULL), ',')$q$),
  '00000000-0000-7000-8000-0000000084a1', 'the all-branch holders of a permission');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT ('00000000-0000-7000-8000-0000000084a2' = ANY (app.notification_audience('branch', '00000000-0000-7000-8000-0000000000a2')))::text
  || ' ' || ('00000000-0000-7000-8000-0000000084a3' = ANY (app.notification_audience('everyone', NULL)))::text
  || ' ' || ('00000000-0000-7000-8000-0000000084a1' = ANY (app.notification_audience('everyone', NULL)))::text
  || ' ' || ('00000000-0000-7000-8000-0000000084a1' = ANY (app.notification_audience('employees', NULL)))::text$q$),
  'true false true false', 'an audience: employees in the branch; everyone active (never an invited user); employees only with a record');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$SELECT app.notification_audience('team', NULL)::text$q$), 'error 22023', 'an unknown audience');

-- The mailer: a claim counts the delivery's attempt; marking it sent sets it accepted.
DO $$
DECLARE c record;
BEGIN
  SET LOCAL ROLE acube_mailer;
  LOOP
    SELECT * INTO c FROM app.mailer_claim_next();
    EXIT WHEN c.id IS NULL;
    IF c.kind = 'notification' THEN
      PERFORM app.mailer_mark_sent(c.id, c.lease_id);
    END IF;
  END LOOP;
  RESET ROLE;
END
$$;
SELECT pg_temp.assert_eq((SELECT string_agg(d.status || ':' || d.attempt_count, ',' ORDER BY n.notification_type) FROM notifications n
  JOIN notification_deliveries d ON d.notification_id = n.id WHERE n.notification_type IN ('loan.approved', 'exit.started')),
  'accepted:1,accepted:1', 'claimed once and accepted');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'notification' AND sent_at IS NULL), 0::bigint, 'every notification email sent');

-- Marking read: own notifications only, through read_at.
SELECT pg_temp.assert_eq(pg_temp.as_app(:xena, $q$WITH u AS (UPDATE notifications SET read_at = now() WHERE read_at IS NULL RETURNING 1) SELECT count(*)::text FROM u$q$),
  '8', 'Xena marks all of hers read');
SELECT pg_temp.assert_eq(pg_temp.as_app(:xena, $q$UPDATE notifications SET title = 'x' RETURNING 'x'$q$), 'error 42501', 'and changes nothing else');
