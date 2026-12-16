-- +goose Up
-- IMP-166 (owner decision 2026-12-16 item 13; BR-CLM-001; CLM-001): the reimbursement policy as
-- company settings, and bills uploaded with a claim. The owner's answer: default types Travel, Local
-- conveyance, Food/meals, Internet/phone, Client entertainment, Other business expense (the suggested
-- set, package claimplan); a bill upload is required above Rs 500; every claim goes to the manager,
-- then payroll; paid with the next salary (IMP-112); tax-free benefit types off until the CA sets
-- them. Every value is a payroll setting (area claims of the IMP-152 framework): versioned, audited,
-- with its source, lockable by an org admin; an approved payroll run dates a change forward. A claim
-- keeps the settings version it was submitted under. Nothing here is a compliance claim.
-- 1. claim_settings (area claims, period kind payroll_month; the lock also covers claim_types):
--    - bill_threshold (Rs 500.00): a claim above it needs an uploaded bill; at or below it the bill is
--      declared as before (a type marked bill_required still needs one, declared or uploaded);
--    - manager_first (on): every claim goes to the claimant's approver first, whatever its type says
--      (without an approver, or when the claimant is their own, straight to payroll as before);
--    - benefit_types_enabled (off): tax-free benefit types cannot be claimed until it is on.
--    The payroll settings holder (all-branch payroll.settings.manage) changes them; salary readers and
--    the settings holder read them; employees read the values in force through app.claim_rules().
-- 2. app.claim_rules_of(tenant, day) (owner only) and app.claim_rules() (any bound user, on the
--    company's today): the values of the claims version in force on the day, with its number, source
--    and date (the area's payroll-month period kind: a change made after an approved run applies
--    from the day after that month).
-- 3. reimbursement_claim_files: the bills of a claim, files of purpose claim_bill (scanned, ready)
--    uploaded by the claimant, at most five, added in the claim's own transaction (before the claim
--    row; the claim reference is checked at commit). Append-only. Read by the claimant, the claim's
--    approver and salary readers (not by run managers, who read the amounts only, as for tax proofs).
-- 4. reimbursement_claims.settings_version, set by the database. A bound user's claim: a benefit type
--    while benefit types are off is refused (ACB13); without an approval request while manager_first
--    is on and the claimant has another approver is refused; above the version's threshold it needs a
--    bill file of its own (23514). A claim with a bill file is a claim whose bill is kept.
-- 5. app.bound_user_reads_file gains its claim_bill branch: the claimant, the claim's approver and
--    salary readers; downloads follow (00057).

INSERT INTO app.application_audit_actions (action) VALUES ('claim.settings_updated');

-- 1.
CREATE TABLE claim_settings (
  tenant_id             uuid PRIMARY KEY REFERENCES tenants (id),
  bill_threshold        numeric(12, 2) NOT NULL DEFAULT 500.00 CHECK (bill_threshold >= 0 AND bill_threshold <= 1000000),
  manager_first         boolean NOT NULL DEFAULT true,
  benefit_types_enabled boolean NOT NULL DEFAULT false,
  updated_at            timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE claim_settings IS 'Per company: the reimbursement policy (IMP-166; owner decision 2026-12-16 item 13, BR-CLM-001). Provisional defaults: a bill upload above Rs 500, every claim to the manager then payroll, tax-free benefit types off until the CA sets them. Area claims; an approved payroll run dates a change forward.';
COMMENT ON COLUMN claim_settings.bill_threshold IS 'A claim above this amount needs an uploaded bill (Rs 500.00, the owner''s answer); at or below it the bill is declared.';
COMMENT ON COLUMN claim_settings.manager_first IS 'Every claim goes to the claimant''s approver first, then payroll (on, the owner''s answer); off: only types marked with a manager step do.';
COMMENT ON COLUMN claim_settings.benefit_types_enabled IS 'Whether tax-free benefit types may be claimed (off until the CA sets them, the owner''s answer).';
SELECT app.apply_tenant_policy('claim_settings');
INSERT INTO claim_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER claim_settings_updated_at BEFORE UPDATE ON claim_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER claim_settings_no_delete BEFORE DELETE ON claim_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_claim_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.claim_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_claim_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_claim_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_claim_settings();

REVOKE ALL ON claim_settings FROM acube_app, acube_platform;
GRANT SELECT ON claim_settings TO acube_app;
GRANT UPDATE (bill_threshold, manager_first, benefit_types_enabled) ON claim_settings TO acube_app;
CREATE POLICY claim_settings_select ON claim_settings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage') OR app.bound_user_all_scope('payroll.salary.manage')
         OR app.bound_user_all_scope('payroll.salary.view'));
