-- Migration 00270 (owner decision D-80 (7)): reminders a person sends, at most once a day per person
-- per item, whoever sends them, written and read by the sender only, in the company's day; two new
-- notification types and the reminder.sent audit name. Red first: before 00270 none of it exists.
-- Who may be reminded of what is tested through the API. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT string_agg(a.attname, ',' ORDER BY a.attnum) FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
  WHERE c.conname = 'reminders_sent_pkey'), 'tenant_id,kind,item,employee_id,sent_on', 'one a day per person per item');
SELECT pg_temp.assert_eq((SELECT relrowsecurity FROM pg_class WHERE relname = 'reminders_sent'), true, 'row security, as every tenant table');
SELECT pg_temp.assert_eq((SELECT string_agg(polname, ',' ORDER BY polname) FROM pg_policy WHERE polrelid = 'public.reminders_sent'::regclass AND polname LIKE 'reminders_sent_%'),
  'reminders_sent_insert,reminders_sent_select', 'the sender writes and reads their own');
SELECT pg_temp.assert_eq(concat_ws(' ', has_table_privilege('acube_app', 'public.reminders_sent', 'SELECT'), has_table_privilege('acube_app', 'public.reminders_sent', 'UPDATE'),
  has_table_privilege('acube_app', 'public.reminders_sent', 'DELETE')), 't f f', 'never changed or taken back');
SELECT pg_temp.assert_eq((SELECT string_agg(notification_type || ':' || email, ',' ORDER BY notification_type) FROM app.notification_types
  WHERE notification_type IN ('attendance.check_in_reminder', 'tax.declaration_reminder')), 'attendance.check_in_reminder:true,tax.declaration_reminder:true', 'in the app and by email');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action = 'reminder.sent'), 1, 'audited');
