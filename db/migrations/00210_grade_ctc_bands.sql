-- +goose Up
-- Z-41b (KL-118; ORG-005, ORG-006; IMP-340). A CTC band per grade, a provisional default (no owner
-- decision sets band values; each company enters its own):
-- 1. grade_ctc_bands: a grade's annual CTC band, from its minimum to its maximum (rupees, paise
--    allowed, 0 < minimum <= maximum). Pay data: read by all-branch payroll salary readers and
--    managers and payroll settings managers only (never by everyone who sees the grades); written by an all-branch payroll
--    settings manager. Part of the payroll policy area, so every change is a version and an org
--    admin's lock covers it.
-- 2. app.employee_grade_band(employee): the band of the grade of the person's current position's
--    designation, for all-branch payroll salary readers and managers; a salary outside it is shown as a warning and never
--    refused.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

INSERT INTO app.application_audit_actions (action) VALUES ('payroll.ctc_band_set');

CREATE TABLE grade_ctc_bands (
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  grade_id   uuid NOT NULL,
  ctc_min    numeric(14, 2) NOT NULL CHECK (ctc_min > 0),
  ctc_max    numeric(14, 2) NOT NULL CHECK (ctc_max <= 999999999999.99),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, grade_id),
  CHECK (ctc_min <= ctc_max),
  FOREIGN KEY (tenant_id, grade_id) REFERENCES grades (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id) ON DELETE SET NULL (updated_by)
);
COMMENT ON TABLE grade_ctc_bands IS 'A grade''s annual CTC band (Z-41b, KL-118; provisional default IMP-340): a salary outside it is a warning, never a refusal. Read by payroll salary readers and payroll settings managers; written by an all-branch payroll settings manager; versioned and lockable in the payroll policy area.';
CREATE TRIGGER grade_ctc_bands_updated_at BEFORE UPDATE ON grade_ctc_bands FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('grade_ctc_bands');
REVOKE ALL ON grade_ctc_bands FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON grade_ctc_bands TO acube_app;
GRANT INSERT (tenant_id, grade_id, ctc_min, ctc_max, updated_by), UPDATE (ctc_min, ctc_max, updated_by) ON grade_ctc_bands TO acube_app;
CREATE POLICY grade_ctc_bands_select ON grade_ctc_bands AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')
         OR app.bound_user_all_scope('payroll.settings.manage'));
CREATE POLICY grade_ctc_bands_insert ON grade_ctc_bands AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));
CREATE POLICY grade_ctc_bands_update ON grade_ctc_bands AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage')) WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));
CREATE POLICY grade_ctc_bands_delete ON grade_ctc_bands AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage'));

UPDATE app.policy_setting_areas SET lock_tables = lock_tables || '{grade_ctc_bands}'::text[] WHERE key = 'payroll';
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON grade_ctc_bands
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('payroll');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON grade_ctc_bands
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('payroll');

-- +goose StatementBegin
CREATE FUNCTION app.employee_grade_band(p_employee uuid)
RETURNS TABLE (grade_id uuid, grade_code text, grade_name text, ctc_min numeric, ctc_max numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT g.id, g.code, g.name, b.ctc_min, b.ctc_max
    FROM public.employee_positions p
    JOIN public.designations d ON d.tenant_id = p.tenant_id AND d.id = p.designation_id
    JOIN public.grades g ON g.tenant_id = d.tenant_id AND g.id = d.grade_id
    LEFT JOIN public.grade_ctc_bands b ON b.tenant_id = g.tenant_id AND b.grade_id = g.id
   WHERE p.tenant_id = app.current_tenant_id() AND p.employee_id = p_employee
     AND (app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage'))
     AND p.effective_from <= app.company_today(p.tenant_id)
     AND (p.effective_to IS NULL OR p.effective_to > app.company_today(p.tenant_id))
   ORDER BY p.effective_from DESC
   LIMIT 1
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_grade_band(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.employee_grade_band(uuid) TO acube_app;
COMMENT ON FUNCTION app.employee_grade_band(uuid) IS 'The grade of a person''s current position''s designation and its CTC band, if set (Z-41b), for payroll salary readers; the caller checks it may read that person''s salary.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00210 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.employee_grade_band(uuid);
UPDATE app.policy_setting_areas SET lock_tables = array_remove(lock_tables, 'grade_ctc_bands') WHERE key = 'payroll';
DROP TABLE grade_ctc_bands;
DELETE FROM app.application_audit_actions WHERE action = 'payroll.ctc_band_set';
