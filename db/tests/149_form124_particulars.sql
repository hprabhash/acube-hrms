-- Migration 00127 (Z-21e, KL-112; owner decision D-10; Income-tax Rules 2026 rule 205, Table Sl. 1 and 3,
-- read): the Form No. 124 particulars the declaration lacked: the landlord's address, relationship and
-- PAN; the lender's address and PAN. PANs are sealed with the field cipher (D4) and kept with their last
-- five characters for masked answers. The employee writes them, each submission copies them, and the
-- default tax rule carries the yearly rent above which the landlord's PAN is asked for.
-- Red first: before 00127 the columns do not exist. Synthetic data.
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

BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$INSERT INTO tax_declarations (tenant_id, employee_id, tax_year, regime, status,
    rent_monthly, landlord_name, landlord_address, landlord_relation, landlord_pan_ciphertext, landlord_pan_last5,
    home_loan_interest, lender, lender_address, lender_pan_ciphertext, lender_pan_last5)
  VALUES (%L, %L, 2026, 'old', 'submitted', 15000, 'R. Landlord', '4 Hill Street, Mysuru', 'None', '\x01'::bytea, '1234F',
    180000, 'Fictional Bank', '1 Bank Road, Mumbai', '\x02'::bytea, '5678C') RETURNING 'declared'$q$, :A, :asha)),
  'declared', 'the employee writes the particulars');
COMMIT;
SELECT pg_temp.assert_eq((SELECT concat_ws('/', landlord_address, landlord_relation, landlord_pan_last5, lender_address, lender_pan_last5,
    landlord_pan_ciphertext IS NOT NULL AND lender_pan_ciphertext IS NOT NULL)
  FROM tax_declaration_submissions WHERE employee_id = :asha AND tax_year = 2026 ORDER BY submitted_at DESC LIMIT 1),
  '4 Hill Street, Mysuru/None/1234F/1 Bank Road, Mumbai/5678C/t', 'each submission copies them');
SELECT pg_temp.assert_fails(format($q$UPDATE tax_declarations SET landlord_pan_last5 = NULL WHERE employee_id = %L AND tax_year = 2026$q$, :asha),
  '23514', 'a sealed PAN keeps its last five');
SELECT pg_temp.assert_fails(format($q$UPDATE tax_declarations SET lender_pan_last5 = 'abcde' WHERE employee_id = %L AND tax_year = 2026$q$, :asha),
  '23514', 'the last five are a PAN''s');
SELECT pg_temp.assert_fails(format($q$UPDATE tax_declarations SET landlord_address = ' ' WHERE employee_id = %L AND tax_year = 2026$q$, :asha),
  '23514', 'an address is never blank');

-- The default tax rule carries the threshold (configurable and lockable on Payroll › Settings › Statutory rules).
SELECT pg_temp.assert_eq((SELECT rule->>'landlordPanAbove' FROM app.statutory_rule_defaults WHERE family = 'tax' AND effective_from = '2026-04-01'),
  '100000.00', 'the landlord''s PAN above 1,00,000 rent a year');
