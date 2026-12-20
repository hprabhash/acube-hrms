-- Z-21g (KL-112, KL-108; owner decision D-10, 2026-12-20): the tax proof notices and reminders.
-- The design asks the employee to be told when payroll sends a proof back ("They've been notified
-- with your comment", DESIGN_SPEC_TAX_PROOFS.md) and gives payroll "Send reminders"
-- (ProofVerification.dc.html L2253: "Reminder sent to 61 people" / "Proofs are due by 15 Jan 2027.").
--
-- 1. Three notification types in the payroll category, emailed unless the person turns payroll email
--    off: payroll asked for more, payroll rejected, and the reminder with the proofs-due date. Titles
--    never carry the reason or an amount (IMP-135): the employee reads the reason on the proof.
-- 2. tax_proof_reminders records each reminder (the year, how many people, who sent it, when), so the
--    screen shows the last one and the API sends at most one a day (a DEFAULT for the adviser,
--    IMP-248). Payroll writes its own; readers of declarations read them; append-only.

-- +goose Up
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (67, 'tax.proof_needs_info', 'payroll', 'Payroll asked for more on a tax proof you submitted', '/me/payroll', true, false, 'Payroll', 'Tax proof needs more',
     'When payroll asks for more on a tax proof',
     'Payroll asked for more on your tax proof', 'Hi {first_name}, payroll at {company} asked for more on a tax proof you submitted. Open the Proofs tab of My payroll to see what is needed.'),
  (68, 'tax.proof_rejected', 'payroll', 'Payroll rejected a tax proof you submitted', '/me/payroll', true, false, 'Payroll', 'Tax proof rejected',
     'When payroll rejects a tax proof',
     'Payroll rejected your tax proof', 'Hi {first_name}, payroll at {company} rejected a tax proof you submitted. Open the Proofs tab of My payroll to see why and submit it again.'),
  (69, 'tax.proof_reminder', 'payroll', 'Submit your tax proofs by {date}', '/me/payroll', true, false, 'Payroll', 'Tax proof reminder',
     'When payroll reminds the people whose tax proofs are outstanding',
     'Submit your tax proofs', 'Hi {first_name}, some of what you declared at {company} still needs a proof. Open the Proofs tab of My payroll to upload them.');

-- Audited: a reminder sent, and the runs computed again by "Push to payroll" (each also as
-- payroll_run.computed).
INSERT INTO app.application_audit_actions (action) VALUES ('tax_proof.reminded'), ('tax_proof.pushed');

CREATE TABLE tax_proof_reminders (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  tax_year   integer NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
  recipients integer NOT NULL CHECK (recipients >= 0),
  sent_by    uuid NOT NULL,
  sent_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, sent_by) REFERENCES users (tenant_id, id)
);
CREATE INDEX tax_proof_reminders_year_idx ON tax_proof_reminders (tenant_id, tax_year, sent_at DESC);
SELECT app.apply_tenant_policy('tax_proof_reminders');
COMMENT ON TABLE tax_proof_reminders IS 'Z-21g (KL-112): each reminder payroll sent to the people whose tax proofs were outstanding: the tax year, how many people, who and when. Append-only.';
REVOKE ALL ON tax_proof_reminders FROM PUBLIC;
GRANT SELECT ON tax_proof_reminders TO acube_app;
GRANT INSERT (tenant_id, tax_year, recipients, sent_by) ON tax_proof_reminders TO acube_app;
CREATE POLICY tax_proof_reminders_select ON tax_proof_reminders AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_reads_declarations());
CREATE POLICY tax_proof_reminders_insert ON tax_proof_reminders AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (sent_by = app.current_user_id() AND app.bound_user_all_scope('payroll.salary.manage'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00129 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE tax_proof_reminders;
DELETE FROM app.application_audit_actions WHERE action IN ('tax_proof.reminded', 'tax_proof.pushed');
DELETE FROM public.notification_deliveries d USING public.notifications n
 WHERE d.notification_id = n.id AND n.notification_type IN ('tax.proof_needs_info', 'tax.proof_rejected', 'tax.proof_reminder');
DELETE FROM public.notifications WHERE notification_type IN ('tax.proof_needs_info', 'tax.proof_rejected', 'tax.proof_reminder');
DELETE FROM public.notification_templates WHERE notification_type IN ('tax.proof_needs_info', 'tax.proof_rejected', 'tax.proof_reminder');
DELETE FROM app.notification_types WHERE notification_type IN ('tax.proof_needs_info', 'tax.proof_rejected', 'tax.proof_reminder');
