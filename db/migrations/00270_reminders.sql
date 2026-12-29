-- D-80 (7) (owner 2026-12-27): reminders sent by a person to people they may act on, in the app
-- and by email, at most once a day per person per item, audited (UX-C-030, UX-D-039, UX-E-008,
-- UX-E-406, UX-E-413):
-- * reminders_sent keeps each reminder: its kind, the item it is about (a day, a tax year, a policy
--   version, an appraisal cycle), the person told, the company day and the sender. Its key makes a
--   second reminder about the same item to the same person on the same day impossible, whoever
--   sends it. Each module checks the sender may act on the person and that the item still waits.
-- * Two notification types: attendance.check_in_reminder (a manager to a report not checked in
--   today) and tax.declaration_reminder (payroll to an employee whose declaration is not
--   submitted). The policy and appraisal reminders keep their types (policy.reminder,
--   appraisal.self_review_due, appraisal.rating_reminder).
-- * Audit action reminder.sent (the kind, the item and the number told; never a message).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
CREATE TABLE reminders_sent (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  kind        text NOT NULL CHECK (kind IN ('check_in', 'tax_declaration', 'policy_acknowledgement', 'appraisal_self_review', 'appraisal_rating')),
  item        text NOT NULL CHECK (length(item) BETWEEN 1 AND 64),
  employee_id uuid NOT NULL,
  sent_on     date NOT NULL,
  sent_by     uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind, item, employee_id, sent_on),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, sent_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE reminders_sent IS 'D-80 (7): each reminder a person sent, at most one a day per person per item (kind and item), in the company''s day; who sent it. Never the message.';
COMMENT ON COLUMN reminders_sent.item IS 'What the reminder is about: the day (check_in), the tax year (tax_declaration), the policy version (policy_acknowledgement) or the appraisal cycle (appraisal_self_review, appraisal_rating).';
COMMENT ON COLUMN reminders_sent.sent_on IS 'The company''s day it was sent; one reminder a day per person per item.';
CREATE INDEX reminders_sent_sender_idx ON reminders_sent (tenant_id, sent_by, created_at DESC);
SELECT app.apply_tenant_policy('reminders_sent');
REVOKE ALL ON reminders_sent FROM acube_app;
GRANT SELECT, INSERT (tenant_id, kind, item, employee_id, sent_on, sent_by) ON reminders_sent TO acube_app;
-- A sender writes and reads their own; the day is the company's today.
CREATE POLICY reminders_sent_insert ON reminders_sent AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (sent_by = app.current_user_id()
              AND sent_on = (now() AT TIME ZONE (SELECT t.timezone FROM tenants t WHERE t.id = reminders_sent.tenant_id))::date);
CREATE POLICY reminders_sent_select ON reminders_sent AS RESTRICTIVE FOR SELECT TO acube_app
  USING (sent_by = app.current_user_id());

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (105, 'attendance.check_in_reminder', 'system', 'Please check in for today', '/attendance', true, false, 'Leave & attendance', 'Check-in reminder',
     'To an employee not checked in today, when their manager reminds them', 'Please check in for today', 'Hi {first_name}, your manager at {company} reminds you to check in for today.'),
  (106, 'tax.declaration_reminder', 'payroll', 'Please submit your tax declaration for the tax year starting {year}', '/me/payroll', true, false, 'Payroll', 'Tax declaration reminder',
     'To an employee whose tax declaration is not submitted, when payroll reminds them', 'Please submit your tax declaration', 'Hi {first_name}, payroll at {company} reminds you to submit your tax declaration.');
INSERT INTO app.application_audit_actions (action) VALUES ('reminder.sent');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00270 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'reminder.sent';
DELETE FROM public.notifications WHERE notification_type IN ('attendance.check_in_reminder', 'tax.declaration_reminder');
DELETE FROM app.notification_types WHERE notification_type IN ('attendance.check_in_reminder', 'tax.declaration_reminder');
DROP TABLE reminders_sent;
