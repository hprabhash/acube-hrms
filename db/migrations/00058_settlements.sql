-- Migration 00058 (IMP-125; HR-011): the full-and-final settlement.
--
-- 1. A payroll run may be of kind 'settlement': an off-cycle run for one exit case
--    (exit_case_id), named like an off-cycle run, one per exit. Payroll (payroll.runs.manage)
--    opens it once the case is confirmed or clearing and its final last working day (LWD) has
--    passed; its month is the LWD's; its pay date is on or after that month (a settlement may be
--    paid months later). Nobody opens or approves their own settlement.
-- 2. The run's lifecycle moves the exit case (audited by the API): opening it, settling (and the
--    employee exited, by app.exit_case_employee_status); approving it, settled; paying it, closed;
--    an approved unlock (back to draft), settling again. Only this path makes these moves: the
--    case's guard and check accept them only from app.payroll_settlement_moves_case, which runs
--    as the owner, and only as the run's state says.
-- 3. Payroll (payroll.runs.view, manage or approve, all branches) reads confirmed exit cases, and
--    app.exit_case_settlement_terms gives payroll and HR covering the employee the notice
--    shortfall, waiver and set-off consent (not the reason or note).
-- 4. settlements and settlement_lines hold the settlement statement: written with the run (the
--    payroll run guard), read by payroll, by HR covering the employee (exits.manage), and by the
--    employee once the run is approved.
-- 5. Loans, verified claims and arrears may be paid in a settlement run as in a regular run; a
--    settlement takes no one-time pay (payroll_run_variable) and no holds.
-- 6. The double-payment rule: a monthly run is not approved while it pays a person whose
--    settlement pays the same or an earlier month, unless that settlement was computed on that
--    run's pay (settlements.month_paid_run).
-- 7. app.settlement_calendar and app.settlement_earned_leave give payroll and HR the company's
--    working calendar and the earned-leave balance, for the due date and the leave encashment.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES
  ('settlement.computed'), ('settlement.viewed'), ('settlement.statement_downloaded'),
  ('exit.settling'), ('exit.settled'), ('exit.closed'), ('exit.letter_downloaded');

-- 1.
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_kind_check;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_kind_check CHECK (kind IN ('regular', 'off_cycle', 'settlement'));
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_label_check;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_label_check
  CHECK ((kind = 'regular' AND label IS NULL) OR (kind IN ('off_cycle', 'settlement') AND label IS NOT NULL AND length(btrim(label)) BETWEEN 3 AND 80));
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_check;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_check
  CHECK (pay_date >= period AND (kind = 'settlement' OR pay_date < period + interval '2 months'));
ALTER TABLE payroll_runs ADD COLUMN exit_case_id uuid;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_exit_case_fkey FOREIGN KEY (tenant_id, exit_case_id) REFERENCES exit_cases (tenant_id, id);
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_settlement_case CHECK ((kind = 'settlement') = (exit_case_id IS NOT NULL));
CREATE UNIQUE INDEX payroll_runs_one_settlement_an_exit ON payroll_runs (tenant_id, exit_case_id) WHERE kind = 'settlement';
GRANT INSERT (exit_case_id) ON payroll_runs TO acube_app;
COMMENT ON COLUMN payroll_runs.kind IS 'regular: the month''s run; off_cycle: one-time pay outside it (IMP-092); settlement: one exit''s full-and-final settlement (IMP-125).';
COMMENT ON COLUMN payroll_runs.exit_case_id IS 'A settlement run''s exit case (IMP-125); null for other runs.';

-- +goose StatementBegin
CREATE FUNCTION app.payroll_settlement_opens() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  c public.exit_cases;
BEGIN
  IF NEW.kind <> 'settlement' THEN
    RETURN NEW;
  END IF;
  IF NEW.exit_case_id IS NULL THEN
    RAISE EXCEPTION 'a settlement is for an exit case' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO c FROM public.exit_cases x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.exit_case_id;
  IF app.current_user_id() IS NOT NULL THEN
    IF NOT app.bound_user_all_scope('payroll.runs.manage') THEN
      RAISE EXCEPTION 'payroll.runs.manage is required' USING ERRCODE = '42501';
    END IF;
    IF app.bound_user_is_employee(c.employee_id) THEN
      RAISE EXCEPTION 'nobody settles their own exit' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF c.id IS NULL OR c.status NOT IN ('confirmed', 'clearing') THEN
    RAISE EXCEPTION 'a settlement is opened for a confirmed exit' USING ERRCODE = '23514';
  END IF;
  IF c.final_lwd >= app.company_today(NEW.tenant_id) THEN
    RAISE EXCEPTION 'a settlement is opened after the last working day' USING ERRCODE = '23514';
  END IF;
  IF NEW.period IS DISTINCT FROM date_trunc('month', c.final_lwd)::date THEN
    RAISE EXCEPTION 'a settlement run is for the month of the last working day' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_settlement_opens() FROM PUBLIC;
CREATE TRIGGER payroll_runs_settlement_opens BEFORE INSERT ON payroll_runs FOR EACH ROW EXECUTE FUNCTION app.payroll_settlement_opens();

