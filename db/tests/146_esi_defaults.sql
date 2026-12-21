-- Migration 00124 (Z-21b, KL-101 part; owner decision D-10; research
-- .project/research/Z21_STATUTORY_RESEARCH_2026-12-20.md section D): the default ESI rule carries the
-- low daily wage (no employee share up to 176 a day) and cites S.O. 2351(E) (covered to the
-- contribution period's end), rule 19(1) (each share rounded up) and S.O. 6338(E); its tag is C
-- because the rule number behind 176 was read only in secondary sources. Red first: before 00124 the
-- default has no low daily wage. Synthetic data.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT rule->>'lowDailyWage' FROM app.statutory_rule_defaults WHERE family = 'esi'),
  '176.00', 'the low daily wage');
SELECT pg_temp.assert_eq((SELECT tag || '/' || (source_ref ~ 'S\.O\. 2351\(E\)')::text || '/' || (alternative IS NOT NULL)::text
  FROM app.statutory_rule_defaults WHERE family = 'esi'),
  'C/true/true', 'the source and the other reading');
-- 00139 (Z-25c, D-17 (7)) adds the loan_perquisite family's default version: 17 since 00122, 18 since 00139.
-- 00149 (Z-27a, D-14 (2)) adds the settlement family's default version: 19 since 00149.
-- 00153 (Z-27c, D-14) adds the exit_compensation family's default version: 20 since 00153.
-- 00160 (Z-28a2, D-28 (3)) adds the id_formats family's default version: 21 since 00160.
-- 00164 (Z-28e1, D-10, D-15) adds the filing_due family's default version: 22 since 00164.
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.statutory_rule_defaults)::text, '22', 'every default family version is still there (22 since 00164)');
