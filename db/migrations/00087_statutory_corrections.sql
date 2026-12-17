-- +goose Up
-- IMP-191 (research 2026-12-17, .project/research/STATUTORY_OUTPUT_FORMATS_2026-12-17.md, E1 to F6):
-- corrections to the payroll engine and the statutory outputs. Every value here is a provisional
-- default with its source (owner decision 2026-12-12); nothing is a compliance claim.
-- 1. employee_statutory_numbers: whether the employee is in the Employees' Pension Scheme (E1). A PF
--    member is in EPS unless payroll records otherwise: joined_above_ceiling (first joined EPF on or
--    after 1 Sep 2014 with pay above the ceiling then: EPS para 6(a) as amended by G.S.R. 609(E) of 22
--    Aug 2014, secondary text; under EPS 2026 a joiner above Rs 25,000, G.S.R. 847(E) para 7(1)(iii), which also
--    brought into EPS from 17 Sep 2026 a non-member whose wages that day were at or below Rs 25,000) with the
--    date of first joining, or other. A row may now hold only that.
--    Written by the API with employees.bank.manage in scope (as the numbers), audited as
--    employee.eps_membership_set. app.payroll_employee_eps_non_members gives payroll the non-members.
-- 2. statutory_output_settings (area statutory_outputs, IMP-152: versioned, lockable): the EPS age
--    limit (58: EPFO's revamped ECR circular of 26 Sep 2025, secondary extracts; the EPS paragraph not read), the
--    cutoff of the joined_above_ceiling ground (1 Sep 2014), and the professional tax statement's
--    period (P1: by the month's tax, quarterly at or below Rs 5,000, Karnataka s.6A(1)). A new version
--    records them with the area's new source; runs approved before keep their version (a version
--    without these keys reads as the defaults).
-- 3. payroll_run_lines: the line's EPS and EDLI wages (E1, E3), so the ECR prints what the run
--    charged; a line approved before has none (null) and the outputs fall back to what they printed.
-- 4. app.payroll_input_marks: the EPS membership and the age limit are inputs of a run.
-- 5. Audit actions.

INSERT INTO app.application_audit_actions (action) VALUES ('employee.eps_membership_set'), ('payroll_run.esi_upload_exported');

-- 1.
ALTER TABLE employee_statutory_numbers
  ADD COLUMN eps_member boolean NOT NULL DEFAULT true,
  ADD COLUMN eps_exclusion text CONSTRAINT statutory_numbers_eps_exclusion CHECK (eps_exclusion IN ('joined_above_ceiling', 'other')),
  ADD COLUMN epf_first_joined_on date,
  ADD CONSTRAINT statutory_numbers_eps_reason CHECK (eps_member = (eps_exclusion IS NULL)),
  ADD CONSTRAINT statutory_numbers_eps_joined CHECK (eps_exclusion IS DISTINCT FROM 'joined_above_ceiling' OR epf_first_joined_on IS NOT NULL),
  DROP CONSTRAINT statutory_numbers_some,
  ADD CONSTRAINT statutory_numbers_some CHECK (uan IS NOT NULL OR esi_ip_number IS NOT NULL OR NOT eps_member);
COMMENT ON TABLE employee_statutory_numbers IS 'Per employee: the UAN and the ESI insurance (IP) number printed on the ECR and the ESI register (IMP-178), and whether the employee is outside the pension scheme (IMP-191). Formats checked, not verified; no row when none is recorded.';
COMMENT ON COLUMN employee_statutory_numbers.eps_member IS 'Whether the PF member is in the Employees'' Pension Scheme (IMP-191, E1); true unless payroll records a reason. Outside it, the whole employer share goes to EPF. Provisional.';
COMMENT ON COLUMN employee_statutory_numbers.eps_exclusion IS 'Why the employee is outside EPS: joined_above_ceiling (first joined EPF on or after the cutoff with pay above the ceiling then, EPS para 6(a) as amended by G.S.R. 609(E) of 22 Aug 2014, secondary text; under EPS 2026 above Rs 25,000, G.S.R. 847(E) para 7(1)(iii)) or other; null for a member.';
COMMENT ON COLUMN employee_statutory_numbers.epf_first_joined_on IS 'The date the employee first joined EPF (any employer); required for joined_above_ceiling, on or after the cutoff setting.';
GRANT UPDATE (eps_member, eps_exclusion, epf_first_joined_on) ON employee_statutory_numbers TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.payroll_employee_eps_non_members(p_employees uuid[])
RETURNS TABLE (employee_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT x.employee_id FROM public.employee_statutory_numbers x
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND x.tenant_id = app.current_tenant_id() AND x.employee_id = ANY (p_employees) AND NOT x.eps_member
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_employee_eps_non_members(uuid[]) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.payroll_employee_eps_non_members(uuid[]) TO acube_app;
COMMENT ON FUNCTION app.payroll_employee_eps_non_members(uuid[]) IS 'The given employees recorded as outside the pension scheme, for the payroll run (IMP-191): all-branch run readers only, the bound company only; no number is returned.';

-- 2.
ALTER TABLE statutory_output_settings
  ADD COLUMN eps_age_limit smallint NOT NULL DEFAULT 58 CONSTRAINT statutory_output_eps_age CHECK (eps_age_limit BETWEEN 50 AND 70),
  ADD COLUMN eps_new_member_cutoff date NOT NULL DEFAULT '2014-09-01',
  ADD COLUMN pt_statement_frequency text NOT NULL DEFAULT 'by_amount'
    CONSTRAINT statutory_output_pt_frequency CHECK (pt_statement_frequency IN ('by_amount', 'monthly', 'quarterly')),
  ADD COLUMN pt_quarterly_threshold numeric(12, 2) NOT NULL DEFAULT 5000
    CONSTRAINT statutory_output_pt_threshold CHECK (pt_quarterly_threshold BETWEEN 0 AND 1000000);
COMMENT ON COLUMN statutory_output_settings.eps_age_limit IS 'The age from which no EPS contribution is made (IMP-191, E1): from the wage month whose first day is on or after the birthday, the whole employer share goes to EPF. 58 (EPFO revamped ECR circular of 26 Sep 2025, secondary extracts; the EPS paragraph not read). Provisional; deferred pension is not offered.';
COMMENT ON COLUMN statutory_output_settings.eps_new_member_cutoff IS 'The date from which a new EPF member with pay above the ceiling may be recorded as outside EPS (joined_above_ceiling): 1 Sep 2014 (G.S.R. 609(E) of 22 Aug 2014, secondary text). Provisional.';
COMMENT ON COLUMN statutory_output_settings.pt_statement_frequency IS 'The professional tax statement''s period on the register (IMP-191, P1): by_amount (quarterly where the month''s tax is at or below the threshold, else monthly; Karnataka s.6A(1)), monthly or quarterly. Provisional.';
COMMENT ON COLUMN statutory_output_settings.pt_quarterly_threshold IS 'For by_amount: the month''s professional tax at or below which the statement is quarterly, in rupees (Rs 5,000, Karnataka s.6A(1), consolidated text on an unofficial host). Provisional.';
GRANT UPDATE (eps_age_limit, eps_new_member_cutoff, pt_statement_frequency, pt_quarterly_threshold) ON statutory_output_settings TO acube_app;

-- The cutoff for the API's check of a joined_above_ceiling record: the settings row is for payroll
-- readers, the check is made by whoever records the membership (employees.bank.manage in scope).
-- +goose StatementBegin
CREATE FUNCTION app.eps_new_member_cutoff() RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.eps_new_member_cutoff FROM public.statutory_output_settings s
   WHERE s.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.eps_new_member_cutoff() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.eps_new_member_cutoff() TO acube_app;
COMMENT ON FUNCTION app.eps_new_member_cutoff() IS 'The bound company''s EPS new-member cutoff setting (IMP-191), for checking a joined_above_ceiling record.';

UPDATE app.policy_setting_areas SET title = 'Statutory outputs and EPS rules',
  default_source = 'Owner decision 2026-12-16 (F5): NCP half days up; formats from ECR 2.0 and secondary sources. IMP-191: no EPS from 58 '
    || '(EPFO circular 26 Sep 2025, secondary); non-members from 1 Sep 2014 (G.S.R. 609(E), secondary); PT quarterly at or below '
    || 'Rs 5,000 (Karnataka s.6A(1)). Provisional, CA to confirm'
 WHERE key = 'statutory_outputs';
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'statutory_outputs', x.last + 1, x.value,
       greatest(app.company_today(x.id), app.policy_closed_through_of(x.id, 'statutory_outputs') + 1),
       (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'statutory_outputs'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'statutory_outputs') AS value,
               (SELECT max(v.version) FROM public.policy_setting_versions v WHERE v.tenant_id = tn.id AND v.area = 'statutory_outputs') AS last
          FROM public.tenants tn) x
 WHERE x.value IS NOT NULL AND x.last IS NOT NULL;

-- 3.
ALTER TABLE payroll_run_lines
  ADD COLUMN pf_eps_wages numeric(12, 2) CONSTRAINT payroll_run_lines_eps_wages CHECK (pf_eps_wages >= 0 AND pf_eps_wages <= pf_wages),
  ADD COLUMN pf_edli_wages numeric(12, 2) CONSTRAINT payroll_run_lines_edli_wages CHECK (pf_edli_wages >= 0 AND pf_edli_wages <= pf_wages);
COMMENT ON COLUMN payroll_run_lines.pf_eps_wages IS 'The EPS wages of the line (IMP-191): the PF wages up to the ceiling, 0 for a member outside EPS or past the age limit. Null on a line computed before 00087 (the outputs then use the PF wages where EPS was charged, else 0).';
COMMENT ON COLUMN payroll_run_lines.pf_edli_wages IS 'The EDLI wages of the line (IMP-191): the PF wages up to the ceiling. Null on a line computed before 00087 (the outputs then use the PF wages).';
GRANT INSERT (pf_eps_wages, pf_edli_wages) ON payroll_run_lines TO acube_app;

-- 4. As 00059 made it, with the EPS membership in tax_ids (concat_ws drops it when nobody is outside
--    EPS) and the EPS age limit in settings.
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00087 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- app.payroll_input_marks as 00059 made it.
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
         FROM public.employee_pt_exemptions x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people))), 'UTF8')), 'hex'),
    'earlier_pay', encode(sha256(convert_to(coalesce((
      SELECT string_agg(o.id::text, ',' ORDER BY o.id)
        FROM public.payroll_runs o
       WHERE o.tenant_id = r.tenant_id AND o.id <> r.id AND o.status IN ('approved', 'disbursed') AND o.period >= v_year
         AND (r.kind <> 'settlement' OR EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = o.tenant_id AND l.run_id = o.id
                                                  AND l.employee_id = ANY (v_people)))
         AND CASE WHEN r.kind IN ('off_cycle', 'settlement') THEN o.period <= r.period
                  ELSE o.period < r.period OR (o.period = r.period AND o.kind = 'off_cycle') END), ''), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(coalesce((
      SELECT concat_ws('|', s.payable_days_basis, s.pf_enabled, s.esi_enabled, s.pt_code, s.lwf_state, s.default_regime)
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''), 'UTF8')), 'hex'),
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
REVOKE INSERT (pf_eps_wages, pf_edli_wages) ON payroll_run_lines FROM acube_app;
ALTER TABLE payroll_run_lines DROP COLUMN pf_eps_wages, DROP COLUMN pf_edli_wages;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions v WHERE v.area = 'statutory_outputs' AND v.value ? 'eps_age_limit';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
UPDATE app.policy_setting_areas SET title = 'Statutory outputs',
  default_source = 'Owner decision 2026-12-16 (item 25, F5): NCP half days rounded up; formats from EPFO''s ECR 2.0 and secondary sources; provisional, CA to confirm'
 WHERE key = 'statutory_outputs';
ALTER TABLE statutory_output_settings DROP COLUMN eps_age_limit, DROP COLUMN eps_new_member_cutoff, DROP COLUMN pt_statement_frequency,
  DROP COLUMN pt_quarterly_threshold;
DROP FUNCTION app.eps_new_member_cutoff();
DROP FUNCTION app.payroll_employee_eps_non_members(uuid[]);
DELETE FROM employee_statutory_numbers WHERE uan IS NULL AND esi_ip_number IS NULL;
ALTER TABLE employee_statutory_numbers DROP CONSTRAINT statutory_numbers_some,
  DROP COLUMN epf_first_joined_on, DROP COLUMN eps_exclusion, DROP COLUMN eps_member,
  ADD CONSTRAINT statutory_numbers_some CHECK (uan IS NOT NULL OR esi_ip_number IS NOT NULL);
DELETE FROM app.application_audit_actions WHERE action IN ('employee.eps_membership_set', 'payroll_run.esi_upload_exported');
