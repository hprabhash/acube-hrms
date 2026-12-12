-- Migration 00029 (IMP-078): payroll setup on provisional rules (owner decision 2026-12-12,
-- "Payroll unblocked (provisional)"; BR-PAY-002 and BR-PAY-003 remain open, so the choices
-- here are configurable defaults). A company's payroll settings (pay day, payable-days basis,
-- PF and ESI registration, professional-tax scheme and LWF state); its salary components,
-- each marked as wages or excluded for the Code on Wages 50% test; salary structures, whose
-- lines are a fixed amount, a percentage of CTC or of basic, or the balance; and each
-- employee's salary revisions, effective from a date, with a reason and a snapshot of the
-- monthly amounts. A revision is never edited: a later one supersedes it (PAY-003, PAY-004).
-- Permission codes map onto the role matrix (docs/product/ROLE_PERMISSION_MATRIX.md):
-- payroll.settings.manage (row "Payroll settings", payroll V E a), payroll.salary.manage
-- (row "Salary structures", HR V E a and payroll V C E A a), payroll.salary.view (finance
-- viewer V; row "Salary data in reports"). An employee reads their own salary (V o). Nobody
-- records their own salary. All codes are sensitive (salary data, RPT-003, SEC-005).

-- +goose Up
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('payroll.settings.manage', 'tenant', 'admin_assignable', true),
  ('payroll.salary.view', 'tenant', 'admin_assignable', true),
  ('payroll.salary.manage', 'tenant', 'admin_assignable', true);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('payroll', 'payroll.settings.manage', 'use'), ('payroll', 'payroll.salary.manage', 'use'),
  ('hr', 'payroll.salary.manage', 'use'), ('finance_viewer', 'payroll.salary.view', 'use'),
  ('org_admin', 'payroll.settings.manage', 'may_assign'), ('org_admin', 'payroll.salary.manage', 'may_assign'),
  ('org_admin', 'payroll.salary.view', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code LIKE 'payroll.%'
ON CONFLICT DO NOTHING;

INSERT INTO app.application_audit_actions (action) VALUES
  ('payroll_settings.updated'), ('salary_component.created'), ('salary_component.updated'),
  ('salary_structure.created'), ('salary_structure.updated'), ('employee_salary.created'), ('employee_salary.viewed');

CREATE TABLE payroll_settings (
  tenant_id          uuid PRIMARY KEY REFERENCES tenants (id),
  pay_day            smallint NOT NULL DEFAULT 1 CHECK (pay_day BETWEEN 1 AND 31),
  -- BR-PAY-003 is open: the calendar month is the default; 26 or 30 fixed days are options.
  payable_days_basis text NOT NULL DEFAULT 'calendar' CHECK (payable_days_basis IN ('calendar', 'fixed_26', 'fixed_30')),
  pf_enabled         boolean NOT NULL DEFAULT false,
  esi_enabled        boolean NOT NULL DEFAULT false,
  -- The schemes the statutory engine has rules for (internal/payroll/statutory).
  pt_code            text CHECK (pt_code IN ('MH', 'KA', 'TS', 'TN-CHENNAI')),
  lwf_state          text CHECK (lwf_state IN ('MH', 'KA', 'TS', 'TN')),
  default_regime     text NOT NULL DEFAULT 'new' CHECK (default_regime IN ('new', 'old')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE payroll_settings IS 'A company''s payroll settings (IMP-078); provisional defaults.';
SELECT app.apply_tenant_policy('payroll_settings');
CREATE TRIGGER payroll_settings_updated_at BEFORE UPDATE ON payroll_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE salary_components (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  code        text NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]{1,19}$'),
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  kind        text NOT NULL CHECK (kind IN ('earning', 'deduction')),
  -- For the Code on Wages test: wages (basic, DA, retaining allowance) or excluded.
  wage_class  text NOT NULL CHECK (wage_class IN ('wages', 'excluded', 'none')),
  taxable     boolean NOT NULL DEFAULT true,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  CHECK ((kind = 'deduction') = (wage_class = 'none'))
);
COMMENT ON TABLE salary_components IS 'An earning or deduction a salary is made of (IMP-078).';
SELECT app.apply_tenant_policy('salary_components');
CREATE TRIGGER salary_components_updated_at BEFORE UPDATE ON salary_components FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE salary_structures (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  description text CHECK (length(description) <= 500),
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);
COMMENT ON TABLE salary_structures IS 'A salary template: how CTC splits into components (IMP-078).';
SELECT app.apply_tenant_policy('salary_structures');
CREATE TRIGGER salary_structures_updated_at BEFORE UPDATE ON salary_structures FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE salary_structure_lines (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  structure_id uuid NOT NULL,
  component_id uuid NOT NULL,
  calc         text NOT NULL CHECK (calc IN ('fixed', 'percent_ctc', 'percent_basic', 'balance')),
  value        numeric(12, 2),
  position     smallint NOT NULL CHECK (position BETWEEN 1 AND 50),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (structure_id, component_id),
  FOREIGN KEY (tenant_id, structure_id) REFERENCES salary_structures (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, component_id) REFERENCES salary_components (tenant_id, id),
  CHECK (CASE calc WHEN 'balance' THEN value IS NULL
                   WHEN 'fixed' THEN value IS NOT NULL AND value >= 0
                   ELSE value IS NOT NULL AND value BETWEEN 0 AND 100 END)
);
CREATE UNIQUE INDEX salary_structure_lines_one_balance ON salary_structure_lines (structure_id) WHERE calc = 'balance';
SELECT app.apply_tenant_policy('salary_structure_lines');
CREATE TRIGGER salary_structure_lines_updated_at BEFORE UPDATE ON salary_structure_lines FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE employee_salaries (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  employee_id    uuid NOT NULL,
  effective_from date NOT NULL,
  annual_ctc     numeric(12, 2) NOT NULL CHECK (annual_ctc > 0),
  structure_id   uuid NOT NULL,
  reason         text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  created_by     uuid DEFAULT app.current_user_id(),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, employee_id, effective_from),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, structure_id) REFERENCES salary_structures (tenant_id, id)
);
COMMENT ON TABLE employee_salaries IS 'An employee''s salary from a date; never edited, superseded by a later revision (IMP-078).';
CREATE INDEX employee_salaries_employee_idx ON employee_salaries (tenant_id, employee_id, effective_from DESC);
SELECT app.apply_tenant_policy('employee_salaries');

