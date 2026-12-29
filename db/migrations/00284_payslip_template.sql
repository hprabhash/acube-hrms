-- Migration 00284 (UX-D-027; owner decision D-79, 2026-12-27): the payslip template, what the payslip
-- PDF shows beyond the earnings and deductions, which always appear. The design's eight switches
-- (PayrollSettings.dc.html SO, L2787), with its defaults, which keep what the PDF printed before:
-- PAN, bank, UAN and PF, days paid and loss of pay, and the year to date on; leave balance, projected
-- annual tax and the signatory off. A company's choice, provisional (whether a wage slip may leave out
-- days or UAN is for the CA to confirm; BR-PAY-SLIP).
--
-- 1. payslip_settings, one row per company: read by payroll settings managers and payroll salary
--    managers and viewers; changed by an all-branch payroll settings manager. A new area,
--    payslip_template, versioned and lockable like every policy store (IMP-152).
-- 2. app.payslip_template(): the switches for the caller's company, for the payslip PDF drawn in the
--    employee's own session, who cannot read the settings.
-- 3. payroll_run_lines.projected_tax: the tax year's tax on the projected salary the run worked out,
--    for the payslip's projected annual tax; null on lines computed before this migration.
-- 4. Audit action payroll.payslip_template_updated.

-- +goose Up
-- 1.
CREATE TABLE payslip_settings (
  tenant_id          uuid PRIMARY KEY REFERENCES tenants (id),
  show_pan           boolean NOT NULL DEFAULT true,
  show_bank          boolean NOT NULL DEFAULT true,
  show_uan           boolean NOT NULL DEFAULT true,
  show_days          boolean NOT NULL DEFAULT true,
  show_leave         boolean NOT NULL DEFAULT false,
  show_ytd           boolean NOT NULL DEFAULT true,
  show_projected_tax boolean NOT NULL DEFAULT false,
  show_signatory     boolean NOT NULL DEFAULT false,
  updated_at         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE payslip_settings IS 'Per company: what the payslip PDF shows beyond earnings and deductions (UX-D-027, D-79; IMP-399), area payslip_template. Provisional.';
SELECT app.apply_tenant_policy('payslip_settings');
INSERT INTO payslip_settings (tenant_id) SELECT id FROM tenants;
REVOKE ALL ON payslip_settings FROM acube_app, acube_platform;
GRANT SELECT ON payslip_settings TO acube_app;
GRANT UPDATE (show_pan, show_bank, show_uan, show_days, show_leave, show_ytd, show_projected_tax, show_signatory) ON payslip_settings TO acube_app;
CREATE POLICY payslip_settings_select ON payslip_settings AS RESTRICTIVE FOR SELECT TO acube_app
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage')) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'))
         OR (SELECT app.bound_user_all_scope('payroll.salary.view')));
CREATE POLICY payslip_settings_update ON payslip_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage')))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage')));
CREATE TRIGGER payslip_settings_updated_at BEFORE UPDATE ON payslip_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER payslip_settings_no_delete BEFORE DELETE ON payslip_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_payslip_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.payslip_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_payslip_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_payslip_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_payslip_settings();

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('payslip_template', 'Payslip template', 'payslip_settings', '{payslip_settings}', 'payroll.settings.manage', 'none', false,
   'The design''s payslip template (owner decision D-79, 2026-12-27; IMP-399; provisional)', '/payroll/settings/payslip-template', 26);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'payslip_template', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'payslip_template'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'payslip_template') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON payslip_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('payslip_template');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON payslip_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('payslip_template');

-- 2.
-- +goose StatementBegin
CREATE FUNCTION app.payslip_template()
RETURNS TABLE (show_pan boolean, show_bank boolean, show_uan boolean, show_days boolean, show_leave boolean, show_ytd boolean,
               show_projected_tax boolean, show_signatory boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.show_pan, s.show_bank, s.show_uan, s.show_days, s.show_leave, s.show_ytd, s.show_projected_tax, s.show_signatory
    FROM public.payslip_settings s WHERE s.tenant_id = app.current_tenant_id()
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payslip_template() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payslip_template() TO acube_app;

-- 3.
ALTER TABLE payroll_run_lines ADD COLUMN projected_tax numeric(12, 2) CHECK (projected_tax >= 0);
COMMENT ON COLUMN payroll_run_lines.projected_tax IS 'The tax year''s tax on the projected salary the run worked out (UX-D-027); null before migration 00284.';
GRANT INSERT (projected_tax) ON payroll_run_lines TO acube_app;

-- 4.
INSERT INTO app.application_audit_actions (action) VALUES ('payroll.payslip_template_updated');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00284 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'payroll.payslip_template_updated';
ALTER TABLE payroll_run_lines DROP COLUMN projected_tax;
DROP FUNCTION app.payslip_template();
DROP TRIGGER zz_policy_setting_version ON payslip_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'payslip_template';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'payslip_template';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'payslip_template';
DROP TRIGGER tenants_payslip_settings ON tenants;
DROP FUNCTION app.add_payslip_settings();
DROP TABLE payslip_settings;
