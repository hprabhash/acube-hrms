-- Migration 00234 (Z-92e; owner decision D-47; KL-87; IMP-376): app.resource_planner_month weighs
-- each person's share by their own working days of the month (weekly offs and their branch's
-- published holidays left out) and returns them (working_days). The behaviour runs in
-- TestPlannerLeavesOutHolidays; this checks the shape, security and grants. Red first: before
-- 00234 the column does not exist.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT pg_get_function_result('app.resource_planner_month(date)'::regprocedure) LIKE '%weighted_percent numeric, working_days integer)'),
  true, 'each person''s working days are returned');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE oid = 'app.resource_planner_month(date)'::regprocedure), true, 'still a definer');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.resource_planner_month(date)', 'execute'), true, 'the app may call it');
