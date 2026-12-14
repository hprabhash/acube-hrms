-- Migration 00042 (IMP-099, PAY-005, HR-009): professional-tax exemptions and two more states.
-- Provisional defaults from STATUTORY_RESEARCH_2026-12-14.md; no compliance is claimed.
--
-- 1. employee_pt_exemptions: one row per exempt employee with the class a state's law may exempt
--    (armed forces, a benchmark disability, or a parent or guardian of a child with one). The
--    class can reveal health information, so it is read and written in scope with the
--    financial-identifier permissions, as the PAN (00039). No row: no class. Payroll reads the
--    class through app.payroll_employee_pt_classes, with a payroll permission over the company.
-- 2. payroll_settings.pt_code accepts Gujarat (GJ) and West Bengal (WB).
-- 3. Audit action employee.pt_exemption_set (the change, never the class).

-- +goose Up
CREATE TABLE employee_pt_exemptions (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  employee_id uuid NOT NULL,
  class       text NOT NULL CHECK (class IN ('armed_forces', 'disability', 'disability_guardian')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, employee_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE employee_pt_exemptions IS 'Sensitive. The professional-tax exemption class a state''s law may exempt; may reveal a disability (IMP-099).';
SELECT app.apply_tenant_policy('employee_pt_exemptions');
CREATE TRIGGER employee_pt_exemptions_updated_at BEFORE UPDATE ON employee_pt_exemptions FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
REVOKE ALL ON employee_pt_exemptions FROM acube_app;
GRANT SELECT, INSERT, DELETE ON employee_pt_exemptions TO acube_app;
GRANT UPDATE (class) ON employee_pt_exemptions TO acube_app;
CREATE POLICY pt_exemptions_scope_select ON employee_pt_exemptions AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.view', employee_id)
         OR app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY pt_exemptions_scope_insert ON employee_pt_exemptions AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY pt_exemptions_scope_update ON employee_pt_exemptions AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.manage', employee_id))
  WITH CHECK (app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY pt_exemptions_scope_delete ON employee_pt_exemptions AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.manage', employee_id));

-- +goose StatementBegin
CREATE FUNCTION app.payroll_employee_pt_classes(p_employees uuid[])
RETURNS TABLE (employee_id uuid, class text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT x.employee_id, x.class FROM public.employee_pt_exemptions x
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND x.tenant_id = app.current_tenant_id() AND x.employee_id = ANY (p_employees)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_employee_pt_classes(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payroll_employee_pt_classes(uuid[]) TO acube_app;

ALTER TABLE payroll_settings DROP CONSTRAINT payroll_settings_pt_code_check;
ALTER TABLE payroll_settings ADD CONSTRAINT payroll_settings_pt_code_check CHECK (pt_code IN ('MH', 'KA', 'TS', 'TN-CHENNAI', 'GJ', 'WB'));

INSERT INTO app.application_audit_actions (action) VALUES ('employee.pt_exemption_set');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00042 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'employee.pt_exemption_set';
ALTER TABLE payroll_settings DROP CONSTRAINT payroll_settings_pt_code_check;
ALTER TABLE payroll_settings ADD CONSTRAINT payroll_settings_pt_code_check CHECK (pt_code IN ('MH', 'KA', 'TS', 'TN-CHENNAI'));
DROP FUNCTION app.payroll_employee_pt_classes(uuid[]);
DROP TABLE employee_pt_exemptions;
