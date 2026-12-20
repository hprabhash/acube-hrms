-- Migration 00128 (Z-21f, KL-112; owner decision D-10): an 80C proof is one per declared item (the
-- design's "one card per declared item"), and the previous employer's statement (Form No. 122, rule 205
-- research A.3) is proved like a section: its declared amount is the tax the earlier employer deducted,
-- under either regime. A proof submitted before 00128 for the 80C items as one keeps the item 'all'.
-- The item never changes after the insert. Red first: before 00128 none of this exists. Synthetic data.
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
\set prove 'INSERT INTO tax_proofs (tenant_id, employee_id, tax_year, section, item, claimed_amount) VALUES (%L, %L, 2026, %L, %L, %s) RETURNING section || ''/'' || item'

BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$INSERT INTO tax_declarations (tenant_id, employee_id, tax_year, regime, status,
    c80_ppf, c80_elss, previous_employer, previous_income, previous_tds)
  VALUES (%L, %L, 2026, 'old', 'submitted', 50000, 30000, true, 400000, 20000) RETURNING 'declared'$q$, :A, :asha)),
  'declared', 'Asha declares two 80C items and a previous employer');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$SELECT concat_ws('/', app.tax_proof_declared(%1$L, 2026, 'c80', 'ppf'),
    app.tax_proof_declared(%1$L, 2026, 'c80', 'elss'), app.tax_proof_declared(%1$L, 2026, 'c80', 'all'),
    app.tax_proof_declared(%1$L, 2026, 'c80'), app.tax_proof_declared(%1$L, 2026, 'previous', ''))$q$, :asha)),
  '50000.00/30000.00/80000.00/80000.00/20000.00', 'the declared amount of an item, of the 80C items as one, and of the previous employer''s tax');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'prove', :A, :asha, 'c80', 'ppf', 50000)), 'c80/ppf', 'a proof for one 80C item');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'prove', :A, :asha, 'c80', 'elss', 30000)), 'c80/elss', 'and another for the next');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'prove', :A, :asha, 'previous', '', 20000)), 'previous/', 'the previous employer''s statement');
COMMIT;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'prove', :A, :asha, 'c80', 'ppf', 50000)), 'error 23505', 'one proof per item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'prove', :A, :asha, 'c80', 'nss', 1000)), 'error 23514', 'never an item not declared');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'prove', :A, :asha, 'c80', '', 1000)), 'error 23514', 'an 80C proof names its item');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'prove', :A, :asha, 'hra', 'ppf', 1000)), 'error 23514', 'other sections have none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'prove', :A, :asha, 'c80', 'all', 1000)), 'error 23514', 'nobody submits the 80C items as one again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$UPDATE tax_proofs SET item = 'elss' WHERE employee_id = %L AND item = 'ppf' RETURNING 'changed'$q$, :asha)),
  'error 42501', 'the item never changes');

-- Under the new regime the previous employer's tax is still proved; the 80C items are not.
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$UPDATE tax_declarations SET regime = 'new', status = 'submitted' WHERE employee_id = %L AND tax_year = 2026 RETURNING 'new'$q$, :asha)),
  'new', 'Asha moves to the new regime');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$SELECT concat_ws('/', app.tax_proof_declared(%1$L, 2026, 'previous', ''), app.tax_proof_declared(%1$L, 2026, 'c80', 'ppf'))$q$, :asha)),
  '20000.00/0.00', 'the previous employer''s tax counts under either regime');
COMMIT;