-- 2. The exit case follows its settlement run.
-- +goose StatementBegin
CREATE FUNCTION app.exit_case_settlement_status(p_run_status text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE p_run_status WHEN 'approved' THEN 'settled' WHEN 'disbursed' THEN 'closed' ELSE 'settling' END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.exit_case_settlement_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.exit_case_settlement_status(text) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.payroll_settlement_moves_case() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_to text := app.exit_case_settlement_status(NEW.status);
BEGIN
  IF NEW.kind <> 'settlement' THEN
    RETURN NULL;
  END IF;
  UPDATE public.exit_cases SET status = v_to
   WHERE tenant_id = NEW.tenant_id AND id = NEW.exit_case_id AND status IS DISTINCT FROM v_to;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_settlement_moves_case() FROM PUBLIC;
CREATE TRIGGER payroll_runs_settlement_moves_case AFTER INSERT OR UPDATE OF status ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.payroll_settlement_moves_case();

-- Whether an exit case's change is its settlement run's move (made by app.payroll_settlement_moves_case,
-- as the owner): from confirmed or clearing to settling, settling to settled, settled to closed,
-- or settled back to settling (an unlock), as the run's own status says.
-- +goose StatementBegin
CREATE FUNCTION app.exit_case_settlement_move(p_tenant uuid, p_case uuid, p_from text, p_to text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT current_user <> 'acube_app'
     AND (p_from, p_to) IN (('confirmed', 'settling'), ('clearing', 'settling'), ('settling', 'settled'), ('settled', 'closed'), ('settled', 'settling'))
     AND EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.tenant_id = p_tenant AND r.exit_case_id = p_case AND r.kind = 'settlement'
                    AND app.exit_case_settlement_status(r.status) = p_to)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.exit_case_settlement_move(uuid, uuid, text, text) FROM PUBLIC;
-- The case's guard and check call it as the caller; it is false for the application role.
GRANT EXECUTE ON FUNCTION app.exit_case_settlement_move(uuid, uuid, text, text) TO acube_app;

-- The case's guard and check, as 00055, with the settlement's moves.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.exit_case_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_emp uuid := CASE WHEN TG_OP = 'INSERT' THEN NEW.employee_id ELSE OLD.employee_id END;
  v_self boolean;
BEGIN
  IF v_user IS NOT NULL AND NOT (TG_OP = 'UPDATE' AND app.exit_case_settlement_move(OLD.tenant_id, OLD.id, OLD.status, NEW.status)) THEN
    v_self := app.bound_user_is_employee(v_emp);
    IF NOT ((app.bound_user_covers_employee('exits.manage', v_emp) AND NOT v_self) OR v_self
            OR (TG_OP = 'UPDATE' AND app.bound_user_approves(OLD.approval_request_id))
            OR (TG_OP = 'UPDATE' AND OLD.status = 'confirmed' AND NEW.status = 'clearing' AND cardinality(app.bound_user_exit_teams(v_emp)) > 0)) THEN
      RAISE EXCEPTION 'only exit managers for the employee''s branch, the employee or their approver write exit cases' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
    IF v_user IS NOT NULL THEN
      NEW.created_by := v_user; NEW.updated_by := v_user;
      NEW.created_at := now(); NEW.updated_at := now();
    END IF;
    RETURN NEW;
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id;
  NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
  NEW.version := OLD.version + 1;
  NEW.updated_at := clock_timestamp();
  IF v_user IS NOT NULL THEN
    NEW.updated_by := v_user;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.exit_case_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_today date;
  v_status text;
  v_joined date;
  v_self boolean;
  v_manage boolean;
BEGIN
  -- Rule 11: the employee's status before notice, kept when the exit is first confirmed so that
  -- cancelling restores it; it never changes after.
  IF NEW.status IN ('confirmed', 'clearing') AND (TG_OP = 'INSERT' OR OLD.status IN ('submitted', 'accepted')) THEN
    SELECT e.status INTO NEW.prior_status FROM public.employees e
     WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id AND e.status IN ('probation', 'active');
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.prior_status := OLD.prior_status;
  END IF;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds) may record history; the table's checks still hold
  END IF;
  -- IMP-125: the settlement run's move changes the status only.
  IF TG_OP = 'UPDATE' AND app.exit_case_settlement_move(OLD.tenant_id, OLD.id, OLD.status, NEW.status) THEN
    IF (NEW.separation_type, NEW.reason, NEW.note, NEW.submitted_on, NEW.requested_lwd, NEW.notice_days, NEW.policy_lwd, NEW.manager_lwd,
        NEW.final_lwd, NEW.shortfall_days, NEW.waived_days, NEW.waiver_reason, NEW.recovery_consent, NEW.buyout_requested,
        NEW.approval_request_id, NEW.accepted_by, NEW.accepted_at, NEW.confirmed_by, NEW.confirmed_at, NEW.withdrawn_at,
        NEW.cancelled_by, NEW.cancelled_at, NEW.cancel_reason)
       IS DISTINCT FROM
       (OLD.separation_type, OLD.reason, OLD.note, OLD.submitted_on, OLD.requested_lwd, OLD.notice_days, OLD.policy_lwd, OLD.manager_lwd,
        OLD.final_lwd, OLD.shortfall_days, OLD.waived_days, OLD.waiver_reason, OLD.recovery_consent, OLD.buyout_requested,
        OLD.approval_request_id, OLD.accepted_by, OLD.accepted_at, OLD.confirmed_by, OLD.confirmed_at, OLD.withdrawn_at,
        OLD.cancelled_by, OLD.cancelled_at, OLD.cancel_reason) THEN
      RAISE EXCEPTION 'a settlement changes only the exit''s status' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  -- The company's business date, as app.company_today computes it (not executable by the
  -- application, and this check runs as the caller).
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = NEW.tenant_id;
  SELECT e.status, e.joining_date INTO v_status, v_joined FROM public.employees e WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id;
  v_self := app.bound_user_is_employee(NEW.employee_id);
  v_manage := app.bound_user_covers_employee('exits.manage', NEW.employee_id) AND NOT v_self;
  IF TG_OP = 'INSERT' THEN
    IF v_status IS NULL OR v_status NOT IN ('probation', 'active') THEN
      RAISE EXCEPTION 'only an employee who has joined and is not leaving starts an exit' USING ERRCODE = '23514';
    END IF;
    IF NEW.submitted_on IS DISTINCT FROM v_today THEN
      RAISE EXCEPTION 'an exit is submitted today' USING ERRCODE = '23514';
    END IF;
    NEW.accepted_by := NULL; NEW.accepted_at := NULL; NEW.withdrawn_at := NULL; NEW.manager_lwd := NULL;
    IF v_self THEN
      -- The employee resigns.
      IF NEW.status <> 'submitted' OR NEW.separation_type <> 'resignation' THEN
        RAISE EXCEPTION 'an employee submits a resignation' USING ERRCODE = '23514';
      END IF;
      IF NEW.requested_lwd < v_today THEN
        RAISE EXCEPTION 'the last working day is today or later' USING ERRCODE = '23514';
      END IF;
      IF NEW.final_lwd IS NOT NULL OR NEW.shortfall_days IS NOT NULL OR NEW.waived_days <> 0 OR NEW.waiver_reason IS NOT NULL THEN
        RAISE EXCEPTION 'HR sets the final terms' USING ERRCODE = '23514';
      END IF;
      IF NEW.approval_request_id IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM public.approval_requests r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.approval_request_id
              AND r.request_type = 'exit.resignation' AND r.subject_id = NEW.id AND r.requested_by_user_id = v_user AND r.status = 'pending') THEN
        RAISE EXCEPTION 'the manager step is the resignation''s own' USING ERRCODE = '23514';
      END IF;
      NEW.confirmed_by := NULL; NEW.confirmed_at := NULL;
      RETURN NEW;
    END IF;
    -- HR starts an exit, confirmed.
    IF NEW.status <> 'confirmed' OR NEW.final_lwd IS NULL OR NEW.shortfall_days IS NULL THEN
      RAISE EXCEPTION 'HR starts an exit confirmed, with its final terms' USING ERRCODE = '23514';
    END IF;
    IF NEW.approval_request_id IS NOT NULL OR NEW.recovery_consent THEN
      RAISE EXCEPTION 'the manager step and the consent are the employee''s' USING ERRCODE = '23514';
    END IF;
    IF NEW.final_lwd < v_joined THEN
      RAISE EXCEPTION 'the last working day is on or after the joining date' USING ERRCODE = '23514';
    END IF;
    NEW.confirmed_by := v_user; NEW.confirmed_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status IN ('settling', 'settled', 'closed', 'withdrawn', 'cancelled') THEN
    RAISE EXCEPTION 'exit case % is %: it does not change here', OLD.id, OLD.status USING ERRCODE = '23514';
  END IF;
  IF NEW.status IN ('settling', 'settled', 'closed') THEN
    RAISE EXCEPTION 'an exit is settled by its settlement run' USING ERRCODE = '23514';
  END IF;
  NEW.cancelled_by := OLD.cancelled_by; NEW.cancelled_at := OLD.cancelled_at;
  -- Rule 11: HR cancels, with a reason, before the final LWD has passed.
  IF NEW.status = 'cancelled' THEN
    IF NOT v_manage THEN
      RAISE EXCEPTION 'only an exit manager covering the employee cancels an exit' USING ERRCODE = '42501';
    END IF;
    IF OLD.status NOT IN ('accepted', 'confirmed', 'clearing') THEN
      RAISE EXCEPTION 'an exit is cancelled while accepted, confirmed or clearing' USING ERRCODE = '23514';
    END IF;
    IF NEW.cancel_reason IS NULL THEN
      RAISE EXCEPTION 'a cancellation has its reason' USING ERRCODE = '23514';
    END IF;
    IF OLD.final_lwd IS NOT NULL AND OLD.final_lwd < v_today THEN
      RAISE EXCEPTION 'the last working day has passed: the exit is not cancelled' USING ERRCODE = '23514';
    END IF;
    IF OLD.status IN ('confirmed', 'clearing') AND OLD.prior_status IS NULL THEN
      RAISE EXCEPTION 'the employee''s status before notice is not known' USING ERRCODE = '23514';
    END IF;
    NEW.reason := OLD.reason; NEW.note := OLD.note; NEW.submitted_on := OLD.submitted_on; NEW.requested_lwd := OLD.requested_lwd;
    NEW.notice_days := OLD.notice_days; NEW.policy_lwd := OLD.policy_lwd; NEW.recovery_consent := OLD.recovery_consent;
    NEW.buyout_requested := OLD.buyout_requested; NEW.approval_request_id := OLD.approval_request_id;
    NEW.accepted_by := OLD.accepted_by; NEW.accepted_at := OLD.accepted_at; NEW.confirmed_by := OLD.confirmed_by;
    NEW.confirmed_at := OLD.confirmed_at; NEW.withdrawn_at := OLD.withdrawn_at;
    NEW.separation_type := OLD.separation_type; NEW.manager_lwd := OLD.manager_lwd; NEW.final_lwd := OLD.final_lwd;
    NEW.shortfall_days := OLD.shortfall_days; NEW.waived_days := OLD.waived_days; NEW.waiver_reason := OLD.waiver_reason;
    NEW.cancelled_by := v_user; NEW.cancelled_at := now();
    RETURN NEW;
  END IF;
  NEW.cancel_reason := OLD.cancel_reason;
  NEW.reason := OLD.reason; NEW.note := OLD.note; NEW.submitted_on := OLD.submitted_on; NEW.requested_lwd := OLD.requested_lwd;
  NEW.notice_days := OLD.notice_days; NEW.policy_lwd := OLD.policy_lwd; NEW.recovery_consent := OLD.recovery_consent;
  NEW.buyout_requested := OLD.buyout_requested; NEW.approval_request_id := OLD.approval_request_id;
  NEW.accepted_by := OLD.accepted_by; NEW.accepted_at := OLD.accepted_at; NEW.confirmed_by := OLD.confirmed_by;
  NEW.confirmed_at := OLD.confirmed_at; NEW.withdrawn_at := OLD.withdrawn_at;
  IF NEW.status = 'withdrawn' THEN
    IF OLD.status <> 'submitted' OR NOT v_self THEN
      RAISE EXCEPTION 'the employee withdraws a resignation while it is submitted' USING ERRCODE = '23514';
    END IF;
    NEW.separation_type := OLD.separation_type; NEW.manager_lwd := OLD.manager_lwd; NEW.final_lwd := OLD.final_lwd;
    NEW.shortfall_days := OLD.shortfall_days; NEW.waived_days := OLD.waived_days; NEW.waiver_reason := OLD.waiver_reason;
    NEW.withdrawn_at := now();
    RETURN NEW;
  END IF;
  IF NEW.status = 'accepted' THEN
    IF OLD.status <> 'submitted' OR v_self OR NOT EXISTS (
         SELECT 1 FROM public.approval_steps s WHERE s.tenant_id = OLD.tenant_id AND s.approval_request_id = OLD.approval_request_id
            AND s.approver_user_id = v_user AND s.status = 'approved') THEN
      RAISE EXCEPTION 'the manager step''s approver accepts a submitted resignation' USING ERRCODE = '23514';
    END IF;
    IF NEW.manager_lwd IS NOT NULL AND NEW.manager_lwd < v_today THEN
      RAISE EXCEPTION 'the proposed last working day is today or later' USING ERRCODE = '23514';
    END IF;
    NEW.separation_type := OLD.separation_type; NEW.final_lwd := OLD.final_lwd; NEW.shortfall_days := OLD.shortfall_days;
    NEW.waived_days := OLD.waived_days; NEW.waiver_reason := OLD.waiver_reason;
    NEW.accepted_by := v_user; NEW.accepted_at := now();
    RETURN NEW;
  END IF;
  IF NEW.status = 'clearing' AND OLD.status = 'confirmed' AND NOT v_manage THEN
    -- A clearer's first change (app.exit_clearance_progress): the status only.
    IF (NEW.separation_type, NEW.manager_lwd, NEW.final_lwd, NEW.shortfall_days, NEW.waived_days, NEW.waiver_reason)
       IS DISTINCT FROM (OLD.separation_type, OLD.manager_lwd, OLD.final_lwd, OLD.shortfall_days, OLD.waived_days, OLD.waiver_reason) THEN
      RAISE EXCEPTION 'a clearer changes only the case''s status' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  NEW.manager_lwd := OLD.manager_lwd;
  IF NOT v_manage THEN
    RAISE EXCEPTION 'only an exit manager covering the employee confirms an exit' USING ERRCODE = '42501';
  END IF;
  IF NOT ((OLD.status = 'accepted' AND NEW.status = 'confirmed')
          OR (OLD.status = 'submitted' AND NEW.status = 'confirmed' AND OLD.approval_request_id IS NULL)
          OR (OLD.status IN ('confirmed', 'clearing') AND NEW.status = OLD.status)
          OR (OLD.status = 'confirmed' AND NEW.status = 'clearing')) THEN
    RAISE EXCEPTION 'exit case % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.final_lwd IS NULL OR NEW.shortfall_days IS NULL THEN
    RAISE EXCEPTION 'confirming sets the final last working day and the shortfall' USING ERRCODE = '23514';
  END IF;
  IF NEW.final_lwd < v_joined THEN
    RAISE EXCEPTION 'the last working day is on or after the joining date' USING ERRCODE = '23514';
  END IF;
  IF OLD.status IN ('submitted', 'accepted') THEN
    NEW.confirmed_by := v_user; NEW.confirmed_at := now();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- 3.
