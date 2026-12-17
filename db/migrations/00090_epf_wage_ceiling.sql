-- +goose Up
-- IMP-187 (owner decision 2026-12-16 F4, verified 2026-12-16; BR-PAY-001; PAY-001, PAY-009): the EPF,
-- EPS and EDLI wage ceiling of Rs 25,000 from 17 Sep 2026 (S.O. 5109(E), Gazette of India Extraordinary
-- No. 4918, 17 Sep 2026, read official), with the wage month it starts in split by calendar days (EPFO
-- FAQ Q7: 1-16 Sep at Rs 15,000 x16/30, 17-30 Sep at Rs 25,000 x14/30). Every value is a provisional
-- default with its source (owner decision 2026-12-12); nothing here is a compliance claim; the CA confirms.
-- 1. statutory_output_settings (area statutory_outputs, IMP-152: versioned, lockable, payroll-month): the
--    ceiling and the day it applies from. Months before keep the engine's coded versions (Rs 15,000 before
--    17 Sep 2026). A new version per company records them with the area's new source. app.pf_wage_ceiling
--    gives them to any bound user of the company (the run, the settlement and the CTC preview read them).
-- 2. payroll_run_lines: the base of the Central Government's 1.16% EPS contribution (wages up to Rs 15,000,
--    G.S.R. 890(E); kept for reconciliation, never charged) and the parts of a split month (each side's
--    dates, ceiling and EPF wages), written with the line, never changed; null on lines computed before.
--    The flags take eps_enrol (G.S.R. 847(E): a member outside EPS at or below the new ceiling, for HR to
--    enrol) and loan_short (IMP-108's flag, which the check had left out).
-- 3. app.payroll_input_marks: the ceiling and its date are inputs of a run (in settings).

-- 1.
ALTER TABLE statutory_output_settings
  ADD COLUMN pf_wage_ceiling numeric(12, 2) NOT NULL DEFAULT 25000
    CONSTRAINT statutory_output_pf_ceiling CHECK (pf_wage_ceiling BETWEEN 1000 AND 500000 AND pf_wage_ceiling = trunc(pf_wage_ceiling)),
  ADD COLUMN pf_wage_ceiling_from date NOT NULL DEFAULT '2026-09-17'
    CONSTRAINT statutory_output_pf_ceiling_from CHECK (pf_wage_ceiling_from >= '2025-11-21');
COMMENT ON COLUMN statutory_output_settings.pf_wage_ceiling IS 'The EPF, EPS and EDLI wage ceiling a month from pf_wage_ceiling_from, in whole rupees (IMP-187): Rs 25,000 (S.O. 5109(E), Gazette 17 Sep 2026, read official 2026-12-16). EPS is 8.33% of wages up to it, rounded to the rupee (EPS 2026 para 4(3)). A month it starts in is split by calendar days (EPFO FAQ Q7). Provisional; CA to confirm.';
COMMENT ON COLUMN statutory_output_settings.pf_wage_ceiling_from IS 'The day the wage ceiling applies from (17 Sep 2026, the date of publication of S.O. 5109(E)); earlier days keep the engine''s coded versions (Rs 15,000 from 21 Nov 2025). A change must start after the last approved payroll month (the API checks). Provisional.';
GRANT UPDATE (pf_wage_ceiling, pf_wage_ceiling_from) ON statutory_output_settings TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.pf_wage_ceiling(OUT ceiling numeric, OUT effective_from date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.pf_wage_ceiling, s.pf_wage_ceiling_from FROM public.statutory_output_settings s
   WHERE s.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.pf_wage_ceiling() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.pf_wage_ceiling() TO acube_app;
COMMENT ON FUNCTION app.pf_wage_ceiling() IS 'The bound company''s PF wage ceiling setting and the day it applies from (IMP-187), for any bound user: the payroll run, the settlement and the CTC preview compute with it. Null when nobody is bound.';

UPDATE app.policy_setting_areas SET
  default_source = 'Owner decision 2026-12-16 (F4, F5): NCP half days up; ECR 2.0 and secondary formats. EPS stops at 58 (EPFO circular, S); '
    || 'non-members from 1 Sep 2014 (G.S.R. 609(E), S); PT quarterly to Rs 5,000 (KA s.6A(1)); PF ceiling Rs 25,000 from 17 Sep 2026 '
    || '(S.O. 5109(E), P). Provisional, CA to confirm'
 WHERE key = 'statutory_outputs';
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'statutory_outputs', x.last + 1, x.value,
       greatest(app.company_today(x.id), app.policy_closed_through_of(x.id, 'statutory_outputs') + 1),
       (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'statutory_outputs'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'statutory_outputs') AS value,
               (SELECT max(v.version) FROM public.policy_setting_versions v WHERE v.tenant_id = tn.id AND v.area = 'statutory_outputs') AS last
          FROM public.tenants tn) x
 WHERE x.value IS NOT NULL AND x.last IS NOT NULL;

-- 2.
ALTER TABLE payroll_run_lines
  ADD COLUMN pf_eps_govt_wages numeric(12, 2)
    CONSTRAINT payroll_run_lines_eps_govt_wages CHECK (pf_eps_govt_wages >= 0 AND pf_eps_govt_wages <= pf_eps_wages),
  ADD COLUMN pf_ceiling_parts jsonb
    CONSTRAINT payroll_run_lines_ceiling_parts CHECK (jsonb_typeof(pf_ceiling_parts) = 'array' AND jsonb_array_length(pf_ceiling_parts) >= 2),
  DROP CONSTRAINT payroll_run_lines_flags_check,
  ADD CONSTRAINT payroll_run_lines_flags_check CHECK (flags <@ ARRAY['joiner', 'leaver', 'lop', 'held', 'no_pan', 'loan_short', 'eps_enrol']);
COMMENT ON COLUMN payroll_run_lines.pf_eps_govt_wages IS 'The base of the Central Government''s 1.16% EPS contribution on the line (IMP-187): its EPS wages up to Rs 15,000 (G.S.R. 890(E), 15 Oct 2026, effective 17 Sep 2026). For reconciliation only; nothing is charged on it. Null on a line computed before 00090.';
COMMENT ON COLUMN payroll_run_lines.pf_ceiling_parts IS 'The parts of a wage month whose PF wage ceiling changed in it, as the line charged them (IMP-187): [{from, to, ceiling, wages}], the EPF wages of each side, by calendar days (EPFO FAQ Q7). Null when one ceiling covered the month, and on lines computed before 00090.';
GRANT INSERT (pf_eps_govt_wages, pf_ceiling_parts) ON payroll_run_lines TO acube_app;

-- 3. As 00087 made it, with the PF wage ceiling and its date in settings.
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00090 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- app.payroll_input_marks as 00087 made it.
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
      (SELECT 'eps_age:' || o.eps_age_limit FROM public.statutory_output_settings o WHERE o.tenant_id = r.tenant_id)), 'UTF8')), 'hex'),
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
REVOKE INSERT (pf_eps_govt_wages, pf_ceiling_parts) ON payroll_run_lines FROM acube_app;
ALTER TABLE payroll_run_lines DROP CONSTRAINT payroll_run_lines_flags_check,
  ADD CONSTRAINT payroll_run_lines_flags_check CHECK (flags <@ ARRAY['joiner', 'leaver', 'lop', 'held', 'no_pan']) NOT VALID,
  DROP COLUMN pf_ceiling_parts, DROP COLUMN pf_eps_govt_wages;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions v WHERE v.area = 'statutory_outputs' AND v.value ? 'pf_wage_ceiling';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
UPDATE app.policy_setting_areas SET
  default_source = 'Owner decision 2026-12-16 (F5): NCP half days up; formats from ECR 2.0 and secondary sources. IMP-191: no EPS from 58 '
    || '(EPFO circular 26 Sep 2025, secondary); non-members from 1 Sep 2014 (G.S.R. 609(E), secondary); PT quarterly at or below '
    || 'Rs 5,000 (Karnataka s.6A(1)). Provisional, CA to confirm'
 WHERE key = 'statutory_outputs';
DROP FUNCTION app.pf_wage_ceiling();
ALTER TABLE statutory_output_settings DROP COLUMN pf_wage_ceiling_from, DROP COLUMN pf_wage_ceiling;
