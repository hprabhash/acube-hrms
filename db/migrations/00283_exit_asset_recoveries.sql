-- Migration 00283 (UX-E-110; owner decision D-78 (5), 2026-12-27): recovery for an asset not returned.
-- An unreturned device is already on exit clearance (app.exit_clearance_context, 00055). HR may add a
-- recovery for it to the leaver's final settlement by hand, with a note; nothing is worked out or added
-- automatically. Provisional (BR-EXT-001); no compliance is claimed.
--
-- 1. exit_asset_recoveries: HR who manage the leaver's exit (exits.manage covering them, never on their
--    own exit) add an amount and a note for an asset the leaver still holds (an open custody), one in
--    force per custody, until the settlement is approved; they may withdraw it until then. Nothing is
--    deleted. Payroll's run readers and managers read them to compute and check the settlement.
-- 2. The settlement engine recovers them after loans within what is left of the deduction cap; the
--    rest is receivable (Go, package settlement).
-- 3. app.payroll_input_marks folds the recoveries in force into a settlement's exit terms (people), so
--    adding or withdrawing one after computing shows the inputs changed; none leaves it as it was.
-- 4. Audit actions exit.asset_recovery_added and exit.asset_recovery_withdrawn.

-- +goose Up
-- 1.
CREATE TABLE exit_asset_recoveries (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  exit_case_id  uuid NOT NULL,
  employee_id   uuid NOT NULL,
  custody_id    uuid NOT NULL,
  asset_label   text NOT NULL CHECK (length(asset_label) BETWEEN 1 AND 200),
  amount        numeric(12, 2) NOT NULL CHECK (amount > 0 AND amount <= 10000000),
  note          text NOT NULL CHECK (length(btrim(note)) BETWEEN 3 AND 300),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'withdrawn')),
  added_by      uuid NOT NULL DEFAULT app.current_user_id(),
  added_at      timestamptz NOT NULL DEFAULT now(),
  withdrawn_by  uuid,
  withdrawn_at  timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, exit_case_id) REFERENCES exit_cases (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, custody_id) REFERENCES asset_custody (tenant_id, id),
  FOREIGN KEY (tenant_id, added_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, withdrawn_by) REFERENCES users (tenant_id, id),
  CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL AND withdrawn_by IS NOT NULL))
);
COMMENT ON TABLE exit_asset_recoveries IS 'HR''s recovery from a leaver''s final settlement for an asset not returned, entered by hand with a note (UX-E-110; D-78 (5)).';
COMMENT ON COLUMN exit_asset_recoveries.employee_id IS 'The leaver: the exit''s employee, set by the database.';
COMMENT ON COLUMN exit_asset_recoveries.asset_label IS 'The asset as the settlement names it (name and tag when added), set by the database: payroll need not read assets.';
CREATE UNIQUE INDEX exit_asset_recoveries_one_per_custody ON exit_asset_recoveries (tenant_id, custody_id) WHERE status = 'active';
CREATE INDEX exit_asset_recoveries_by_case ON exit_asset_recoveries (tenant_id, exit_case_id);
SELECT app.apply_tenant_policy('exit_asset_recoveries');

-- +goose StatementBegin
CREATE FUNCTION app.exit_asset_recovery_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_emp uuid;
  v_status text;
BEGIN
  SELECT c.employee_id, c.status INTO v_emp, v_status FROM public.exit_cases c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.exit_case_id;
  IF EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.exit_case_id = NEW.exit_case_id
               AND r.kind = 'settlement' AND r.status IN ('approved', 'disbursed')) THEN
    RAISE EXCEPTION 'the settlement is approved' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF v_status IN ('withdrawn', 'cancelled') THEN
      RAISE EXCEPTION 'the exit is %', v_status USING ERRCODE = '55000';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.asset_custody a WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.custody_id
                     AND a.employee_id = v_emp AND a.returned_on IS NULL) THEN
      RAISE EXCEPTION 'a recovery is for an asset the leaver still holds' USING ERRCODE = '23514';
    END IF;
    NEW.employee_id := v_emp;
    SELECT left(a.name || ' (' || a.tag || ')', 200) INTO NEW.asset_label
      FROM public.asset_custody k JOIN public.assets a ON a.tenant_id = k.tenant_id AND a.id = k.asset_id
     WHERE k.tenant_id = NEW.tenant_id AND k.id = NEW.custody_id;
    NEW.status := 'active';
    NEW.added_at := now();
    NEW.withdrawn_by := NULL; NEW.withdrawn_at := NULL;
    IF v_user IS NOT NULL THEN
      IF app.bound_user_is_employee(v_emp) THEN
        RAISE EXCEPTION 'nobody adds a recovery on their own exit' USING ERRCODE = '42501';
      END IF;
      NEW.added_by := v_user;
    END IF;
    RETURN NEW;
  END IF;
  -- Only withdrawn, once; nothing else changes.
  IF OLD.status <> 'active' OR NEW.status <> 'withdrawn' THEN
    RAISE EXCEPTION 'a recovery is only withdrawn, once' USING ERRCODE = '55000';
  END IF;
  IF v_user IS NOT NULL AND app.bound_user_is_employee(OLD.employee_id) THEN
    RAISE EXCEPTION 'nobody withdraws a recovery on their own exit' USING ERRCODE = '42501';
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.exit_case_id := OLD.exit_case_id; NEW.employee_id := OLD.employee_id;
  NEW.custody_id := OLD.custody_id; NEW.asset_label := OLD.asset_label; NEW.amount := OLD.amount; NEW.note := OLD.note; NEW.added_by := OLD.added_by; NEW.added_at := OLD.added_at;
  NEW.withdrawn_at := now();
  NEW.withdrawn_by := coalesce(v_user, NEW.withdrawn_by);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.exit_asset_recovery_guard() FROM PUBLIC;
