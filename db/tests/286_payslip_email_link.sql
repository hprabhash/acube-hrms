-- Migration 00276 (UX-D-006; owner decision D-80 (8)): the notification behind a payslip's "Email
-- to me". Red first: before 00276 the type does not exist. It is mandatory (asked for by the
-- person), emailed, and its title names the month only: never pay figures. Who may ask, and the
-- 10-minute limit, are tested through the API (Go TestPayslipEmailLink). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT concat_ws(' ', category, link_path, email::text, mandatory::text) FROM app.notification_types WHERE notification_type = 'payroll.payslip_link'),
  'payroll /me/payroll true true', 'emailed, mandatory once asked for, linking to the payslips');
SELECT pg_temp.assert_eq((SELECT title FROM app.notification_types WHERE notification_type = 'payroll.payslip_link'), 'Your payslip for {month}: sign in to open it', 'the month only');
SELECT pg_temp.assert_eq((SELECT default_intro ~ '[0-9]|net|gross|₹' FROM app.notification_types WHERE notification_type = 'payroll.payslip_link'), false, 'no pay details in the email');
