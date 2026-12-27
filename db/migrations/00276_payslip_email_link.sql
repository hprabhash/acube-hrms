-- "Email to me" on a payslip (UX-D-006; owner decision D-80 (8), 2026-12-27): the employee asks for
-- an email with a link to sign in and open one of their payslips. The email carries the month and
-- the link only, never the payslip, its figures or a file. Mandatory once asked for, so the
-- person's own notification choices do not suppress the email they asked for; the company's email
-- switch still does. The API allows one a payslip in 10 minutes, read from the notifications.

-- +goose Up
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (108, 'payroll.payslip_link', 'payroll', 'Your payslip for {month}: sign in to open it', '/me/payroll', true, true, 'Payroll', 'Payslip link',
     'To an employee who asks for their payslip by email (Email to me)', 'Your payslip link', 'Hi {first_name}, here is the link you asked for. Sign in to {company} to open your payslip; the email holds no pay details.');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00276 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM public.notifications WHERE notification_type = 'payroll.payslip_link';
DELETE FROM app.notification_types WHERE notification_type = 'payroll.payslip_link';
