-- Migration 00282 (UX-D-021; owner decision D-78 (4), 2026-12-27): voluntary provident fund (VPF).
-- Provisional, for the CA to confirm (BR-PF-VPF; .project/BUSINESS_RULE_DECISIONS.md); no compliance claimed.
--
-- 1. employee_vpf_elections: an employee asks for a percentage of their basic plus DA (the wages-class
--    earnings, uncapped) from 0 (off) to 100, as a pending request, and may cancel it while pending; one
--    pending at a time. Payroll (salary managers for all branches) approves or rejects it with a
--    reason, never their own. An approval starts with the month it is made in, so the next run not yet
--    approved deducts it; at most one approval a tax year (April to March, by the month it starts).
--    Nothing is changed after the decision or deleted. Readers are the employee and payroll's
--    declaration readers, as for loans.
-- 2. payroll_run_lines.pf_voluntary: the month's VPF, a deduction after EPF and before TDS, counted with
--    the employee's PF (80C under the old regime; the ECR's employee share, provisional).
-- 3. app.payroll_input_marks folds the approved elections in force into the PF options mark (tax_ids),
--    so an approval after computing shows the run's inputs changed; with none the fingerprint is as before.
-- 4. app.my_pf_option(): the bound employee's own PF option (Z-21c), which they cannot read from the
--    statutory numbers, for the Declaration tab's PF contribution card.
-- 5. Notifications vpf.approved and vpf.rejected; audit actions vpf.requested, .cancelled, .approved,
--    .rejected.

-- +goose Up
-- 1.
CREATE TABLE employee_vpf_elections (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  employee_id     uuid NOT NULL,
  percent         numeric(5, 2) NOT NULL CHECK (percent BETWEEN 0 AND 100),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by    uuid NOT NULL DEFAULT app.current_user_id(),
  requested_at    timestamptz NOT NULL DEFAULT now(),
  decided_by      uuid,
  decided_at      timestamptz,
  decision_reason text CHECK (length(btrim(decision_reason)) BETWEEN 3 AND 300),
  start_period    date CHECK (extract(day FROM start_period) = 1),
  tax_year        int,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id),
  CHECK ((status IN ('approved', 'rejected', 'cancelled')) = (decided_at IS NOT NULL AND decided_by IS NOT NULL)),
  CHECK ((status = 'approved') = (start_period IS NOT NULL AND tax_year IS NOT NULL)),
  CHECK (status <> 'rejected' OR decision_reason IS NOT NULL)
);
COMMENT ON TABLE employee_vpf_elections IS 'An employee''s voluntary PF percentage of basic plus DA and payroll''s decision (UX-D-021; D-78 (4); provisional).';
COMMENT ON COLUMN employee_vpf_elections.percent IS 'Of the month''s basic plus DA (the wages-class earnings, uncapped), 0 (off) to 100.';
COMMENT ON COLUMN employee_vpf_elections.start_period IS 'The month an approval starts with: the company''s month when approved.';
COMMENT ON COLUMN employee_vpf_elections.tax_year IS 'The tax year (April to March, named by its first year) of start_period: one approval a tax year.';
CREATE UNIQUE INDEX employee_vpf_elections_one_pending ON employee_vpf_elections (tenant_id, employee_id) WHERE status = 'pending';
CREATE UNIQUE INDEX employee_vpf_elections_once_a_year ON employee_vpf_elections (tenant_id, employee_id, tax_year) WHERE status = 'approved';
CREATE INDEX employee_vpf_elections_by_employee ON employee_vpf_elections (tenant_id, employee_id, status);
SELECT app.apply_tenant_policy('employee_vpf_elections');

