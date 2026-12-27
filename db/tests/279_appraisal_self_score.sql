-- Migration 00269 (UX-E-409, owner decision D-80 (14)): the employee's self score, given with the
-- self-review on the cycle's scale, never the rating. Red first: before 00269 there is no column.
-- The rules (with the self-review only, once, on the scale) are tested through the API. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT data_type || ' ' || is_nullable FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'appraisals' AND column_name = 'self_score'), 'smallint YES', 'a score that may be left out');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) ~ 'self_score >= 1.*self_score <= 10.*self_review IS NOT NULL'
  FROM pg_constraint WHERE conname = 'appraisals_self_score_check'), true, 'within ten, and only with a self-review');
SELECT pg_temp.assert_eq(has_column_privilege('acube_app', 'public.appraisals', 'self_score', 'UPDATE'), true, 'the employee writes it');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_trigger WHERE tgname = 'appraisals_self_score' AND NOT tgisinternal), 1, 'checked on the scale');
SELECT pg_temp.assert_eq((SELECT prosecdef FROM pg_proc WHERE proname = 'appraisal_self_score'), false, 'as the caller');
