-- +goose Up
-- IMP-178 (owner decision 2026-12-16 item 25 as amended by F5; PAY-009): the statutory outputs of an
-- approved payroll run (the EPF ECR file, the ESI and professional tax registers) and the Form 130 Part
-- B/C draft of a tax year, each marked "Verify before filing". Nothing here is a compliance claim: the
-- formats are provisional (PAYROLL_STATUTORY_SOURCES.md section 10) and the owner's CA checks each output.
-- The outputs are built by the API from the approved runs' lines, which never change after approval;
-- this migration adds what they need besides.
-- 1. employee_statutory_numbers: per employee, the UAN (12 digits) and the ESI insurance number (IP
--    number, 10 digits), each optional and unique in the company. Formats only: a number of the right
--    shape is not verified with EPFO or ESIC. Read and written in scope with the financial-identifier
--    permissions, as the PAN and the PT exemption (00039, 00042); payroll reads them through
--    app.payroll_employee_statutory_numbers with all-branch payroll.runs.manage (the exports' code).
--    Audited by the API (employee.statutory_numbers_set, never the numbers).
-- 2. statutory_output_settings: per company, the ECR's NCP-day rounding (F5: half days rounded up, the
--    default; or down) and the version of each output's format, each with one value today (a new format
--    is a new value in a later migration). Area statutory_outputs of the IMP-152 framework: versioned,
--    with its source, lockable; a payroll-month area, so a change applies after the last approved month.
--    Changed by all-branch payroll.settings.manage; read by it and the run readers.
-- 3. payroll_runs.statutory_outputs_version, recorded by the database at approval, and
--    app.statutory_output_settings_for_run(run): the settings an approved run's outputs use, so a later
--    change never alters them (IMP-178 spec, Lock).
-- 4. Audit actions for the exports and the settings.

INSERT INTO app.application_audit_actions (action) VALUES
  ('employee.statutory_numbers_set'), ('payroll_run.ecr_exported'), ('payroll_run.esi_register_exported'),
  ('payroll_run.pt_register_exported'), ('payroll.tax_certificate_draft_exported'), ('payroll.statutory_output_settings_updated');

-- 1.
CREATE TABLE employee_statutory_numbers (
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  employee_id   uuid NOT NULL,
  uan           text CONSTRAINT statutory_numbers_uan CHECK (uan ~ '^[0-9]{12}$'),
  esi_ip_number text CONSTRAINT statutory_numbers_esi CHECK (esi_ip_number ~ '^[0-9]{10}$'),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, employee_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  CONSTRAINT statutory_numbers_some CHECK (uan IS NOT NULL OR esi_ip_number IS NOT NULL)
);
COMMENT ON TABLE employee_statutory_numbers IS 'Per employee: the UAN and the ESI insurance (IP) number printed on the ECR and the ESI register (IMP-178). Formats checked, not verified; no row when neither is recorded.';
COMMENT ON COLUMN employee_statutory_numbers.uan IS 'The Universal Account Number (EPFO), 12 digits; unique in the company.';
COMMENT ON COLUMN employee_statutory_numbers.esi_ip_number IS 'The ESI insurance number (IP number), 10 digits; unique in the company.';
CREATE UNIQUE INDEX employee_statutory_numbers_uan ON employee_statutory_numbers (tenant_id, uan) WHERE uan IS NOT NULL;
CREATE UNIQUE INDEX employee_statutory_numbers_esi ON employee_statutory_numbers (tenant_id, esi_ip_number) WHERE esi_ip_number IS NOT NULL;
SELECT app.apply_tenant_policy('employee_statutory_numbers');
CREATE TRIGGER employee_statutory_numbers_updated_at BEFORE UPDATE ON employee_statutory_numbers FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
REVOKE ALL ON employee_statutory_numbers FROM acube_app, acube_platform;
GRANT SELECT, INSERT, DELETE ON employee_statutory_numbers TO acube_app;
GRANT UPDATE (uan, esi_ip_number) ON employee_statutory_numbers TO acube_app;
CREATE POLICY statutory_numbers_scope_select ON employee_statutory_numbers AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.view', employee_id)
         OR app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY statutory_numbers_scope_insert ON employee_statutory_numbers AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY statutory_numbers_scope_update ON employee_statutory_numbers AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.manage', employee_id))
  WITH CHECK (app.bound_user_covers_employee('employees.bank.manage', employee_id));
