-- Migration 00252 (performance follow-up 3): app.tax_submission_declared(s, section, item) is the CASE
-- of app.tax_proof_declared over a submission row the caller has read. For every section and 80C item
-- (and a few keys no proof has), coalesce(tax_submission_declared(latest, ...), 0)::numeric(12, 2)
-- equals tax_proof_declared: with no submission, under the old regime with every amount different,
-- with and without a previous employer, and after a move to the new regime. It reads no table. Red
-- first: before 00252 the function does not exist. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set asha_tok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''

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
  RETURN 'error ' || SQLSTATE || ' ' || SQLERRM;
END
$$;

-- Mismatches / keys compared, for Asha's latest 2026 submission.
\set compare 'SELECT count(*) FILTER (WHERE a IS DISTINCT FROM b) || ''/'' || count(*) || '' '' || coalesce(string_agg(DISTINCT CASE WHEN a <> 0 THEN k END, '','' ORDER BY CASE WHEN a <> 0 THEN k END), '''') FROM (SELECT k.section || '':'' || k.item AS k, app.tax_proof_declared(%1$L, 2026, k.section, k.item) AS a, coalesce(app.tax_submission_declared(l.s, k.section, k.item), 0)::numeric(12, 2) AS b FROM (VALUES (''c80'', ''all''), (''c80'', ''fixed_deposit''), (''c80'', ''tuition''), (''c80'', ''nsc''), (''c80'', ''nss''), (''c80'', ''post_office''), (''c80'', ''infra_bonds''), (''c80'', ''nsc_interest''), (''c80'', ''life_insurance''), (''c80'', ''elss''), (''c80'', ''nhb''), (''c80'', ''home_principal''), (''c80'', ''ppf''), (''c80'', ''pension_80ccc''), (''hra'', ''''), (''home_loan'', ''''), (''d80d_self'', ''''), (''d80d_parents'', ''''), (''d80dd'', ''''), (''d80ddb'', ''''), (''d80e'', ''''), (''d80g'', ''''), (''nps'', ''''), (''previous'', ''''), (''c80'', ''''), (''hra'', ''ppf''), (''previous'', ''ppf''), (''unknown'', '''')) k (section, item) LEFT JOIN LATERAL (SELECT s FROM tax_declaration_submissions s WHERE s.employee_id = %1$L AND s.tax_year = 2026 ORDER BY s.submitted_at DESC, s.id DESC LIMIT 1) l ON true) x'

BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'compare', :asha)), '0/28 ', 'no submission: every key is 0 both ways');
COMMIT;

BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$INSERT INTO tax_declarations (tenant_id, employee_id, tax_year, regime, status,
    c80_fixed_deposit, c80_tuition, c80_nsc, c80_nss, c80_post_office, c80_infra_bonds, c80_nsc_interest, c80_life_insurance, c80_elss,
    c80_nhb, c80_home_principal, c80_ppf, c80_pension_80ccc, d80dd, d80ddb, d80e, d80g, rent_monthly, home_loan_interest,
    d80d_self, d80d_parents, d80ccd_nps, previous_employer, previous_income, previous_tds)
  VALUES (%L, %L, 2026, 'old', 'submitted', 1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1011, 1012, 1013,
    2001, 2002, 2003, 2004, 3001.50, 4001, 5001, 5002, 6001, true, 400000, 20000) RETURNING 'declared'$q$, :A, :asha)),
  'declared', 'Asha declares every amount under the old regime, with a previous employer');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'compare', :asha)),
  '0/28 c80:all,c80:elss,c80:fixed_deposit,c80:home_principal,c80:infra_bonds,c80:life_insurance,c80:nhb,c80:nsc,c80:nsc_interest,c80:nss,c80:pension_80ccc,c80:post_office,c80:ppf,c80:tuition,d80d_parents:,d80d_self:,d80dd:,d80ddb:,d80e:,d80g:,home_loan:,hra:,nps:,previous:',
  'old regime: the two agree on every key, and every section and item is declared');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$SELECT app.tax_submission_declared(s, 'hra', '')::text || '/' || app.tax_submission_declared(s, 'c80', 'all')::text
  FROM tax_declaration_submissions s WHERE s.employee_id = %L ORDER BY s.submitted_at DESC, s.id DESC LIMIT 1$q$, :asha)),
  '36018.00/13091.00', 'rent is twelve months; the 80C items as one are their sum');
COMMIT;

BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$UPDATE tax_declarations SET previous_employer = false, previous_income = 0, previous_tds = 0, status = 'submitted'
  WHERE employee_id = %L AND tax_year = 2026 RETURNING 'changed'$q$, :asha)), 'changed', 'Asha drops the previous employer');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'compare', :asha)),
  '0/28 c80:all,c80:elss,c80:fixed_deposit,c80:home_principal,c80:infra_bonds,c80:life_insurance,c80:nhb,c80:nsc,c80:nsc_interest,c80:nss,c80:pension_80ccc,c80:post_office,c80:ppf,c80:tuition,d80d_parents:,d80d_self:,d80dd:,d80ddb:,d80e:,d80g:,home_loan:,hra:,nps:',
  'without a previous employer: the latest submission decides, and the two agree');
COMMIT;

BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format($q$UPDATE tax_declarations SET regime = 'new', previous_employer = true, previous_income = 300000, previous_tds = 15000, status = 'submitted'
  WHERE employee_id = %L AND tax_year = 2026 RETURNING 'new'$q$, :asha)), 'new', 'Asha moves to the new regime, with a previous employer');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:'compare', :asha)), '0/28 previous:',
  'new regime: only the previous employer''s tax, both ways');
COMMIT;

-- It reads no table: for a row built by hand it gives the CASE, bound or not.
SELECT pg_temp.assert_eq(app.tax_submission_declared(ROW(s.*)::tax_declaration_submissions, 'd80e', '')::text, '2003.00', 'a row read before, no binding')
  FROM tax_declaration_submissions s WHERE s.employee_id = :asha AND s.regime = 'old' ORDER BY s.submitted_at LIMIT 1;
SELECT pg_temp.assert_eq((SELECT p.provolatile::text || ' ' || p.prosecdef::text FROM pg_proc p WHERE p.oid = 'app.tax_submission_declared(public.tax_declaration_submissions, text, text)'::regprocedure),
  'i false', 'immutable and invoker: it reads nothing and runs as the caller');
