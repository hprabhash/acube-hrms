-- Migration 00043 (IMP-101, PAY-005): input fingerprints on payroll runs.
--
-- 1. payroll_runs.input_marks keeps, when a run is computed, a SHA-256 per input category of
--    what the computation reads. NULL for runs computed before this migration.
-- 2. app.payroll_input_marks(run) works the fingerprints out now. It is SECURITY DEFINER so the
--    answer does not depend on who asks: a payroll viewer or approver cannot read salaries, bank
--    accounts or PANs, but is told when they changed. It answers fingerprints only, never values,
--    and only to a bound user with a payroll-runs permission over the whole company, for a run
--    of the caller's company (NULL otherwise). The categories:
--      people      who is in the run (a monthly run: everyone employed in the month; an
--                  off-cycle run: the people with one-time pay) and their joining, exit and
--                  birth dates and gender
--      salaries    their revisions in force by the month's end, and the revisions' lines with
--                  the salary components they use
--      leave       their approved unpaid leave in the month (app.payroll_unpaid_leave)
--      bank        who has a primary bank account
--      tax_ids     PAN last five characters and status, and the PT exemption class
--      earlier_pay which runs of the tax year are approved or paid: before this month, and this
--                  month's off-cycle runs for a monthly run; any other run up to this month for
--                  an off-cycle run (what the tax projection reads)
--      settings    the payroll settings the computation uses
--    The run's own inputs (one-time pay, holds, loss of pay entered by hand) are not
--    fingerprinted: changing them returns the run to draft.

-- +goose Up
ALTER TABLE payroll_runs ADD COLUMN input_marks jsonb;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_input_marks_check
  CHECK (input_marks IS NULL OR jsonb_typeof(input_marks) = 'object');
COMMENT ON COLUMN payroll_runs.input_marks IS 'SHA-256 per input category of what the last computation read (IMP-101); fingerprints only';
GRANT UPDATE (input_marks) ON payroll_runs TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.payroll_input_marks(p_run uuid) RETURNS jsonb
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
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''), 'UTF8')), 'hex'));
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_input_marks(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payroll_input_marks(uuid) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00043 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.payroll_input_marks(uuid);
REVOKE UPDATE (input_marks) ON payroll_runs FROM acube_app;
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_input_marks_check;
ALTER TABLE payroll_runs DROP COLUMN input_marks;