DROP POLICY exit_cases_select ON exit_cases;
CREATE POLICY exit_cases_select ON exit_cases AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('exits.manage', employee_id) OR app.bound_user_is_employee(employee_id)
         OR app.bound_user_manages_employee(employee_id) OR app.bound_user_approves(approval_request_id)
         OR (confirmed_at IS NOT NULL -- confirmed at some point (a later status, or cancelled after it)
             AND (app.bound_user_covers_employee('exits.clear.it', employee_id) OR app.bound_user_covers_employee('exits.clear.finance', employee_id)
                  OR app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
                  OR app.bound_user_all_scope('payroll.runs.approve'))));

-- +goose StatementBegin
CREATE FUNCTION app.exit_case_settlement_terms(p_case uuid)
RETURNS TABLE (shortfall_days integer, waived_days integer, recovery_consent boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.shortfall_days, c.waived_days, c.recovery_consent FROM public.exit_cases c
   WHERE app.current_user_id() IS NOT NULL AND c.tenant_id = app.current_tenant_id() AND c.id = p_case AND c.confirmed_at IS NOT NULL
     AND NOT app.bound_user_is_employee(c.employee_id)
     AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve') OR app.bound_user_covers_employee('exits.manage', c.employee_id))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.exit_case_settlement_terms(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.exit_case_settlement_terms(uuid) TO acube_app;
COMMENT ON FUNCTION app.exit_case_settlement_terms(uuid) IS 'A confirmed exit''s notice shortfall, waiver and set-off consent, for its settlement (IMP-125): to payroll and HR covering the employee, never the employee; not the reason or note.';

-- 4.
CREATE TABLE settlements (
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  run_id            uuid NOT NULL,
  exit_case_id      uuid NOT NULL,
  employee_id       uuid NOT NULL,
  last_working_day  date NOT NULL,
  fixed_gross       numeric(12, 2) NOT NULL CHECK (fixed_gross >= 0),
  gross             numeric(12, 2) NOT NULL CHECK (gross >= 0),
  deductions        numeric(12, 2) NOT NULL CHECK (deductions >= 0),
  net               numeric(12, 2) NOT NULL CHECK (net >= 0),
  receivable        numeric(12, 2) NOT NULL CHECK (receivable >= 0),
  shortfall_days    integer NOT NULL CHECK (shortfall_days >= 0),
  shortfall_value   numeric(12, 2) NOT NULL CHECK (shortfall_value >= 0),
  notice_pay_days   integer NOT NULL CHECK (notice_pay_days >= 0),
  notice_pay_in_lieu_days integer CHECK (notice_pay_in_lieu_days BETWEEN 0 AND 365),
  earned_leave_days numeric(6, 2) NOT NULL CHECK (earned_leave_days >= 0),
  earned_leave_entered numeric(6, 2) CHECK (earned_leave_entered >= 0),
  cap_base          numeric(12, 2) NOT NULL CHECK (cap_base >= 0),
  cap               numeric(12, 2) NOT NULL CHECK (cap >= 0),
  settlement_due    date NOT NULL,
  gratuity_due      date NOT NULL,
  letters_due       date NOT NULL,
  gratuity_review   boolean NOT NULL,
  gratuity_review_reason text CHECK (length(gratuity_review_reason) <= 300),
  month_paid_run    uuid,
  created_by        uuid DEFAULT app.current_user_id(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, run_id),
  UNIQUE (tenant_id, exit_case_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, exit_case_id) REFERENCES exit_cases (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, month_paid_run) REFERENCES payroll_runs (tenant_id, id),
  CHECK (net = greatest(gross - deductions, 0)), -- never below zero; the deficit is receivable
  CHECK (receivable >= greatest(deductions - gross, 0))
);
COMMENT ON TABLE settlements IS 'A settlement run''s statement (IMP-125, HR-011): totals, the notice shortfall, the set-off cap, the due dates and the monthly run that already paid the final month; replaced on each compute.';
SELECT app.apply_tenant_policy('settlements');

CREATE TABLE settlement_lines (
  tenant_id uuid NOT NULL REFERENCES tenants (id),
  run_id    uuid NOT NULL,
  position  integer NOT NULL CHECK (position >= 1),
  code      text NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]{1,29}$'),
  label     text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 120),
  kind      text NOT NULL CHECK (kind IN ('earning', 'deduction', 'recovery', 'info')),
  value     numeric(12, 2) NOT NULL CHECK (value >= 0),
  wage      boolean NOT NULL,
  basis     text NOT NULL CHECK (length(basis) <= 500),
  PRIMARY KEY (tenant_id, run_id, position),
  FOREIGN KEY (tenant_id, run_id) REFERENCES settlements (tenant_id, run_id) ON DELETE CASCADE
);
COMMENT ON TABLE settlement_lines IS 'A settlement statement''s lines, each with how it was worked out (IMP-125).';
SELECT app.apply_tenant_policy('settlement_lines');

