-- Z-21e (KL-112; owner decision D-10, 2026-12-20; BR-TAX-001, BR-TAX-002): the Form No. 124 particulars
-- (Income-tax Rules 2026 rule 205, Table Sl. 1 and 3, read; research
-- .project/research/Z21_STATUTORY_RESEARCH_2026-12-20.md A.3). Owner-approved, awaiting the company's
-- payroll adviser; nothing claims compliance.
--
-- 1. The declaration gains the landlord's address, relationship and PAN, and the lender's address and
--    PAN. A PAN is sealed with the API's field cipher (D4), bound to the company, the employee, the tax
--    year and the party, and kept with its last five characters for masked answers. Each submission
--    copies them.
-- 2. The default tax rule gains the yearly rent above which Form No. 124 asks for the landlord's PAN
--    (1,00,000), re-seeded from the coded defaults: the seed block below is generated, and moves to the
--    latest migration that re-seeds (TestDefaultsSeed reads it).

-- +goose Up
ALTER TABLE tax_declarations
  ADD COLUMN landlord_address        text CHECK (length(btrim(landlord_address)) BETWEEN 1 AND 300),
  ADD COLUMN landlord_relation       text CHECK (length(btrim(landlord_relation)) BETWEEN 1 AND 60),
  ADD COLUMN landlord_pan_ciphertext bytea,
  ADD COLUMN landlord_pan_last5      text CHECK (landlord_pan_last5 ~ '^[0-9]{4}[A-Z]$'),
  ADD COLUMN lender_address          text CHECK (length(btrim(lender_address)) BETWEEN 1 AND 300),
  ADD COLUMN lender_pan_ciphertext   bytea,
  ADD COLUMN lender_pan_last5        text CHECK (lender_pan_last5 ~ '^[0-9]{4}[A-Z]$'),
  ADD CONSTRAINT tax_declarations_landlord_pan CHECK ((landlord_pan_ciphertext IS NULL) = (landlord_pan_last5 IS NULL)),
  ADD CONSTRAINT tax_declarations_lender_pan CHECK ((lender_pan_ciphertext IS NULL) = (lender_pan_last5 IS NULL));
ALTER TABLE tax_declaration_submissions
  ADD COLUMN landlord_address        text CHECK (length(btrim(landlord_address)) BETWEEN 1 AND 300),
  ADD COLUMN landlord_relation       text CHECK (length(btrim(landlord_relation)) BETWEEN 1 AND 60),
  ADD COLUMN landlord_pan_ciphertext bytea,
  ADD COLUMN landlord_pan_last5      text CHECK (landlord_pan_last5 ~ '^[0-9]{4}[A-Z]$'),
  ADD COLUMN lender_address          text CHECK (length(btrim(lender_address)) BETWEEN 1 AND 300),
  ADD COLUMN lender_pan_ciphertext   bytea,
  ADD COLUMN lender_pan_last5        text CHECK (lender_pan_last5 ~ '^[0-9]{4}[A-Z]$'),
  ADD CONSTRAINT tax_declaration_submissions_landlord_pan CHECK ((landlord_pan_ciphertext IS NULL) = (landlord_pan_last5 IS NULL)),
  ADD CONSTRAINT tax_declaration_submissions_lender_pan CHECK ((lender_pan_ciphertext IS NULL) = (lender_pan_last5 IS NULL));
