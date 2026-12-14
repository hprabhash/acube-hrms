-- Migration 00048 (IMP-108, LOAN-001, LOAN-002; BR-LOAN-001 open): loans and advances.
-- Provisional defaults under the owner's directives (IMPLEMENTATION_DECISIONS IMP-108;
-- BUSINESS_RULE_DECISIONS "Loans and advances (IMP-108)"). The limits, tenures and interest are
-- checked by the API from a versioned rule (package loanplan); the database keeps the terms and
-- who decided what. No compliance is claimed.
--
-- 1. employee_loans: an employee requests their own (pending, numbered LN-YYYY-NNN per company
--    and year), and may cancel it while pending. Payroll (salary managers) approves or rejects
--    it with a reason, never their own; an approved loan is recovered from the month of approval
--    (the company's today). Payroll may mark an approved loan to be settled in the next regular
--    run, with a reason, once. The terms never change; nothing is deleted.
-- 2. payroll_run_loan_recoveries: what a run's line recovers for an approved loan of the line's
--    employee, written while computing (the run's guard), removed only with the line, never
--    changed. The employee reads their recovery rows once the run is paid, as payslips; their
--    balance comes from app.employee_loan_recovered, which counts approved runs too, so it and
--    "one at a time" agree with payroll's.
-- 3. Audit actions loan.requested, .cancelled, .approved, .rejected, .settlement_set and
--    .list_viewed.
-- 4. app.payroll_input_marks gains a 'loans' fingerprint.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES
  ('loan.requested'), ('loan.cancelled'), ('loan.approved'), ('loan.rejected'), ('loan.settlement_set'), ('loan.list_viewed');

CREATE TABLE employee_loans (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  number              text NOT NULL CHECK (number ~ '^LN-[0-9]{4}-[0-9]{3,}$'),
  kind                text NOT NULL CHECK (kind IN ('advance', 'loan')),
  principal           numeric(12, 2) NOT NULL CHECK (principal > 0),
  months              smallint NOT NULL CHECK (months BETWEEN 1 AND 60),
  annual_rate_bp      int NOT NULL CHECK (annual_rate_bp BETWEEN 0 AND 10000),
  instalment          numeric(12, 2) NOT NULL CHECK (instalment > 0),
  total_repayable     numeric(12, 2) NOT NULL,
  purpose             text NOT NULL CHECK (length(btrim(purpose)) BETWEEN 3 AND 300),
  rule_from           date NOT NULL,
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by        uuid NOT NULL DEFAULT app.current_user_id(),
  requested_at        timestamptz NOT NULL DEFAULT now(),
  decided_by          uuid,
  decided_at          timestamptz,
  decision_reason     text CHECK (length(btrim(decision_reason)) BETWEEN 3 AND 300),
  start_period        date CHECK (extract(day FROM start_period) = 1),
  settle_reason       text CHECK (length(btrim(settle_reason)) BETWEEN 3 AND 300),
  settle_requested_by uuid,
  settle_requested_at timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, settle_requested_by) REFERENCES users (tenant_id, id),
  CHECK (total_repayable >= principal),
  CHECK ((status IN ('approved', 'rejected', 'cancelled')) = (decided_at IS NOT NULL AND decided_by IS NOT NULL)),
  CHECK ((status = 'approved') = (start_period IS NOT NULL)),
  CHECK (status <> 'rejected' OR decision_reason IS NOT NULL),
  CHECK (settle_reason IS NULL OR status = 'approved'),
  CHECK ((settle_reason IS NULL) = (settle_requested_at IS NULL AND settle_requested_by IS NULL))
);
COMMENT ON TABLE employee_loans IS 'A salary advance or personal loan an employee requested, and payroll''s decision (IMP-108, LOAN-001).';
CREATE INDEX employee_loans_by_employee ON employee_loans (tenant_id, employee_id, status);
SELECT app.apply_tenant_policy('employee_loans');

-- Rule 1. Numbering counts the company's loans, so the function runs with the owner's rights.
-- +goose StatementBegin
CREATE FUNCTION app.employee_loan_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_today date;
  v_year int;
  v_n int;
  v_mine boolean;
BEGIN
  -- The company's today, read directly: app.company_today is not granted to acube_app.
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = NEW.tenant_id;
  IF TG_OP = 'INSERT' THEN
    IF v_user IS NOT NULL THEN
      NEW.requested_by := v_user;
      NEW.status := 'pending';
    END IF;
    NEW.requested_at := now();
    v_year := extract(year FROM v_today)::int;
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text || ':employee_loans', 0));
    SELECT count(*) + 1 INTO v_n FROM public.employee_loans l
     WHERE l.tenant_id = NEW.tenant_id AND l.number LIKE 'LN-' || v_year || '-%';
    NEW.number := 'LN-' || v_year || '-' || lpad(v_n::text, 3, '0');
    RETURN NEW;
  END IF;

  -- The terms never change.
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id; NEW.number := OLD.number;
  NEW.kind := OLD.kind; NEW.principal := OLD.principal; NEW.months := OLD.months; NEW.annual_rate_bp := OLD.annual_rate_bp;
  NEW.instalment := OLD.instalment; NEW.total_repayable := OLD.total_repayable; NEW.purpose := OLD.purpose;
  NEW.rule_from := OLD.rule_from; NEW.requested_by := OLD.requested_by; NEW.requested_at := OLD.requested_at;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); bound sessions are checked below
  END IF;
  v_mine := app.bound_user_is_employee(OLD.employee_id);

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status <> 'pending' THEN
      RAISE EXCEPTION 'loan % is already %', OLD.number, OLD.status USING ERRCODE = '55000';
    ELSIF NEW.status = 'cancelled' AND NOT v_mine THEN
      RAISE EXCEPTION 'only the borrower cancels a request' USING ERRCODE = '55000';
    ELSIF NEW.status IN ('approved', 'rejected') AND v_mine THEN
      RAISE EXCEPTION 'nobody decides their own loan' USING ERRCODE = '55000';
    ELSIF NEW.status NOT IN ('approved', 'rejected', 'cancelled') THEN
      RAISE EXCEPTION 'a request is approved, rejected or cancelled' USING ERRCODE = '55000';
    END IF;
    NEW.decided_at := now();
    NEW.decided_by := v_user;
    NEW.start_period := CASE WHEN NEW.status = 'approved' THEN date_trunc('month', v_today)::date END;
  ELSE
    NEW.decided_at := OLD.decided_at; NEW.decided_by := OLD.decided_by; NEW.start_period := OLD.start_period;
    NEW.decision_reason := OLD.decision_reason;
  END IF;

  IF NEW.settle_reason IS DISTINCT FROM OLD.settle_reason THEN
    IF OLD.settle_reason IS NOT NULL OR OLD.status <> 'approved' OR v_mine THEN
      RAISE EXCEPTION 'loan % cannot be marked to settle', OLD.number USING ERRCODE = '55000';
    END IF;
    NEW.settle_requested_at := now();
    NEW.settle_requested_by := v_user;
  ELSE
    NEW.settle_requested_at := OLD.settle_requested_at; NEW.settle_requested_by := OLD.settle_requested_by;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_loan_write() FROM PUBLIC;