CREATE TABLE employee_salary_lines (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  salary_id      uuid NOT NULL,
  component_id   uuid NOT NULL,
  monthly_amount numeric(12, 2) NOT NULL CHECK (monthly_amount >= 0),
  UNIQUE (tenant_id, id),
  UNIQUE (salary_id, component_id),
  FOREIGN KEY (tenant_id, salary_id) REFERENCES employee_salaries (tenant_id, id),
  FOREIGN KEY (tenant_id, component_id) REFERENCES salary_components (tenant_id, id)
);
COMMENT ON TABLE employee_salary_lines IS 'The monthly amount of each component in a salary revision (IMP-078).';
SELECT app.apply_tenant_policy('employee_salary_lines');

REVOKE INSERT, UPDATE, DELETE ON payroll_settings, salary_components, salary_structures, salary_structure_lines, employee_salaries, employee_salary_lines FROM acube_app;
GRANT SELECT ON payroll_settings, salary_components, salary_structures, salary_structure_lines, employee_salaries, employee_salary_lines TO acube_app;
GRANT INSERT (tenant_id, pay_day, payable_days_basis, pf_enabled, esi_enabled, pt_code, lwf_state, default_regime) ON payroll_settings TO acube_app;
GRANT UPDATE (pay_day, payable_days_basis, pf_enabled, esi_enabled, pt_code, lwf_state, default_regime) ON payroll_settings TO acube_app;
GRANT INSERT (id, tenant_id, code, name, kind, wage_class, taxable) ON salary_components TO acube_app;
GRANT UPDATE (name, taxable, active) ON salary_components TO acube_app;
GRANT INSERT (id, tenant_id, name, description) ON salary_structures TO acube_app;
GRANT UPDATE (name, description, active) ON salary_structures TO acube_app;
GRANT INSERT (id, tenant_id, structure_id, component_id, calc, value, position) ON salary_structure_lines TO acube_app;
GRANT UPDATE (calc, value, position) ON salary_structure_lines TO acube_app;
GRANT DELETE ON salary_structure_lines TO acube_app;
-- Revisions and their lines are insert-only: no UPDATE or DELETE grant.
GRANT INSERT (id, tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason) ON employee_salaries TO acube_app;
GRANT INSERT (id, tenant_id, salary_id, component_id, monthly_amount) ON employee_salary_lines TO acube_app;

