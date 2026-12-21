-- Migration 00155 (Z-27g; KL-122; owner decision 2026-12-16, F2): the days a closed leave year
-- encashes under the OSH Code are paid. Closing a year under the OSH Code records, per employee and
-- leave type, the days above the carry-forward cap as encashed (00072, leave_year_closing_lines);
-- until now no payroll line paid them.
--   1. payroll_run_leave_encashments: each closing line a monthly run (or a leaver's settlement)
--      pays, with its days and amount; written only by computing, like the late leave adjustments
--      (00134). A line is paid by a run for a month after the closed year, for its own employee, all
--      its encashed days.
--   2. Approval refuses a closing line another approved or paid run has paid.
--   3. app.leave_encashments_due(period): the closing lines not yet paid by an approved or paid
--      run, for all-branch payroll run managers (the closing lines' row policy shows payroll none).
-- The amount is priced by the API at the leave policy's encashment rate (F2) and paid as taxable
-- pay that is not wages for PF or ESI (EXIT_SETTLEMENT_RESEARCH_2026-12-15 section 3: leave
-- encashment is not wages, MoLE FAQ; encashment during service is fully taxable). Provisional; no
-- compliance is claimed.

-- +goose Up
CREATE TABLE payroll_run_leave_encashments (
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  run_id          uuid NOT NULL,
  employee_id     uuid NOT NULL,
  closing_line_id uuid NOT NULL,
  days            numeric(6, 1) NOT NULL CHECK (days > 0),
  amount          numeric(12, 2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (tenant_id, run_id, closing_line_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, closing_line_id) REFERENCES leave_year_closing_lines (tenant_id, id)
);
COMMENT ON TABLE payroll_run_leave_encashments IS 'Leave days a closed year encashed under the OSH Code, paid by a monthly run or a leaver''s settlement (Z-27g, KL-122; F2).';
CREATE INDEX payroll_run_leave_encashments_line_idx ON payroll_run_leave_encashments (tenant_id, closing_line_id);
SELECT app.apply_tenant_policy('payroll_run_leave_encashments');

-- The closing lines' row policy shows payroll none, so the row check runs as the owner.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_leave_encashment_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_kind text;
  v_period date;
  v_employee uuid;
  v_days numeric;
  v_year integer;
BEGIN
  SELECT r.kind, r.period INTO v_kind, v_period FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id;
  IF v_kind IS NULL OR v_kind NOT IN ('regular', 'settlement') THEN
    RAISE EXCEPTION 'year-end leave encashment is paid by a monthly run or a settlement' USING ERRCODE = '23514';
  END IF;
  SELECT l.employee_id, l.encashed, c.year INTO v_employee, v_days, v_year
    FROM public.leave_year_closing_lines l JOIN public.leave_year_closings c ON c.tenant_id = l.tenant_id AND c.id = l.closing_id
   WHERE l.tenant_id = NEW.tenant_id AND l.id = NEW.closing_line_id;
  IF v_employee IS DISTINCT FROM NEW.employee_id OR v_days IS DISTINCT FROM NEW.days THEN
    RAISE EXCEPTION 'a run pays all the days a closing line encashed, to its own employee' USING ERRCODE = '23514';
  END IF;
  IF v_year >= extract(year FROM v_period) THEN
    RAISE EXCEPTION 'year-end leave encashment is paid in a month after the closed year' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.payroll_leave_encashment_row() FROM PUBLIC;
CREATE TRIGGER payroll_run_leave_encashments_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_run_leave_encashments
  FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER payroll_run_leave_encashments_row BEFORE INSERT ON payroll_run_leave_encashments
  FOR EACH ROW EXECUTE FUNCTION app.payroll_leave_encashment_row();

-- 2. The same company lock as arrears and late leave serialises the approvals.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_leave_encashments_unpaid() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved'
     AND EXISTS (SELECT 1 FROM public.payroll_run_leave_encashments a WHERE a.tenant_id = NEW.tenant_id AND a.run_id = NEW.id) THEN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'approve a payroll run with year-end leave encashment under READ COMMITTED' USING ERRCODE = '25001';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-arrears:' || NEW.tenant_id::text, 0));
    IF EXISTS (SELECT 1 FROM public.payroll_run_leave_encashments a
                 JOIN public.payroll_run_leave_encashments o ON o.tenant_id = a.tenant_id AND o.closing_line_id = a.closing_line_id AND o.run_id <> a.run_id
                 JOIN public.payroll_runs p ON p.tenant_id = o.tenant_id AND p.id = o.run_id
                WHERE a.tenant_id = NEW.tenant_id AND a.run_id = NEW.id AND p.status IN ('approved', 'disbursed')) THEN
      RAISE EXCEPTION 'payroll run % pays year-end leave encashment another run has paid', NEW.id USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.payroll_leave_encashments_unpaid() FROM PUBLIC;
CREATE TRIGGER payroll_runs_leave_encashments_unpaid BEFORE UPDATE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.payroll_leave_encashments_unpaid();

REVOKE INSERT, UPDATE, DELETE ON payroll_run_leave_encashments FROM acube_app;
GRANT SELECT ON payroll_run_leave_encashments TO acube_app;
GRANT INSERT (tenant_id, run_id, employee_id, closing_line_id, days, amount) ON payroll_run_leave_encashments TO acube_app;
GRANT DELETE ON payroll_run_leave_encashments TO acube_app;
-- Like the late leave adjustments: viewers, managers and approvers read; managers write, by computing.
CREATE POLICY payroll_run_leave_encashments_select ON payroll_run_leave_encashments AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY payroll_run_leave_encashments_insert ON payroll_run_leave_encashments AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY payroll_run_leave_encashments_delete ON payroll_run_leave_encashments AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage'));

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.leave_encashments_due(p_period date)
RETURNS TABLE (closing_line_id uuid, employee_id uuid, leave_type text, year integer, days numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT l.id, l.employee_id, t.name, c.year, l.encashed
    FROM public.leave_year_closing_lines l
    JOIN public.leave_year_closings c ON c.tenant_id = l.tenant_id AND c.id = l.closing_id
    JOIN public.leave_types t ON t.tenant_id = l.tenant_id AND t.id = l.leave_type_id
   WHERE l.tenant_id = app.current_tenant_id() AND l.encashed > 0 AND c.year < extract(year FROM p_period)
     AND app.current_user_id() IS NOT NULL AND app.bound_user_all_scope('payroll.runs.manage')
     AND NOT EXISTS (SELECT 1 FROM public.payroll_run_leave_encashments a
                       JOIN public.payroll_runs r ON r.tenant_id = a.tenant_id AND r.id = a.run_id
                      WHERE a.tenant_id = l.tenant_id AND a.closing_line_id = l.id AND r.status IN ('approved', 'disbursed'))
   ORDER BY l.employee_id, c.year, t.name
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_encashments_due(date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.leave_encashments_due(date) TO acube_app;
COMMENT ON FUNCTION app.leave_encashments_due(date) IS 'Leave days closed years encashed under the OSH Code (F2) that no approved or paid run has paid, for a run of the given month (closed years before it only). To all-branch payroll run managers (Z-27g, KL-122).';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00155 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.leave_encashments_due(date);
DROP TRIGGER payroll_runs_leave_encashments_unpaid ON payroll_runs;
DROP FUNCTION app.payroll_leave_encashments_unpaid();
DROP TABLE payroll_run_leave_encashments;
DROP FUNCTION app.payroll_leave_encashment_row();
