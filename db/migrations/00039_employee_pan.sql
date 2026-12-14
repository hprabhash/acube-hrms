-- Migration 00039 (IMP-096, PAY-005, HR-009): the employee's PAN and salary TDS without one.
-- Provisional default under the owner's directives of 2026-12-13 and 2026-12-14
-- (BUSINESS_RULE_DECISIONS.md, "Salary TDS without PAN").
--
-- 1. employee_tax_ids: one row per employee, the PAN sealed by the application's field cipher
--    bound to the company and employee; only the last five characters in clear, for the masked
--    display. Read and written within the caller's scope with the financial-identifier
--    permissions (as bank accounts, 00020); never deleted.
-- 2. payroll_run_lines.pan_last5: the masked PAN a line was computed with (null: none on file
--    or inoperative), so a payslip shows it as it was.
-- 3. app.payroll_employee_pans(employees): for payroll readers, each employee's last five
--    characters and whether the PAN is operative; never the PAN.

-- +goose Up
CREATE TABLE employee_tax_ids (
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  employee_id    uuid NOT NULL,
  pan_ciphertext bytea NOT NULL CHECK (octet_length(pan_ciphertext) BETWEEN 16 AND 512),
  pan_last5      text NOT NULL CHECK (pan_last5 ~ '^[0-9]{4}[A-Z]$'),
  pan_status     text NOT NULL DEFAULT 'operative' CHECK (pan_status IN ('operative', 'inoperative')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, employee_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE employee_tax_ids IS 'Sensitive. The PAN is stored only as application-sealed ciphertext; the last five characters for display (IMP-096).';
SELECT app.apply_tenant_policy('employee_tax_ids');
CREATE TRIGGER employee_tax_ids_updated_at BEFORE UPDATE ON employee_tax_ids FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
REVOKE ALL ON employee_tax_ids FROM acube_app;
GRANT SELECT, INSERT ON employee_tax_ids TO acube_app;
GRANT UPDATE (pan_ciphertext, pan_last5, pan_status) ON employee_tax_ids TO acube_app;
CREATE POLICY tax_ids_scope_select ON employee_tax_ids AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.view', employee_id)
         OR app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY tax_ids_scope_insert ON employee_tax_ids AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY tax_ids_scope_update ON employee_tax_ids AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.manage', employee_id))
  WITH CHECK (app.bound_user_covers_employee('employees.bank.manage', employee_id));

ALTER TABLE payroll_run_lines ADD COLUMN pan_last5 text CHECK (pan_last5 ~ '^[0-9]{4}[A-Z]$');
GRANT INSERT (pan_last5) ON payroll_run_lines TO acube_app;
ALTER TABLE payroll_run_lines DROP CONSTRAINT payroll_run_lines_flags_check;
ALTER TABLE payroll_run_lines ADD CONSTRAINT payroll_run_lines_flags_check CHECK (flags <@ ARRAY['joiner', 'leaver', 'lop', 'held', 'no_pan']);

-- +goose StatementBegin
CREATE FUNCTION app.payroll_employee_pans(p_employees uuid[])
RETURNS TABLE (employee_id uuid, pan_last5 text, operative boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT t.employee_id, t.pan_last5, t.pan_status = 'operative' FROM public.employee_tax_ids t
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND t.tenant_id = app.current_tenant_id() AND t.employee_id = ANY (p_employees)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_employee_pans(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payroll_employee_pans(uuid[]) TO acube_app;

INSERT INTO app.application_audit_actions (action) VALUES ('employee.pan_set'), ('employee.pan_revealed');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00039 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('employee.pan_set', 'employee.pan_revealed');
DROP FUNCTION app.payroll_employee_pans(uuid[]);
ALTER TABLE payroll_run_lines DROP CONSTRAINT payroll_run_lines_flags_check;
ALTER TABLE payroll_run_lines ADD CONSTRAINT payroll_run_lines_flags_check CHECK (flags <@ ARRAY['joiner', 'leaver', 'lop', 'held']);
ALTER TABLE payroll_run_lines DROP COLUMN pan_last5;
DROP TABLE employee_tax_ids;