-- Settings: payroll.settings.manage reads and writes; salary managers read (for the run).
CREATE POLICY payroll_settings_select ON payroll_settings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage') OR app.bound_user_all_scope('payroll.salary.manage'));
CREATE POLICY payroll_settings_insert ON payroll_settings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));
CREATE POLICY payroll_settings_update ON payroll_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage')) WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));

-- Components: settings holders write; anyone who handles salaries reads.
CREATE POLICY salary_components_select ON salary_components AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage') OR app.bound_user_all_scope('payroll.salary.manage')
         OR app.bound_user_all_scope('payroll.salary.view')
         OR EXISTS (SELECT 1 FROM public.employee_salary_lines l JOIN public.employee_salaries s ON s.tenant_id = l.tenant_id AND s.id = l.salary_id
                     WHERE l.tenant_id = salary_components.tenant_id AND l.component_id = salary_components.id
                       AND app.bound_user_is_employee(s.employee_id)));
CREATE POLICY salary_components_insert ON salary_components AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));
CREATE POLICY salary_components_update ON salary_components AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage')) WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));

-- Structures and their lines: salary managers write; salary viewers read; an employee reads
-- the structure named on their own salary (not its lines).
CREATE POLICY salary_structures_select ON salary_structures AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.salary.manage') OR app.bound_user_all_scope('payroll.salary.view')
         OR app.bound_user_all_scope('payroll.settings.manage')
         OR EXISTS (SELECT 1 FROM public.employee_salaries s WHERE s.tenant_id = salary_structures.tenant_id
                      AND s.structure_id = salary_structures.id AND app.bound_user_is_employee(s.employee_id)));
CREATE POLICY salary_structures_insert ON salary_structures AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage'));
CREATE POLICY salary_structures_update ON salary_structures AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.salary.manage')) WITH CHECK (app.bound_user_all_scope('payroll.salary.manage'));
CREATE POLICY salary_structure_lines_select ON salary_structure_lines AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.salary.manage') OR app.bound_user_all_scope('payroll.salary.view')
         OR app.bound_user_all_scope('payroll.settings.manage'));
CREATE POLICY salary_structure_lines_insert ON salary_structure_lines AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage'));
CREATE POLICY salary_structure_lines_update ON salary_structure_lines AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.salary.manage')) WITH CHECK (app.bound_user_all_scope('payroll.salary.manage'));
CREATE POLICY salary_structure_lines_delete ON salary_structure_lines AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.salary.manage'));

-- Salaries: salary managers and viewers read all; an employee reads their own; a salary
-- manager records revisions for others, never for themselves.
CREATE POLICY employee_salaries_select ON employee_salaries AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.salary.manage') OR app.bound_user_all_scope('payroll.salary.view')
         OR app.bound_user_is_employee(employee_id));
CREATE POLICY employee_salaries_insert ON employee_salaries AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage') AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY employee_salary_lines_select ON employee_salary_lines AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.salary.manage') OR app.bound_user_all_scope('payroll.salary.view')
         OR EXISTS (SELECT 1 FROM public.employee_salaries s WHERE s.tenant_id = employee_salary_lines.tenant_id
                      AND s.id = employee_salary_lines.salary_id AND app.bound_user_is_employee(s.employee_id)));
CREATE POLICY employee_salary_lines_insert ON employee_salary_lines AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage')
              AND EXISTS (SELECT 1 FROM public.employee_salaries s WHERE s.tenant_id = employee_salary_lines.tenant_id
                            AND s.id = employee_salary_lines.salary_id AND NOT app.bound_user_is_employee(s.employee_id)));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00029 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE employee_salary_lines, employee_salaries, salary_structure_lines, salary_structures, salary_components, payroll_settings;
DELETE FROM app.application_audit_actions WHERE action IN ('payroll_settings.updated', 'salary_component.created', 'salary_component.updated',
  'salary_structure.created', 'salary_structure.updated', 'employee_salary.created', 'employee_salary.viewed');
DELETE FROM public.role_permissions WHERE permission_code LIKE 'payroll.%';
DELETE FROM app.default_role_permissions WHERE permission_code LIKE 'payroll.%';
DELETE FROM app.permission_codes WHERE code LIKE 'payroll.%';
