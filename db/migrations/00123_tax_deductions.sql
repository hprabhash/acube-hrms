-- Z-21 (KL-104, KL-112; owner decision D-10, 2026-12-20; BR-TAX-001, BR-TAX-002): the Income-tax Act
-- 2025's old-regime deductions in TDS. Research: .project/research/Z21_STATUTORY_RESEARCH_2026-12-20.md
-- section A (the Act's text read on incometaxindia.gov.in). Owner-approved, awaiting the company's
-- payroll adviser; nothing claims compliance.
--
-- 1. The declaration gains what it lacked: health insurance (s.126, was 80D) for self and family and
--    for parents, with whether a parent is a senior (the employee's own age comes from their record);
--    NPS (s.124(3), was 80CCD(1B)); whether a dependant's disability is severe (s.127, 80DD); whether
--    the patient is a senior (s.128, 80DDB). The submission copy now names its columns.
-- 2. Proofs cover health insurance (self and parents separately) and NPS.
-- 3. The default tax rule gains the limits (s.127, s.128, s.133's 10%, s.124(3), s.153), re-seeded from
--    the coded defaults: the seed block below is generated, and moves to the latest migration that
--    re-seeds (TestDefaultsSeed reads it). A product update of a default applies to runs from now on;
--    approved runs keep their stored lines.

-- +goose Up
ALTER TABLE tax_declarations
  ADD COLUMN d80d_self           app.tax_amount NOT NULL DEFAULT 0,
  ADD COLUMN d80d_parents        app.tax_amount NOT NULL DEFAULT 0,
  ADD COLUMN d80d_parents_senior boolean NOT NULL DEFAULT false,
  ADD COLUMN d80dd_severe        boolean NOT NULL DEFAULT false,
  ADD COLUMN d80ddb_senior       boolean NOT NULL DEFAULT false,
  ADD COLUMN d80ccd_nps          app.tax_amount NOT NULL DEFAULT 0;
ALTER TABLE tax_declaration_submissions
  ADD COLUMN d80d_self           app.tax_amount NOT NULL DEFAULT 0,
  ADD COLUMN d80d_parents        app.tax_amount NOT NULL DEFAULT 0,
  ADD COLUMN d80d_parents_senior boolean NOT NULL DEFAULT false,
  ADD COLUMN d80dd_severe        boolean NOT NULL DEFAULT false,
  ADD COLUMN d80ddb_senior       boolean NOT NULL DEFAULT false,
  ADD COLUMN d80ccd_nps          app.tax_amount NOT NULL DEFAULT 0;
COMMENT ON COLUMN tax_declarations.d80d_self IS 'Health insurance for self, spouse and children (s.126, was 80D), Z-21.';
COMMENT ON COLUMN tax_declarations.d80d_parents IS 'Health insurance for parents (s.126, was 80D), Z-21.';
COMMENT ON COLUMN tax_declarations.d80d_parents_senior IS 'Whether a parent covered is a senior citizen (the higher s.126 limit), Z-21.';
COMMENT ON COLUMN tax_declarations.d80dd_severe IS 'Whether the dependant''s disability is severe, 80% or more (the higher s.127 limit), Z-21.';
COMMENT ON COLUMN tax_declarations.d80ddb_senior IS 'Whether the patient is a senior citizen (the higher s.128 limit), Z-21.';
COMMENT ON COLUMN tax_declarations.d80ccd_nps IS 'Own NPS contribution (s.124(3), was 80CCD(1B)), Z-21.';

-- The copy names its columns: positional copying breaks once the tables gain columns.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.tax_declaration_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status = 'submitted' THEN
    INSERT INTO public.tax_declaration_submissions (id, tenant_id, employee_id, tax_year, regime, status,
      c80_fixed_deposit, c80_tuition, c80_nsc, c80_nss, c80_post_office, c80_infra_bonds, c80_nsc_interest, c80_life_insurance,
      c80_elss, c80_nhb, c80_home_principal, c80_ppf, c80_pension_80ccc, d80dd, d80ddb, d80e, d80g, rent_monthly, rent_metro,
      landlord_name, home_loan_interest, lender, income_savings, income_deposits, income_rental, income_other,
      previous_employer, previous_income, previous_pf, previous_pt, previous_tds, updated_by, updated_at, submitted_at,
      declaration_id, submitted_by,
      d80d_self, d80d_parents, d80d_parents_senior, d80dd_severe, d80ddb_senior, d80ccd_nps)
    VALUES (uuidv7(), NEW.tenant_id, NEW.employee_id, NEW.tax_year, NEW.regime, NEW.status,
      NEW.c80_fixed_deposit, NEW.c80_tuition, NEW.c80_nsc, NEW.c80_nss, NEW.c80_post_office, NEW.c80_infra_bonds, NEW.c80_nsc_interest,
      NEW.c80_life_insurance, NEW.c80_elss, NEW.c80_nhb, NEW.c80_home_principal, NEW.c80_ppf, NEW.c80_pension_80ccc, NEW.d80dd,
      NEW.d80ddb, NEW.d80e, NEW.d80g, NEW.rent_monthly, NEW.rent_metro, NEW.landlord_name, NEW.home_loan_interest, NEW.lender,
      NEW.income_savings, NEW.income_deposits, NEW.income_rental, NEW.income_other, NEW.previous_employer, NEW.previous_income,
      NEW.previous_pf, NEW.previous_pt, NEW.previous_tds, NEW.updated_by, NEW.updated_at, NEW.submitted_at,
      NEW.id, app.current_user_id(),
      NEW.d80d_self, NEW.d80d_parents, NEW.d80d_parents_senior, NEW.d80dd_severe, NEW.d80ddb_senior, NEW.d80ccd_nps);
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd

GRANT INSERT (d80d_self, d80d_parents, d80d_parents_senior, d80dd_severe, d80ddb_senior, d80ccd_nps),
  UPDATE (d80d_self, d80d_parents, d80d_parents_senior, d80dd_severe, d80ddb_senior, d80ccd_nps) ON tax_declarations TO acube_app;

-- 2. Proofs for the new sections.
ALTER TABLE tax_proofs DROP CONSTRAINT tax_proofs_section_check;
ALTER TABLE tax_proofs ADD CONSTRAINT tax_proofs_section_check
  CHECK (section IN ('c80', 'hra', 'home_loan', 'd80dd', 'd80ddb', 'd80e', 'd80g', 'd80d_self', 'd80d_parents', 'nps'));
COMMENT ON COLUMN tax_proofs.section IS 'c80 (the 80C items as one), hra (rent for the year), home_loan (interest), d80dd, d80ddb, d80e, d80g, d80d_self and d80d_parents (health insurance) or nps (Z-21).';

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

-- 3. The default statutory rules, re-seeded with the deduction limits.
DELETE FROM app.statutory_rule_defaults;
-- SEED BEGIN: generated by `go test ./internal/payroll/statutory -run TestDefaultsSeed -update` (do not edit by hand).
INSERT INTO app.statutory_rule_defaults (family, effective_from, rule, source_ref, tag, alternative) VALUES
  ('bonus', '2025-11-21', '{"maxPercent": "20.00", "minPercent": "8.33", "calculationFloor": "7000.00", "eligibleWageLimit": "21000.00"}', 'Code on Wages ss.26, 31; S.O. 4710(E) and 4711(E), 25 Aug 2026 (central sphere; secondary)', 'S', NULL),
  ('esi', '2025-11-21', '{"ceiling": "21000.00", "disabledCeiling": "25000.00", "employeePercent": "0.75", "employerPercent": "3.25"}', 'ESI rates from 1 Jul 2019; ceiling 21,000 (25,000 for persons with disability), re-notified under the Code (secondary)', 'S', NULL),
  ('gratuity', '2025-11-21', '{"ceiling": "2000000.00", "divisor": 26, "minYears": 5, "taxFreeCap": "2000000.00", "daysPerYear": 15, "fixedTermMinYears": 1}', 'Code on Social Security 2020 s.53(1)-(3), in force 21 Nov 2025 (S.O. 5319(E)); fixed-term one year: Social Security (Central) Rules 2026 r.33(1)(a), G.S.R. 344(E); ceiling 20 lakh: S.O. 1420(E) of 29 Mar 2018 carried over by s.164(2)(a), gazette original not read; tax-free 20 lakh (old s.10(10)(iii))', 'S', NULL),
  ('lwf:KA', '2025-01-10', '{"months": [12], "employee": "50.00", "employer": "100.00"}', 'Karnataka LWF (Amendment) Act 2024, Gazette 10 Jan 2025 (secondary)', 'S', NULL),
  ('lwf:MH', '2025-01-01', '{"months": [6, 12], "employee": "25.00", "employer": "75.00"}', 'Maharashtra LWF, half-yearly (secondary)', 'S', NULL),
  ('lwf:TN', '2022-12-02', '{"months": [12], "employee": "20.00", "employer": "40.00"}', 'TN LWF (Amendment) Act 2021, G.O.(Ms) No. 161 (secondary)', 'C', 'labour.tn.gov.in shows employee 10, employer 20 (G.O. Ms. No. 16, 2015)'),
  ('lwf:TS', '2025-01-01', '{"months": [12], "employee": "2.00", "employer": "5.00"}', 'Telangana LWF (secondary)', 'S', NULL),
  ('no_pan', '2026-04-01', '{"percent": "20.00"}', 'Income-tax Act 2025 s.397(2)(b)(i), read: the highest of the rate in the provision, the rates in force and 20%; Rule 162(3)(c), read: the same while a PAN is inoperative. Nil below the taxable limit and no cess at 20% come only from CBDT Circular 08/2013 para 4.8.1 under the 1961 Act, not re-issued under the 2025 Act (none found)', 'C', 's.397(2) has no salary carve-out: without a current circular, 20% could apply below the taxable limit'),
  ('pf', '2025-11-21', '{"ceiling": "15000.00", "epsPercent": "8.33", "edliPercent": "0.50", "adminMinimum": "500.00", "adminPercent": "0.50", "govtEpsCeiling": "15000.00", "employeePercent": "12.00", "employerPercent": "12.00"}', 'Code on Social Security, 2020 in force (PIB factsheet 22 Nov 2025); ceiling 15,000 and rates unchanged (secondary)', 'S', NULL),
  ('pf', '2026-09-17', '{"ceiling": "25000.00", "epsPercent": "8.33", "edliPercent": "0.50", "adminMinimum": "500.00", "adminPercent": "0.50", "govtEpsCeiling": "15000.00", "employeePercent": "12.00", "employerPercent": "12.00"}', 'S.O. 5109(E), Gazette 17 Sep 2026 (read official 2026-12-16): wage ceiling 25,000 for EPF, EPS and EDLI; September 2026 split by calendar days (EPFO FAQ Q7); EPS 8.33% rounded to the rupee (EPS 2026 para 4(3)); Central Government 1.16% on 15,000 (G.S.R. 890(E)); provisional, CA to confirm', 'P', NULL),
  ('pt:GJ', '2022-04-01', '{"bands": [{"tax": "200.00", "above": "12000.00"}], "exempt": [], "exemptAge": 0, "halfYearly": false}', 'Gujarat Commercial Tax rate schedule (commercialtax.gujarat.gov.in, read 2026-12-14)', 'P', NULL),
  ('pt:KA', '2025-04-01', '{"bands": [{"tax": "200.00", "above": "24999.99", "february": "300.00"}], "exempt": [], "exemptAge": 65, "halfYearly": false}', 'Karnataka Act No. 33 of 2025', 'C', 'threshold given as below 25,000 or up to 24,999; equal for whole rupees'),
  ('pt:MH', '2023-04-01', '{"bands": [{"tax": "175.00", "above": "7500.00"}, {"tax": "200.00", "above": "10000.00", "february": "300.00"}], "women": [{"tax": "200.00", "above": "25000.00", "february": "300.00"}], "exempt": ["armed_forces", "disability", "disability_guardian"], "exemptAge": 65, "halfYearly": false}', 'MahaGST rate schedule, Profession Tax Act 1975', 'P', NULL),
  ('pt:TN-CHENNAI', '2024-10-01', '{"bands": [{"tax": "180.00", "above": "21000.00"}, {"tax": "425.00", "above": "30000.00"}, {"tax": "930.00", "above": "45000.00"}, {"tax": "1025.00", "above": "60000.00"}, {"tax": "1250.00", "above": "75000.00"}], "exempt": [], "exemptAge": 0, "halfYearly": true}', 'Greater Chennai Corporation revenue department page, half-year II/2024-25 table (chennaicorporation.gov.in, read 2026-12-14)', 'P', NULL),
  ('pt:TS', '2025-04-01', '{"bands": [{"tax": "150.00", "above": "15000.00"}, {"tax": "200.00", "above": "20000.00"}], "exempt": ["disability"], "exemptAge": 0, "halfYearly": false}', 'Telangana Tax on Professions Act, First Schedule (tgct.gov.in, read 2026-12-14; no date of effect shown)', 'P', NULL),
  ('pt:WB', '2026-10-01', '{"bands": [{"tax": "100.00", "above": "20000.00"}, {"tax": "140.00", "above": "30000.00"}, {"tax": "170.00", "above": "50000.00"}, {"tax": "208.00", "above": "100000.00"}], "exempt": [], "exemptAge": 0, "halfYearly": false}', 'WB Finance Act 2026 s.3(2A) (Gazette, read); Schedule Part A Sl. 1 read on wbxpress, notification 1407-F.T. of 18 Aug 2026', 'C', 'the notification is also cited as 1607-F.T. of 16 Sep 2026; the Schedule was not read on an official host'),
  ('tax', '2026-04-01', '{"new": {"slabs": [{"above": "0.00", "percent": "0.00"}, {"above": "400000.00", "percent": "5.00"}, {"above": "800000.00", "percent": "10.00"}, {"above": "1200000.00", "percent": "15.00"}, {"above": "1600000.00", "percent": "20.00"}, {"above": "2000000.00", "percent": "25.00"}, {"above": "2400000.00", "percent": "30.00"}], "rebateMax": "60000.00", "rebateLimit": "1200000.00", "rebateMarginal": true, "allowsDeductions": false, "standardDeduction": "75000.00", "surchargeCapPercent": "25.00", "allowsProfessionalTax": false}, "old": {"slabs": [{"above": "0.00", "percent": "0.00"}, {"above": "250000.00", "percent": "5.00"}, {"above": "500000.00", "percent": "20.00"}, {"above": "1000000.00", "percent": "30.00"}], "rebateMax": "12500.00", "rebateLimit": "500000.00", "seniorSlabs": [{"above": "0.00", "percent": "0.00"}, {"above": "300000.00", "percent": "5.00"}, {"above": "500000.00", "percent": "20.00"}, {"above": "1000000.00", "percent": "30.00"}], "rebateMarginal": false, "allowsDeductions": true, "superSeniorSlabs": [{"above": "0.00", "percent": "0.00"}, {"above": "500000.00", "percent": "20.00"}, {"above": "1000000.00", "percent": "30.00"}], "standardDeduction": "50000.00", "surchargeCapPercent": "0.00", "allowsProfessionalTax": true}, "cap80c": "150000.00", "capNps": "50000.00", "cap80dd": "75000.00", "cap80ddb": "40000.00", "surcharge": [{"above": "5000000.00", "percent": "10.00"}, {"above": "10000000.00", "percent": "15.00"}, {"above": "20000000.00", "percent": "25.00"}, {"above": "50000000.00", "percent": "37.00"}], "cap80dSelf": "25000.00", "capHomeLoan": "200000.00", "cessPercent": "4.00", "cap80dSenior": "50000.00", "cap80ddSevere": "125000.00", "cap80gPercent": "10.00", "cap80ddbSenior": "100000.00", "capSeniorInterest": "50000.00", "capSavingsInterest": "10000.00"}', 'Income-tax Act 2025 (s.392 TDS, s.202 new regime); Finance Bill 2026 First Schedule (cess, surcharge, old slabs); new-regime slabs, standard deduction and rebate (secondary); old-regime deductions ss.124(3), 126-129, 133, 153 read on incometaxindia.gov.in 2026-12-20 (Z-21; the site''s text may predate Finance Act 2026)', 'S', NULL);
-- SEED END

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00123 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- The defaults keep the limits (00122's Down drops the table).
-- Proofs of the new sections, if any, stay: the restored check is NOT VALID.
ALTER TABLE tax_proofs DROP CONSTRAINT tax_proofs_section_check;
ALTER TABLE tax_proofs ADD CONSTRAINT tax_proofs_section_check
  CHECK (section IN ('c80', 'hra', 'home_loan', 'd80dd', 'd80ddb', 'd80e', 'd80g')) NOT VALID;
REVOKE INSERT (d80d_self, d80d_parents, d80d_parents_senior, d80dd_severe, d80ddb_senior, d80ccd_nps),
  UPDATE (d80d_self, d80d_parents, d80d_parents_senior, d80dd_severe, d80ddb_senior, d80ccd_nps) ON tax_declarations FROM acube_app;
ALTER TABLE tax_declaration_submissions DROP COLUMN d80d_self, DROP COLUMN d80d_parents, DROP COLUMN d80d_parents_senior,
  DROP COLUMN d80dd_severe, DROP COLUMN d80ddb_senior, DROP COLUMN d80ccd_nps;
ALTER TABLE tax_declarations DROP COLUMN d80d_self, DROP COLUMN d80d_parents, DROP COLUMN d80d_parents_senior,
  DROP COLUMN d80dd_severe, DROP COLUMN d80ddb_senior, DROP COLUMN d80ccd_nps;
