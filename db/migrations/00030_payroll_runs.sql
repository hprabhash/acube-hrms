-- Migration 00030 (IMP-079): monthly payroll runs on provisional rules (owner decision
-- 2026-12-12; PAY-005, WF-19). A run is one company-month: payroll records the month's inputs
-- (one-time pay, loss-of-pay days, holds), computes every employee's line with the statutory
-- engine, reviews the exceptions, and a second person approves, which locks the month; payroll
-- then marks it disbursed, which releases the payslips to employees.
--
-- Permission codes map onto the matrix row "Payroll runs" (payroll V C E A X a; finance V X a):
-- payroll.runs.view (payroll, finance viewer), payroll.runs.manage (payroll: create, inputs,
-- compute, disburse) and payroll.runs.approve (payroll). All are sensitive (salary data, X-34).
-- PAY-005 says "finance sign-off", but the matrix gives finance no approval right (X-35): the
-- secure default is that payroll.runs.approve sits with payroll, the person who approves is
-- never the one who last computed (maker-checker), and org_admin may assign the code to any
-- role, so a finance approver needs only an assignment.
--
-- The database enforces the lifecycle: draft -> computed -> approved -> disbursed, with
-- computed -> draft whenever an input or line changes; nothing about an approved run changes
-- except that it is disbursed; approval needs computed lines and no blocking problem
-- (no bank account unless held, negative net pay). Unlocking an approved run is not offered.
-- Nobody records inputs for themselves. An employee reads their own line and its items once
-- the run is disbursed (their payslip, PAY-008). Run managers read the settings, components and
-- salaries the computation needs, and write none of them.

-- +goose Up
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('payroll.runs.view', 'tenant', 'admin_assignable', true),
  ('payroll.runs.manage', 'tenant', 'admin_assignable', true),
  ('payroll.runs.approve', 'tenant', 'admin_assignable', true);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('payroll', 'payroll.runs.view', 'use'), ('payroll', 'payroll.runs.manage', 'use'), ('payroll', 'payroll.runs.approve', 'use'),
  ('finance_viewer', 'payroll.runs.view', 'use'),
  ('org_admin', 'payroll.runs.view', 'may_assign'), ('org_admin', 'payroll.runs.manage', 'may_assign'),
  ('org_admin', 'payroll.runs.approve', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code LIKE 'payroll.runs.%'
ON CONFLICT DO NOTHING;

INSERT INTO app.application_audit_actions (action) VALUES
  ('payroll_run.created'), ('payroll_run.inputs_changed'), ('payroll_run.computed'), ('payroll_run.approved'),
  ('payroll_run.disbursed'), ('payroll_run.viewed');

CREATE TABLE payroll_runs (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  period       date NOT NULL CHECK (extract(day FROM period) = 1),
  pay_date     date NOT NULL,
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'computed', 'approved', 'disbursed')),
  computed_at  timestamptz,
  computed_by  uuid,
  approved_at  timestamptz,
  approved_by  uuid,
  disbursed_at timestamptz,
  disbursed_by uuid,
  created_by   uuid DEFAULT app.current_user_id(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, period),
  FOREIGN KEY (tenant_id, computed_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, approved_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, disbursed_by) REFERENCES users (tenant_id, id),
  CHECK (pay_date >= period AND pay_date < period + interval '2 months'),
  CHECK (status = 'draft' OR (computed_at IS NOT NULL AND computed_by IS NOT NULL)),
  CHECK ((status IN ('approved', 'disbursed')) = (approved_at IS NOT NULL AND approved_by IS NOT NULL)),
  CHECK ((status = 'disbursed') = (disbursed_at IS NOT NULL AND disbursed_by IS NOT NULL)),
  CONSTRAINT payroll_runs_maker_checker CHECK (approved_by IS NULL OR approved_by <> computed_by)
);
COMMENT ON TABLE payroll_runs IS 'A company''s payroll for one month (IMP-079); locked once approved.';
SELECT app.apply_tenant_policy('payroll_runs');