-- The statement's run is a settlement run, for the run's exit and its employee.
-- +goose StatementBegin
CREATE FUNCTION app.settlement_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_case uuid;
  v_emp uuid;
BEGIN
  SELECT r.exit_case_id INTO v_case FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id AND r.kind = 'settlement';
  IF v_case IS NULL OR v_case IS DISTINCT FROM NEW.exit_case_id THEN
    RAISE EXCEPTION 'a settlement statement is its settlement run''s, for its exit' USING ERRCODE = '23514';
  END IF;
  SELECT c.employee_id INTO v_emp FROM public.exit_cases c WHERE c.tenant_id = NEW.tenant_id AND c.id = v_case;
  NEW.employee_id := v_emp;
  IF NEW.month_paid_run IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.payroll_runs r JOIN public.payroll_run_lines l ON l.tenant_id = r.tenant_id AND l.run_id = r.id
        WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.month_paid_run AND r.kind = 'regular'
          AND r.status IN ('approved', 'disbursed') AND l.employee_id = v_emp
          AND r.period = date_trunc('month', NEW.last_working_day)::date) THEN
    RAISE EXCEPTION 'the month was paid by an approved monthly run with the employee''s line' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.settlement_row() FROM PUBLIC;
-- Named to fire after the guard (triggers fire by name), so permission is told before state.
CREATE TRIGGER settlements_guard BEFORE INSERT OR UPDATE OR DELETE ON settlements FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER settlements_verify BEFORE INSERT ON settlements FOR EACH ROW EXECUTE FUNCTION app.settlement_row();
CREATE TRIGGER settlements_no_update BEFORE UPDATE ON settlements FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER settlements_no_truncate BEFORE TRUNCATE ON settlements FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER settlement_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON settlement_lines FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER settlement_lines_no_update BEFORE UPDATE ON settlement_lines FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER settlement_lines_no_truncate BEFORE TRUNCATE ON settlement_lines FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- Whether the bound user reads a settlement of this employee in this run: payroll, HR covering
-- the employee, or the employee once the run is approved.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_reads_settlement(p_run uuid, p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND (
    ((app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
      OR app.bound_user_all_scope('payroll.runs.approve') OR app.bound_user_covers_employee('exits.manage', p_employee))
     AND NOT app.bound_user_is_employee(p_employee))
    OR (app.bound_user_is_employee(p_employee) AND EXISTS (SELECT 1 FROM public.payroll_runs r
          WHERE r.tenant_id = app.current_tenant_id() AND r.id = p_run AND r.status IN ('approved', 'disbursed'))))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_reads_settlement(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_reads_settlement(uuid, uuid) TO acube_app;

REVOKE ALL ON settlements, settlement_lines FROM acube_app;
GRANT SELECT ON settlements, settlement_lines TO acube_app;
GRANT INSERT (tenant_id, run_id, exit_case_id, last_working_day, fixed_gross, gross, deductions, net, receivable, shortfall_days,
              shortfall_value, notice_pay_days, notice_pay_in_lieu_days, earned_leave_days, earned_leave_entered, cap_base, cap,
              settlement_due, gratuity_due, letters_due, gratuity_review, gratuity_review_reason, month_paid_run), DELETE ON settlements TO acube_app;
GRANT INSERT (tenant_id, run_id, position, code, label, kind, value, wage, basis) ON settlement_lines TO acube_app;
CREATE POLICY settlements_select ON settlements AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_reads_settlement(run_id, employee_id));
CREATE POLICY settlements_insert ON settlements AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY settlements_delete ON settlements AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY settlement_lines_select ON settlement_lines AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM public.settlements s WHERE s.tenant_id = settlement_lines.tenant_id AND s.run_id = settlement_lines.run_id));
CREATE POLICY settlement_lines_insert ON settlement_lines AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));

-- 5. Loans, claims and arrears in a settlement run, as in a regular one.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.loan_recovery_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_line_run uuid;
  v_line_emp uuid;
  v_loan_emp uuid;
  v_loan_status text;
  v_start date;
  v_total numeric;
  v_kind text;
  v_period date;
  v_done numeric;
BEGIN
  SELECT l.run_id, l.employee_id INTO v_line_run, v_line_emp FROM public.payroll_run_lines l
   WHERE l.tenant_id = NEW.tenant_id AND l.id = NEW.line_id;
  SELECT o.employee_id, o.status, o.start_period, o.total_repayable INTO v_loan_emp, v_loan_status, v_start, v_total
    FROM public.employee_loans o WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.loan_id;
  IF v_line_run IS DISTINCT FROM NEW.run_id OR v_loan_emp IS DISTINCT FROM v_line_emp OR v_loan_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'a recovery is for an approved loan of the line''s employee, in the line''s run' USING ERRCODE = '23514';
  END IF;
  SELECT p.kind, p.period INTO v_kind, v_period FROM public.payroll_runs p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.run_id;
  -- IMP-125: a settlement recovers what is left (within the set-off cap the API applies).
  IF v_kind IS NULL OR v_kind = 'off_cycle' OR (v_kind = 'regular' AND v_period < v_start) THEN
    RAISE EXCEPTION 'a loan is recovered in regular runs from the month it was approved, or in the settlement' USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(sum(x.amount), 0) INTO v_done FROM public.payroll_run_loan_recoveries x
    JOIN public.payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id
   WHERE x.tenant_id = NEW.tenant_id AND x.loan_id = NEW.loan_id
     AND (x.run_id = NEW.run_id OR p.status IN ('approved', 'disbursed'));
  IF v_done + NEW.amount > v_total THEN
    RAISE EXCEPTION 'a recovery cannot exceed what is left of the loan' USING ERRCODE = '23514';
  END IF;
  NEW.employee_id := v_line_emp;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.claim_payment_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_line_run uuid;
  v_line_emp uuid;
  c public.reimbursement_claims;
  v_kind text;
  v_period date;