CREATE POLICY claim_settings_update ON claim_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage')) WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('claims', 'Reimbursements', 'claim_settings', '{claim_settings,claim_types}', 'payroll.settings.manage', 'payroll_month', false,
   'Owner decision 2026-12-16 (item 13); provisional default (BR-CLM-001)', '/payroll/settings/reimbursements', 14);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'claims', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'claims'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'claims') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON claim_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('claims');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON claim_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('claims');
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON claim_types
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('claims');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON claim_types
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('claims');

-- 2. The values in force on a day: the highest claims version dated on or before it (the baseline
--    has no date), without the claim types it also records, with its number, source and date (its
--    effective_from, or the day it was recorded for the baseline). Before any version commits, the
--    row's values as version 0.
-- +goose StatementBegin
CREATE FUNCTION app.claim_rules_of(p_tenant uuid, p_day date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(v.value - 'claim_types', pg_catalog.to_jsonb(s) - ARRAY['tenant_id', 'updated_at'])
         || pg_catalog.jsonb_build_object(
              'version', coalesce(v.version, 0),
              'source', coalesce(v.source, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'claims')),
              'effective_from', coalesce(v.effective_from, (v.changed_at AT TIME ZONE t.timezone)::date, p_day))
    FROM public.claim_settings s
    JOIN public.tenants t ON t.id = s.tenant_id
    LEFT JOIN LATERAL (SELECT x.version, x.value, x.source, x.effective_from, x.changed_at FROM public.policy_setting_versions x
                        WHERE x.tenant_id = s.tenant_id AND x.area = 'claims' AND (x.effective_from IS NULL OR x.effective_from <= p_day)
                        ORDER BY x.version DESC LIMIT 1) v ON true
   WHERE s.tenant_id = p_tenant
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.claim_rules_of(uuid, date) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.claim_rules_of(uuid, date) IS 'The reimbursement values a company''s claim follows on a day (IMP-166): the claims version in force then (bill_threshold, manager_first, benefit_types_enabled), with its version, source and effective_from. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.claim_rules() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.claim_rules_of(app.current_tenant_id(), app.company_today(app.current_tenant_id()))
   WHERE app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.claim_rules() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.claim_rules() TO acube_app;
COMMENT ON FUNCTION app.claim_rules() IS 'The reimbursement values a new claim of the bound company follows today (IMP-166), as app.claim_rules_of; for any bound user (employees see the bill threshold and whether benefit types are offered).';

-- 3. A claim's bill files reference the claim with its employee, checked at commit, so the bills
--    are added before the claim row in the claim's own transaction.
ALTER TABLE reimbursement_claims ADD CONSTRAINT reimbursement_claims_employee_key UNIQUE (tenant_id, id, employee_id);

CREATE TABLE reimbursement_claim_files (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  claim_id    uuid NOT NULL,
  employee_id uuid NOT NULL,
  file_id     uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, file_id),
  CONSTRAINT reimbursement_claim_files_claim FOREIGN KEY (tenant_id, claim_id, employee_id)
    REFERENCES reimbursement_claims (tenant_id, id, employee_id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, file_id) REFERENCES files (tenant_id, id)
);
COMMENT ON TABLE reimbursement_claim_files IS 'The bills of a reimbursement claim (IMP-166): files of purpose claim_bill the claimant uploaded and the scan passed, at most five, added with the claim; append-only.';
CREATE INDEX reimbursement_claim_files_by_claim ON reimbursement_claim_files (tenant_id, claim_id);
SELECT app.apply_tenant_policy('reimbursement_claim_files');

