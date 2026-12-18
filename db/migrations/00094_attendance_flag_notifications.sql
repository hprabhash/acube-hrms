-- +goose Up
-- IMP-209 (KL-128): the employee is told when HR decides an attendance flag on their day:
-- attendance.flag_confirmed (loss of pay) and attendance.flag_dismissed, in the approvals
-- category, linking to /attendance where the month shows the flag. The title carries the day
-- ({date}) and never the reason (00060's rule). No permission or rule is added.

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'attendance.flag_confirmed', 'approvals', 'Your attendance on {date} was confirmed as loss of pay', '/attendance', true, false, 'Leave & attendance', 'Attendance flag confirmed',
       'To the employee when HR confirms a flagged day as loss of pay', 'A day of your attendance was confirmed as loss of pay',
       'Hi {first_name}, HR at {company} confirmed a flagged day of your attendance as loss of pay. Sign in to see the day and the reason.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'attendance.flag_dismissed', 'approvals', 'The flag on your attendance for {date} was cleared', '/attendance', true, false, 'Leave & attendance', 'Attendance flag cleared',
       'To the employee when HR dismisses a flag on their day', 'A flag on your attendance was cleared',
       'Hi {first_name}, HR at {company} cleared a flag on your attendance. Sign in to see the day.'
  FROM app.notification_types;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00094 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.notification_types WHERE notification_type IN ('attendance.flag_confirmed', 'attendance.flag_dismissed');