CREATE TRIGGER employee_loans_write BEFORE INSERT OR UPDATE ON employee_loans
  FOR EACH ROW EXECUTE FUNCTION app.employee_loan_write();
CREATE TRIGGER employee_loans_no_delete BEFORE DELETE ON employee_loans FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER employee_loans_no_truncate BEFORE TRUNCATE ON employee_loans FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON employee_loans FROM acube_app;
GRANT SELECT ON employee_loans TO acube_app;
GRANT INSERT (tenant_id, employee_id, kind, principal, months, annual_rate_bp, instalment, total_repayable, purpose, rule_from),
  UPDATE (status, decision_reason, settle_reason) ON employee_loans TO acube_app;

-- Readers are the tax declarations' payroll readers: salary readers and run managers (computing
-- reads loans).
CREATE POLICY employee_loans_select ON employee_loans AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations());
CREATE POLICY employee_loans_insert ON employee_loans AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id));
CREATE POLICY employee_loans_update ON employee_loans AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'))
  WITH CHECK (app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'));

-- Rule 2.
CREATE TABLE payroll_run_loan_recoveries (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  run_id      uuid NOT NULL,
  line_id     uuid NOT NULL,
  loan_id     uuid NOT NULL,
  employee_id uuid NOT NULL,
  amount      numeric(12, 2) NOT NULL CHECK (amount > 0),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, line_id, loan_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, line_id) REFERENCES payroll_run_lines (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, loan_id) REFERENCES employee_loans (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE payroll_run_loan_recoveries IS 'What a payroll run line recovers for a loan or advance (IMP-108, LOAN-002); replaced with the line.';
CREATE INDEX payroll_run_loan_recoveries_by_loan ON payroll_run_loan_recoveries (tenant_id, loan_id);
SELECT app.apply_tenant_policy('payroll_run_loan_recoveries');

-- The line is the run's, and the loan an approved one of the line's employee; the run is a regular
-- one of a month from the loan's first, and the amount within what other approved or paid runs, and
-- this run's other rows, leave unrecovered (Codex review, IMP-108).
-- +goose StatementBegin
CREATE FUNCTION app.loan_recovery_check() RETURNS trigger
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
REVOKE EXECUTE ON FUNCTION app.loan_recovery_check() FROM PUBLIC;
CREATE TRIGGER payroll_run_loan_recoveries_guard BEFORE INSERT ON payroll_run_loan_recoveries
  FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER payroll_run_loan_recoveries_check BEFORE INSERT ON payroll_run_loan_recoveries
  FOR EACH ROW EXECUTE FUNCTION app.loan_recovery_check();
CREATE TRIGGER payroll_run_loan_recoveries_no_update BEFORE UPDATE ON payroll_run_loan_recoveries
  FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER payroll_run_loan_recoveries_no_truncate BEFORE TRUNCATE ON payroll_run_loan_recoveries
  FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON payroll_run_loan_recoveries FROM acube_app;
GRANT SELECT ON payroll_run_loan_recoveries TO acube_app;
GRANT INSERT (tenant_id, run_id, line_id, loan_id, employee_id, amount) ON payroll_run_loan_recoveries TO acube_app;
CREATE POLICY payroll_run_loan_recoveries_select ON payroll_run_loan_recoveries AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.approve')
         OR app.bound_user_reads_declarations()
         OR (app.bound_user_is_employee(employee_id) AND EXISTS (SELECT 1 FROM public.payroll_runs p
               WHERE p.tenant_id = payroll_run_loan_recoveries.tenant_id AND p.id = payroll_run_loan_recoveries.run_id
                 AND p.status = 'disbursed')));
CREATE POLICY payroll_run_loan_recoveries_insert ON payroll_run_loan_recoveries AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));

