-- Migration 00123 (Z-21, KL-104, KL-112; owner decision D-10; research
-- .project/research/Z21_STATUTORY_RESEARCH_2026-12-20.md section A): the old-regime deductions of the
-- Income-tax Act 2025 that the declaration lacked: health insurance (s.126, was 80D) for self and family
-- and for parents with the parents' senior flag, NPS (s.124(3), was 80CCD(1B)), the severe-disability
-- flag of s.127 (80DD) and the senior-patient flag of s.128 (80DDB). The employee writes them, each
-- submission copies them, and proofs cover the new sections. The default tax rule carries the limits.
-- Red first: before 00123 the columns do not exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set asha_tok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''

-- The employee declares the new amounts and flags, and submits.
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$INSERT INTO tax_declarations (tenant_id, employee_id, tax_year, regime, status,
    d80d_self, d80d_parents, d80d_parents_senior, d80dd, d80dd_severe, d80ddb, d80ddb_senior, d80ccd_nps)
  VALUES (%L, %L, 2026, 'old', 'submitted', 22000, 48000, true, 125000, true, 60000, true, 50000) RETURNING 'declared'$q$, :A, :asha)),
  'declared', 'the employee writes the new deductions');
COMMIT;
SELECT pg_temp.assert_eq((SELECT d80d_self || '/' || d80d_parents || '/' || d80d_parents_senior || '/' || d80dd_severe || '/' || d80ddb_senior || '/' || d80ccd_nps
  FROM tax_declaration_submissions WHERE employee_id = :asha AND tax_year = 2026 ORDER BY submitted_at DESC LIMIT 1),
  '22000.00/48000.00/true/true/true/50000.00', 'each submission copies them');
SELECT pg_temp.assert_eq((SELECT declaration_id IS NOT NULL AND submitted_by IS NOT NULL
  FROM tax_declaration_submissions WHERE employee_id = :asha AND tax_year = 2026 ORDER BY submitted_at DESC LIMIT 1)::text,
  'true', 'with the working copy and who submitted it');
SELECT pg_temp.assert_fails(format($q$INSERT INTO tax_declarations (tenant_id, employee_id, tax_year, d80ccd_nps) VALUES (%L, %L, 2027, -1)$q$, :A, :asha),
  '23514', 'amounts are never negative');

-- Proofs cover the new sections.
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$SELECT app.tax_proof_declared(%L, 2026, 'd80d_self') || '/' || app.tax_proof_declared(%L, 2026, 'd80d_parents')
  || '/' || app.tax_proof_declared(%L, 2026, 'nps')$q$, :asha, :asha, :asha)),
  '22000.00/48000.00/50000.00', 'the declared amounts of the new proof sections');
COMMIT;
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(c.oid) ~ 'd80d_self' AND pg_get_constraintdef(c.oid) ~ 'nps'
  FROM pg_constraint c WHERE c.conrelid = 'tax_proofs'::regclass AND c.conname = 'tax_proofs_section_check')::text,
  'true', 'a proof may be for the new sections');

-- The default tax rule carries the limits (configurable and lockable on Payroll › Settings › Statutory rules).
SELECT pg_temp.assert_eq((SELECT rule->>'cap80dd' || '/' || (rule->>'cap80ddSevere') || '/' || (rule->>'cap80ddb') || '/' || (rule->>'cap80ddbSenior')
  || '/' || (rule->>'cap80gPercent') || '/' || (rule->>'capNps') || '/' || (rule->>'capSavingsInterest') || '/' || (rule->>'capSeniorInterest')
  FROM app.statutory_rule_defaults WHERE family = 'tax' AND effective_from = '2026-04-01'),
  '75000.00/125000.00/40000.00/100000.00/10.00/50000.00/10000.00/50000.00', 'the researched limits');
