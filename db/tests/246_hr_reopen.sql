-- Migration 00232 (Z-92b; owner decision D-44; KL-137; IMP-375): an all-branch holder of
-- timesheets.settings.manage may reopen an approved timesheet week they did not approve, and the
-- week's approver is told (timesheet.reopened_by_hr). The behaviour runs in TestHRReopensAWeek;
-- this checks the catalogue. Red first: before 00232 the type does not exist.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT concat_ws(' ', category, link_path, email::text, mandatory::text) FROM app.notification_types WHERE notification_type = 'timesheet.reopened_by_hr'),
  'approvals /team/timesheets true false', 'the approver is told when HR reopens a week they approved');
SELECT pg_temp.assert_eq((SELECT obj_description('app.reopen_timesheet_week(uuid, text)'::regprocedure) LIKE '%timesheets.settings.manage%'),
  true, 'the reopen function names the HR rule');