CREATE TABLE payroll_run_variable (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  run_id       uuid NOT NULL,
  employee_id  uuid NOT NULL,
  component_id uuid NOT NULL,
  amount       numeric(12, 2) NOT NULL CHECK (amount > 0),
  note         text CHECK (length(note) <= 200),
  created_by   uuid DEFAULT app.current_user_id(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, component_id) REFERENCES salary_components (tenant_id, id)
);
COMMENT ON TABLE payroll_run_variable IS 'One-time pay or deduction for one employee in one run (IMP-079).';
CREATE INDEX payroll_run_variable_run_idx ON payroll_run_variable (tenant_id, run_id);
SELECT app.apply_tenant_policy('payroll_run_variable');

CREATE TABLE payroll_run_lop (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  run_id      uuid NOT NULL,
  employee_id uuid NOT NULL,
  days        numeric(3, 1) NOT NULL CHECK (days > 0 AND days <= 31 AND days * 2 = trunc(days * 2)),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, run_id, employee_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE payroll_run_lop IS 'Loss-of-pay days, in half days, for one employee in one run (IMP-079; entered until attendance feeds it).';
SELECT app.apply_tenant_policy('payroll_run_lop');
CREATE TRIGGER payroll_run_lop_updated_at BEFORE UPDATE ON payroll_run_lop FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE payroll_run_holds (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  run_id      uuid NOT NULL,
  employee_id uuid NOT NULL,
  reason      text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
  created_by  uuid DEFAULT app.current_user_id(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, run_id, employee_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE payroll_run_holds IS 'A salary computed and taxed but not paid to the bank in this run (IMP-079).';
SELECT app.apply_tenant_policy('payroll_run_holds');

CREATE TABLE payroll_run_lines (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  run_id            uuid NOT NULL,
  employee_id       uuid NOT NULL,
  salary_id         uuid,
  period_days       smallint NOT NULL CHECK (period_days BETWEEN 1 AND 31),
  paid_days         numeric(3, 1) NOT NULL CHECK (paid_days >= 0 AND paid_days <= period_days),
  lop_days          numeric(3, 1) NOT NULL DEFAULT 0 CHECK (lop_days >= 0),
  gross             numeric(12, 2) NOT NULL CHECK (gross >= 0),
  taxable           numeric(12, 2) NOT NULL CHECK (taxable >= 0),
  deductions        numeric(12, 2) NOT NULL CHECK (deductions >= 0),
  net               numeric(12, 2) NOT NULL,
  pf_wages          numeric(12, 2) NOT NULL DEFAULT 0,
  pf_employee       numeric(12, 2) NOT NULL DEFAULT 0,
  pf_employer_epf   numeric(12, 2) NOT NULL DEFAULT 0,
  pf_eps            numeric(12, 2) NOT NULL DEFAULT 0,
  pf_edli           numeric(12, 2) NOT NULL DEFAULT 0,
  pf_admin          numeric(12, 2) NOT NULL DEFAULT 0,
  esi_employee      numeric(12, 2) NOT NULL DEFAULT 0,
  esi_employer      numeric(12, 2) NOT NULL DEFAULT 0,
  pt                numeric(12, 2) NOT NULL DEFAULT 0,
  lwf_employee      numeric(12, 2) NOT NULL DEFAULT 0,
  lwf_employer      numeric(12, 2) NOT NULL DEFAULT 0,
  tds               numeric(12, 2) NOT NULL DEFAULT 0,
  projected_taxable numeric(14, 2) NOT NULL DEFAULT 0,
  held              boolean NOT NULL DEFAULT false,
  flags             text[] NOT NULL DEFAULT '{}' CHECK (flags <@ ARRAY['joiner', 'leaver', 'lop', 'held']),
  error             text CHECK (error IN ('no_salary', 'no_bank', 'negative_net')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, run_id, employee_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, salary_id) REFERENCES employee_salaries (tenant_id, id),
  CHECK (net = gross - deductions),
  CHECK ((error IS NOT DISTINCT FROM 'no_salary') = (salary_id IS NULL))
);
COMMENT ON TABLE payroll_run_lines IS 'One employee''s computed pay in one run (IMP-079); the payslip once disbursed.';
SELECT app.apply_tenant_policy('payroll_run_lines');

CREATE TABLE payroll_run_line_items (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  line_id      uuid NOT NULL,
  component_id uuid,
  code         text NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]{1,19}$'),
  name         text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  kind         text NOT NULL CHECK (kind IN ('earning', 'deduction')),
  amount       numeric(12, 2) NOT NULL CHECK (amount >= 0),
  position     smallint NOT NULL CHECK (position BETWEEN 1 AND 100),
  UNIQUE (tenant_id, id),
  UNIQUE (line_id, position),
  FOREIGN KEY (tenant_id, line_id) REFERENCES payroll_run_lines (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, component_id) REFERENCES salary_components (tenant_id, id)
);
COMMENT ON TABLE payroll_run_line_items IS 'An earning or deduction on a run line (IMP-079); statutory deductions have no component.';
SELECT app.apply_tenant_policy('payroll_run_line_items');

-- ---- Lifecycle ----

-- +goose StatementBegin
CREATE FUNCTION app.payroll_run_transition() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.period IS DISTINCT FROM OLD.period THEN
    RAISE EXCEPTION 'a payroll run keeps its company and month' USING ERRCODE = '55000';
  END IF;
  IF NEW.status = OLD.status THEN
    IF OLD.status IN ('approved', 'disbursed') THEN
      RAISE EXCEPTION 'payroll run % is locked', OLD.id USING ERRCODE = '55000';
    END IF;
    NEW.computed_at := OLD.computed_at; NEW.computed_by := OLD.computed_by;
    NEW.approved_at := OLD.approved_at; NEW.approved_by := OLD.approved_by;
    NEW.disbursed_at := OLD.disbursed_at; NEW.disbursed_by := OLD.disbursed_by;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  CASE OLD.status || '>' || NEW.status
    WHEN 'draft>computed' THEN
      NEW.computed_at := now(); NEW.computed_by := app.current_user_id();
    WHEN 'computed>draft' THEN
      NULL;
    WHEN 'computed>approved' THEN
      IF NOT EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = OLD.tenant_id AND l.run_id = OLD.id
                       AND l.error IS DISTINCT FROM 'no_salary') THEN
        RAISE EXCEPTION 'payroll run % has no computed pay', OLD.id USING ERRCODE = '55000';
      END IF;
      IF EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = OLD.tenant_id AND l.run_id = OLD.id
                   AND l.error IN ('no_bank', 'negative_net')) THEN
        RAISE EXCEPTION 'payroll run % has problems to fix', OLD.id USING ERRCODE = '55000';
      END IF;
      NEW.approved_at := now(); NEW.approved_by := app.current_user_id();
    WHEN 'approved>disbursed' THEN
      NEW.disbursed_at := now(); NEW.disbursed_by := app.current_user_id();
    ELSE
      RAISE EXCEPTION 'a payroll run cannot move from % to %', OLD.status, NEW.status USING ERRCODE = '55000';
  END CASE;
  -- Only the transition sets who acted, and when.
  IF NEW.status <> 'computed' AND OLD.status || '>' || NEW.status <> 'draft>computed' THEN
    NEW.computed_at := OLD.computed_at; NEW.computed_by := OLD.computed_by;
  END IF;
  IF OLD.status || '>' || NEW.status <> 'computed>approved' THEN
    NEW.approved_at := OLD.approved_at; NEW.approved_by := OLD.approved_by;
  END IF;
  IF OLD.status || '>' || NEW.status <> 'approved>disbursed' THEN
    NEW.disbursed_at := OLD.disbursed_at; NEW.disbursed_by := OLD.disbursed_by;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER payroll_runs_transition BEFORE UPDATE ON payroll_runs FOR EACH ROW EXECUTE FUNCTION app.payroll_run_transition();