-- A loan's recoveries in approved or paid runs, for its borrower and payroll readers (an
-- employee does not see an approved run before it is paid). Nothing for anyone else.
-- +goose StatementBegin
CREATE FUNCTION app.employee_loan_recovered(p_loan uuid) RETURNS TABLE (recovered numeric, recoveries int, last_period date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(sum(x.amount), 0), count(x.id)::int, max(p.period)
    FROM public.employee_loans o
    LEFT JOIN public.payroll_run_loan_recoveries x ON x.tenant_id = o.tenant_id AND x.loan_id = o.id
      AND EXISTS (SELECT 1 FROM public.payroll_runs p2 WHERE p2.tenant_id = x.tenant_id AND p2.id = x.run_id
                    AND p2.status IN ('approved', 'disbursed'))
    LEFT JOIN public.payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id
   WHERE o.id = p_loan AND o.tenant_id = app.current_tenant_id()
     AND (app.bound_user_is_employee(o.employee_id) OR app.bound_user_reads_declarations())
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_loan_recovered(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.employee_loan_recovered(uuid) TO acube_app;

-- Rule 4.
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
     WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id;
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period);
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
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'));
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
    RAISE EXCEPTION 'migration 00048 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- The fingerprints as 00046 made them.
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
     WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id;
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period);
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
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''), 'UTF8')), 'hex'));
END
$$;
-- +goose StatementEnd
DROP TABLE payroll_run_loan_recoveries;
DROP TABLE employee_loans;
DROP FUNCTION app.employee_loan_recovered(uuid);
DROP FUNCTION app.loan_recovery_check();
DROP FUNCTION app.employee_loan_write();
DELETE FROM app.application_audit_actions
 WHERE action IN ('loan.requested', 'loan.cancelled', 'loan.approved', 'loan.rejected', 'loan.settlement_set', 'loan.list_viewed');