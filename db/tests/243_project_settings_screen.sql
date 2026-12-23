-- Migration 00229 (Z-52c; KL-121; IMP-371): the project dashboard and planner area names its screen,
-- Projects › Settings, so Admin › Policy settings links there as it does for every other area.
-- Red first: before 00229 the projects area has no screen path.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT concat_ws(' ', owner_permission, statutory::text, screen_path) FROM app.policy_setting_areas WHERE key = 'projects'),
  'projects.master.manage false /projects/settings', 'the projects area names Projects › Settings');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.policy_setting_areas WHERE screen_path IS NULL), '0', 'every area names its screen');
