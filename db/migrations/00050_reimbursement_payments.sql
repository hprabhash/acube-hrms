-- Migration 00050 (IMP-112, CLM-001; BR-CLM-001 open): verified reimbursement claims paid with
-- salary. Provisional defaults under the owner's directives (IMPLEMENTATION_DECISIONS IMP-112;
-- BUSINESS_RULE_DECISIONS "Reimbursements (IMP-111)"). The engine decides tax by the treatment
-- kept on the claim; the database keeps what each line paid. No compliance is claimed.
--
-- 1. payroll_run_lines gains reimbursed: the line's claims, in gross, within gross less one-time
--    pay and arrears (the comparison with last month counts them with one-time pay).
-- 2. payroll_run_claim_payments: what a run's line pays for a verified claim of the line's
--    employee, in a regular run of a month on or after the expense date, the claim's own amount,
--    when no other approved or paid run (and no other row of this run) pays it. Written while
--    computing (the run's guard), removed only with the line, never changed. The claimant reads
--    their rows once the run is paid, as payslips.
-- 2a. Approving a run needs each line's payments, reimbursed total and RB_ items to agree.
-- 3. app.reimbursement_paid_period(claim): the month of the paid run that paid it, for whoever
--    reads the claim.
-- 4. app.payroll_input_marks gains a 'claims' fingerprint.
-- 5. Claim type codes are at most 17 characters, so a payslip item's code (RB_ and the type's) fits.

-- +goose Up
-- Rule 5.
ALTER TABLE claim_types DROP CONSTRAINT claim_types_code_check;
ALTER TABLE claim_types ADD CONSTRAINT claim_types_code_check CHECK (code ~ '^[A-Z][A-Z0-9_]{1,16}$');

-- Rule 1.
ALTER TABLE payroll_run_lines ADD COLUMN reimbursed numeric(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE payroll_run_lines ADD CONSTRAINT payroll_run_lines_reimbursed_check
  CHECK (reimbursed >= 0 AND reimbursed <= gross - variable_earnings - arrears_earnings);
GRANT INSERT (reimbursed) ON payroll_run_lines TO acube_app;
COMMENT ON COLUMN payroll_run_lines.reimbursed IS 'Reimbursement claims paid, included in gross (IMP-112).';

-- Rule 2.
CREATE TABLE payroll_run_claim_payments (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  run_id      uuid NOT NULL,
  line_id     uuid NOT NULL,
  claim_id    uuid NOT NULL,
  employee_id uuid NOT NULL,
  amount      numeric(12, 2) NOT NULL CHECK (amount > 0),
  taxed       boolean NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, line_id, claim_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, line_id) REFERENCES payroll_run_lines (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, claim_id) REFERENCES reimbursement_claims (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE payroll_run_claim_payments IS 'What a payroll run line pays for a verified reimbursement claim (IMP-112, CLM-001); replaced with the line.';
CREATE INDEX payroll_run_claim_payments_by_claim ON payroll_run_claim_payments (tenant_id, claim_id);
SELECT app.apply_tenant_policy('payroll_run_claim_payments');

-- +goose StatementBegin
CREATE FUNCTION app.claim_payment_check() RETURNS trigger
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
REVOKE EXECUTE ON FUNCTION app.claim_payment_check() FROM PUBLIC;
-- Named to fire after the guard (triggers fire by name), so permission is told before state.
CREATE TRIGGER payroll_run_claim_payments_verify BEFORE INSERT ON payroll_run_claim_payments
  FOR EACH ROW EXECUTE FUNCTION app.claim_payment_check();
CREATE TRIGGER payroll_run_claim_payments_guard BEFORE INSERT ON payroll_run_claim_payments
  FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER payroll_run_claim_payments_no_update BEFORE UPDATE ON payroll_run_claim_payments
  FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER payroll_run_claim_payments_no_truncate BEFORE TRUNCATE ON payroll_run_claim_payments
  FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON payroll_run_claim_payments FROM acube_app;
GRANT SELECT ON payroll_run_claim_payments TO acube_app;
GRANT INSERT (tenant_id, run_id, line_id, claim_id, employee_id, amount, taxed) ON payroll_run_claim_payments TO acube_app;
CREATE POLICY payroll_run_claim_payments_select ON payroll_run_claim_payments AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.approve')
         OR app.bound_user_reads_declarations()
         OR (app.bound_user_is_employee(employee_id) AND EXISTS (SELECT 1 FROM public.payroll_runs p
               WHERE p.tenant_id = payroll_run_claim_payments.tenant_id AND p.id = payroll_run_claim_payments.run_id
                 AND p.status = 'disbursed')));
CREATE POLICY payroll_run_claim_payments_insert ON payroll_run_claim_payments AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));

