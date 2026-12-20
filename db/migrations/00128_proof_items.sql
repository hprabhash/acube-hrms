-- Z-21f (KL-112; owner decision D-10, 2026-12-20): proofs per 80C item and the previous employer's
-- statement. The design gives one proof card per declared item (DESIGN_SPEC_TAX_PROOFS.md, "Proofs");
-- Form No. 124 is the evidence of each Chapter VIII claim, and a mid-year joiner gives the earlier
-- employer's salary and tax on Form No. 122 (Income-tax Rules 2026 rule 205; research
-- Z21_STATUTORY_RESEARCH_2026-12-20.md A.3). Owner-approved defaults awaiting the payroll adviser.
--
-- 1. A proof has an item: for 80C, the declared item it proves; '' for every other section. A proof
--    made before 00128 for the 80C items as one keeps the item 'all' (none is made again). One proof
--    per employee, tax year, section and item; the item never changes.
-- 2. The section 'previous' proves the tax the earlier employer deducted (Form No. 122): declared
--    under either regime. DEFAULT (IMP-247): once proofs are due, runs credit the earlier employer's
--    tax only as verified, like every other proved amount.

-- +goose Up
ALTER TABLE tax_proofs ADD COLUMN item text NOT NULL DEFAULT '';
-- The owner binds nobody, so the triggers let this through; the log records status changes only.
ALTER TABLE tax_proofs DISABLE TRIGGER tax_proofs_log;
UPDATE tax_proofs SET item = 'all' WHERE section = 'c80';
ALTER TABLE tax_proofs ENABLE TRIGGER tax_proofs_log;
ALTER TABLE tax_proofs DROP CONSTRAINT tax_proofs_section_check;
ALTER TABLE tax_proofs ADD CONSTRAINT tax_proofs_section_check
  CHECK (section IN ('c80', 'hra', 'home_loan', 'd80dd', 'd80ddb', 'd80e', 'd80g', 'd80d_self', 'd80d_parents', 'nps', 'previous'));
ALTER TABLE tax_proofs ADD CONSTRAINT tax_proofs_item_check
  CHECK (CASE WHEN section = 'c80' THEN item IN ('all', 'fixed_deposit', 'tuition', 'nsc', 'nss', 'post_office', 'infra_bonds', 'nsc_interest', 'life_insurance', 'elss', 'nhb', 'home_principal', 'ppf', 'pension_80ccc') ELSE item = '' END);