-- +goose StatementBegin
CREATE FUNCTION app.employee_vpf_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_today date;
  v_mine boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_user IS NOT NULL THEN
      NEW.requested_by := v_user;
      NEW.status := 'pending';
      NEW.decided_by := NULL; NEW.decided_at := NULL; NEW.decision_reason := NULL; NEW.start_period := NULL; NEW.tax_year := NULL;
    END IF;
    NEW.requested_at := now();
    RETURN NEW;
  END IF;

  -- The request never changes.
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id; NEW.percent := OLD.percent;
  NEW.requested_by := OLD.requested_by; NEW.requested_at := OLD.requested_at;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds)
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'a VPF request only changes by its decision' USING ERRCODE = '55000';
  END IF;
  v_mine := app.bound_user_is_employee(OLD.employee_id);
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'the VPF request is already %', OLD.status USING ERRCODE = '55000';
  ELSIF NEW.status = 'cancelled' AND NOT v_mine THEN
    RAISE EXCEPTION 'only the employee cancels their request' USING ERRCODE = '55000';
  ELSIF NEW.status IN ('approved', 'rejected') AND v_mine THEN
    RAISE EXCEPTION 'nobody decides their own VPF' USING ERRCODE = '55000';
  ELSIF NEW.status NOT IN ('approved', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'a request is approved, rejected or cancelled' USING ERRCODE = '55000';
  END IF;
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = NEW.tenant_id;
  NEW.decided_at := now();
  NEW.decided_by := v_user;
  IF NEW.status = 'approved' THEN
    NEW.start_period := date_trunc('month', v_today)::date;
    NEW.tax_year := extract(year FROM NEW.start_period - interval '3 months')::int;
    NEW.decision_reason := NULL;
  ELSE
    NEW.start_period := NULL; NEW.tax_year := NULL;
    IF NEW.status = 'cancelled' THEN NEW.decision_reason := NULL; END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_vpf_write() FROM PUBLIC;
CREATE TRIGGER employee_vpf_elections_write BEFORE INSERT OR UPDATE ON employee_vpf_elections
  FOR EACH ROW EXECUTE FUNCTION app.employee_vpf_write();
CREATE TRIGGER employee_vpf_elections_no_delete BEFORE DELETE ON employee_vpf_elections FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER employee_vpf_elections_no_truncate BEFORE TRUNCATE ON employee_vpf_elections FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON employee_vpf_elections FROM acube_app;
GRANT SELECT ON employee_vpf_elections TO acube_app;
GRANT INSERT (tenant_id, employee_id, percent), UPDATE (status, decision_reason) ON employee_vpf_elections TO acube_app;
CREATE POLICY employee_vpf_elections_select ON employee_vpf_elections AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_reads_declarations()));
CREATE POLICY employee_vpf_elections_insert ON employee_vpf_elections AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id));
CREATE POLICY employee_vpf_elections_update ON employee_vpf_elections AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.salary.manage')))
  WITH CHECK (app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.salary.manage')));

-- 2.
ALTER TABLE payroll_run_lines ADD COLUMN pf_voluntary numeric(12, 2) NOT NULL DEFAULT 0 CHECK (pf_voluntary >= 0);
COMMENT ON COLUMN payroll_run_lines.pf_voluntary IS 'Voluntary PF deducted (UX-D-021; D-78 (4)): the approved percentage of the month''s wages-class earnings, uncapped; with the employee''s PF for 80C and the ECR (provisional).';
GRANT INSERT (pf_voluntary) ON payroll_run_lines TO acube_app;

-- 3.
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
          AND (NOT x.eps_member OR x.pf_higher_wages <> 'none' OR x.eps_deferred)),
      -- UX-D-021 (D-78 (4)): the approved VPF elections in force by the month; none leaves the
      -- fingerprint as it was.
      (SELECT string_agg(concat_ws('|', 'vpf', v.employee_id, v.id, v.percent, v.start_period), ',' ORDER BY v.employee_id, v.id)
         FROM public.employee_vpf_elections v WHERE v.tenant_id = r.tenant_id AND v.employee_id = ANY (v_people)
          AND v.status = 'approved' AND v.start_period <= r.period)), 'UTF8')), 'hex'),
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

-- 4.
-- +goose StatementBegin
CREATE FUNCTION app.my_pf_option() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((SELECT x.pf_higher_wages FROM public.employee_statutory_numbers x JOIN public.employees e
                      ON e.tenant_id = x.tenant_id AND e.id = x.employee_id
                    WHERE x.tenant_id = app.current_tenant_id() AND app.bound_user_is_employee(x.employee_id)), 'none')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.my_pf_option() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.my_pf_option() TO acube_app;

-- 5.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (111, 'vpf.approved', 'payroll', 'Your voluntary PF request was approved', '/me/payroll', true, false, 'Payroll', 'Voluntary PF approved',
     'When payroll approves an employee''s voluntary PF request', 'Your voluntary PF request was approved',
     'Hi {first_name}, payroll approved your voluntary PF request. It is deducted from your next salary. Sign in to {company} to see it.'),
  (112, 'vpf.rejected', 'payroll', 'Your voluntary PF request was not approved', '/me/payroll', true, false, 'Payroll', 'Voluntary PF not approved',
     'When payroll rejects an employee''s voluntary PF request', 'Your voluntary PF request was not approved',
     'Hi {first_name}, payroll did not approve your voluntary PF request. Sign in to {company} to see the reason.');
INSERT INTO app.application_audit_actions (action) VALUES ('vpf.requested'), ('vpf.cancelled'), ('vpf.approved'), ('vpf.rejected');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00282 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('vpf.requested', 'vpf.cancelled', 'vpf.approved', 'vpf.rejected');
DELETE FROM public.notifications WHERE notification_type IN ('vpf.approved', 'vpf.rejected');
DELETE FROM public.notification_templates WHERE notification_type IN ('vpf.approved', 'vpf.rejected');
DELETE FROM app.notification_types WHERE notification_type IN ('vpf.approved', 'vpf.rejected');
DROP FUNCTION app.my_pf_option();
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
ALTER TABLE payroll_run_lines DROP COLUMN pf_voluntary;
DROP TABLE employee_vpf_elections;
DROP FUNCTION app.employee_vpf_write();