CREATE POLICY statutory_numbers_scope_delete ON employee_statutory_numbers AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_covers_employee('employees.bank.manage', employee_id));

-- +goose StatementBegin
CREATE FUNCTION app.payroll_employee_statutory_numbers(p_employees uuid[])
RETURNS TABLE (employee_id uuid, uan text, esi_ip_number text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT x.employee_id, x.uan, x.esi_ip_number FROM public.employee_statutory_numbers x
   WHERE app.bound_user_all_scope('payroll.runs.manage')
     AND x.tenant_id = app.current_tenant_id() AND x.employee_id = ANY (p_employees)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_employee_statutory_numbers(uuid[]) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.payroll_employee_statutory_numbers(uuid[]) TO acube_app;
COMMENT ON FUNCTION app.payroll_employee_statutory_numbers(uuid[]) IS 'The UAN and ESI IP number of the given employees, for the statutory outputs (IMP-178): all-branch payroll.runs.manage only, the bound company only.';

-- 2.
CREATE TABLE statutory_output_settings (
  tenant_id               uuid PRIMARY KEY REFERENCES tenants (id),
  ecr_ncp_rounding        text NOT NULL DEFAULT 'up' CHECK (ecr_ncp_rounding IN ('up', 'down')),
  ecr_format_version      text NOT NULL DEFAULT 'epfo_ecr_2_0' CHECK (ecr_format_version IN ('epfo_ecr_2_0')),
  esi_format_version      text NOT NULL DEFAULT 'esic_monthly_v1' CHECK (esi_format_version IN ('esic_monthly_v1')),
  pt_format_version       text NOT NULL DEFAULT 'ka_pt_monthly_v1' CHECK (pt_format_version IN ('ka_pt_monthly_v1')),
  form130_format_version  text NOT NULL DEFAULT 'form130_bc_draft_v1' CHECK (form130_format_version IN ('form130_bc_draft_v1')),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE statutory_output_settings IS 'Per company: how the statutory outputs are written (IMP-178; owner decision 2026-12-16 item 25 and F5). Provisional; every output is marked Verify before filing. Area statutory_outputs: versioned, lockable; an approved run''s outputs keep the version in force at its approval.';
COMMENT ON COLUMN statutory_output_settings.ecr_ncp_rounding IS 'How a half day of loss of pay becomes whole NCP days on the ECR, which takes whole days only: up (owner decision F5, the default) or down.';
COMMENT ON COLUMN statutory_output_settings.ecr_format_version IS 'The ECR file format: epfo_ecr_2_0, EPFO''s ECR 2.0 member line (Introduction to ECR Version II, 2018; unchanged by the revamped ECR of September 2025). Provisional.';
COMMENT ON COLUMN statutory_output_settings.esi_format_version IS 'The ESI register layout: esic_monthly_v1, the columns of the ESIC monthly contribution upload (secondary sources only). Provisional.';
COMMENT ON COLUMN statutory_output_settings.pt_format_version IS 'The professional tax register layout: ka_pt_monthly_v1, a per-employee register with the Karnataka s.6A statement''s totals (form layout not read). Provisional.';
COMMENT ON COLUMN statutory_output_settings.form130_format_version IS 'The Form 130 Part B/C draft layout: form130_bc_draft_v1, a draft for the CA (Income-tax Rules 2026 rule 215; the form''s layout not read). Provisional.';
SELECT app.apply_tenant_policy('statutory_output_settings');
INSERT INTO statutory_output_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER statutory_output_settings_updated_at BEFORE UPDATE ON statutory_output_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER statutory_output_settings_no_delete BEFORE DELETE ON statutory_output_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_statutory_output_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.statutory_output_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_statutory_output_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_statutory_output_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_statutory_output_settings();

REVOKE ALL ON statutory_output_settings FROM acube_app, acube_platform;
GRANT SELECT ON statutory_output_settings TO acube_app;
GRANT UPDATE (ecr_ncp_rounding) ON statutory_output_settings TO acube_app;
CREATE POLICY statutory_output_settings_select ON statutory_output_settings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage') OR app.bound_user_all_scope('payroll.runs.view')
         OR app.bound_user_all_scope('payroll.runs.manage') OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY statutory_output_settings_update ON statutory_output_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage')) WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('statutory_outputs', 'Statutory outputs', 'statutory_output_settings', '{statutory_output_settings}', 'payroll.settings.manage', 'payroll_month', true,
   'Owner decision 2026-12-16 (item 25, F5): NCP half days rounded up; formats from EPFO''s ECR 2.0 and secondary sources; provisional, CA to confirm',
   '/payroll/settings/statutory-outputs', (SELECT max(sort_order) + 1 FROM app.policy_setting_areas));
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'statutory_outputs', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'statutory_outputs'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'statutory_outputs') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON statutory_output_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('statutory_outputs');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON statutory_output_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('statutory_outputs');