BEGIN
  SELECT l.run_id, l.employee_id INTO v_line_run, v_line_emp FROM public.payroll_run_lines l
   WHERE l.tenant_id = NEW.tenant_id AND l.id = NEW.line_id;
  SELECT * INTO c FROM public.reimbursement_claims x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.claim_id;
  IF v_line_run IS DISTINCT FROM NEW.run_id OR c.employee_id IS DISTINCT FROM v_line_emp OR c.status IS DISTINCT FROM 'verified' THEN
    RAISE EXCEPTION 'a payment is for a verified claim of the line''s employee, in the line''s run' USING ERRCODE = '23514';
  END IF;
  SELECT p.kind, p.period INTO v_kind, v_period FROM public.payroll_runs p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.run_id;
  -- IMP-125: a settlement pays every verified claim still unpaid, whatever its month.
  IF v_kind IS NULL OR v_kind = 'off_cycle' OR (v_kind = 'regular' AND v_period < date_trunc('month', c.expense_date)::date) THEN
    RAISE EXCEPTION 'a claim is paid in a regular run of a month on or after its expense, or in the settlement' USING ERRCODE = '23514';
  END IF;
  IF NEW.amount IS DISTINCT FROM c.amount THEN
    RAISE EXCEPTION 'a claim is paid in full' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_run_claim_payments x
               JOIN public.payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id
              WHERE x.tenant_id = NEW.tenant_id AND x.claim_id = NEW.claim_id
                AND (x.run_id = NEW.run_id OR p.status IN ('approved', 'disbursed'))) THEN
    RAISE EXCEPTION 'claim % is paid once', c.number USING ERRCODE = '23514';
  END IF;
  NEW.employee_id := v_line_emp;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_arrears_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_kind text;
  v_period date;
BEGIN
  SELECT r.kind, r.period INTO v_kind, v_period FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id;
  IF v_kind IS NULL OR v_kind = 'off_cycle' THEN
    RAISE EXCEPTION 'arrears are paid in the monthly run or the settlement' USING ERRCODE = '23514';
  END IF;
  IF NEW.for_period >= v_period THEN
    RAISE EXCEPTION 'arrears are for a month before the run''s' USING ERRCODE = '23514';
  END IF;
  SELECT s.effective_from, s.created_at INTO NEW.effective_from, NEW.recorded_at FROM public.employee_salaries s
   WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.salary_id AND s.employee_id = NEW.employee_id;
  IF NEW.effective_from IS NULL OR NEW.effective_from >= (NEW.for_period + interval '1 month')::date
     OR (NEW.paid_salary_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employee_salaries s
          WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.paid_salary_id AND s.employee_id = NEW.employee_id)) THEN
    RAISE EXCEPTION 'arrears come from the employee''s own revision in force for the month' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.payroll_settlement_inputs() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id AND r.kind = 'settlement') THEN
    RAISE EXCEPTION 'a settlement takes no one-time pay or holds' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_settlement_inputs() FROM PUBLIC;
CREATE TRIGGER payroll_run_variable_settlement BEFORE INSERT ON payroll_run_variable FOR EACH ROW EXECUTE FUNCTION app.payroll_settlement_inputs();
CREATE TRIGGER payroll_run_holds_settlement BEFORE INSERT ON payroll_run_holds FOR EACH ROW EXECUTE FUNCTION app.payroll_settlement_inputs();

-- 6. and the subject never approves their own settlement. Named to fire before the transition.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_run_leavers_settled() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_emp uuid;
BEGIN
  IF NOT (OLD.status = 'computed' AND NEW.status = 'approved') THEN
    RETURN NEW;
  END IF;
  IF NEW.kind = 'settlement' THEN
    SELECT c.employee_id INTO v_emp FROM public.exit_cases c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.exit_case_id;
    IF app.current_user_id() IS NOT NULL AND app.bound_user_is_employee(v_emp) THEN
      RAISE EXCEPTION 'nobody approves their own settlement' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.kind = 'regular' AND EXISTS (
       SELECT 1 FROM public.payroll_run_lines l
         JOIN public.exit_cases c ON c.tenant_id = l.tenant_id AND c.employee_id = l.employee_id
         JOIN public.payroll_runs s ON s.tenant_id = c.tenant_id AND s.exit_case_id = c.id AND s.kind = 'settlement'
         LEFT JOIN public.settlements t ON t.tenant_id = s.tenant_id AND t.run_id = s.id
        WHERE l.tenant_id = NEW.tenant_id AND l.run_id = NEW.id AND s.period <= NEW.period
          AND t.month_paid_run IS DISTINCT FROM NEW.id) THEN
    RAISE EXCEPTION 'payroll run % pays a leaver whose settlement pays the month: compute it again', NEW.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_run_leavers_settled() FROM PUBLIC;
CREATE TRIGGER payroll_runs_leavers_settled BEFORE UPDATE OF status ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.payroll_run_leavers_settled();