COMMENT ON COLUMN tax_declarations.landlord_address IS 'The landlord''s address (Form No. 124, rule 205 Table Sl. 1), Z-21e.';
COMMENT ON COLUMN tax_declarations.landlord_relation IS 'The employee''s relationship with the landlord, if any (Form No. 124), Z-21e.';
COMMENT ON COLUMN tax_declarations.landlord_pan_ciphertext IS 'The landlord''s PAN sealed with the field cipher, bound to the company, employee, tax year and party (D4), Z-21e.';
COMMENT ON COLUMN tax_declarations.landlord_pan_last5 IS 'The landlord''s PAN''s last five characters, in clear for masked answers.';
COMMENT ON COLUMN tax_declarations.lender_address IS 'The home-loan lender''s address (Form No. 124, rule 205 Table Sl. 3), Z-21e.';
COMMENT ON COLUMN tax_declarations.lender_pan_ciphertext IS 'The lender''s PAN sealed with the field cipher, bound to the company, employee, tax year and party (D4), Z-21e.';
COMMENT ON COLUMN tax_declarations.lender_pan_last5 IS 'The lender''s PAN''s last five characters, in clear for masked answers.';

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
      d80d_self, d80d_parents, d80d_parents_senior, d80dd_severe, d80ddb_senior, d80ccd_nps,
      landlord_address, landlord_relation, landlord_pan_ciphertext, landlord_pan_last5, lender_address, lender_pan_ciphertext,
      lender_pan_last5)
    VALUES (uuidv7(), NEW.tenant_id, NEW.employee_id, NEW.tax_year, NEW.regime, NEW.status,
      NEW.c80_fixed_deposit, NEW.c80_tuition, NEW.c80_nsc, NEW.c80_nss, NEW.c80_post_office, NEW.c80_infra_bonds, NEW.c80_nsc_interest,
      NEW.c80_life_insurance, NEW.c80_elss, NEW.c80_nhb, NEW.c80_home_principal, NEW.c80_ppf, NEW.c80_pension_80ccc, NEW.d80dd,
      NEW.d80ddb, NEW.d80e, NEW.d80g, NEW.rent_monthly, NEW.rent_metro, NEW.landlord_name, NEW.home_loan_interest, NEW.lender,
      NEW.income_savings, NEW.income_deposits, NEW.income_rental, NEW.income_other, NEW.previous_employer, NEW.previous_income,
      NEW.previous_pf, NEW.previous_pt, NEW.previous_tds, NEW.updated_by, NEW.updated_at, NEW.submitted_at,
      NEW.id, app.current_user_id(),
      NEW.d80d_self, NEW.d80d_parents, NEW.d80d_parents_senior, NEW.d80dd_severe, NEW.d80ddb_senior, NEW.d80ccd_nps,
      NEW.landlord_address, NEW.landlord_relation, NEW.landlord_pan_ciphertext, NEW.landlord_pan_last5, NEW.lender_address,
      NEW.lender_pan_ciphertext, NEW.lender_pan_last5);
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd

GRANT INSERT (landlord_address, landlord_relation, landlord_pan_ciphertext, landlord_pan_last5, lender_address, lender_pan_ciphertext, lender_pan_last5),
  UPDATE (landlord_address, landlord_relation, landlord_pan_ciphertext, landlord_pan_last5, lender_address, lender_pan_ciphertext, lender_pan_last5)
  ON tax_declarations TO acube_app;