-- 3. A run records the statutory_outputs version its approval saw (as 00083 does for the legal details):
--    the latest version committed when the approving statement ran, so a change committed after it
--    never counts, however the transactions interleave. Kept until the run is approved again (after an
--    unlock). app.statutory_output_settings_for_run gives that version's values; for a run approved
--    before 00085 (no recorded version) the version recorded at or before its approval, else the
--    baseline. For the run readers of the bound company only.
ALTER TABLE payroll_runs ADD COLUMN statutory_outputs_version integer CHECK (statutory_outputs_version >= 1);
COMMENT ON COLUMN payroll_runs.statutory_outputs_version IS 'The statutory output settings version (area statutory_outputs) in force when the run was approved; its ECR and registers follow it (IMP-178). Set by the database only.';
-- +goose StatementBegin
CREATE FUNCTION app.payroll_run_statutory_outputs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status IN ('approved', 'disbursed') AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('approved', 'disbursed')) THEN
    NEW.statutory_outputs_version := (SELECT max(v.version) FROM public.policy_setting_versions v
                                       WHERE v.tenant_id = NEW.tenant_id AND v.area = 'statutory_outputs');
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.statutory_outputs_version := OLD.statutory_outputs_version;
  ELSE
    NEW.statutory_outputs_version := NULL;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_run_statutory_outputs() FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.payroll_run_statutory_outputs() IS 'Records on a payroll run the statutory output settings version in force at its approval (IMP-178); the column is set by the database only.';
CREATE TRIGGER payroll_runs_zz_statutory_outputs BEFORE INSERT OR UPDATE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.payroll_run_statutory_outputs();

-- +goose StatementBegin
CREATE FUNCTION app.statutory_output_settings_for_run(p_run uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT (SELECT v.value || pg_catalog.jsonb_build_object('version', v.version, 'source', v.source)
            FROM public.policy_setting_versions v
           WHERE v.tenant_id = r.tenant_id AND v.area = 'statutory_outputs'
             AND (v.version = r.statutory_outputs_version
                  OR (r.statutory_outputs_version IS NULL AND (v.changed_at <= r.approved_at OR v.version = 1)))
           ORDER BY v.version DESC LIMIT 1)
    FROM public.payroll_runs r
   WHERE r.id = p_run AND r.approved_at IS NOT NULL
     AND r.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
     AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.statutory_output_settings_for_run(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.statutory_output_settings_for_run(uuid) TO acube_app;
COMMENT ON FUNCTION app.statutory_output_settings_for_run(uuid) IS 'The statutory output settings an approved payroll run''s outputs use (IMP-178): the version recorded at its approval (before 00085: the version recorded by then, else the baseline); the bound company''s runs, for run readers only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00085 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.statutory_output_settings_for_run(uuid);
DROP TRIGGER payroll_runs_zz_statutory_outputs ON payroll_runs;
DROP FUNCTION app.payroll_run_statutory_outputs();
ALTER TABLE payroll_runs DROP COLUMN statutory_outputs_version;
DROP TRIGGER a_policy_setting_lock ON statutory_output_settings;
DROP TRIGGER zz_policy_setting_version ON statutory_output_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'statutory_outputs';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'statutory_outputs';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'statutory_outputs';
DROP TRIGGER tenants_statutory_output_settings ON tenants;
DROP FUNCTION app.add_statutory_output_settings();
DROP TABLE statutory_output_settings;
DROP FUNCTION app.payroll_employee_statutory_numbers(uuid[]);
DROP TABLE employee_statutory_numbers;
DELETE FROM app.application_audit_actions WHERE action IN ('employee.statutory_numbers_set', 'payroll_run.ecr_exported', 'payroll_run.esi_register_exported',
  'payroll_run.pt_register_exported', 'payroll.tax_certificate_draft_exported', 'payroll.statutory_output_settings_updated');
