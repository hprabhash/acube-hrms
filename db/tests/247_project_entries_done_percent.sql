-- Migration 00233 (Z-92b; owner decision D-45; KL-137; IMP-375): app.project_timesheet_entries
-- returns each entry's Done % (done_percent, null where its week's rules hide it, since the entry
-- refuses one then). The behaviour runs in TestDonePercentOnProjectEntries; this checks the
-- function's shape, security and grants. Red first: before 00233 the column does not exist.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT pg_get_function_result('app.project_timesheet_entries(uuid, date, date)'::regprocedure) LIKE '%week_status text, done_percent smallint)'),
  true, 'the entries carry Done %');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE oid = 'app.project_timesheet_entries(uuid, date, date)'::regprocedure), true, 'still a definer');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.project_timesheet_entries(uuid, date, date)', 'execute'), true, 'the app may call it');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.project_timesheet_entries(uuid, date, date)', 'execute'), false, 'the platform may not');