-- A run's inputs and lines change only while it is open; any change sends it back to draft,
-- so it must be computed again before approval.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_run_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r record;
  v_tenant uuid;
  v_run uuid;
  v_status text;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  -- Permission before state, so that a caller without the right is told so.
  IF current_user = 'acube_app' AND NOT app.bound_user_all_scope('payroll.runs.manage') THEN
    RAISE EXCEPTION 'payroll.runs.manage is required' USING ERRCODE = '42501';
  END IF;
  v_tenant := r.tenant_id;
  IF TG_TABLE_NAME = 'payroll_run_line_items' THEN
    SELECT l.run_id INTO v_run FROM public.payroll_run_lines l WHERE l.tenant_id = r.tenant_id AND l.id = r.line_id;
    IF v_run IS NULL AND TG_OP = 'DELETE' THEN
      RETURN r; -- deleted with its line, whose own guard has run
    END IF;
  ELSE
    v_run := r.run_id;
  END IF;
  SELECT p.status INTO v_status FROM public.payroll_runs p WHERE p.tenant_id = v_tenant AND p.id = v_run FOR UPDATE;
  IF v_status IS NULL OR v_status NOT IN ('draft', 'computed') THEN
    RAISE EXCEPTION 'payroll run % is locked', v_run USING ERRCODE = '55000';
  END IF;
  IF v_status = 'computed' THEN
    UPDATE public.payroll_runs SET status = 'draft' WHERE tenant_id = v_tenant AND id = v_run;
  END IF;
  RETURN r;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER payroll_run_variable_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_run_variable FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER payroll_run_lop_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_run_lop FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER payroll_run_holds_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_run_holds FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER payroll_run_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_run_lines FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();
