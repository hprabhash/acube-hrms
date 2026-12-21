-- Migration 00146 (Z-45; KL-108, KL-148, KL-130): every notification type can be emailed. The
-- reminder, escalation, reopened-timesheet and policy types now carry email, under the company's
-- switch, the template switch and each person's choice, as every other type. One helper,
-- app.queue_notification_email, applies those rules to a notification row; app.notify_in and the
-- reminder jobs both use it. Red first: before 00146 the helper does not exist and seven types send
-- no email. Synthetic data.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT string_agg(notification_type, ',' ORDER BY position) FROM app.notification_types WHERE NOT email), NULL::text,
  'every type can be emailed');

\i db/tests/_mailer_key.sql
RESET ROLE;
UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = '00000000-0000-7000-8000-00000000000a';
\set asha '''00000000-0000-7000-8000-0000000000a1'''
\set A '''00000000-0000-7000-8000-00000000000a'''

-- A reminder written by a job, then emailed through the helper.
INSERT INTO notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key)
SELECT :A, :asha, nt.notification_type, nt.category, nt.title, nt.link_path, 'approval.reminder:test'
  FROM app.notification_types nt WHERE nt.notification_type = 'approval.reminder';
SELECT pg_temp.assert_eq(app.queue_notification_email((SELECT id FROM notifications WHERE dedupe_key = 'approval.reminder:test'), true), true, 'the reminder is emailed');
SELECT pg_temp.assert_eq((SELECT d.status || ' ' || o.kind || ' ' || (o.source_id = n.id)::text
  FROM notifications n JOIN notification_deliveries d ON d.notification_id = n.id JOIN app.auth_email_outbox o ON o.source_id = n.id
  WHERE n.dedupe_key = 'approval.reminder:test'), 'queued notification true', 'queued with its outbox row');
SELECT pg_temp.assert_eq(app.queue_notification_email((SELECT id FROM notifications WHERE dedupe_key = 'approval.reminder:test'), true), false, 'never twice');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.dedupe_key = 'approval.reminder:test'), '1', 'one delivery');

-- The person's choice still suppresses it.
INSERT INTO notification_preferences (tenant_id, user_id, category, email_enabled) VALUES (:A, :asha, 'approvals', false)
  ON CONFLICT (tenant_id, user_id, category) DO UPDATE SET email_enabled = false;
INSERT INTO notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, dedupe_key)
SELECT :A, :asha, nt.notification_type, nt.category, nt.title, nt.link_path, 'approval.escalated:test'
  FROM app.notification_types nt WHERE nt.notification_type = 'approval.escalated';
SELECT pg_temp.assert_eq(app.queue_notification_email((SELECT id FROM notifications WHERE dedupe_key = 'approval.escalated:test'), true), false, 'not emailed');
SELECT pg_temp.assert_eq((SELECT d.status || ' ' || d.last_error FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id
  WHERE n.dedupe_key = 'approval.escalated:test'), 'suppressed preference', 'suppressed by the person''s choice');
SELECT pg_temp.assert_true(NOT has_function_privilege('acube_app', 'app.queue_notification_email(uuid, boolean)', 'EXECUTE'), 'internal to the database');

-- KL-130: the delegate and the requester of an escalation have notice types of their own, emailed too.
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type || ' ' || category || ' ' || link_path || ' ' || email, ',' ORDER BY position)
  FROM app.notification_types WHERE notification_type IN ('approval.delegation_received', 'approval.delegation_withdrawn', 'approval.request_escalated')),
  'approval.delegation_received approvals /team/approvals true,approval.delegation_withdrawn approvals /team/approvals true,approval.request_escalated approvals / true',
  'delegation and escalation notices');
-- KL-108: a released salary hold and a handler reopening a ticket tell the person concerned.
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type || ' ' || link_path || ' ' || email, ',' ORDER BY position)
  FROM app.notification_types WHERE notification_type IN ('payroll.hold_released', 'helpdesk.ticket_reopened_for_you')),
  'payroll.hold_released /me/payroll true,helpdesk.ticket_reopened_for_you /helpdesk true', 'hold release and reopen notices');
