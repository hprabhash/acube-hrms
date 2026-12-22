-- Migration 00204 (Z-40b2; owner decision D-24 (5)): a saved report may be the claims and advances
-- report or the access review. Red first: before 00204 the check refuses them. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''

INSERT INTO saved_reports (tenant_id, owner_user_id, report_key, name, period) VALUES
  (:A, :ashaUser, 'claims_advances', 'Claims and advances', 'this_month'),
  (:A, :ashaUser, 'access_review', 'Access review', 'this_month');
SELECT pg_temp.assert_eq((SELECT string_agg(report_key, ',' ORDER BY report_key) FROM saved_reports WHERE tenant_id = :A AND name IN ('Claims and advances', 'Access review')),
  'access_review,claims_advances', 'the two reports may be saved');
SELECT pg_temp.assert_fails($q$INSERT INTO saved_reports (tenant_id, owner_user_id, report_key, name, period) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'salaries', 'No', 'this_month')$q$,
  '23514', 'but no other new kind');

SELECT 'claims and access reports (222) passed' AS result;