CREATE TRIGGER payroll_run_line_items_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll_run_line_items FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard();

-- Whether the bound user has a line in the run; used by the runs policy so that it does not
-- read the lines table, whose policy reads runs.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_paid_in(p_run uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.payroll_run_lines l JOIN public.employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
     WHERE l.tenant_id = app.current_tenant_id() AND l.run_id = p_run AND e.user_id = app.current_user_id())
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_paid_in(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_paid_in(uuid) TO acube_app;

-- Which of the given employees have a primary bank account: for the run's "no bank account"
-- check, to payroll.runs.manage holders, without revealing any account detail.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_employees_with_bank(p_employees uuid[]) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT DISTINCT b.employee_id FROM public.employee_bank_accounts b
   WHERE app.bound_user_all_scope('payroll.runs.manage')
     AND b.tenant_id = app.current_tenant_id() AND b.employee_id = ANY (p_employees) AND b.is_primary
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_employees_with_bank(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payroll_employees_with_bank(uuid[]) TO acube_app;

-- ---- Grants and policies ----

-- Computing a run reads the settings, components and every salary in force: run managers
-- read them as salary holders do (00029); they still write none.
ALTER POLICY payroll_settings_select ON payroll_settings
  USING (app.bound_user_all_scope('payroll.settings.manage') OR app.bound_user_all_scope('payroll.salary.manage')
         OR app.bound_user_all_scope('payroll.runs.manage'));
ALTER POLICY salary_components_select ON salary_components
  USING (app.bound_user_all_scope('payroll.settings.manage') OR app.bound_user_all_scope('payroll.salary.manage')
         OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR EXISTS (SELECT 1 FROM public.employee_salary_lines l JOIN public.employee_salaries s ON s.tenant_id = l.tenant_id AND s.id = l.salary_id
                     WHERE l.tenant_id = salary_components.tenant_id AND l.component_id = salary_components.id
                       AND app.bound_user_is_employee(s.employee_id)));
ALTER POLICY employee_salaries_select ON employee_salaries
  USING (app.bound_user_all_scope('payroll.salary.manage') OR app.bound_user_all_scope('payroll.salary.view')
         OR app.bound_user_all_scope('payroll.runs.manage') OR app.bound_user_is_employee(employee_id));
ALTER POLICY employee_salary_lines_select ON employee_salary_lines
  USING (app.bound_user_all_scope('payroll.salary.manage') OR app.bound_user_all_scope('payroll.salary.view')
         OR app.bound_user_all_scope('payroll.runs.manage')
         OR EXISTS (SELECT 1 FROM public.employee_salaries s WHERE s.tenant_id = employee_salary_lines.tenant_id
                      AND s.id = employee_salary_lines.salary_id AND app.bound_user_is_employee(s.employee_id)));


REVOKE INSERT, UPDATE, DELETE ON payroll_runs, payroll_run_variable, payroll_run_lop, payroll_run_holds, payroll_run_lines, payroll_run_line_items FROM acube_app;
GRANT SELECT ON payroll_runs, payroll_run_variable, payroll_run_lop, payroll_run_holds, payroll_run_lines, payroll_run_line_items TO acube_app;
GRANT INSERT (id, tenant_id, period, pay_date) ON payroll_runs TO acube_app;
GRANT UPDATE (status, pay_date) ON payroll_runs TO acube_app;
GRANT INSERT (id, tenant_id, run_id, employee_id, component_id, amount, note) ON payroll_run_variable TO acube_app;
GRANT DELETE ON payroll_run_variable TO acube_app;
GRANT INSERT (tenant_id, run_id, employee_id, days) ON payroll_run_lop TO acube_app;
GRANT UPDATE (days) ON payroll_run_lop TO acube_app;
GRANT DELETE ON payroll_run_lop TO acube_app;
GRANT INSERT (tenant_id, run_id, employee_id, reason) ON payroll_run_holds TO acube_app;
GRANT DELETE ON payroll_run_holds TO acube_app;
GRANT INSERT (id, tenant_id, run_id, employee_id, salary_id, period_days, paid_days, lop_days, gross, taxable, deductions, net,
  pf_wages, pf_employee, pf_employer_epf, pf_eps, pf_edli, pf_admin, esi_employee, esi_employer, pt, lwf_employee, lwf_employer,
  tds, projected_taxable, held, flags, error) ON payroll_run_lines TO acube_app;
GRANT DELETE ON payroll_run_lines TO acube_app;
GRANT INSERT (id, tenant_id, line_id, component_id, code, name, kind, amount, position) ON payroll_run_line_items TO acube_app;
GRANT DELETE ON payroll_run_line_items TO acube_app;

-- Runs: viewers, managers and approvers read; an employee reads a disbursed run with their
-- line. Managers create and move runs; only approvers approve.
CREATE POLICY payroll_runs_select ON payroll_runs AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve')
         OR (status = 'disbursed' AND app.bound_user_paid_in(id)));
CREATE POLICY payroll_runs_insert ON payroll_runs AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage') AND status = 'draft');
CREATE POLICY payroll_runs_update ON payroll_runs AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage') OR app.bound_user_all_scope('payroll.runs.approve'))
  WITH CHECK (CASE WHEN status = 'approved' THEN app.bound_user_all_scope('payroll.runs.approve')
                   ELSE app.bound_user_all_scope('payroll.runs.manage') END);

-- Inputs: managers write, never for themselves; viewers, managers and approvers read.
CREATE POLICY payroll_run_variable_select ON payroll_run_variable AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY payroll_run_variable_insert ON payroll_run_variable AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage') AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY payroll_run_variable_delete ON payroll_run_variable AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage') AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY payroll_run_lop_select ON payroll_run_lop AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY payroll_run_lop_insert ON payroll_run_lop AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage') AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY payroll_run_lop_update ON payroll_run_lop AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage') AND NOT app.bound_user_is_employee(employee_id))
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage') AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY payroll_run_lop_delete ON payroll_run_lop AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage') AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY payroll_run_holds_select ON payroll_run_holds AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY payroll_run_holds_insert ON payroll_run_holds AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage') AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY payroll_run_holds_delete ON payroll_run_holds AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage') AND NOT app.bound_user_is_employee(employee_id));