ALTER TABLE tax_proofs DROP CONSTRAINT tax_proofs_tenant_id_employee_id_tax_year_section_key;
ALTER TABLE tax_proofs ADD CONSTRAINT tax_proofs_one_per_item UNIQUE (tenant_id, employee_id, tax_year, section, item);
COMMENT ON COLUMN tax_proofs.section IS 'c80 (an 80C item), hra (rent for the year), home_loan (interest), d80dd, d80ddb, d80e, d80g, d80d_self and d80d_parents (health insurance), nps (Z-21) or previous (the earlier employer''s tax, Form No. 122; Z-21f).';
COMMENT ON COLUMN tax_proofs.item IS 'For c80, the 80C item proved (the declaration''s column without c80_), or all for a proof of the items as one made before 00128; empty for every other section (Z-21f).';
GRANT INSERT (item) ON tax_proofs TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.tax_proof_declared(p_employee uuid, p_year integer, p_section text, p_item text) RETURNS numeric
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((
    SELECT CASE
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
        ELSE 0 END END
      FROM public.tax_declaration_submissions s
     WHERE s.tenant_id = app.current_tenant_id() AND s.employee_id = p_employee AND s.tax_year = p_year
     ORDER BY s.submitted_at DESC, s.id DESC
     LIMIT 1), 0)::numeric(12, 2)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tax_proof_declared(uuid, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.tax_proof_declared(uuid, integer, text, text) TO acube_app;
COMMENT ON FUNCTION app.tax_proof_declared(uuid, integer, text, text) IS 'The declared amount a proof of the section and item supports, from the employee''s latest submission: an 80C item, the 80C items as one (all), a section, or the previous employer''s tax (previous, under either regime); Z-21f.';
-- The three-argument form is the section as before: 80C as one.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.tax_proof_declared(p_employee uuid, p_year integer, p_section text) RETURNS numeric
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.tax_proof_declared(p_employee, p_year, p_section, CASE WHEN p_section = 'c80' THEN 'all' ELSE '' END)
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.tax_proof_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_declared numeric;
  v_cap numeric;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  IF app.tax_year_payroll_closed(NEW.tax_year) THEN
    RAISE EXCEPTION 'the payroll of tax year % is closed; its proofs no longer change', NEW.tax_year USING ERRCODE = '55000';
  END IF;
  v_declared := app.tax_proof_declared(NEW.employee_id, NEW.tax_year, NEW.section, NEW.item);
  IF TG_OP = 'INSERT' AND NEW.item = 'all' THEN
    RAISE EXCEPTION 'an 80C proof is for one item; the items as one are kept from before 00128 only' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.round > OLD.round THEN
    IF TG_OP = 'UPDATE' AND OLD.status = 'verified' THEN
      RAISE EXCEPTION 'a verified proof is undone by payroll before it is submitted again' USING ERRCODE = '23514';
    END IF;
    IF v_declared <= 0 THEN
      RAISE EXCEPTION 'prove only a section of a submitted old-regime declaration' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('submitted', 'needs_info') AND NEW.status = 'verified' THEN
    v_cap := least(NEW.claimed_amount, v_declared);
    IF NEW.verified_amount > v_cap THEN
      RAISE EXCEPTION 'a proof is verified at most at the lower of the proof and the declared amount' USING ERRCODE = '23514';
    END IF;
    IF NEW.verified_amount < v_cap AND NEW.reason IS NULL THEN
      RAISE EXCEPTION 'verifying a lower amount needs a reason' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.tax_proof_files f WHERE f.tenant_id = NEW.tenant_id AND f.proof_id = NEW.id AND f.round = NEW.round) THEN
      RAISE EXCEPTION 'a proof without files is not verified' USING ERRCODE = '23514';
    END IF;
  ELSIF NOT ((OLD.status = 'submitted' AND NEW.status = 'needs_info')
          OR (OLD.status IN ('submitted', 'needs_info') AND NEW.status = 'rejected')
          OR (OLD.status IN ('verified', 'rejected') AND NEW.status = 'submitted')) THEN
    RAISE EXCEPTION 'tax proof % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.tax_proof_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT app.bound_user_is_employee(NEW.employee_id) THEN
      RAISE EXCEPTION 'only the employee submits their tax proof' USING ERRCODE = '42501';
    END IF;
    IF NEW.status <> 'submitted' OR NEW.verified_amount IS NOT NULL OR NEW.reason IS NOT NULL THEN
      RAISE EXCEPTION 'a tax proof starts submitted' USING ERRCODE = '42501';
    END IF;
    NEW.round := 1; NEW.version := 1; NEW.submitted_by := v_user; NEW.submitted_at := now();
    NEW.reviewed_by := NULL; NEW.reviewed_at := NULL; NEW.updated_at := now();
    RETURN NEW;
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id; NEW.tax_year := OLD.tax_year;
  NEW.section := OLD.section; NEW.item := OLD.item; NEW.version := OLD.version + 1; NEW.updated_at := now();
  IF app.bound_user_is_employee(OLD.employee_id) THEN
    IF NEW.status <> 'submitted' THEN
      RAISE EXCEPTION 'an employee only submits their tax proof again, never reviews it' USING ERRCODE = '42501';
    END IF;
    NEW.round := OLD.round + 1; NEW.verified_amount := NULL; NEW.reason := NULL;
    NEW.reviewed_by := NULL; NEW.reviewed_at := NULL; NEW.submitted_by := v_user; NEW.submitted_at := now();
    RETURN NEW;
  END IF;
  IF NOT app.bound_user_all_scope('payroll.salary.manage') THEN
    RAISE EXCEPTION 'only payroll reviews a tax proof' USING ERRCODE = '42501';
  END IF;
  IF NEW.claimed_amount IS DISTINCT FROM OLD.claimed_amount THEN
    RAISE EXCEPTION 'payroll does not change the amount a proof claims' USING ERRCODE = '23514';
  END IF;
  NEW.round := OLD.round; NEW.submitted_by := OLD.submitted_by; NEW.submitted_at := OLD.submitted_at;
  IF NEW.status = 'submitted' THEN
    NEW.verified_amount := NULL; NEW.reason := NULL; NEW.reviewed_by := NULL; NEW.reviewed_at := NULL;
  ELSE
    NEW.reviewed_by := v_user; NEW.reviewed_at := now();
    IF NEW.status <> 'verified' THEN
      NEW.verified_amount := NULL;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00128 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.tax_proof_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT app.bound_user_is_employee(NEW.employee_id) THEN
      RAISE EXCEPTION 'only the employee submits their tax proof' USING ERRCODE = '42501';
    END IF;
    IF NEW.status <> 'submitted' OR NEW.verified_amount IS NOT NULL OR NEW.reason IS NOT NULL THEN
      RAISE EXCEPTION 'a tax proof starts submitted' USING ERRCODE = '42501';
    END IF;
    NEW.round := 1; NEW.version := 1; NEW.submitted_by := v_user; NEW.submitted_at := now();
    NEW.reviewed_by := NULL; NEW.reviewed_at := NULL; NEW.updated_at := now();
    RETURN NEW;
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id; NEW.tax_year := OLD.tax_year;
  NEW.section := OLD.section; NEW.version := OLD.version + 1; NEW.updated_at := now();
  IF app.bound_user_is_employee(OLD.employee_id) THEN
    IF NEW.status <> 'submitted' THEN
      RAISE EXCEPTION 'an employee only submits their tax proof again, never reviews it' USING ERRCODE = '42501';
    END IF;
    NEW.round := OLD.round + 1; NEW.verified_amount := NULL; NEW.reason := NULL;
    NEW.reviewed_by := NULL; NEW.reviewed_at := NULL; NEW.submitted_by := v_user; NEW.submitted_at := now();
    RETURN NEW;
  END IF;
  IF NOT app.bound_user_all_scope('payroll.salary.manage') THEN
    RAISE EXCEPTION 'only payroll reviews a tax proof' USING ERRCODE = '42501';
  END IF;
  IF NEW.claimed_amount IS DISTINCT FROM OLD.claimed_amount THEN
    RAISE EXCEPTION 'payroll does not change the amount a proof claims' USING ERRCODE = '23514';
  END IF;
  NEW.round := OLD.round; NEW.submitted_by := OLD.submitted_by; NEW.submitted_at := OLD.submitted_at;
  IF NEW.status = 'submitted' THEN
    NEW.verified_amount := NULL; NEW.reason := NULL; NEW.reviewed_by := NULL; NEW.reviewed_at := NULL;
  ELSE
    NEW.reviewed_by := v_user; NEW.reviewed_at := now();
    IF NEW.status <> 'verified' THEN
      NEW.verified_amount := NULL;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.tax_proof_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_declared numeric;
  v_cap numeric;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  IF app.tax_year_payroll_closed(NEW.tax_year) THEN
    RAISE EXCEPTION 'the payroll of tax year % is closed; its proofs no longer change', NEW.tax_year USING ERRCODE = '55000';
  END IF;
  v_declared := app.tax_proof_declared(NEW.employee_id, NEW.tax_year, NEW.section);
  IF TG_OP = 'INSERT' OR NEW.round > OLD.round THEN
    IF TG_OP = 'UPDATE' AND OLD.status = 'verified' THEN
      RAISE EXCEPTION 'a verified proof is undone by payroll before it is submitted again' USING ERRCODE = '23514';
    END IF;
    IF v_declared <= 0 THEN
      RAISE EXCEPTION 'prove only a section of a submitted old-regime declaration' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('submitted', 'needs_info') AND NEW.status = 'verified' THEN
    v_cap := least(NEW.claimed_amount, v_declared);
    IF NEW.verified_amount > v_cap THEN
      RAISE EXCEPTION 'a proof is verified at most at the lower of the proof and the declared amount' USING ERRCODE = '23514';
    END IF;
    IF NEW.verified_amount < v_cap AND NEW.reason IS NULL THEN
      RAISE EXCEPTION 'verifying a lower amount needs a reason' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.tax_proof_files f WHERE f.tenant_id = NEW.tenant_id AND f.proof_id = NEW.id AND f.round = NEW.round) THEN
      RAISE EXCEPTION 'a proof without files is not verified' USING ERRCODE = '23514';
    END IF;
  ELSIF NOT ((OLD.status = 'submitted' AND NEW.status = 'needs_info')
          OR (OLD.status IN ('submitted', 'needs_info') AND NEW.status = 'rejected')
          OR (OLD.status IN ('verified', 'rejected') AND NEW.status = 'submitted')) THEN
    RAISE EXCEPTION 'tax proof % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.tax_proof_declared(p_employee uuid, p_year integer, p_section text) RETURNS numeric
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((
    SELECT CASE WHEN s.regime <> 'old' THEN 0 ELSE CASE p_section
      WHEN 'c80' THEN s.c80_fixed_deposit + s.c80_tuition + s.c80_nsc + s.c80_nss + s.c80_post_office + s.c80_infra_bonds
                      + s.c80_nsc_interest + s.c80_life_insurance + s.c80_elss + s.c80_nhb + s.c80_home_principal + s.c80_ppf
                      + s.c80_pension_80ccc
      WHEN 'hra' THEN s.rent_monthly * 12
      WHEN 'home_loan' THEN s.home_loan_interest
      WHEN 'd80dd' THEN s.d80dd
      WHEN 'd80ddb' THEN s.d80ddb
      WHEN 'd80e' THEN s.d80e
      WHEN 'd80g' THEN s.d80g
      WHEN 'd80d_self' THEN s.d80d_self
      WHEN 'd80d_parents' THEN s.d80d_parents
      WHEN 'nps' THEN s.d80ccd_nps
      ELSE 0 END END
      FROM public.tax_declaration_submissions s
     WHERE s.tenant_id = app.current_tenant_id() AND s.employee_id = p_employee AND s.tax_year = p_year
     ORDER BY s.submitted_at DESC, s.id DESC
     LIMIT 1), 0)::numeric(12, 2)
$$;
-- +goose StatementEnd
DROP FUNCTION app.tax_proof_declared(uuid, integer, text, text);
REVOKE INSERT (item) ON tax_proofs FROM acube_app;
-- Proofs of the previous employer, if any, stay: the restored section check is NOT VALID. Two 80C
-- proofs of one employee and year make the restored key fail: delete one first (test data only).
ALTER TABLE tax_proofs DROP CONSTRAINT tax_proofs_one_per_item, DROP CONSTRAINT tax_proofs_item_check;
ALTER TABLE tax_proofs DROP CONSTRAINT tax_proofs_section_check;
ALTER TABLE tax_proofs ADD CONSTRAINT tax_proofs_section_check
  CHECK (section IN ('c80', 'hra', 'home_loan', 'd80dd', 'd80ddb', 'd80e', 'd80g', 'd80d_self', 'd80d_parents', 'nps')) NOT VALID;
ALTER TABLE tax_proofs DROP COLUMN item;
ALTER TABLE tax_proofs ADD CONSTRAINT tax_proofs_tenant_id_employee_id_tax_year_section_key UNIQUE (tenant_id, employee_id, tax_year, section);