-- Approval needs every line's claim payments, its reimbursed total and its RB_ items to agree, so a
-- claim is never recorded as paid without being in the pay (Codex review, IMP-112). Named to fire
-- before the transition.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_run_claims_agree() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.status = 'computed' AND NEW.status = 'approved' AND EXISTS (
       SELECT 1 FROM public.payroll_run_lines l
        WHERE l.tenant_id = NEW.tenant_id AND l.run_id = NEW.id
          AND (l.reimbursed IS DISTINCT FROM (SELECT coalesce(sum(x.amount), 0) FROM public.payroll_run_claim_payments x
                                               WHERE x.tenant_id = l.tenant_id AND x.line_id = l.id)
               OR l.reimbursed IS DISTINCT FROM (SELECT coalesce(sum(i.amount), 0) FROM public.payroll_run_line_items i
                                                  WHERE i.tenant_id = l.tenant_id AND i.line_id = l.id
                                                    AND i.kind = 'earning' AND i.code LIKE 'RB\_%'))) THEN
    RAISE EXCEPTION 'payroll run %: claim payments do not match the pay', NEW.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_run_claims_agree() FROM PUBLIC;
CREATE TRIGGER payroll_runs_claims_agree BEFORE UPDATE OF status ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.payroll_run_claims_agree();

-- Rule 3.

-- Rule 3. The month of the paid run that paid a claim, for its claimant, its approver and payroll
-- readers; nothing for anyone else.
-- +goose StatementBegin
CREATE FUNCTION app.reimbursement_paid_period(p_claim uuid) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT min(p.period)
    FROM public.reimbursement_claims c
    JOIN public.payroll_run_claim_payments x ON x.tenant_id = c.tenant_id AND x.claim_id = c.id
    JOIN public.payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id AND p.status = 'disbursed'
   WHERE c.id = p_claim AND c.tenant_id = app.current_tenant_id()
     AND (app.bound_user_is_employee(c.employee_id) OR c.approver_user_id = app.current_user_id()
          OR app.bound_user_reads_declarations())
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.reimbursement_paid_period(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.reimbursement_paid_period(uuid) TO acube_app;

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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00050 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- The fingerprints as 00048 made them.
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
    'declarations', encode(sha256(convert_to(coalesce((
      SELECT string_agg(d.id::text, ',' ORDER BY d.id)
        FROM public.tax_declaration_submissions d
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''), 'UTF8')), 'hex'),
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
DROP TRIGGER payroll_runs_claims_agree ON payroll_runs;
DROP FUNCTION app.payroll_run_claims_agree();
DROP FUNCTION app.reimbursement_paid_period(uuid);
DROP TABLE payroll_run_claim_payments;
DROP FUNCTION app.claim_payment_check();
ALTER TABLE payroll_run_lines DROP CONSTRAINT payroll_run_lines_reimbursed_check;
ALTER TABLE payroll_run_lines DROP COLUMN reimbursed;
ALTER TABLE claim_types DROP CONSTRAINT claim_types_code_check;
ALTER TABLE claim_types ADD CONSTRAINT claim_types_code_check CHECK (code ~ '^[A-Z][A-Z0-9_]{1,19}$');