-- 7. The working calendar: the company's weekly offs and the published holidays of the company
-- and of the employee's branch, between two dates.
-- +goose StatementBegin
CREATE FUNCTION app.settlement_calendar(p_employee uuid, p_from date, p_to date)
RETURNS TABLE (weekly_off smallint[], holidays date[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((SELECT s.weekly_off_days FROM public.leave_settings s WHERE s.tenant_id = e.tenant_id), '{6,7}'::smallint[]),
         coalesce((SELECT array_agg(DISTINCT h.holiday_date ORDER BY h.holiday_date) FROM public.holidays h
                     JOIN public.holiday_calendars k ON k.tenant_id = h.tenant_id AND k.id = h.holiday_calendar_id
                    WHERE h.tenant_id = e.tenant_id AND k.status = 'published' AND h.holiday_date BETWEEN p_from AND p_to
                      AND (k.branch_id IS NULL OR k.branch_id = (SELECT p.branch_id FROM public.employee_positions p
                            WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.effective_from <= p_to
                            ORDER BY p.effective_from DESC LIMIT 1))), '{}'::date[])
    FROM public.employees e
   WHERE app.current_user_id() IS NOT NULL AND e.tenant_id = app.current_tenant_id() AND e.id = p_employee
     AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve') OR app.bound_user_covers_employee('exits.manage', e.id)
          OR app.bound_user_is_employee(e.id))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.settlement_calendar(uuid, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.settlement_calendar(uuid, date, date) TO acube_app;
COMMENT ON FUNCTION app.settlement_calendar(uuid, date, date) IS 'An employee''s working calendar for settlement due dates (IMP-125): the company''s weekly offs and the published company and branch holidays; to payroll, HR covering the employee and the employee.';

-- The earned-leave balance of a year: the type's allowance, plus adjustments, less approved leave
-- (pending leave is not taken). Null when the type is not found or has no allowance.
-- +goose StatementBegin
CREATE FUNCTION app.settlement_earned_leave(p_employee uuid, p_code text, p_year integer) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT t.annual_days
         + coalesce((SELECT sum(a.days) FROM public.leave_adjustments a WHERE a.tenant_id = t.tenant_id AND a.employee_id = p_employee
                       AND a.leave_type_id = t.id AND a.year = p_year), 0)
         - coalesce((SELECT sum(r.days) FROM public.leave_requests r WHERE r.tenant_id = t.tenant_id AND r.employee_id = p_employee
                       AND r.leave_type_id = t.id AND extract(year FROM r.start_date) = p_year AND r.status = 'approved'), 0)
    FROM public.leave_types t
   WHERE app.current_user_id() IS NOT NULL AND t.tenant_id = app.current_tenant_id() AND t.code = p_code AND t.annual_days IS NOT NULL
     AND NOT app.bound_user_is_employee(p_employee)
     AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve') OR app.bound_user_covers_employee('exits.manage', p_employee))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.settlement_earned_leave(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.settlement_earned_leave(uuid, text, integer) TO acube_app;
COMMENT ON FUNCTION app.settlement_earned_leave(uuid, text, integer) IS 'An employee''s balance of a leave type in a year, for the settlement''s leave encashment (IMP-125): allowance plus adjustments less approved leave; no carry-forward or proration. To payroll and HR covering the employee.';

-- The run fingerprints (IMP-101) of a settlement run: its leaver only, the pay approved for them up to its month,
-- and what else the settlement reads (IMP-125). Other runs' fingerprints are unchanged.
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
    -- IMP-105: the tax year's submissions (append-only, so a new one changes the set).
    'declarations', encode(sha256(convert_to(coalesce((
      SELECT string_agg(d.id::text, ',' ORDER BY d.id)
        FROM public.tax_declaration_submissions d
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''), 'UTF8')), 'hex'),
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
    RAISE EXCEPTION 'migration 00058 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- The run fingerprints as 00052 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_input_marks(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
  v_last date;
  v_year date;
  v_people uuid[];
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
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period)
       AND NOT app.joiner_never_joined(e.id); -- IMP-121: paid once HR confirms the joining
  END IF;
  v_people := coalesce(v_people, '{}');
  RETURN jsonb_build_object(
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
         AND CASE WHEN r.kind = 'off_cycle' THEN o.period <= r.period
                  ELSE o.period < r.period OR (o.period = r.period AND o.kind = 'off_cycle') END), ''), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(coalesce((
      SELECT concat_ws('|', s.payable_days_basis, s.pf_enabled, s.esi_enabled, s.pt_code, s.lwf_state, s.default_regime)
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''), 'UTF8')), 'hex'),
    -- IMP-105: the tax year's submissions (append-only, so a new one changes the set).
    'declarations', encode(sha256(convert_to(coalesce((
      SELECT string_agg(d.id::text, ',' ORDER BY d.id)
        FROM public.tax_declaration_submissions d
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''), 'UTF8')), 'hex'),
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
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.settlement_earned_leave(uuid, text, integer);
DROP FUNCTION app.settlement_calendar(uuid, date, date);
DROP TRIGGER payroll_runs_leavers_settled ON payroll_runs;
DROP FUNCTION app.payroll_run_leavers_settled();
DROP TRIGGER payroll_run_holds_settlement ON payroll_run_holds;
DROP TRIGGER payroll_run_variable_settlement ON payroll_run_variable;
DROP FUNCTION app.payroll_settlement_inputs();

DELETE FROM payroll_run_loan_recoveries WHERE run_id IN (SELECT id FROM payroll_runs WHERE kind = 'settlement');
DELETE FROM payroll_run_claim_payments WHERE run_id IN (SELECT id FROM payroll_runs WHERE kind = 'settlement');
DELETE FROM payroll_run_arrears WHERE run_id IN (SELECT id FROM payroll_runs WHERE kind = 'settlement');
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_arrears_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_kind text;
  v_period date;
BEGIN
  SELECT r.kind, r.period INTO v_kind, v_period FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id;
  IF v_kind IS DISTINCT FROM 'regular' THEN
    RAISE EXCEPTION 'arrears are paid in the monthly run' USING ERRCODE = '23514';
  END IF;
  IF NEW.for_period >= v_period THEN
    RAISE EXCEPTION 'arrears are for a month before the run''s' USING ERRCODE = '23514';
  END IF;
  SELECT s.effective_from, s.created_at INTO NEW.effective_from, NEW.recorded_at FROM public.employee_salaries s
   WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.salary_id AND s.employee_id = NEW.employee_id;
  IF NEW.effective_from IS NULL OR NEW.effective_from >= (NEW.for_period + interval '1 month')::date
     OR (NEW.paid_salary_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.employee_salaries s
          WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.paid_salary_id AND s.employee_id = NEW.employee_id)) THEN
    RAISE EXCEPTION 'arrears come from the employee''s own revision in force for the month' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.claim_payment_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_line_run uuid;
  v_line_emp uuid;
  c public.reimbursement_claims;
  v_kind text;
  v_period date;
BEGIN
  SELECT l.run_id, l.employee_id INTO v_line_run, v_line_emp FROM public.payroll_run_lines l
   WHERE l.tenant_id = NEW.tenant_id AND l.id = NEW.line_id;
  SELECT * INTO c FROM public.reimbursement_claims x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.claim_id;
  IF v_line_run IS DISTINCT FROM NEW.run_id OR c.employee_id IS DISTINCT FROM v_line_emp OR c.status IS DISTINCT FROM 'verified' THEN
    RAISE EXCEPTION 'a payment is for a verified claim of the line''s employee, in the line''s run' USING ERRCODE = '23514';
  END IF;
  SELECT p.kind, p.period INTO v_kind, v_period FROM public.payroll_runs p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.run_id;
  IF v_kind IS DISTINCT FROM 'regular' OR v_period < date_trunc('month', c.expense_date)::date THEN
    RAISE EXCEPTION 'a claim is paid in a regular run of a month on or after its expense' USING ERRCODE = '23514';
  END IF;
  IF NEW.amount IS DISTINCT FROM c.amount THEN
    RAISE EXCEPTION 'a claim is paid in full' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_run_claim_payments x
               JOIN public.payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id
              WHERE x.tenant_id = NEW.tenant_id AND x.claim_id = NEW.claim_id
                AND (x.run_id = NEW.run_id OR p.status IN ('approved', 'disbursed'))) THEN
    RAISE EXCEPTION 'claim % is paid once', c.number USING ERRCODE = '23514';
  END IF;
  NEW.employee_id := v_line_emp;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.loan_recovery_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_line_run uuid;
  v_line_emp uuid;
  v_loan_emp uuid;
  v_loan_status text;
  v_start date;
  v_total numeric;
  v_kind text;
  v_period date;
  v_done numeric;
BEGIN
  SELECT l.run_id, l.employee_id INTO v_line_run, v_line_emp FROM public.payroll_run_lines l
   WHERE l.tenant_id = NEW.tenant_id AND l.id = NEW.line_id;
  SELECT o.employee_id, o.status, o.start_period, o.total_repayable INTO v_loan_emp, v_loan_status, v_start, v_total
    FROM public.employee_loans o WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.loan_id;
  IF v_line_run IS DISTINCT FROM NEW.run_id OR v_loan_emp IS DISTINCT FROM v_line_emp OR v_loan_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'a recovery is for an approved loan of the line''s employee, in the line''s run' USING ERRCODE = '23514';
  END IF;
  SELECT p.kind, p.period INTO v_kind, v_period FROM public.payroll_runs p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.run_id;
  IF v_kind IS DISTINCT FROM 'regular' OR v_period < v_start THEN
    RAISE EXCEPTION 'a loan is recovered in regular runs from the month it was approved' USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(sum(x.amount), 0) INTO v_done FROM public.payroll_run_loan_recoveries x
    JOIN public.payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id
   WHERE x.tenant_id = NEW.tenant_id AND x.loan_id = NEW.loan_id
     AND (x.run_id = NEW.run_id OR p.status IN ('approved', 'disbursed'));
  IF v_done + NEW.amount > v_total THEN
    RAISE EXCEPTION 'a recovery cannot exceed what is left of the loan' USING ERRCODE = '23514';
  END IF;
  NEW.employee_id := v_line_emp;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

