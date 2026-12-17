-- +goose Up
-- IMP-174 (owner decision 2026-12-16 item 28; BR-ORG-002; ORG-002): the company's legal details, entered
-- by the org admin on Admin › Settings › Organisation and printed on payslips, letters and (IMP-178) the
-- statutory outputs, which say "Not set" for anything not yet entered. Only formats are checked: a value
-- of the right shape is not verified with any department, and nothing here is a compliance claim. The
-- demo seeds fictional values only.
-- 1. organization_legal_details: one row per company, every field optional (null until entered):
--    registered (legal) name, registered address, PAN, TAN, GSTIN, EPF establishment code, ESI employer
--    code, the professional tax, labour welfare fund and shops and establishments registrations, and the
--    authorised signatory's name and designation. Format checks (IMP-174 spec): PAN AAAAA9999A, TAN
--    AAAA99999A, GSTIN 99AAAAA9999A9Z9 (state code, PAN, entity, Z, check character), EPF establishment
--    code AAAAA9999999999 (region, office, establishment, extension), ESI employer code 17 digits, the
--    three registrations 3 to 30 of A-Z, 0-9, / and -; names without control characters; the address
--    up to 1000 characters on several lines. The API normalises (trims, upper-cases identifiers, drops
--    spaces) before these checks.
-- 2. Read by organization.settings.view or .manage; changed by all-branch organization.settings.manage.
--    Area legal_details of the IMP-152 framework: versioned (from today), audited by the API
--    (organization.legal_details_updated), lockable by an org admin.
-- 3. app.legal_details_of(tenant, at) (owner only) and app.legal_details_at(at) (any bound user): the
--    details as of a moment, the version recorded at or before it, or with no moment the current values.
-- 4. payroll_runs.legal_details_version: the version the run's approval saw, recorded by the database;
--    app.legal_details_for_run(run) gives it, so an approved run's payslips keep the version they were
--    issued under (IMP-174 spec, Lock), whatever commits after the approval.

INSERT INTO app.application_audit_actions (action) VALUES ('organization.legal_details_updated');

