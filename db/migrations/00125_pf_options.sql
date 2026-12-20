-- Z-21c (KL-163, KL-179 part; owner decision D-10, 2026-12-20): a PF member's options, recorded by payroll
-- with the EPS membership (employees.bank.manage in scope; migration 00085's policies), audited by the API as
-- employee.pf_options_set. Research: .project/research/Z21_STATUTORY_RESEARCH_2026-12-20.md sections B and C.
-- 1. pf_higher_wages: EPF on wages above the ceiling by the employee alone (EPF Scheme 2026 para 19,
--    G.S.R. 525(E): the employer need not match; admin charges on them) or jointly (para 9(4): the
--    employer's share above the ceiling to EPF, EPS para 4(1)); none by default.
-- 2. eps_higher_pension: an EPS-1995 member found eligible for the higher pension (EPS 2026 para 4(2),
--    second proviso): EPS on the whole wage with 1.16% more above 15,000; joint and in EPS only. EPS 2026
--    offers no new enrolment, so it is for existing cases only.
-- 3. eps_deferred: the member defers the pension and contributes to EPS past the age limit, to the PF
--    rule's deferred pension age (60, para 12(9)); in EPS only.
-- 4. app.payroll_employee_pf_options gives payroll the members with an option; the options are run
--    inputs (tax_ids, named only when chosen). A run line may carry eps_check (a joiner above the ceiling
--    recorded in EPS, for payroll to check: EPS 2026 para 7(1)(i)).
-- 5. The statutory rule defaults are re-seeded: the PF rule gains higherPensionExtraPercent (1.16) and
--    deferredPensionAge (60), tag C for the 2026 version (the 9.49% reading). Generated block below
--    (TestDefaultsSeed reads it; it moved here from 00124).

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('employee.pf_options_set');

-- 1 to 3.
ALTER TABLE employee_statutory_numbers
  ADD COLUMN pf_higher_wages text NOT NULL DEFAULT 'none'
    CONSTRAINT statutory_numbers_pf_higher CHECK (pf_higher_wages IN ('none', 'employee', 'joint')),
  ADD COLUMN eps_higher_pension boolean NOT NULL DEFAULT false,
  ADD COLUMN eps_deferred boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT statutory_numbers_higher_pension CHECK (NOT eps_higher_pension OR (pf_higher_wages = 'joint' AND eps_member)),
  ADD CONSTRAINT statutory_numbers_deferred CHECK (NOT eps_deferred OR eps_member),
  DROP CONSTRAINT statutory_numbers_some,
  ADD CONSTRAINT statutory_numbers_some
    CHECK (uan IS NOT NULL OR esi_ip_number IS NOT NULL OR NOT eps_member OR pf_higher_wages <> 'none' OR eps_deferred);
COMMENT ON COLUMN employee_statutory_numbers.pf_higher_wages IS 'EPF on wages above the ceiling (Z-21c): none; employee (EPF Scheme 2026 para 19: the employee alone, admin charges on them); joint (para 9(4): both shares on the full wages, EPS and EDLI on the ceiling). Provisional, CA to confirm.';
COMMENT ON COLUMN employee_statutory_numbers.eps_higher_pension IS 'An EPS-1995 higher-pension member (Z-21c; EPS 2026 para 4(2) second proviso): employer EPS on the whole wage, 1.16% more above 15,000 (the PF rule). Joint and in EPS only; existing cases only. Provisional.';
COMMENT ON COLUMN employee_statutory_numbers.eps_deferred IS 'The member defers the pension and contributes to EPS to the PF rule''s deferred pension age (60; EPS 2026 para 12(9)), past the EPS age limit (Z-21c). In EPS only. Provisional.';
GRANT INSERT (pf_higher_wages, eps_higher_pension, eps_deferred), UPDATE (pf_higher_wages, eps_higher_pension, eps_deferred)
  ON employee_statutory_numbers TO acube_app;

-- 4.
ALTER TABLE payroll_run_lines DROP CONSTRAINT payroll_run_lines_flags_check,
  ADD CONSTRAINT payroll_run_lines_flags_check CHECK (flags <@ ARRAY['joiner', 'leaver', 'lop', 'held', 'no_pan', 'loan_short', 'eps_enrol', 'eps_check']);
-- +goose StatementBegin
CREATE FUNCTION app.payroll_employee_pf_options(p_employees uuid[])
RETURNS TABLE (employee_id uuid, pf_higher_wages text, eps_higher_pension boolean, eps_deferred boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT x.employee_id, x.pf_higher_wages, x.eps_higher_pension, x.eps_deferred FROM public.employee_statutory_numbers x
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND x.tenant_id = app.current_tenant_id() AND x.employee_id = ANY (p_employees)
     AND (x.pf_higher_wages <> 'none' OR x.eps_higher_pension OR x.eps_deferred)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_employee_pf_options(uuid[]) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.payroll_employee_pf_options(uuid[]) TO acube_app;
COMMENT ON FUNCTION app.payroll_employee_pf_options(uuid[]) IS 'The given employees'' PF options (Z-21c), for the payroll run: all-branch run readers only, the bound company only; no number is returned.';

-- As 00090 made it, with the PF options in tax_ids.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_input_marks(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
  v_last date;
  v_year date;
  v_people uuid[];
  v_marks jsonb;
  v_case public.exit_cases;
BEGIN
  IF NOT (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve')) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND tenant_id = app.current_tenant_id();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_last := (r.period + interval '1 month - 1 day')::date;
  v_year := make_date(extract(year FROM r.period - interval '3 months')::int, 4, 1);
  IF r.kind = 'off_cycle' THEN
    SELECT array_agg(DISTINCT v.employee_id) INTO v_people FROM public.payroll_run_variable v
     WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id AND NOT app.joiner_never_joined(v.employee_id);
  ELSIF r.kind = 'settlement' THEN
    SELECT * INTO v_case FROM public.exit_cases c WHERE c.tenant_id = r.tenant_id AND c.id = r.exit_case_id;
    v_people := ARRAY[v_case.employee_id];
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period)
       AND NOT app.joiner_never_joined(e.id); -- IMP-121: paid once HR confirms the joining
  END IF;
  v_people := coalesce(v_people, '{}');
  v_marks := jsonb_build_object(
    'people', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', e.id, e.joining_date, e.exit_date, e.birth_date, e.gender), ',' ORDER BY e.id)
        FROM public.employees e WHERE e.tenant_id = r.tenant_id AND e.id = ANY (v_people)), ''), 'UTF8')), 'hex'),
    'salaries', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', s.id, s.employee_id, s.effective_from, s.annual_ctc, s.structure_id), ',' ORDER BY s.id)
         FROM public.employee_salaries s WHERE s.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last),
      (SELECT string_agg(concat_ws('|', l.id, l.salary_id, l.component_id, l.monthly_amount, c.code, c.name, c.kind, c.wage_class, c.taxable), ','
                         ORDER BY l.id)
         FROM public.employee_salary_lines l JOIN public.employee_salaries s ON s.tenant_id = l.tenant_id AND s.id = l.salary_id
         JOIN public.salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
        WHERE l.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last)), 'UTF8')), 'hex'),
    'leave', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', u.employee_id, u.request_id, u.day, u.tenths), ',' ORDER BY u.employee_id, u.day, u.request_id)
        FROM app.payroll_unpaid_leave(v_people, r.period, v_last) u), ''), 'UTF8')), 'hex'),
    'bank', encode(sha256(convert_to(coalesce((
      SELECT string_agg(DISTINCT b.employee_id::text, ',' ORDER BY b.employee_id::text)
        FROM public.employee_bank_accounts b WHERE b.tenant_id = r.tenant_id AND b.employee_id = ANY (v_people) AND b.is_primary), ''), 'UTF8')), 'hex'),
    'tax_ids', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', x.employee_id, x.pan_last5, x.pan_status), ',' ORDER BY x.employee_id)
         FROM public.employee_tax_ids x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people)),
      (SELECT string_agg(concat_ws('|', x.employee_id, x.class), ',' ORDER BY x.employee_id)
         FROM public.employee_pt_exemptions x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people)),
      -- IMP-191: who is outside EPS. Z-21c: and the PF options, named only when chosen, so a record
      -- without one keeps the fingerprint 00090 gave it.
      (SELECT string_agg(concat_ws('|', 'eps', x.employee_id, x.eps_exclusion, x.epf_first_joined_on, nullif(x.pf_higher_wages, 'none'),
                                   CASE WHEN x.eps_higher_pension THEN 'higher_pension' END, CASE WHEN x.eps_deferred THEN 'deferred' END),
                         ',' ORDER BY x.employee_id)
         FROM public.employee_statutory_numbers x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people)
          AND (NOT x.eps_member OR x.pf_higher_wages <> 'none' OR x.eps_deferred))), 'UTF8')), 'hex'),
    'earlier_pay', encode(sha256(convert_to(coalesce((
      SELECT string_agg(o.id::text, ',' ORDER BY o.id)
        FROM public.payroll_runs o
       WHERE o.tenant_id = r.tenant_id AND o.id <> r.id AND o.status IN ('approved', 'disbursed') AND o.period >= v_year
         AND (r.kind <> 'settlement' OR EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = o.tenant_id AND l.run_id = o.id
                                                  AND l.employee_id = ANY (v_people)))
         AND CASE WHEN r.kind IN ('off_cycle', 'settlement') THEN o.period <= r.period
                  ELSE o.period < r.period OR (o.period = r.period AND o.kind = 'off_cycle') END), ''), 'UTF8')), 'hex'),
    -- IMP-191: and the EPS age limit (the engine's rules changed with it, so a run computed before
    -- shows its inputs changed once).
    -- (outside the payroll settings row, so it counts even for a company without one).
    'settings', encode(sha256(convert_to(concat_ws('|', coalesce((
      SELECT concat_ws('|', s.payable_days_basis, s.pf_enabled, s.esi_enabled, s.pt_code, s.lwf_state, s.default_regime)
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''),
      (SELECT 'eps_age:' || o.eps_age_limit FROM public.statutory_output_settings o WHERE o.tenant_id = r.tenant_id),
      -- IMP-187: and the PF wage ceiling and its date (the engine's rules change with them).
      (SELECT 'pf_ceiling:' || o.pf_wage_ceiling || '@' || o.pf_wage_ceiling_from FROM public.statutory_output_settings o
        WHERE o.tenant_id = r.tenant_id)), 'UTF8')), 'hex'),
    -- IMP-105: the tax year's submissions (append-only, so a new one changes the set). IMP-137:
    -- once proofs are due before the month ends, the due date and the proofs' states too (concat_ws
    -- drops the part before then, so the fingerprint is the one 00046 gave).
    'declarations', encode(sha256(convert_to(concat_ws(';', coalesce((
      SELECT string_agg(d.id::text, ',' ORDER BY d.id)
        FROM public.tax_declaration_submissions d
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''),
      (SELECT concat_ws('|', 'proofs_due', w.proofs_due, (
          SELECT string_agg(concat_ws('|', p.id, p.status, p.verified_amount, p.version), ',' ORDER BY p.id)
            FROM public.tax_proofs p
           WHERE p.tenant_id = r.tenant_id AND p.employee_id = ANY (v_people) AND p.tax_year = w.tax_year))
         FROM public.tax_declaration_windows w
        WHERE w.tenant_id = r.tenant_id AND w.tax_year = extract(year FROM v_year)::int AND w.proofs_due < v_last)), 'UTF8')), 'hex'),
    -- IMP-108: approved loans of the run's people (a decision or a settlement changes it), and
    -- their recoveries in other approved or paid runs.
    'loans', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', o.id, o.decided_at, o.settle_requested_at), ',' ORDER BY o.id)
         FROM public.employee_loans o WHERE o.tenant_id = r.tenant_id AND o.employee_id = ANY (v_people) AND o.status = 'approved'),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_loan_recoveries x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'),
    -- IMP-112: the people's verified claims up to the month's end, and their payments in other
    -- approved or paid runs.
    'claims', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', c.id, c.verified_at), ',' ORDER BY c.id)
         FROM public.reimbursement_claims c WHERE c.tenant_id = r.tenant_id AND c.employee_id = ANY (v_people)
          AND c.status = 'verified' AND c.expense_date <= v_last),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_claim_payments x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'));
  IF r.kind <> 'settlement' THEN
    RETURN v_marks;
  END IF;
  -- IMP-125: a settlement also reads the exit's terms (folded into people), the leaver's leave of
  -- the LWD's year and the working calendar for the due dates (into leave), and the exit settings
  -- (into settings). Folded so the reported categories stay the same.
  RETURN v_marks || jsonb_build_object(
    'people', encode(sha256(convert_to(concat_ws('|', v_marks->>'people', v_case.separation_type, v_case.final_lwd, v_case.policy_lwd,
      v_case.notice_days, v_case.shortfall_days, v_case.waived_days, v_case.recovery_consent, v_case.prior_status, v_case.accepted_at), 'UTF8')), 'hex'),
    'leave', encode(sha256(convert_to(concat_ws(';', v_marks->>'leave',
      (SELECT string_agg(concat_ws('|', t.id, t.code, t.annual_days), ',' ORDER BY t.id) FROM public.leave_types t WHERE t.tenant_id = r.tenant_id),
      (SELECT string_agg(concat_ws('|', a.id, a.leave_type_id, a.days), ',' ORDER BY a.id) FROM public.leave_adjustments a
        WHERE a.tenant_id = r.tenant_id AND a.employee_id = ANY (v_people) AND a.year = extract(year FROM v_case.final_lwd)::int),
      (SELECT string_agg(concat_ws('|', q.id, q.leave_type_id, q.status, q.days), ',' ORDER BY q.id) FROM public.leave_requests q
        WHERE q.tenant_id = r.tenant_id AND q.employee_id = ANY (v_people) AND extract(year FROM q.start_date) = extract(year FROM v_case.final_lwd)),
      (SELECT array_to_string(s.weekly_off_days, ',') FROM public.leave_settings s WHERE s.tenant_id = r.tenant_id),
      (SELECT string_agg(concat_ws('|', h.id, h.holiday_date, h.holiday_calendar_id, k.status, k.branch_id), ',' ORDER BY h.id)
         FROM public.holidays h JOIN public.holiday_calendars k ON k.tenant_id = h.tenant_id AND k.id = h.holiday_calendar_id
        WHERE h.tenant_id = r.tenant_id AND h.holiday_date BETWEEN v_case.final_lwd AND v_case.final_lwd + 92)), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(concat_ws(';', v_marks->>'settings',
      (SELECT concat_ws('|', x.notice_days_probation, x.notice_days_confirmed, array_to_string(x.notice_recovery_types, ','))
         FROM public.exit_settings x WHERE x.tenant_id = r.tenant_id)), 'UTF8')), 'hex'));
END
$$;
-- +goose StatementEnd

-- 5.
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
  ('tax', '2026-04-01', '{"new": {"slabs": [{"above": "0.00", "percent": "0.00"}, {"above": "400000.00", "percent": "5.00"}, {"above": "800000.00", "percent": "10.00"}, {"above": "1200000.00", "percent": "15.00"}, {"above": "1600000.00", "percent": "20.00"}, {"above": "2000000.00", "percent": "25.00"}, {"above": "2400000.00", "percent": "30.00"}], "rebateMax": "60000.00", "rebateLimit": "1200000.00", "rebateMarginal": true, "allowsDeductions": false, "standardDeduction": "75000.00", "surchargeCapPercent": "25.00", "allowsProfessionalTax": false}, "old": {"slabs": [{"above": "0.00", "percent": "0.00"}, {"above": "250000.00", "percent": "5.00"}, {"above": "500000.00", "percent": "20.00"}, {"above": "1000000.00", "percent": "30.00"}], "rebateMax": "12500.00", "rebateLimit": "500000.00", "seniorSlabs": [{"above": "0.00", "percent": "0.00"}, {"above": "300000.00", "percent": "5.00"}, {"above": "500000.00", "percent": "20.00"}, {"above": "1000000.00", "percent": "30.00"}], "rebateMarginal": false, "allowsDeductions": true, "superSeniorSlabs": [{"above": "0.00", "percent": "0.00"}, {"above": "500000.00", "percent": "20.00"}, {"above": "1000000.00", "percent": "30.00"}], "standardDeduction": "50000.00", "surchargeCapPercent": "0.00", "allowsProfessionalTax": true}, "cap80c": "150000.00", "capNps": "50000.00", "cap80dd": "75000.00", "cap80ddb": "40000.00", "surcharge": [{"above": "5000000.00", "percent": "10.00"}, {"above": "10000000.00", "percent": "15.00"}, {"above": "20000000.00", "percent": "25.00"}, {"above": "50000000.00", "percent": "37.00"}], "cap80dSelf": "25000.00", "capHomeLoan": "200000.00", "cessPercent": "4.00", "cap80dSenior": "50000.00", "cap80ddSevere": "125000.00", "cap80gPercent": "10.00", "cap80ddbSenior": "100000.00", "capSeniorInterest": "50000.00", "capSavingsInterest": "10000.00"}', 'Income-tax Act 2025 (s.392 TDS, s.202 new regime); Finance Bill 2026 First Schedule (cess, surcharge, old slabs); new-regime slabs, standard deduction and rebate (secondary); old-regime deductions ss.124(3), 126-129, 133, 153 read on incometaxindia.gov.in 2026-12-20 (Z-21; the site''s text may predate Finance Act 2026)', 'S', NULL);
-- SEED END

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00125 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_input_marks(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
  v_last date;
  v_year date;
  v_people uuid[];
  v_marks jsonb;
  v_case public.exit_cases;
BEGIN
  IF NOT (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve')) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND tenant_id = app.current_tenant_id();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_last := (r.period + interval '1 month - 1 day')::date;
  v_year := make_date(extract(year FROM r.period - interval '3 months')::int, 4, 1);
  IF r.kind = 'off_cycle' THEN
    SELECT array_agg(DISTINCT v.employee_id) INTO v_people FROM public.payroll_run_variable v
     WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id AND NOT app.joiner_never_joined(v.employee_id);
  ELSIF r.kind = 'settlement' THEN
    SELECT * INTO v_case FROM public.exit_cases c WHERE c.tenant_id = r.tenant_id AND c.id = r.exit_case_id;
    v_people := ARRAY[v_case.employee_id];
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period)
       AND NOT app.joiner_never_joined(e.id); -- IMP-121: paid once HR confirms the joining
  END IF;
  v_people := coalesce(v_people, '{}');
  v_marks := jsonb_build_object(
    'people', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', e.id, e.joining_date, e.exit_date, e.birth_date, e.gender), ',' ORDER BY e.id)
        FROM public.employees e WHERE e.tenant_id = r.tenant_id AND e.id = ANY (v_people)), ''), 'UTF8')), 'hex'),
    'salaries', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', s.id, s.employee_id, s.effective_from, s.annual_ctc, s.structure_id), ',' ORDER BY s.id)
         FROM public.employee_salaries s WHERE s.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last),
      (SELECT string_agg(concat_ws('|', l.id, l.salary_id, l.component_id, l.monthly_amount, c.code, c.name, c.kind, c.wage_class, c.taxable), ','
                         ORDER BY l.id)
         FROM public.employee_salary_lines l JOIN public.employee_salaries s ON s.tenant_id = l.tenant_id AND s.id = l.salary_id
         JOIN public.salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
        WHERE l.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last)), 'UTF8')), 'hex'),
    'leave', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', u.employee_id, u.request_id, u.day, u.tenths), ',' ORDER BY u.employee_id, u.day, u.request_id)
        FROM app.payroll_unpaid_leave(v_people, r.period, v_last) u), ''), 'UTF8')), 'hex'),
    'bank', encode(sha256(convert_to(coalesce((
      SELECT string_agg(DISTINCT b.employee_id::text, ',' ORDER BY b.employee_id::text)
        FROM public.employee_bank_accounts b WHERE b.tenant_id = r.tenant_id AND b.employee_id = ANY (v_people) AND b.is_primary), ''), 'UTF8')), 'hex'),
    'tax_ids', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', x.employee_id, x.pan_last5, x.pan_status), ',' ORDER BY x.employee_id)
         FROM public.employee_tax_ids x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people)),
      (SELECT string_agg(concat_ws('|', x.employee_id, x.class), ',' ORDER BY x.employee_id)
         FROM public.employee_pt_exemptions x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people)),
      -- IMP-191: who is outside EPS.
      (SELECT string_agg(concat_ws('|', 'eps', x.employee_id, x.eps_exclusion, x.epf_first_joined_on), ',' ORDER BY x.employee_id)
         FROM public.employee_statutory_numbers x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND NOT x.eps_member)), 'UTF8')), 'hex'),
    'earlier_pay', encode(sha256(convert_to(coalesce((
      SELECT string_agg(o.id::text, ',' ORDER BY o.id)
        FROM public.payroll_runs o
       WHERE o.tenant_id = r.tenant_id AND o.id <> r.id AND o.status IN ('approved', 'disbursed') AND o.period >= v_year
         AND (r.kind <> 'settlement' OR EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = o.tenant_id AND l.run_id = o.id
                                                  AND l.employee_id = ANY (v_people)))
         AND CASE WHEN r.kind IN ('off_cycle', 'settlement') THEN o.period <= r.period
                  ELSE o.period < r.period OR (o.period = r.period AND o.kind = 'off_cycle') END), ''), 'UTF8')), 'hex'),
    -- IMP-191: and the EPS age limit (the engine's rules changed with it, so a run computed before
    -- shows its inputs changed once).
    -- (outside the payroll settings row, so it counts even for a company without one).
    'settings', encode(sha256(convert_to(concat_ws('|', coalesce((
      SELECT concat_ws('|', s.payable_days_basis, s.pf_enabled, s.esi_enabled, s.pt_code, s.lwf_state, s.default_regime)
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''),
      (SELECT 'eps_age:' || o.eps_age_limit FROM public.statutory_output_settings o WHERE o.tenant_id = r.tenant_id),
      -- IMP-187: and the PF wage ceiling and its date (the engine's rules change with them).
      (SELECT 'pf_ceiling:' || o.pf_wage_ceiling || '@' || o.pf_wage_ceiling_from FROM public.statutory_output_settings o
        WHERE o.tenant_id = r.tenant_id)), 'UTF8')), 'hex'),
    -- IMP-105: the tax year's submissions (append-only, so a new one changes the set). IMP-137:
    -- once proofs are due before the month ends, the due date and the proofs' states too (concat_ws
    -- drops the part before then, so the fingerprint is the one 00046 gave).
    'declarations', encode(sha256(convert_to(concat_ws(';', coalesce((
      SELECT string_agg(d.id::text, ',' ORDER BY d.id)
        FROM public.tax_declaration_submissions d
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''),
      (SELECT concat_ws('|', 'proofs_due', w.proofs_due, (
          SELECT string_agg(concat_ws('|', p.id, p.status, p.verified_amount, p.version), ',' ORDER BY p.id)
            FROM public.tax_proofs p
           WHERE p.tenant_id = r.tenant_id AND p.employee_id = ANY (v_people) AND p.tax_year = w.tax_year))
         FROM public.tax_declaration_windows w
        WHERE w.tenant_id = r.tenant_id AND w.tax_year = extract(year FROM v_year)::int AND w.proofs_due < v_last)), 'UTF8')), 'hex'),
    -- IMP-108: approved loans of the run's people (a decision or a settlement changes it), and
    -- their recoveries in other approved or paid runs.
    'loans', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', o.id, o.decided_at, o.settle_requested_at), ',' ORDER BY o.id)
         FROM public.employee_loans o WHERE o.tenant_id = r.tenant_id AND o.employee_id = ANY (v_people) AND o.status = 'approved'),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_loan_recoveries x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'),
    -- IMP-112: the people's verified claims up to the month's end, and their payments in other
    -- approved or paid runs.
    'claims', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', c.id, c.verified_at), ',' ORDER BY c.id)
         FROM public.reimbursement_claims c WHERE c.tenant_id = r.tenant_id AND c.employee_id = ANY (v_people)
          AND c.status = 'verified' AND c.expense_date <= v_last),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_claim_payments x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'));
  IF r.kind <> 'settlement' THEN
    RETURN v_marks;
  END IF;
  -- IMP-125: a settlement also reads the exit's terms (folded into people), the leaver's leave of
  -- the LWD's year and the working calendar for the due dates (into leave), and the exit settings
  -- (into settings). Folded so the reported categories stay the same.
  RETURN v_marks || jsonb_build_object(
    'people', encode(sha256(convert_to(concat_ws('|', v_marks->>'people', v_case.separation_type, v_case.final_lwd, v_case.policy_lwd,
      v_case.notice_days, v_case.shortfall_days, v_case.waived_days, v_case.recovery_consent, v_case.prior_status, v_case.accepted_at), 'UTF8')), 'hex'),
    'leave', encode(sha256(convert_to(concat_ws(';', v_marks->>'leave',
      (SELECT string_agg(concat_ws('|', t.id, t.code, t.annual_days), ',' ORDER BY t.id) FROM public.leave_types t WHERE t.tenant_id = r.tenant_id),
      (SELECT string_agg(concat_ws('|', a.id, a.leave_type_id, a.days), ',' ORDER BY a.id) FROM public.leave_adjustments a
        WHERE a.tenant_id = r.tenant_id AND a.employee_id = ANY (v_people) AND a.year = extract(year FROM v_case.final_lwd)::int),
      (SELECT string_agg(concat_ws('|', q.id, q.leave_type_id, q.status, q.days), ',' ORDER BY q.id) FROM public.leave_requests q
        WHERE q.tenant_id = r.tenant_id AND q.employee_id = ANY (v_people) AND extract(year FROM q.start_date) = extract(year FROM v_case.final_lwd)),
      (SELECT array_to_string(s.weekly_off_days, ',') FROM public.leave_settings s WHERE s.tenant_id = r.tenant_id),
      (SELECT string_agg(concat_ws('|', h.id, h.holiday_date, h.holiday_calendar_id, k.status, k.branch_id), ',' ORDER BY h.id)
         FROM public.holidays h JOIN public.holiday_calendars k ON k.tenant_id = h.tenant_id AND k.id = h.holiday_calendar_id
        WHERE h.tenant_id = r.tenant_id AND h.holiday_date BETWEEN v_case.final_lwd AND v_case.final_lwd + 92)), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(concat_ws(';', v_marks->>'settings',
      (SELECT concat_ws('|', x.notice_days_probation, x.notice_days_confirmed, array_to_string(x.notice_recovery_types, ','))
         FROM public.exit_settings x WHERE x.tenant_id = r.tenant_id)), 'UTF8')), 'hex'));
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.payroll_employee_pf_options(uuid[]);
UPDATE payroll_run_lines SET flags = array_remove(flags, 'eps_check') WHERE 'eps_check' = ANY (flags);
ALTER TABLE payroll_run_lines DROP CONSTRAINT payroll_run_lines_flags_check,
  ADD CONSTRAINT payroll_run_lines_flags_check CHECK (flags <@ ARRAY['joiner', 'leaver', 'lop', 'held', 'no_pan', 'loan_short', 'eps_enrol']);
DELETE FROM employee_statutory_numbers WHERE uan IS NULL AND esi_ip_number IS NULL AND eps_member;
ALTER TABLE employee_statutory_numbers
  DROP CONSTRAINT statutory_numbers_some,
  ADD CONSTRAINT statutory_numbers_some CHECK (uan IS NOT NULL OR esi_ip_number IS NOT NULL OR NOT eps_member),
  DROP COLUMN eps_deferred, DROP COLUMN eps_higher_pension, DROP COLUMN pf_higher_wages;
DELETE FROM app.application_audit_actions WHERE action = 'employee.pf_options_set';
-- The defaults keep the new values (00122's Down drops the table).