-- Lines and items: managers write (by computing); viewers, managers and approvers read; an
-- employee reads their own once the run is disbursed.
CREATE POLICY payroll_run_lines_select ON payroll_run_lines AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve')
         OR (app.bound_user_is_employee(employee_id) AND EXISTS (SELECT 1 FROM public.payroll_runs p
               WHERE p.tenant_id = payroll_run_lines.tenant_id AND p.id = payroll_run_lines.run_id AND p.status = 'disbursed')));
CREATE POLICY payroll_run_lines_insert ON payroll_run_lines AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY payroll_run_lines_delete ON payroll_run_lines AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY payroll_run_line_items_select ON payroll_run_line_items AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve')
         OR EXISTS (SELECT 1 FROM public.payroll_run_lines l JOIN public.payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
               WHERE l.tenant_id = payroll_run_line_items.tenant_id AND l.id = payroll_run_line_items.line_id
                 AND p.status = 'disbursed' AND app.bound_user_is_employee(l.employee_id)));
CREATE POLICY payroll_run_line_items_insert ON payroll_run_line_items AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY payroll_run_line_items_delete ON payroll_run_line_items AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.manage'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00030 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER POLICY payroll_settings_select ON payroll_settings
  USING (app.bound_user_all_scope('payroll.settings.manage') OR app.bound_user_all_scope('payroll.salary.manage'));
