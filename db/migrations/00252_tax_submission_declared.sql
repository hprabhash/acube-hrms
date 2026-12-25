-- Performance follow-up 3 (docs/quality/performance/BASELINE_2026-12-25.md): the declared amount a
-- tax proof supports, computed from a submission row the caller has already read.
--
-- app.tax_proof_declared(employee, year, section, item) (00128) reads the employee's latest
-- submission each time it is called. The proof lists call it once per proof, and the reminder count
-- once per employee and section (23 sections and 80C items), so one request read the same rows
-- under row security up to some sixty times. app.tax_submission_declared(s, section, item) is the
-- same CASE over a submission row the query has already read once, so each row is read under row
-- security once per request.
--
-- It reads no table, so it decides nothing about who sees what: the caller's query reads the
-- submission under row security as before. tax_proof_declared is unchanged, and stays the single
-- reader the triggers use (tax_proof_check). For a missing submission the callers take 0, as
-- tax_proof_declared does: coalesce(app.tax_submission_declared(...), 0). Test 252 checks that the
-- two agree on every section and item, under both regimes, with and without a previous employer.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.tax_submission_declared(s public.tax_declaration_submissions, p_section text, p_item text) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT (CASE
      WHEN p_section = 'previous' THEN CASE WHEN p_item = '' AND s.previous_employer THEN s.previous_tds ELSE 0 END
      WHEN s.regime <> 'old' THEN 0
      WHEN p_section = 'c80' THEN CASE p_item
        WHEN 'all' THEN s.c80_fixed_deposit + s.c80_tuition + s.c80_nsc + s.c80_nss + s.c80_post_office + s.c80_infra_bonds
                        + s.c80_nsc_interest + s.c80_life_insurance + s.c80_elss + s.c80_nhb + s.c80_home_principal + s.c80_ppf
                        + s.c80_pension_80ccc
        WHEN 'fixed_deposit' THEN s.c80_fixed_deposit
        WHEN 'tuition' THEN s.c80_tuition
        WHEN 'nsc' THEN s.c80_nsc
        WHEN 'nss' THEN s.c80_nss
        WHEN 'post_office' THEN s.c80_post_office
        WHEN 'infra_bonds' THEN s.c80_infra_bonds
        WHEN 'nsc_interest' THEN s.c80_nsc_interest
        WHEN 'life_insurance' THEN s.c80_life_insurance
        WHEN 'elss' THEN s.c80_elss
        WHEN 'nhb' THEN s.c80_nhb
        WHEN 'home_principal' THEN s.c80_home_principal
        WHEN 'ppf' THEN s.c80_ppf
        WHEN 'pension_80ccc' THEN s.c80_pension_80ccc
        ELSE 0 END
      WHEN p_item <> '' THEN 0
      ELSE CASE p_section
        WHEN 'hra' THEN s.rent_monthly * 12
        WHEN 'home_loan' THEN s.home_loan_interest
        WHEN 'd80dd' THEN s.d80dd
        WHEN 'd80ddb' THEN s.d80ddb
        WHEN 'd80e' THEN s.d80e
        WHEN 'd80g' THEN s.d80g
        WHEN 'd80d_self' THEN s.d80d_self
        WHEN 'd80d_parents' THEN s.d80d_parents
        WHEN 'nps' THEN s.d80ccd_nps
        ELSE 0 END END)::numeric(12, 2)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_submission_declared(public.tax_declaration_submissions, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.tax_submission_declared(public.tax_declaration_submissions, text, text) TO acube_app;
COMMENT ON FUNCTION app.tax_submission_declared(public.tax_declaration_submissions, text, text) IS 'The declared amount a proof of the section and item supports, from a submission row the caller has read: the CASE of tax_proof_declared, without its read; callers take coalesce(..., 0)::numeric(12, 2) as it does. Performance follow-up 3.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00252 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.tax_submission_declared(public.tax_declaration_submissions, text, text);