-- The claimant adds ready claim_bill files they uploaded, to a claim not yet in (its own
-- transaction: the claim follows, and the reference is checked at commit), up to five.
-- +goose StatementBegin
CREATE FUNCTION app.reimbursement_claim_file_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds)
  END IF;
  IF NOT app.bound_user_is_employee(NEW.employee_id) THEN
    RAISE EXCEPTION 'only the claimant adds bills to their claim' USING ERRCODE = '42501';
  END IF;
  NEW.created_at := now();
  IF EXISTS (SELECT 1 FROM public.reimbursement_claims c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.claim_id) THEN
    RAISE EXCEPTION 'bills are added as the claim is submitted' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.file_id
                   AND f.uploaded_by_user_id = v_user AND f.purpose = 'claim_bill' AND f.status = 'ready') THEN
    RAISE EXCEPTION 'add a ready claim_bill file you uploaded' USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM public.reimbursement_claim_files x WHERE x.tenant_id = NEW.tenant_id AND x.claim_id = NEW.claim_id) >= 5 THEN
    RAISE EXCEPTION 'a claim has at most five bills' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.reimbursement_claim_file_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER reimbursement_claim_files_guard BEFORE INSERT ON reimbursement_claim_files FOR EACH ROW EXECUTE FUNCTION app.reimbursement_claim_file_guard();
CREATE TRIGGER reimbursement_claim_files_append_only BEFORE UPDATE OR DELETE ON reimbursement_claim_files FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER reimbursement_claim_files_no_truncate BEFORE TRUNCATE ON reimbursement_claim_files FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON reimbursement_claim_files FROM acube_app, acube_platform;
GRANT SELECT ON reimbursement_claim_files TO acube_app;
GRANT INSERT (tenant_id, claim_id, employee_id, file_id) ON reimbursement_claim_files TO acube_app;
-- The claimant (also before the claim row is in), the claim's approver and salary readers read its
-- bills; run managers, who read claims to compute runs, read the amounts only (as for tax proofs).
CREATE POLICY reimbursement_claim_files_select ON reimbursement_claim_files AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id)
         OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')
         OR EXISTS (SELECT 1 FROM public.reimbursement_claims c
                     WHERE c.tenant_id = reimbursement_claim_files.tenant_id AND c.id = reimbursement_claim_files.claim_id
                       AND c.approval_request_id IS NOT NULL AND app.bound_user_approves(c.approval_request_id)));
CREATE POLICY reimbursement_claim_files_insert ON reimbursement_claim_files AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id));

-- 4.
ALTER TABLE reimbursement_claims ADD COLUMN settings_version integer CHECK (settings_version >= 0);
COMMENT ON COLUMN reimbursement_claims.settings_version IS 'The claims settings version the claim was submitted under (IMP-166); null for claims before 00079. Set by the database.';

-- Named to fire before reimbursement_claims_write (triggers fire by name); it reads the type itself.
-- +goose StatementBegin
CREATE FUNCTION app.reimbursement_claim_settings_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v jsonb := app.claim_rules_of(NEW.tenant_id, app.company_today(NEW.tenant_id));
  v_group text;
  v_approver uuid;
  v_bills integer;