ALTER POLICY salary_components_select ON salary_components
  USING (app.bound_user_all_scope('payroll.settings.manage') OR app.bound_user_all_scope('payroll.salary.manage')
         OR app.bound_user_all_scope('payroll.salary.view')
         OR EXISTS (SELECT 1 FROM public.employee_salary_lines l JOIN public.employee_salaries s ON s.tenant_id = l.tenant_id AND s.id = l.salary_id
                     WHERE l.tenant_id = salary_components.tenant_id AND l.component_id = salary_components.id
                       AND app.bound_user_is_employee(s.employee_id)));
ALTER POLICY employee_salaries_select ON employee_salaries
  USING (app.bound_user_all_scope('payroll.salary.manage') OR app.bound_user_all_scope('payroll.salary.view')
         OR app.bound_user_is_employee(employee_id));
ALTER POLICY employee_salary_lines_select ON employee_salary_lines
  USING (app.bound_user_all_scope('payroll.salary.manage') OR app.bound_user_all_scope('payroll.salary.view')
         OR EXISTS (SELECT 1 FROM public.employee_salaries s WHERE s.tenant_id = employee_salary_lines.tenant_id
                      AND s.id = employee_salary_lines.salary_id AND app.bound_user_is_employee(s.employee_id)));
DROP TABLE payroll_run_line_items, payroll_run_lines, payroll_run_holds, payroll_run_lop, payroll_run_variable, payroll_runs;
DROP FUNCTION app.payroll_employees_with_bank(uuid[]);
DROP FUNCTION app.bound_user_paid_in(uuid);
DROP FUNCTION app.payroll_run_guard();
DROP FUNCTION app.payroll_run_transition();
DELETE FROM app.application_audit_actions WHERE action LIKE 'payroll_run.%';
DELETE FROM public.role_permissions WHERE permission_code LIKE 'payroll.runs.%';
DELETE FROM app.default_role_permissions WHERE permission_code LIKE 'payroll.runs.%';
DELETE FROM app.permission_codes WHERE code LIKE 'payroll.runs.%';