-- 1.
CREATE TABLE organization_legal_details (
  tenant_id              uuid PRIMARY KEY REFERENCES tenants (id),
  legal_name             text CONSTRAINT legal_details_legal_name CHECK (legal_name IS NULL OR (length(legal_name) BETWEEN 1 AND 300
                           AND legal_name = btrim(legal_name) AND legal_name !~ '[[:cntrl:]]')),
  registered_address     text CONSTRAINT legal_details_address CHECK (registered_address IS NULL OR (length(registered_address) BETWEEN 1 AND 1000
                           AND registered_address = btrim(registered_address) AND replace(registered_address, E'\n', '') !~ '[[:cntrl:]]')),
  pan                    text CONSTRAINT legal_details_pan CHECK (pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  tan                    text CONSTRAINT legal_details_tan CHECK (tan ~ '^[A-Z]{4}[0-9]{5}[A-Z]$'),
  gstin                  text CONSTRAINT legal_details_gstin CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  epf_establishment_code text CONSTRAINT legal_details_epf CHECK (epf_establishment_code ~ '^[A-Z]{5}[0-9]{10}$'),
  esi_employer_code      text CONSTRAINT legal_details_esi CHECK (esi_employer_code ~ '^[0-9]{17}$'),
  pt_registration        text CONSTRAINT legal_details_pt CHECK (pt_registration ~ '^[A-Z0-9][A-Z0-9/-]{2,29}$'),
  lwf_registration       text CONSTRAINT legal_details_lwf CHECK (lwf_registration ~ '^[A-Z0-9][A-Z0-9/-]{2,29}$'),
  shops_act_registration text CONSTRAINT legal_details_shops CHECK (shops_act_registration ~ '^[A-Z0-9][A-Z0-9/-]{2,29}$'),
  signatory_name         text CONSTRAINT legal_details_signatory CHECK (signatory_name IS NULL OR (length(signatory_name) BETWEEN 1 AND 120
                           AND signatory_name = btrim(signatory_name) AND signatory_name !~ '[[:cntrl:]]')),
  signatory_designation  text CONSTRAINT legal_details_designation CHECK (signatory_designation IS NULL OR (length(signatory_designation) BETWEEN 1 AND 120
                           AND signatory_designation = btrim(signatory_designation) AND signatory_designation !~ '[[:cntrl:]]')),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE organization_legal_details IS 'Per company: the legal details printed on payslips, letters and statutory outputs (IMP-174; owner decision 2026-12-16 item 28, BR-ORG-002). Entered by the org admin; null prints as Not set. Formats are checked, not verified; no compliance claim. Area legal_details: versioned, lockable.';
COMMENT ON COLUMN organization_legal_details.legal_name IS 'The registered legal name, as on the certificate of incorporation; the company''s display name stays tenants.name.';
COMMENT ON COLUMN organization_legal_details.registered_address IS 'The registered office address; several lines allowed.';
COMMENT ON COLUMN organization_legal_details.pan IS 'The company''s PAN, format AAAAA9999A.';
COMMENT ON COLUMN organization_legal_details.tan IS 'The TAN for TDS, format AAAA99999A.';
COMMENT ON COLUMN organization_legal_details.gstin IS 'The GSTIN, format 99AAAAA9999A9Z9 (the check character is not computed).';
COMMENT ON COLUMN organization_legal_details.epf_establishment_code IS 'The EPFO establishment code, format AAAAA9999999999 (region, office, establishment, extension).';
COMMENT ON COLUMN organization_legal_details.esi_employer_code IS 'The ESIC employer code, 17 digits.';
COMMENT ON COLUMN organization_legal_details.pt_registration IS 'The professional tax employer registration (Karnataka), 3 to 30 of A-Z, 0-9, / and -.';
COMMENT ON COLUMN organization_legal_details.lwf_registration IS 'The labour welfare fund registration, 3 to 30 of A-Z, 0-9, / and -.';
COMMENT ON COLUMN organization_legal_details.shops_act_registration IS 'The shops and establishments registration, 3 to 30 of A-Z, 0-9, / and -.';
COMMENT ON COLUMN organization_legal_details.signatory_name IS 'The authorised signatory printed on letters.';
COMMENT ON COLUMN organization_legal_details.signatory_designation IS 'The authorised signatory''s designation.';
SELECT app.apply_tenant_policy('organization_legal_details');
INSERT INTO organization_legal_details (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER organization_legal_details_updated_at BEFORE UPDATE ON organization_legal_details FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER organization_legal_details_no_delete BEFORE DELETE ON organization_legal_details FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER organization_legal_details_no_truncate BEFORE TRUNCATE ON organization_legal_details FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_organization_legal_details() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.organization_legal_details (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_organization_legal_details() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_organization_legal_details AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_organization_legal_details();

-- 2.
REVOKE ALL ON organization_legal_details FROM acube_app, acube_platform;
GRANT SELECT ON organization_legal_details TO acube_app;
GRANT UPDATE (legal_name, registered_address, pan, tan, gstin, epf_establishment_code, esi_employer_code, pt_registration,
  lwf_registration, shops_act_registration, signatory_name, signatory_designation) ON organization_legal_details TO acube_app;
CREATE POLICY organization_legal_details_select ON organization_legal_details AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_has_permission('organization.settings.view') OR app.current_user_has_permission('organization.settings.manage'));
CREATE POLICY organization_legal_details_update ON organization_legal_details AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage')) WITH CHECK (app.bound_user_all_scope('organization.settings.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('legal_details', 'Company legal details', 'organization_legal_details', '{organization_legal_details}', 'organization.settings.manage', 'none', false,
   'Owner decision 2026-12-16 (item 28): entered by the org admin; formats checked only, not verified (BR-ORG-002)', '/admin/settings/organisation',
   (SELECT max(sort_order) + 1 FROM app.policy_setting_areas));
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'legal_details', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'legal_details'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'legal_details') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON organization_legal_details
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('legal_details');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON organization_legal_details
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('legal_details');


-- 3. The details as of a moment: the highest legal_details version recorded at or before it, with its
--    number (0 and every field null when none was: nothing had been entered); with no moment, the
--    current values and the latest version's number.
-- +goose StatementBegin
CREATE FUNCTION app.legal_details_of(p_tenant uuid, p_at timestamptz) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN p_at IS NULL THEN
           (SELECT (pg_catalog.to_jsonb(s) - ARRAY['tenant_id', 'updated_at'])
                   || pg_catalog.jsonb_build_object('version', coalesce((SELECT max(v.version) FROM public.policy_setting_versions v
                                                                          WHERE v.tenant_id = s.tenant_id AND v.area = 'legal_details'), 0))
              FROM public.organization_legal_details s WHERE s.tenant_id = p_tenant)
         ELSE
           coalesce((SELECT v.value || pg_catalog.jsonb_build_object('version', v.version)
                       FROM public.policy_setting_versions v
                      WHERE v.tenant_id = p_tenant AND v.area = 'legal_details' AND v.changed_at <= p_at
                      ORDER BY v.version DESC LIMIT 1),
                    pg_catalog.jsonb_build_object('version', 0))
         END
   WHERE EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = p_tenant)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.legal_details_of(uuid, timestamptz) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.legal_details_of(uuid, timestamptz) IS 'A company''s legal details as of a moment (IMP-174): the legal_details version recorded at or before it with its number (version 0, no fields, when none was), or with a null moment the current values. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.legal_details_at(p_at timestamptz) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.legal_details_of(app.current_tenant_id(), p_at)
   WHERE app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.legal_details_at(timestamptz) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.legal_details_at(timestamptz) TO acube_app;
COMMENT ON FUNCTION app.legal_details_at(timestamptz) IS 'The bound company''s legal details as of a moment, as app.legal_details_of (IMP-174): for any bound user, whose payslips and letters print them.';

-- 4. A run records the legal_details version its approval saw (Codex, Medium): the latest version
--    committed when the approving statement ran, so a change committed after it never counts, however
--    the two transactions interleave. Kept until the run is approved again (after an unlock). Runs
--    approved before 00083 have none and read the version as of their approval time.
ALTER TABLE payroll_runs ADD COLUMN legal_details_version integer CHECK (legal_details_version >= 0);
COMMENT ON COLUMN payroll_runs.legal_details_version IS 'The company legal details version (policy area legal_details) in force when the run was approved; its payslips print that version (IMP-174). Set by the database only.';
-- +goose StatementBegin
CREATE FUNCTION app.payroll_run_legal_details() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status IN ('approved', 'disbursed') AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('approved', 'disbursed')) THEN
    NEW.legal_details_version := coalesce((SELECT max(v.version) FROM public.policy_setting_versions v
                                            WHERE v.tenant_id = NEW.tenant_id AND v.area = 'legal_details'), 0);
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.legal_details_version := OLD.legal_details_version;
  ELSE
    NEW.legal_details_version := NULL;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_run_legal_details() FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.payroll_run_legal_details() IS 'Records on a payroll run the legal_details version in force at its approval (IMP-174); the column is set by the database only.';