DROP TABLE settlement_lines;
DROP TABLE settlements;
DROP FUNCTION app.bound_user_reads_settlement(uuid, uuid);
DROP FUNCTION app.settlement_row();
DROP FUNCTION app.exit_case_settlement_terms(uuid);
DROP POLICY exit_cases_select ON exit_cases;
CREATE POLICY exit_cases_select ON exit_cases AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('exits.manage', employee_id) OR app.bound_user_is_employee(employee_id)
         OR app.bound_user_manages_employee(employee_id) OR app.bound_user_approves(approval_request_id)
         OR (confirmed_at IS NOT NULL -- confirmed at some point (a later status, or cancelled after it)
             AND (app.bound_user_covers_employee('exits.clear.it', employee_id) OR app.bound_user_covers_employee('exits.clear.finance', employee_id))));

-- The case's guard and check as 00055.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.exit_case_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_emp uuid := CASE WHEN TG_OP = 'INSERT' THEN NEW.employee_id ELSE OLD.employee_id END;
  v_self boolean;
BEGIN
  IF v_user IS NOT NULL THEN
    v_self := app.bound_user_is_employee(v_emp);
    IF NOT ((app.bound_user_covers_employee('exits.manage', v_emp) AND NOT v_self) OR v_self
            OR (TG_OP = 'UPDATE' AND app.bound_user_approves(OLD.approval_request_id))
            OR (TG_OP = 'UPDATE' AND OLD.status = 'confirmed' AND NEW.status = 'clearing' AND cardinality(app.bound_user_exit_teams(v_emp)) > 0)) THEN
      RAISE EXCEPTION 'only exit managers for the employee''s branch, the employee or their approver write exit cases' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
    IF v_user IS NOT NULL THEN
      NEW.created_by := v_user; NEW.updated_by := v_user;
      NEW.created_at := now(); NEW.updated_at := now();
    END IF;
    RETURN NEW;
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id;
  NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
  NEW.version := OLD.version + 1;
  NEW.updated_at := clock_timestamp();
  IF v_user IS NOT NULL THEN
    NEW.updated_by := v_user;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.exit_case_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_today date;
  v_status text;
  v_joined date;
  v_self boolean;
  v_manage boolean;
