-- +goose Up
-- IMP-189 (owner decision 2026-12-16 item 7; BR-PAY-002; the Codex High finding on IMP-162): a CTC
-- that holds the employer's costs. Statutory values stay provisional; nothing here claims compliance.
-- 1. salary_structures.ctc_basis: what an annual CTC recorded on the structure stands for:
--    - gross: the CTC is the gross and is split whole into earnings (IMP-078); every structure
--      before this migration keeps it, so no recorded or future salary on it changes;
--    - with_employer_costs: the CTC holds the employer's PF (EPF and EPS), the employer's ESI when
--      the gross is covered and the company counts it, and the gratuity provision; the gross is what
--      is left (worked out by the API, internal/payroll/structure GrossFromCTC).
--    A structure built from the template takes it from ctc_includes_employer_costs when built. It
--    is fixed once the structure exists: no UPDATE grant.
-- 2. employee_salaries records the basis and, for with_employer_costs, the month's employer PF, ESI,
--    gratuity provision and the rupee rounding left over. monthly_gross is generated: the monthly CTC
--    (half up to the paisa, as the engine's Monthly) less those, so gross and costs always add up
--    to the CTC. A salary's basis is its structure's (a composite foreign key). Existing salaries are
--    gross: costs zero, monthly_gross the monthly CTC, their lines unchanged.
-- 3. payroll_settings.ctc_includes_employer_esi (on): whether a with_employer_costs CTC also reserves
--    the employer's ESI (3.25% while the gross is within the ESI ceiling, provisional). Owner item 7
--    names PF and gratuity; ESI is an agent default (2026-12-16, IMP-189) to confirm. The payroll area
--    of the IMP-152 framework versions, audits and locks it with the other payroll values.

-- 1.
ALTER TABLE salary_structures
  ADD COLUMN ctc_basis text NOT NULL DEFAULT 'gross' CHECK (ctc_basis IN ('gross', 'with_employer_costs')),
  ADD CONSTRAINT salary_structures_basis_key UNIQUE (tenant_id, id, ctc_basis);
COMMENT ON COLUMN salary_structures.ctc_basis IS 'What an annual CTC recorded on the structure stands for (IMP-189, owner decision 2026-12-16 item 7): gross (split whole into earnings; every structure before IMP-189) or with_employer_costs (the employer''s PF, ESI where counted and the gratuity provision are reserved first; the gross is the rest). Fixed once the structure exists.';
GRANT INSERT (ctc_basis) ON salary_structures TO acube_app;

-- 2.
ALTER TABLE employee_salaries
  ADD COLUMN ctc_basis text NOT NULL DEFAULT 'gross' CHECK (ctc_basis IN ('gross', 'with_employer_costs')),
  ADD COLUMN employer_pf numeric(12, 2) NOT NULL DEFAULT 0 CHECK (employer_pf >= 0),
  ADD COLUMN employer_esi numeric(12, 2) NOT NULL DEFAULT 0 CHECK (employer_esi >= 0),
  ADD COLUMN gratuity_provision numeric(12, 2) NOT NULL DEFAULT 0 CHECK (gratuity_provision >= 0),
  ADD COLUMN ctc_rounding numeric(12, 2) NOT NULL DEFAULT 0 CHECK (ctc_rounding >= 0 AND ctc_rounding < 100),
  ADD COLUMN monthly_gross numeric(12, 2) GENERATED ALWAYS AS
    (round(annual_ctc / 12, 2) - employer_pf - employer_esi - gratuity_provision - ctc_rounding) STORED,
  ADD CONSTRAINT employee_salaries_gross_basis
    CHECK (ctc_basis = 'with_employer_costs' OR (employer_pf = 0 AND employer_esi = 0 AND gratuity_provision = 0 AND ctc_rounding = 0)),
  ADD CONSTRAINT employee_salaries_gross_positive
    CHECK (monthly_gross >= 0 AND (ctc_basis = 'gross' OR monthly_gross > 0)),
  ADD CONSTRAINT employee_salaries_structure_basis_fkey
    FOREIGN KEY (tenant_id, structure_id, ctc_basis) REFERENCES salary_structures (tenant_id, id, ctc_basis);
COMMENT ON COLUMN employee_salaries.ctc_basis IS 'The basis of the salary''s structure when recorded (IMP-189): gross or with_employer_costs. Always the structure''s (foreign key).';
COMMENT ON COLUMN employee_salaries.employer_pf IS 'With employer costs (IMP-189): the employer''s monthly PF (EPF and EPS, 12% of PF wages after the Code on Wages test and the ceiling in force on the effective date) reserved in the CTC; zero when PF is not deducted or on the gross basis. EDLI and admin charges are not counted. Provisional.';
COMMENT ON COLUMN employee_salaries.employer_esi IS 'With employer costs (IMP-189): the employer''s monthly ESI (3.25%, rounded up) reserved in the CTC when the gross is within the ESI ceiling and the company counts ESI in CTC; else zero. Provisional.';
COMMENT ON COLUMN employee_salaries.gratuity_provision IS 'With employer costs (IMP-189): the monthly gratuity provision (the company''s gratuity percent of Basic, 4.81 by default) reserved in the CTC; else zero. Provisional.';
COMMENT ON COLUMN employee_salaries.ctc_rounding IS 'With employer costs (IMP-189): the part of the monthly CTC left over because the gross is a whole number of rupees and each line is rounded to the rupee (a few rupees at most); never paid. Zero on the gross basis.';
COMMENT ON COLUMN employee_salaries.monthly_gross IS 'The monthly gross the salary''s lines add up to (IMP-189): the monthly CTC (half up to the paisa) less the employer''s PF, ESI, gratuity provision and rounding. Generated.';
GRANT INSERT (ctc_basis, employer_pf, employer_esi, gratuity_provision, ctc_rounding) ON employee_salaries TO acube_app;

-- 2b. What is paid is the gross recorded (the Codex High finding on IMP-189): on the with-costs basis
--     a salary's lines add up to its monthly gross, checked at the end of the transaction that records
--     the salary or adds a line (the application can neither change nor remove either). Salaries on
--     the gross basis keep the IMP-078 rules.
-- +goose StatementBegin
CREATE FUNCTION app.check_salary_gross_lines() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid;
  v_salary uuid;
  v_basis text;
  v_gross numeric;
  v_sum numeric;
BEGIN
  IF TG_TABLE_NAME = 'employee_salaries' THEN
    v_tenant := NEW.tenant_id; v_salary := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    v_tenant := OLD.tenant_id; v_salary := OLD.salary_id;
  ELSE
    v_tenant := NEW.tenant_id; v_salary := NEW.salary_id;
  END IF;
  -- A salary removed in the same transaction (the owner's erasure) has nothing left to check.
  SELECT s.ctc_basis, s.monthly_gross INTO v_basis, v_gross
    FROM public.employee_salaries s WHERE s.tenant_id = v_tenant AND s.id = v_salary;
  IF v_basis IS DISTINCT FROM 'with_employer_costs' THEN
    RETURN NULL;
  END IF;
  SELECT coalesce(sum(l.monthly_amount), 0) INTO v_sum
    FROM public.employee_salary_lines l WHERE l.tenant_id = v_tenant AND l.salary_id = v_salary;
  IF v_sum <> v_gross THEN
    RAISE EXCEPTION 'a salary''s lines add up to % but its monthly gross is %', v_sum, v_gross USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.check_salary_gross_lines() FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.check_salary_gross_lines() IS 'IMP-189: on the with_employer_costs basis, a salary''s lines add up to its monthly gross (deferred constraint triggers employee_salaries_lines_sum and employee_salary_lines_sum).';
CREATE CONSTRAINT TRIGGER employee_salaries_lines_sum AFTER INSERT ON employee_salaries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_salary_gross_lines();
CREATE CONSTRAINT TRIGGER employee_salary_lines_sum AFTER INSERT OR UPDATE OR DELETE ON employee_salary_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.check_salary_gross_lines();

-- 3.
ALTER TABLE payroll_settings ADD COLUMN ctc_includes_employer_esi boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN payroll_settings.ctc_includes_employer_esi IS 'Whether a CTC that holds the employer''s costs also reserves the employer''s ESI (3.25% while the gross is within the ESI ceiling) when ESI is deducted (IMP-189). On: an agent default of 2026-12-16 (owner item 7 names PF and gratuity); provisional, to confirm.';
GRANT INSERT (ctc_includes_employer_esi) ON payroll_settings TO acube_app;
GRANT UPDATE (ctc_includes_employer_esi) ON payroll_settings TO acube_app;

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00078 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE INSERT (ctc_includes_employer_esi) ON payroll_settings FROM acube_app;
REVOKE UPDATE (ctc_includes_employer_esi) ON payroll_settings FROM acube_app;
ALTER TABLE payroll_settings DROP COLUMN ctc_includes_employer_esi;
DROP TRIGGER employee_salary_lines_sum ON employee_salary_lines;
DROP TRIGGER employee_salaries_lines_sum ON employee_salaries;
DROP FUNCTION app.check_salary_gross_lines();
REVOKE INSERT (ctc_basis, employer_pf, employer_esi, gratuity_provision, ctc_rounding) ON employee_salaries FROM acube_app;
ALTER TABLE employee_salaries
  DROP CONSTRAINT employee_salaries_structure_basis_fkey,
  DROP CONSTRAINT employee_salaries_gross_positive,
  DROP CONSTRAINT employee_salaries_gross_basis,
  DROP COLUMN monthly_gross, DROP COLUMN ctc_rounding, DROP COLUMN gratuity_provision,
  DROP COLUMN employer_esi, DROP COLUMN employer_pf, DROP COLUMN ctc_basis;
REVOKE INSERT (ctc_basis) ON salary_structures FROM acube_app;
ALTER TABLE salary_structures DROP CONSTRAINT salary_structures_basis_key, DROP COLUMN ctc_basis;
