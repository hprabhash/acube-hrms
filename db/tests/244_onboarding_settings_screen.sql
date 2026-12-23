-- Migration 00230 (Z-52d; KL-121; IMP-373): the onboarding area names its settings screen,
-- Onboarding › Settings, where its template, agenda, thresholds and joining status are edited, so
-- Admin › Policy settings links there rather than to the pipeline.
-- Red first: before 00230 the area points at /hr/onboarding.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT concat_ws(' ', owner_permission, statutory::text, screen_path) FROM app.policy_setting_areas WHERE key = 'onboarding'),
  'onboarding.manage false /hr/onboarding/settings', 'the onboarding area names Onboarding › Settings');