CREATE TRIGGER exit_asset_recoveries_guard BEFORE INSERT OR UPDATE ON exit_asset_recoveries
  FOR EACH ROW EXECUTE FUNCTION app.exit_asset_recovery_guard();
CREATE TRIGGER exit_asset_recoveries_no_delete BEFORE DELETE ON exit_asset_recoveries FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER exit_asset_recoveries_no_truncate BEFORE TRUNCATE ON exit_asset_recoveries FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON exit_asset_recoveries FROM acube_app;
GRANT SELECT ON exit_asset_recoveries TO acube_app;
GRANT INSERT (tenant_id, exit_case_id, employee_id, custody_id, amount, note), UPDATE (status) ON exit_asset_recoveries TO acube_app;
CREATE POLICY exit_asset_recoveries_select ON exit_asset_recoveries AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('exits.manage', employee_id) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'))
         OR (SELECT app.bound_user_all_scope('payroll.runs.view')) OR (SELECT app.bound_user_all_scope('payroll.runs.approve')));
CREATE POLICY exit_asset_recoveries_insert ON exit_asset_recoveries AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('exits.manage', employee_id));
CREATE POLICY exit_asset_recoveries_update ON exit_asset_recoveries AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('exits.manage', employee_id))
  WITH CHECK (app.bound_user_covers_employee('exits.manage', employee_id));

-- The leaver's assets still held, for those who handle the exit (as app.exit_clearance_context): HR
-- managing exits need not read the asset register.
-- +goose StatementBegin
CREATE FUNCTION app.exit_assets_held(p_case uuid)
RETURNS TABLE (custody_id uuid, asset_id uuid, tag text, name text, category text, assigned_on date, purchase_value numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT k.id, a.id, a.tag, a.name, a.category, k.assigned_on, a.purchase_value
    FROM public.exit_cases c
    JOIN public.asset_custody k ON k.tenant_id = c.tenant_id AND k.employee_id = c.employee_id AND k.returned_on IS NULL
    JOIN public.assets a ON a.tenant_id = k.tenant_id AND a.id = k.asset_id
   WHERE c.tenant_id = app.current_tenant_id() AND c.id = p_case
     AND (app.bound_user_covers_employee('exits.manage', c.employee_id) OR app.bound_user_covers_employee('exits.clear.it', c.employee_id)
          OR app.bound_user_covers_employee('exits.clear.finance', c.employee_id))
   ORDER BY k.assigned_on, a.tag
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.exit_assets_held(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.exit_assets_held(uuid) TO acube_app;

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
      v_case.notice_days, v_case.shortfall_days, v_case.waived_days, v_case.recovery_consent, v_case.prior_status, v_case.accepted_at,
      -- UX-E-110 (D-78 (5)): HR's asset recoveries in force; none leaves the fingerprint as it was.
      (SELECT string_agg(concat_ws(':', x.id, x.amount), ',' ORDER BY x.id) FROM public.exit_asset_recoveries x
        WHERE x.tenant_id = r.tenant_id AND x.exit_case_id = v_case.id AND x.status = 'active')), 'UTF8')), 'hex'),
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
INSERT INTO app.application_audit_actions (action) VALUES ('exit.asset_recovery_added'), ('exit.asset_recovery_withdrawn');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00283 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('exit.asset_recovery_added', 'exit.asset_recovery_withdrawn');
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
DROP FUNCTION app.exit_assets_held(uuid);
DROP TABLE exit_asset_recoveries;
DROP FUNCTION app.exit_asset_recovery_guard();