BEGIN
  -- Rule 11: the employee's status before notice, kept when the exit is first confirmed so that
  -- cancelling restores it; it never changes after.
  IF NEW.status IN ('confirmed', 'clearing') AND (TG_OP = 'INSERT' OR OLD.status IN ('submitted', 'accepted')) THEN
    SELECT e.status INTO NEW.prior_status FROM public.employees e
     WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id AND e.status IN ('probation', 'active');
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.prior_status := OLD.prior_status;
  END IF;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds) may record history; the table's checks still hold
  END IF;
  -- The company's business date, as app.company_today computes it (not executable by the
  -- application, and this check runs as the caller).
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = NEW.tenant_id;
  SELECT e.status, e.joining_date INTO v_status, v_joined FROM public.employees e WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id;
  v_self := app.bound_user_is_employee(NEW.employee_id);
  v_manage := app.bound_user_covers_employee('exits.manage', NEW.employee_id) AND NOT v_self;
  IF TG_OP = 'INSERT' THEN
    IF v_status IS NULL OR v_status NOT IN ('probation', 'active') THEN
      RAISE EXCEPTION 'only an employee who has joined and is not leaving starts an exit' USING ERRCODE = '23514';
    END IF;
    IF NEW.submitted_on IS DISTINCT FROM v_today THEN
      RAISE EXCEPTION 'an exit is submitted today' USING ERRCODE = '23514';
    END IF;
    NEW.accepted_by := NULL; NEW.accepted_at := NULL; NEW.withdrawn_at := NULL; NEW.manager_lwd := NULL;
    IF v_self THEN
      -- The employee resigns.
      IF NEW.status <> 'submitted' OR NEW.separation_type <> 'resignation' THEN
        RAISE EXCEPTION 'an employee submits a resignation' USING ERRCODE = '23514';
      END IF;
      IF NEW.requested_lwd < v_today THEN
        RAISE EXCEPTION 'the last working day is today or later' USING ERRCODE = '23514';
      END IF;
      IF NEW.final_lwd IS NOT NULL OR NEW.shortfall_days IS NOT NULL OR NEW.waived_days <> 0 OR NEW.waiver_reason IS NOT NULL THEN
        RAISE EXCEPTION 'HR sets the final terms' USING ERRCODE = '23514';
      END IF;
      IF NEW.approval_request_id IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM public.approval_requests r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.approval_request_id
              AND r.request_type = 'exit.resignation' AND r.subject_id = NEW.id AND r.requested_by_user_id = v_user AND r.status = 'pending') THEN
        RAISE EXCEPTION 'the manager step is the resignation''s own' USING ERRCODE = '23514';
      END IF;
      NEW.confirmed_by := NULL; NEW.confirmed_at := NULL;
      RETURN NEW;
    END IF;
    -- HR starts an exit, confirmed.
    IF NEW.status <> 'confirmed' OR NEW.final_lwd IS NULL OR NEW.shortfall_days IS NULL THEN
      RAISE EXCEPTION 'HR starts an exit confirmed, with its final terms' USING ERRCODE = '23514';
    END IF;
    IF NEW.approval_request_id IS NOT NULL OR NEW.recovery_consent THEN
      RAISE EXCEPTION 'the manager step and the consent are the employee''s' USING ERRCODE = '23514';
    END IF;
    IF NEW.final_lwd < v_joined THEN
      RAISE EXCEPTION 'the last working day is on or after the joining date' USING ERRCODE = '23514';
    END IF;
    NEW.confirmed_by := v_user; NEW.confirmed_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status IN ('settling', 'settled', 'closed', 'withdrawn', 'cancelled') THEN
    RAISE EXCEPTION 'exit case % is %: it does not change here', OLD.id, OLD.status USING ERRCODE = '23514';
  END IF;
  NEW.cancelled_by := OLD.cancelled_by; NEW.cancelled_at := OLD.cancelled_at;
  -- Rule 11: HR cancels, with a reason, before the final LWD has passed.
  IF NEW.status = 'cancelled' THEN
    IF NOT v_manage THEN
      RAISE EXCEPTION 'only an exit manager covering the employee cancels an exit' USING ERRCODE = '42501';
    END IF;
    IF OLD.status NOT IN ('accepted', 'confirmed', 'clearing') THEN
      RAISE EXCEPTION 'an exit is cancelled while accepted, confirmed or clearing' USING ERRCODE = '23514';
    END IF;
    IF NEW.cancel_reason IS NULL THEN
      RAISE EXCEPTION 'a cancellation has its reason' USING ERRCODE = '23514';
    END IF;
    IF OLD.final_lwd IS NOT NULL AND OLD.final_lwd < v_today THEN
      RAISE EXCEPTION 'the last working day has passed: the exit is not cancelled' USING ERRCODE = '23514';
    END IF;
    IF OLD.status IN ('confirmed', 'clearing') AND OLD.prior_status IS NULL THEN
      RAISE EXCEPTION 'the employee''s status before notice is not known' USING ERRCODE = '23514';
    END IF;
    NEW.reason := OLD.reason; NEW.note := OLD.note; NEW.submitted_on := OLD.submitted_on; NEW.requested_lwd := OLD.requested_lwd;
    NEW.notice_days := OLD.notice_days; NEW.policy_lwd := OLD.policy_lwd; NEW.recovery_consent := OLD.recovery_consent;
    NEW.buyout_requested := OLD.buyout_requested; NEW.approval_request_id := OLD.approval_request_id;
    NEW.accepted_by := OLD.accepted_by; NEW.accepted_at := OLD.accepted_at; NEW.confirmed_by := OLD.confirmed_by;
    NEW.confirmed_at := OLD.confirmed_at; NEW.withdrawn_at := OLD.withdrawn_at;
    NEW.separation_type := OLD.separation_type; NEW.manager_lwd := OLD.manager_lwd; NEW.final_lwd := OLD.final_lwd;
    NEW.shortfall_days := OLD.shortfall_days; NEW.waived_days := OLD.waived_days; NEW.waiver_reason := OLD.waiver_reason;
    NEW.cancelled_by := v_user; NEW.cancelled_at := now();
    RETURN NEW;
  END IF;
  NEW.cancel_reason := OLD.cancel_reason;
  NEW.reason := OLD.reason; NEW.note := OLD.note; NEW.submitted_on := OLD.submitted_on; NEW.requested_lwd := OLD.requested_lwd;
  NEW.notice_days := OLD.notice_days; NEW.policy_lwd := OLD.policy_lwd; NEW.recovery_consent := OLD.recovery_consent;
  NEW.buyout_requested := OLD.buyout_requested; NEW.approval_request_id := OLD.approval_request_id;
  NEW.accepted_by := OLD.accepted_by; NEW.accepted_at := OLD.accepted_at; NEW.confirmed_by := OLD.confirmed_by;
  NEW.confirmed_at := OLD.confirmed_at; NEW.withdrawn_at := OLD.withdrawn_at;
  IF NEW.status = 'withdrawn' THEN
    IF OLD.status <> 'submitted' OR NOT v_self THEN
      RAISE EXCEPTION 'the employee withdraws a resignation while it is submitted' USING ERRCODE = '23514';
    END IF;
    NEW.separation_type := OLD.separation_type; NEW.manager_lwd := OLD.manager_lwd; NEW.final_lwd := OLD.final_lwd;
    NEW.shortfall_days := OLD.shortfall_days; NEW.waived_days := OLD.waived_days; NEW.waiver_reason := OLD.waiver_reason;
    NEW.withdrawn_at := now();
    RETURN NEW;
  END IF;
  IF NEW.status = 'accepted' THEN
    IF OLD.status <> 'submitted' OR v_self OR NOT EXISTS (
         SELECT 1 FROM public.approval_steps s WHERE s.tenant_id = OLD.tenant_id AND s.approval_request_id = OLD.approval_request_id
            AND s.approver_user_id = v_user AND s.status = 'approved') THEN
      RAISE EXCEPTION 'the manager step''s approver accepts a submitted resignation' USING ERRCODE = '23514';
    END IF;
    IF NEW.manager_lwd IS NOT NULL AND NEW.manager_lwd < v_today THEN
      RAISE EXCEPTION 'the proposed last working day is today or later' USING ERRCODE = '23514';
    END IF;
    NEW.separation_type := OLD.separation_type; NEW.final_lwd := OLD.final_lwd; NEW.shortfall_days := OLD.shortfall_days;
    NEW.waived_days := OLD.waived_days; NEW.waiver_reason := OLD.waiver_reason;
    NEW.accepted_by := v_user; NEW.accepted_at := now();
    RETURN NEW;
  END IF;
  IF NEW.status = 'clearing' AND OLD.status = 'confirmed' AND NOT v_manage THEN
    -- A clearer's first change (app.exit_clearance_progress): the status only.
    IF (NEW.separation_type, NEW.manager_lwd, NEW.final_lwd, NEW.shortfall_days, NEW.waived_days, NEW.waiver_reason)
       IS DISTINCT FROM (OLD.separation_type, OLD.manager_lwd, OLD.final_lwd, OLD.shortfall_days, OLD.waived_days, OLD.waiver_reason) THEN
      RAISE EXCEPTION 'a clearer changes only the case''s status' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  NEW.manager_lwd := OLD.manager_lwd;
  IF NOT v_manage THEN
    RAISE EXCEPTION 'only an exit manager covering the employee confirms an exit' USING ERRCODE = '42501';
  END IF;
  IF NOT ((OLD.status = 'accepted' AND NEW.status = 'confirmed')
          OR (OLD.status = 'submitted' AND NEW.status = 'confirmed' AND OLD.approval_request_id IS NULL)
          OR (OLD.status IN ('confirmed', 'clearing') AND NEW.status = OLD.status)
          OR (OLD.status = 'confirmed' AND NEW.status = 'clearing')) THEN
    RAISE EXCEPTION 'exit case % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.final_lwd IS NULL OR NEW.shortfall_days IS NULL THEN
    RAISE EXCEPTION 'confirming sets the final last working day and the shortfall' USING ERRCODE = '23514';
  END IF;
  IF NEW.final_lwd < v_joined THEN
    RAISE EXCEPTION 'the last working day is on or after the joining date' USING ERRCODE = '23514';
  END IF;
  IF OLD.status IN ('submitted', 'accepted') THEN
    NEW.confirmed_by := v_user; NEW.confirmed_at := now();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.exit_case_settlement_move(uuid, uuid, text, text);
DROP TRIGGER payroll_runs_settlement_moves_case ON payroll_runs;
DROP FUNCTION app.payroll_settlement_moves_case();
DROP FUNCTION app.exit_case_settlement_status(text);
DROP TRIGGER payroll_runs_settlement_opens ON payroll_runs;
DROP FUNCTION app.payroll_settlement_opens();
DELETE FROM payroll_run_line_items WHERE line_id IN (SELECT l.id FROM payroll_run_lines l JOIN payroll_runs r ON r.id = l.run_id WHERE r.kind = 'settlement');
DELETE FROM payroll_run_lines WHERE run_id IN (SELECT id FROM payroll_runs WHERE kind = 'settlement');
DELETE FROM payroll_run_lop WHERE run_id IN (SELECT id FROM payroll_runs WHERE kind = 'settlement');
DELETE FROM payroll_run_unlocks WHERE run_id IN (SELECT id FROM payroll_runs WHERE kind = 'settlement');
DELETE FROM payroll_runs WHERE kind = 'settlement';
REVOKE INSERT (exit_case_id) ON payroll_runs FROM acube_app;
DROP INDEX payroll_runs_one_settlement_an_exit;
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_settlement_case;
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_exit_case_fkey;
ALTER TABLE payroll_runs DROP COLUMN exit_case_id;
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_check;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_check CHECK (pay_date >= period AND pay_date < period + interval '2 months');
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_label_check;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_label_check
  CHECK ((kind = 'regular' AND label IS NULL) OR (kind = 'off_cycle' AND label IS NOT NULL AND length(btrim(label)) BETWEEN 3 AND 80));
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_kind_check;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_kind_check CHECK (kind IN ('regular', 'off_cycle'));
COMMENT ON COLUMN payroll_runs.kind IS 'regular: the month''s run; off_cycle: one-time pay outside it (IMP-092).';
DELETE FROM app.application_audit_actions WHERE action IN ('settlement.computed', 'settlement.viewed', 'settlement.statement_downloaded',
  'exit.settling', 'exit.settled', 'exit.closed', 'exit.letter_downloaded');