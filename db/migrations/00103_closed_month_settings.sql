-- KL-121 (IMP-226): a computation for a closed payroll month uses the payroll settings in force
-- when the month closed, not a change saved afterwards. Before this, an off-cycle run in a closed
-- month read the settings as they are now.
--
-- 1. payroll_runs.payroll_settings_version, recorded by the database when a run is approved: the
--    payroll area's latest version then (the pattern of statutory_outputs_version, 00085).
-- 2. app.payroll_settings_for_period(period): for a closed month, the payroll and statutory output
--    settings recorded on the approved monthly run that closed it (the earliest approved or paid
--    regular run of that month or later); null while the month is open, when the current settings
--    apply as before. Runs approved before 00103 have no recorded version: the latest version
--    saved by their approval is used, else version 1 (as statutory_output_settings_for_run does).
--    For run makers only.
-- Salary component definitions are not versioned here: a closed month's off-cycle run reads the
-- components as they are now (KL-121, still open for that part).

-- +goose Up
ALTER TABLE payroll_runs ADD COLUMN payroll_settings_version integer CHECK (payroll_settings_version >= 1);
COMMENT ON COLUMN payroll_runs.payroll_settings_version IS 'The payroll settings version (area payroll) in force when the run was approved; a later computation for its month uses it (IMP-226, KL-121). Set by the database only.';

-- +goose StatementBegin
CREATE FUNCTION app.payroll_run_settings_version() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status IN ('approved', 'disbursed') AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('approved', 'disbursed')) THEN
    NEW.payroll_settings_version := (SELECT max(v.version) FROM public.policy_setting_versions v
                                      WHERE v.tenant_id = NEW.tenant_id AND v.area = 'payroll');
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.payroll_settings_version := OLD.payroll_settings_version;
  ELSE
    NEW.payroll_settings_version := NULL;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_run_settings_version() FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.payroll_run_settings_version() IS 'Records on a payroll run the payroll settings version in force at its approval (IMP-226); the column is set by the database only.';
CREATE TRIGGER payroll_runs_zz_settings_version BEFORE INSERT OR UPDATE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.payroll_run_settings_version();

-- +goose StatementBegin
CREATE FUNCTION app.payroll_settings_for_period(p_period date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH closer AS (
    SELECT r.tenant_id, r.approved_at, r.payroll_settings_version, r.statutory_outputs_version
      FROM public.payroll_runs r
     WHERE r.tenant_id = app.current_tenant_id() AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed')
       AND r.period >= date_trunc('month', p_period)::date
     ORDER BY r.period
     LIMIT 1)
  SELECT (SELECT v.value FROM public.policy_setting_versions v
           WHERE v.tenant_id = c.tenant_id AND v.area = 'payroll'
             AND (v.version = c.payroll_settings_version
                  OR (c.payroll_settings_version IS NULL AND (v.changed_at <= c.approved_at OR v.version = 1)))
           ORDER BY v.version DESC LIMIT 1)
         || pg_catalog.jsonb_build_object('statutory_outputs',
              (SELECT v.value FROM public.policy_setting_versions v
                WHERE v.tenant_id = c.tenant_id AND v.area = 'statutory_outputs'
                  AND (v.version = c.statutory_outputs_version
                       OR (c.statutory_outputs_version IS NULL AND (v.changed_at <= c.approved_at OR v.version = 1)))
                ORDER BY v.version DESC LIMIT 1))
    FROM closer c
   WHERE app.current_user_id() IS NOT NULL AND app.bound_user_all_scope('payroll.runs.manage')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_settings_for_period(date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.payroll_settings_for_period(date) TO acube_app;
COMMENT ON FUNCTION app.payroll_settings_for_period(date) IS 'For a closed payroll month, the payroll settings (and, under statutory_outputs, the statutory output settings) recorded on the approved monthly run that closed it; null while the month is open (IMP-226, KL-121). For all-branch run makers only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00103 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.payroll_settings_for_period(date);
DROP TRIGGER payroll_runs_zz_settings_version ON payroll_runs;
DROP FUNCTION app.payroll_run_settings_version();
ALTER TABLE payroll_runs DROP COLUMN payroll_settings_version;
