-- Migration 00169 (Z-30b; KL-91 part; owner decision D-20 (1)): compensatory off. The employee asks
-- for credit for a weekly off or holiday they worked; the approver approves it only if attendance
-- shows the work (the API checks the day's worked time at the decision): a full day for at least
-- comp_off_full_minutes, half a day for at least comp_off_half_minutes. The credit expires
-- comp_off_expiry_days after it is credited, unused. A company setting, on by default; every number
-- is a setting (provisional defaults from D-20: 8 hours, 4 hours, 90 days).
--   1. leave_policy_settings: the setting and its numbers.
--   2. comp_off_requests, decided through approvals (request type comp_off.request).
--   3. The leave kind comp_off, one type a company, to take the credit as leave.
--   4. The decision notices comp_off.approved and comp_off.rejected; the audit names.

-- +goose Up
-- 1.
ALTER TABLE leave_policy_settings
  ADD COLUMN comp_off_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN comp_off_full_minutes smallint NOT NULL DEFAULT 480 CHECK (comp_off_full_minutes BETWEEN 30 AND 1440),
  ADD COLUMN comp_off_half_minutes smallint NOT NULL DEFAULT 240 CHECK (comp_off_half_minutes >= 30),
  ADD COLUMN comp_off_expiry_days smallint NOT NULL DEFAULT 90 CHECK (comp_off_expiry_days BETWEEN 1 AND 365),
  ADD CONSTRAINT leave_policy_settings_comp_off_half CHECK (comp_off_half_minutes <= comp_off_full_minutes);
COMMENT ON COLUMN leave_policy_settings.comp_off_enabled IS 'Z-30b (D-20 (1)): employees may ask for compensatory off for a weekly off or holiday they worked. On by default.';
COMMENT ON COLUMN leave_policy_settings.comp_off_full_minutes IS 'Z-30b (D-20 (1)): the worked time on the day that earns a full day of credit; 480 (8 hours) by default.';
COMMENT ON COLUMN leave_policy_settings.comp_off_half_minutes IS 'Z-30b (D-20 (1)): the worked time that earns half a day; 240 (4 hours) by default. Less earns nothing.';
COMMENT ON COLUMN leave_policy_settings.comp_off_expiry_days IS 'Z-30b (D-20 (1)): days after crediting when an unused credit expires; 90 by default.';
GRANT UPDATE (comp_off_enabled, comp_off_full_minutes, comp_off_half_minutes, comp_off_expiry_days) ON leave_policy_settings TO acube_app;

-- 2.
CREATE TABLE comp_off_requests (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  work_date           date NOT NULL,
  reason              text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  approval_request_id uuid,
  decision_comment    text CHECK (length(decision_comment) <= 2000),
  worked_minutes      integer CHECK (worked_minutes BETWEEN 0 AND 1440),
  days                numeric(2,1) CHECK (days IN (0.5, 1)),
  credited_on         date,
  expires_on          date,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests (tenant_id, id),
  CONSTRAINT comp_off_requests_credit CHECK ((status = 'approved') = (days IS NOT NULL AND worked_minutes IS NOT NULL AND credited_on IS NOT NULL AND expires_on IS NOT NULL)),
  CONSTRAINT comp_off_requests_expiry CHECK (expires_on > credited_on)
);
COMMENT ON TABLE comp_off_requests IS 'Z-30b (D-20 (1)): compensatory off asked for a worked weekly off or holiday, decided by the leave approver (approval request type comp_off.request). An approved request is a credit of a full or half day, from the day''s worked time at the decision, expiring unused on expires_on.';
CREATE INDEX comp_off_requests_employee_idx ON comp_off_requests (tenant_id, employee_id, work_date DESC);
CREATE UNIQUE INDEX comp_off_requests_one_open ON comp_off_requests (tenant_id, employee_id, work_date) WHERE status IN ('pending', 'approved');
SELECT app.apply_tenant_policy('comp_off_requests');
CREATE TRIGGER comp_off_requests_updated_at BEFORE UPDATE ON comp_off_requests FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
-- An approved credit is not cancelled (the guard allows approved to cancelled for leave; the API never asks).
CREATE TRIGGER comp_off_requests_status BEFORE UPDATE ON comp_off_requests FOR EACH ROW EXECUTE FUNCTION app.guard_leave_status();
REVOKE ALL ON comp_off_requests FROM acube_app, acube_platform;
GRANT SELECT ON comp_off_requests TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, work_date, reason, approval_request_id) ON comp_off_requests TO acube_app;
GRANT UPDATE (status, decision_comment, worked_minutes, days, credited_on, expires_on) ON comp_off_requests TO acube_app;
CREATE POLICY comp_off_requests_select ON comp_off_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING ((SELECT app.bound_user_all_scope('leave.manage')) OR (SELECT app.bound_user_all_scope('leave.view'))
         OR employee_id IN (SELECT app.bound_user_employees()) OR employee_id IN (SELECT app.bound_user_reports())
         OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id))
         OR employee_id IN (SELECT app.bound_user_covered_employees('leave.view')) OR employee_id IN (SELECT app.bound_user_covered_employees('leave.manage')));
CREATE POLICY comp_off_requests_insert ON comp_off_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id) AND status = 'pending');
CREATE POLICY comp_off_requests_update ON comp_off_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id)))
  WITH CHECK ((app.bound_user_is_employee(employee_id) AND status = 'cancelled' AND days IS NULL)
              OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id) AND NOT app.bound_user_is_employee(employee_id)));

-- 3.
ALTER TABLE leave_types DROP CONSTRAINT leave_types_kind_check;
ALTER TABLE leave_types ADD CONSTRAINT leave_types_kind_check
  CHECK (kind IN ('regular', 'unpaid', 'maternity', 'paternity', 'bereavement', 'miscarriage', 'tubectomy', 'pregnancy_illness', 'comp_off'));
CREATE UNIQUE INDEX leave_types_one_comp_off ON leave_types (tenant_id) WHERE kind = 'comp_off';

-- 4.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'comp_off.approved', 'approvals', 'Your compensatory off request was approved', '/leave', true, false, 'Leave & attendance', 'Compensatory off approved',
       'When an approver approves compensatory off', 'Your compensatory off request was approved',
       'Hi {first_name}, your compensatory off request was approved and the credit is on My leave.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'comp_off.rejected', 'approvals', 'Your compensatory off request was not approved', '/leave', true, false, 'Leave & attendance', 'Compensatory off not approved',
       'When an approver rejects compensatory off', 'Your compensatory off request was not approved',
       'Hi {first_name}, your compensatory off request was not approved. Sign in to see the details.'
  FROM app.notification_types;
INSERT INTO app.application_audit_actions (action) VALUES ('comp_off.requested'), ('comp_off.cancelled');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00169 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('comp_off.requested', 'comp_off.cancelled');
DELETE FROM app.notification_types WHERE notification_type IN ('comp_off.approved', 'comp_off.rejected');
DROP INDEX leave_types_one_comp_off;
ALTER TABLE leave_types DROP CONSTRAINT leave_types_kind_check;
ALTER TABLE leave_types ADD CONSTRAINT leave_types_kind_check
  CHECK (kind IN ('regular', 'unpaid', 'maternity', 'paternity', 'bereavement', 'miscarriage', 'tubectomy', 'pregnancy_illness'));
DROP TABLE comp_off_requests;
ALTER TABLE leave_policy_settings DROP CONSTRAINT leave_policy_settings_comp_off_half,
  DROP COLUMN comp_off_enabled, DROP COLUMN comp_off_full_minutes, DROP COLUMN comp_off_half_minutes, DROP COLUMN comp_off_expiry_days;