-- 2. The default statutory rules, re-seeded with the threshold.
DELETE FROM app.statutory_rule_defaults;
-- SEED BEGIN: generated by `go test ./internal/payroll/statutory -run TestDefaultsSeed -update` (do not edit by hand).
INSERT INTO app.statutory_rule_defaults (family, effective_from, rule, source_ref, tag, alternative) VALUES
  ('bonus', '2025-11-21', '{"maxPercent": "20.00", "minPercent": "8.33", "calculationFloor": "7000.00", "eligibleWageLimit": "21000.00"}', 'Code on Wages ss.26, 31; S.O. 4710(E) and 4711(E), 25 Aug 2026 (central sphere; secondary)', 'S', NULL),
  ('esi', '2025-11-21', '{"ceiling": "21000.00", "lowDailyWage": "176.00", "disabledCeiling": "25000.00", "employeePercent": "0.75", "employerPercent": "3.25"}', 'ESI rates from 1 Jul 2019; ceiling 21,000 (25,000 for persons with disability), re-notified under the Code (S.O. 6339(E), read on an unofficial host); contributions on actual wages, each share rounded up to the rupee (SS (Central) Rules 2026 r.19(1)); covered to the contribution period''s end after a rise above the ceiling (S.O. 2351(E), 8 May 2026); no employee share at an average daily wage up to 176 (S.O. 6338(E) citing the 1950 Rules r.52, G.S.R. 638(E) of 2019; Z-21)', 'C', 'the rule S.O. 6338(E) cites for the low daily wage was not readable in its text; rule 52 and 176 come from secondary sources'),
  ('gratuity', '2025-11-21', '{"ceiling": "2000000.00", "divisor": 26, "minYears": 5, "taxFreeCap": "2000000.00", "daysPerYear": 15, "fixedTermMinYears": 1}', 'Code on Social Security 2020 s.53(1)-(3), in force 21 Nov 2025 (S.O. 5319(E)); fixed-term one year: Social Security (Central) Rules 2026 r.33(1)(a), G.S.R. 344(E); ceiling 20 lakh: S.O. 1420(E) of 29 Mar 2018 carried over by s.164(2)(a), gazette original not read; tax-free 20 lakh (old s.10(10)(iii))', 'S', NULL),
  ('lwf:KA', '2025-01-10', '{"months": [12], "employee": "50.00", "employer": "100.00"}', 'Karnataka LWF (Amendment) Act 2024, Gazette 10 Jan 2025 (secondary)', 'S', NULL),
  ('lwf:MH', '2025-01-01', '{"months": [6, 12], "employee": "25.00", "employer": "75.00"}', 'Maharashtra LWF, half-yearly (secondary)', 'S', NULL),
  ('lwf:TN', '2022-12-02', '{"months": [12], "employee": "20.00", "employer": "40.00"}', 'TN LWF (Amendment) Act 2021, G.O.(Ms) No. 161 (secondary)', 'C', 'labour.tn.gov.in shows employee 10, employer 20 (G.O. Ms. No. 16, 2015)'),
  ('lwf:TS', '2025-01-01', '{"months": [12], "employee": "2.00", "employer": "5.00"}', 'Telangana LWF (secondary)', 'S', NULL),
  ('no_pan', '2026-04-01', '{"percent": "20.00"}', 'Income-tax Act 2025 s.397(2)(b)(i), read: the highest of the rate in the provision, the rates in force and 20%; Rule 162(3)(c), read: the same while a PAN is inoperative. Nil below the taxable limit and no cess at 20% come only from CBDT Circular 08/2013 para 4.8.1 under the 1961 Act, not re-issued under the 2025 Act (none found)', 'C', 's.397(2) has no salary carve-out: without a current circular, 20% could apply below the taxable limit'),
  ('pf', '2025-11-21', '{"ceiling": "15000.00", "epsPercent": "8.33", "edliPercent": "0.50", "adminMinimum": "500.00", "adminPercent": "0.50", "govtEpsCeiling": "15000.00", "employeePercent": "12.00", "employerPercent": "12.00", "deferredPensionAge": 60, "higherPensionExtraPercent": "1.16"}', 'Code on Social Security, 2020 in force (PIB factsheet 22 Nov 2025); ceiling 15,000 and rates unchanged (secondary); an EPS-1995 higher-pension member''s employer EPS 9.49% above 15,000 and deferral to 60 (EPS 1995, not read; Z-21c)', 'S', NULL),
  ('pf', '2026-09-17', '{"ceiling": "25000.00", "epsPercent": "8.33", "edliPercent": "0.50", "adminMinimum": "500.00", "adminPercent": "0.50", "govtEpsCeiling": "15000.00", "employeePercent": "12.00", "employerPercent": "12.00", "deferredPensionAge": 60, "higherPensionExtraPercent": "1.16"}', 'S.O. 5109(E), Gazette 17 Sep 2026 (read official 2026-12-16): wage ceiling 25,000 for EPF, EPS and EDLI; September 2026 split by calendar days (EPFO FAQ Q7); EPS 8.33% rounded to the rupee (EPS 2026 para 4(3)); Central Government 1.16% on 15,000 (G.S.R. 890(E)); an EPS-1995 higher-pension member''s employer EPS 9.49% on wages above 15,000 (EPS 2026 para 4(2) second proviso, G.S.R. 527(E), read); a member who defers the pension contributes to 60 (para 12(9)); EPF on higher wages by joint option (EPF Scheme 2026 para 9(4), G.S.R. 525(E), read); provisional, CA to confirm', 'C', 'EPS 2026 para 4(2)''s 9.49% may be read as on the whole wage of a higher-pension member, not 8.33% up to 15,000 and 9.49% above it'),
  ('pt:GJ', '2022-04-01', '{"bands": [{"tax": "200.00", "above": "12000.00"}], "exempt": [], "exemptAge": 0, "halfYearly": false}', 'Gujarat Commercial Tax rate schedule (commercialtax.gujarat.gov.in, read 2026-12-14)', 'P', NULL),
  ('pt:KA', '2025-04-01', '{"bands": [{"tax": "200.00", "above": "24999.99", "february": "300.00"}], "exempt": [], "exemptAge": 65, "halfYearly": false}', 'Karnataka Act No. 33 of 2025', 'C', 'threshold given as below 25,000 or up to 24,999; equal for whole rupees'),
  ('pt:MH', '2023-04-01', '{"bands": [{"tax": "175.00", "above": "7500.00"}, {"tax": "200.00", "above": "10000.00", "february": "300.00"}], "women": [{"tax": "200.00", "above": "25000.00", "february": "300.00"}], "exempt": ["armed_forces", "disability", "disability_guardian"], "exemptAge": 65, "halfYearly": false}', 'MahaGST rate schedule, Profession Tax Act 1975', 'P', NULL),
  ('pt:TN-CHENNAI', '2024-10-01', '{"bands": [{"tax": "180.00", "above": "21000.00"}, {"tax": "425.00", "above": "30000.00"}, {"tax": "930.00", "above": "45000.00"}, {"tax": "1025.00", "above": "60000.00"}, {"tax": "1250.00", "above": "75000.00"}], "exempt": [], "exemptAge": 0, "halfYearly": true}', 'Greater Chennai Corporation revenue department page, half-year II/2024-25 table (chennaicorporation.gov.in, read 2026-12-14)', 'P', NULL),
  ('pt:TS', '2025-04-01', '{"bands": [{"tax": "150.00", "above": "15000.00"}, {"tax": "200.00", "above": "20000.00"}], "exempt": ["disability"], "exemptAge": 0, "halfYearly": false}', 'Telangana Tax on Professions Act, First Schedule (tgct.gov.in, read 2026-12-14; no date of effect shown)', 'P', NULL),
  ('pt:WB', '2026-10-01', '{"bands": [{"tax": "100.00", "above": "20000.00"}, {"tax": "140.00", "above": "30000.00"}, {"tax": "170.00", "above": "50000.00"}, {"tax": "208.00", "above": "100000.00"}], "exempt": [], "exemptAge": 0, "halfYearly": false}', 'WB Finance Act 2026 s.3(2A) (Gazette, read); Schedule Part A Sl. 1 read on wbxpress, notification 1407-F.T. of 18 Aug 2026', 'C', 'the notification is also cited as 1607-F.T. of 16 Sep 2026; the Schedule was not read on an official host'),
  ('tax', '2026-04-01', '{"new": {"slabs": [{"above": "0.00", "percent": "0.00"}, {"above": "400000.00", "percent": "5.00"}, {"above": "800000.00", "percent": "10.00"}, {"above": "1200000.00", "percent": "15.00"}, {"above": "1600000.00", "percent": "20.00"}, {"above": "2000000.00", "percent": "25.00"}, {"above": "2400000.00", "percent": "30.00"}], "rebateMax": "60000.00", "rebateLimit": "1200000.00", "rebateMarginal": true, "allowsDeductions": false, "standardDeduction": "75000.00", "surchargeCapPercent": "25.00", "allowsProfessionalTax": false}, "old": {"slabs": [{"above": "0.00", "percent": "0.00"}, {"above": "250000.00", "percent": "5.00"}, {"above": "500000.00", "percent": "20.00"}, {"above": "1000000.00", "percent": "30.00"}], "rebateMax": "12500.00", "rebateLimit": "500000.00", "seniorSlabs": [{"above": "0.00", "percent": "0.00"}, {"above": "300000.00", "percent": "5.00"}, {"above": "500000.00", "percent": "20.00"}, {"above": "1000000.00", "percent": "30.00"}], "rebateMarginal": false, "allowsDeductions": true, "superSeniorSlabs": [{"above": "0.00", "percent": "0.00"}, {"above": "500000.00", "percent": "20.00"}, {"above": "1000000.00", "percent": "30.00"}], "standardDeduction": "50000.00", "surchargeCapPercent": "0.00", "allowsProfessionalTax": true}, "cap80c": "150000.00", "capNps": "50000.00", "cap80dd": "75000.00", "cap80ddb": "40000.00", "surcharge": [{"above": "5000000.00", "percent": "10.00"}, {"above": "10000000.00", "percent": "15.00"}, {"above": "20000000.00", "percent": "25.00"}, {"above": "50000000.00", "percent": "37.00"}], "cap80dSelf": "25000.00", "capHomeLoan": "200000.00", "cessPercent": "4.00", "cap80dSenior": "50000.00", "cap80ddSevere": "125000.00", "cap80gPercent": "10.00", "cap80ddbSenior": "100000.00", "landlordPanAbove": "100000.00", "capSeniorInterest": "50000.00", "capSavingsInterest": "10000.00"}', 'Income-tax Act 2025 (s.392 TDS, s.202 new regime); Finance Bill 2026 First Schedule (cess, surcharge, old slabs); new-regime slabs, standard deduction and rebate (secondary); old-regime deductions ss.124(3), 126-129, 133, 153 read on incometaxindia.gov.in 2026-12-20 (Z-21; the site''s text may predate Finance Act 2026); the landlord''s PAN above 1,00,000 rent a year: Income-tax Rules 2026 rule 205, Table Sl. 1 (read; Z-21e)', 'S', NULL);
-- SEED END

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00127 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- The defaults keep the threshold (00122's Down drops the table).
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
REVOKE INSERT (landlord_address, landlord_relation, landlord_pan_ciphertext, landlord_pan_last5, lender_address, lender_pan_ciphertext, lender_pan_last5),
  UPDATE (landlord_address, landlord_relation, landlord_pan_ciphertext, landlord_pan_last5, lender_address, lender_pan_ciphertext, lender_pan_last5)
  ON tax_declarations FROM acube_app;
ALTER TABLE tax_declaration_submissions
  DROP COLUMN landlord_address, DROP COLUMN landlord_relation, DROP COLUMN landlord_pan_ciphertext, DROP COLUMN landlord_pan_last5,
  DROP COLUMN lender_address, DROP COLUMN lender_pan_ciphertext, DROP COLUMN lender_pan_last5;
ALTER TABLE tax_declarations
  DROP COLUMN landlord_address, DROP COLUMN landlord_relation, DROP COLUMN landlord_pan_ciphertext, DROP COLUMN landlord_pan_last5,
  DROP COLUMN lender_address, DROP COLUMN lender_pan_ciphertext, DROP COLUMN lender_pan_last5;