CREATE TRIGGER payroll_runs_zz_legal_details BEFORE INSERT OR UPDATE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.payroll_run_legal_details();

-- The legal details a run's payslips print: the version its approval recorded, or for a run approved
-- before 00083 the version as of its approval time. Any bound user of the run's company (the payslip
-- reader has already been checked); nothing for another company's run.
-- +goose StatementBegin
CREATE FUNCTION app.legal_details_for_run(p_run uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN r.legal_details_version IS NULL THEN app.legal_details_of(r.tenant_id, r.approved_at)
              ELSE coalesce((SELECT v.value || pg_catalog.jsonb_build_object('version', v.version)
                               FROM public.policy_setting_versions v
                              WHERE v.tenant_id = r.tenant_id AND v.area = 'legal_details' AND v.version = r.legal_details_version),
                            pg_catalog.jsonb_build_object('version', 0))
         END
    FROM public.payroll_runs r
   WHERE r.id = p_run AND r.approved_at IS NOT NULL
     AND r.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.legal_details_for_run(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.legal_details_for_run(uuid) TO acube_app;
COMMENT ON FUNCTION app.legal_details_for_run(uuid) IS 'The legal details a payroll run''s payslips print (IMP-174): the version recorded at its approval, else as of its approval time; the bound company''s runs only.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00083 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.legal_details_for_run(uuid);
DROP TRIGGER payroll_runs_zz_legal_details ON payroll_runs;
DROP FUNCTION app.payroll_run_legal_details();
ALTER TABLE payroll_runs DROP COLUMN legal_details_version;
DROP FUNCTION app.legal_details_at(timestamptz);
DROP FUNCTION app.legal_details_of(uuid, timestamptz);
DROP TRIGGER a_policy_setting_lock ON organization_legal_details;
DROP TRIGGER zz_policy_setting_version ON organization_legal_details;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'legal_details';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'legal_details';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'legal_details';
DROP TRIGGER tenants_organization_legal_details ON tenants;
DROP FUNCTION app.add_organization_legal_details();
DROP TABLE organization_legal_details;
DELETE FROM app.application_audit_actions WHERE action = 'organization.legal_details_updated';
