-- Migration 00164 (Z-28e1; KL-157, KL-156 F3; owner decisions D-10, D-15): the statutory filing
-- tracker. The due dates are a statutory rule family, filing_due (researched, STATUTORY_RESEARCH_2026-
-- 12-21_FILING_DUE.md), and payroll records each filing made: the day, the challan or receipt number,
-- the BSR code of a TDS deposit and the amount paid. One record a filing (kind and period) a company.
-- Red first: before 00164 neither exists. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''

SELECT pg_temp.assert_eq((SELECT count(*) FROM app.statutory_rule_defaults WHERE family = 'filing_due'), 1::bigint, 'the default is seeded');
SELECT pg_temp.assert_eq((SELECT rule ? 'tdsDepositDay' FROM app.statutory_rule_defaults WHERE family = 'filing_due'), true, 'with its days');

INSERT INTO statutory_filing_records (tenant_id, kind, period, authority, filed_on, reference, bsr_code, amount, recorded_by)
VALUES (:A, 'tds_deposit', '2026-11', 'Income Tax', '2026-12-06', '00012', '0510308', 2104600.00,
        (SELECT id FROM users WHERE tenant_id = :A ORDER BY id LIMIT 1));
INSERT INTO statutory_filing_records (tenant_id, kind, period, authority, filed_on, reference, recorded_by)
VALUES (:A, 'tds_statement', '2026-27-Q3', 'Income Tax', '2027-01-28', 'TOKEN123456789', (SELECT id FROM users WHERE tenant_id = :A ORDER BY id LIMIT 1));
SELECT pg_temp.assert_eq((SELECT count(*) FROM statutory_filing_records WHERE tenant_id = :A), 2::bigint, 'two filings recorded');

-- Each malformed record is refused.
DO $$
DECLARE
  bad text;
  ok boolean;
  u uuid := (SELECT id FROM users WHERE tenant_id = '00000000-0000-7000-8000-00000000000a' ORDER BY id LIMIT 1);
BEGIN
  FOREACH bad IN ARRAY ARRAY[
    $q$('pf', '2026-13', 'EPFO', '2026-12-10', 'TRRN1', NULL)$q$,
    $q$('pf', '2026-27-Q3', 'EPFO', '2026-12-10', 'TRRN1', NULL)$q$,
    $q$('tds_statement', '2026-11', 'Income Tax', '2026-12-10', 'T1', NULL)$q$,
    $q$('pf', '2026-10', 'EPFO', '2026-11-10', 'TRRN1', '0510308')$q$,
    $q$('tds_deposit', '2026-10', 'Income Tax', '2026-11-06', '00012', '051030')$q$,
    $q$('gst', '2026-10', 'GST', '2026-11-06', '1', NULL)$q$,
    $q$('pf', '2026-10', 'EPFO', '2026-11-10', 'has space', NULL)$q$,
    $q$('pf', '2026-10', 'E', '2026-11-10', 'TRRN1', NULL)$q$
  ] LOOP
    ok := false;
    BEGIN
      EXECUTE format('INSERT INTO statutory_filing_records (tenant_id, kind, period, authority, filed_on, reference, bsr_code, recorded_by) SELECT %L, k, p, a, f::date, r, b, %L FROM (VALUES %s) v(k, p, a, f, r, b)',
        '00000000-0000-7000-8000-00000000000a', u, bad);
    EXCEPTION WHEN check_violation THEN ok := true;
    END;
    IF NOT ok THEN
      RAISE EXCEPTION 'ASSERTION FAILED: % was accepted', bad;
    END IF;
  END LOOP;
  -- One record a filing.
  ok := false;
  BEGIN
    INSERT INTO statutory_filing_records (tenant_id, kind, period, authority, filed_on, reference, recorded_by)
    VALUES ('00000000-0000-7000-8000-00000000000a', 'tds_deposit', '2026-11', 'Income Tax', '2026-12-07', '00013', u);
  EXCEPTION WHEN unique_violation THEN ok := true;
  END;
  IF NOT ok THEN
    RAISE EXCEPTION 'ASSERTION FAILED: a second record of one filing was accepted';
  END IF;
END
$$;

SELECT pg_temp.assert_eq(has_table_privilege('acube_app', 'statutory_filing_records', 'SELECT, INSERT, UPDATE, DELETE'), true, 'the app reads and writes them');
SELECT pg_temp.assert_eq((SELECT relrowsecurity FROM pg_class WHERE relname = 'statutory_filing_records'), true, 'tenant isolation');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions WHERE action IN ('statutory_filing.recorded', 'statutory_filing.removed')), 2::bigint, 'audited');