BEGIN
  NEW.settings_version := (v->>'version')::integer;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); bound claims are checked below
  END IF;
  IF v IS NULL THEN
    RAISE EXCEPTION 'the company has no claim settings' USING ERRCODE = '23514';
  END IF;
  SELECT ct.claim_group INTO v_group FROM public.claim_types ct WHERE ct.tenant_id = NEW.tenant_id AND ct.id = NEW.claim_type_id;
  IF v_group = 'benefit' AND NOT (v->>'benefit_types_enabled')::boolean THEN
    RAISE EXCEPTION 'tax-free benefit types are off' USING ERRCODE = 'ACB13';
  END IF;
  IF (v->>'manager_first')::boolean AND NEW.approval_request_id IS NULL THEN
    v_approver := app.leave_approver(NEW.employee_id);
    IF v_approver IS NOT NULL AND v_approver <> v_user THEN
      RAISE EXCEPTION 'every claim goes to the approver first' USING ERRCODE = '23514';
    END IF;
  END IF;
  -- The approval request a claim waits on names the claimant's approver (the approval steps
  -- policy lets a requester name anyone but themselves); this holds for a type's manager step too.
  IF NEW.approval_request_id IS NOT NULL THEN
    v_approver := app.leave_approver(NEW.employee_id);
    IF v_approver IS NULL OR v_approver = v_user OR NOT EXISTS (
        SELECT 1 FROM public.approval_steps s
         WHERE s.tenant_id = NEW.tenant_id AND s.approval_request_id = NEW.approval_request_id
           AND s.step_number = 1 AND s.approver_user_id = v_approver) THEN
      RAISE EXCEPTION 'a claim''s approval request goes to the claimant''s approver' USING ERRCODE = '23514';
    END IF;
  END IF;
  SELECT count(*) INTO v_bills FROM public.reimbursement_claim_files x
   WHERE x.tenant_id = NEW.tenant_id AND x.claim_id = NEW.id AND x.employee_id = NEW.employee_id;
  IF NEW.amount > (v->>'bill_threshold')::numeric AND v_bills = 0 THEN
    RAISE EXCEPTION 'a claim above % needs an uploaded bill', v->>'bill_threshold' USING ERRCODE = '23514';
  END IF;
  IF v_bills > 0 THEN
    NEW.bill_kept := true;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.reimbursement_claim_settings_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER reimbursement_claims_settings BEFORE INSERT ON reimbursement_claims FOR EACH ROW EXECUTE FUNCTION app.reimbursement_claim_settings_guard();

-- 5. As 00059 made it, with the claim_bill branch.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id))
    WHEN 'tax_proof' THEN EXISTS (
      SELECT 1 FROM public.tax_proof_files x
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(x.employee_id)
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    WHEN 'claim_bill' THEN EXISTS (
      SELECT 1 FROM public.reimbursement_claim_files x
        JOIN public.reimbursement_claims c ON c.tenant_id = x.tenant_id AND c.id = x.claim_id
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(c.employee_id)
              OR (c.approval_request_id IS NOT NULL AND app.bound_user_approves(c.approval_request_id))
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    ELSE false END
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00079 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- The file readers as 00059 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id))
    WHEN 'tax_proof' THEN EXISTS (
      SELECT 1 FROM public.tax_proof_files x
       WHERE x.tenant_id = app.current_tenant_id() AND x.file_id = p_file
         AND (app.bound_user_is_employee(x.employee_id)
              OR app.bound_user_all_scope('payroll.salary.view') OR app.bound_user_all_scope('payroll.salary.manage')))
    ELSE false END
$$;
-- +goose StatementEnd
DROP TRIGGER reimbursement_claims_settings ON reimbursement_claims;
DROP FUNCTION app.reimbursement_claim_settings_guard();
ALTER TABLE reimbursement_claims DROP COLUMN settings_version;
DROP TABLE reimbursement_claim_files;
DROP FUNCTION app.reimbursement_claim_file_guard();
ALTER TABLE reimbursement_claims DROP CONSTRAINT reimbursement_claims_employee_key;
DROP FUNCTION app.claim_rules();
DROP FUNCTION app.claim_rules_of(uuid, date);
DROP TRIGGER a_policy_setting_lock ON claim_types;
DROP TRIGGER zz_policy_setting_version ON claim_types;
DROP TRIGGER a_policy_setting_lock ON claim_settings;
DROP TRIGGER zz_policy_setting_version ON claim_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'claims';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'claims';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'claims';
DROP TRIGGER tenants_claim_settings ON tenants;
DROP FUNCTION app.add_claim_settings();
DROP TABLE claim_settings;
DELETE FROM app.application_audit_actions WHERE action = 'claim.settings_updated';
