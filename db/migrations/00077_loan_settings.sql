-- +goose Up
-- IMP-164 (owner decision 2026-12-16 item 12; BR-LOAN-001; LOAN-001): the loan and advance policy
-- as company settings. The owner's answer: salary advances only (up to one month's net pay,
-- interest-free, recovered over 2 to 6 months); no personal loans, but they can be turned on later.
-- Every value is a payroll setting (area loans of the IMP-152 framework): versioned, audited, with
-- its source, lockable by an org admin. A change applies to requests made after it; a loan keeps
-- the terms it was requested under (employee_loans stores them), so a switch never touches loans
-- already requested, pending or approved. Nothing here is a compliance claim.
-- 1. loan_settings (area loans, period kind none: a change applies from the company's today):
--    - advances_enabled (on), advance_net_percent (100: one month's net pay of the latest paid
--      monthly payslip), advance_min_months 2, advance_max_months 6; an advance is always
--      interest-free (the owner's answer);
--    - personal_loans_enabled (off), and the personal loan values kept from IMP-108, used only when
--      switched on: loan_limit Rs 3,00,000, loan_min_service_years 1, 2 to 24 months, interest-free
--      up to Rs 20,000, 6% a year (600 basis points) on the whole principal above it;
--    - share_guideline_percent (40): an instalment above this share of net pay is flagged on the
--      page, never refused.
--    The payroll settings holder (all-branch payroll.settings.manage) changes them; salary readers
--    and the settings holder read them.
-- 2. app.loan_rules_of(tenant) (owner only) and app.loan_rules() (any bound user of the company):
--    the values in force for a new request, with the version, its source and its date.
-- 3. employee_loans.settings_version: the loans area version a request was made under (null for
--    loans requested before 00077, under IMP-108's coded rule). Set by the database, never by the
--    client. A bound user's request for a product that is off is refused (ACB13); its tenure is
--    within the version's range, an advance needs a paid payslip and is within the version's share
--    of its net pay (the API's check, again here: Codex review), a personal loan within its limit,
--    and its rate the version's (23514). The perquisite threshold (BR-TAX-002) stays a coded tax value (package loanplan).

INSERT INTO app.application_audit_actions (action) VALUES ('loan.settings_updated');

-- 1.
CREATE TABLE loan_settings (
  tenant_id                uuid PRIMARY KEY REFERENCES tenants (id),
  advances_enabled         boolean NOT NULL DEFAULT true,
  advance_net_percent      smallint NOT NULL DEFAULT 100 CHECK (advance_net_percent BETWEEN 1 AND 100),
  advance_min_months       smallint NOT NULL DEFAULT 2 CHECK (advance_min_months BETWEEN 1 AND 60),
  advance_max_months       smallint NOT NULL DEFAULT 6 CHECK (advance_max_months BETWEEN 1 AND 60),
  personal_loans_enabled   boolean NOT NULL DEFAULT false,
  loan_limit               numeric(12, 2) NOT NULL DEFAULT 300000.00 CHECK (loan_limit > 0 AND loan_limit <= 10000000 AND loan_limit = trunc(loan_limit)),
  loan_min_service_years   smallint NOT NULL DEFAULT 1 CHECK (loan_min_service_years BETWEEN 0 AND 40),
  loan_min_months          smallint NOT NULL DEFAULT 2 CHECK (loan_min_months BETWEEN 1 AND 60),
  loan_max_months          smallint NOT NULL DEFAULT 24 CHECK (loan_max_months BETWEEN 1 AND 60),
  loan_interest_free_up_to numeric(12, 2) NOT NULL DEFAULT 20000.00
                           CHECK (loan_interest_free_up_to >= 0 AND loan_interest_free_up_to <= 10000000 AND loan_interest_free_up_to = trunc(loan_interest_free_up_to)),
  loan_annual_rate_bp      integer NOT NULL DEFAULT 600 CHECK (loan_annual_rate_bp BETWEEN 0 AND 3600),
  share_guideline_percent  smallint NOT NULL DEFAULT 40 CHECK (share_guideline_percent BETWEEN 1 AND 100),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loan_settings_advance_months CHECK (advance_min_months <= advance_max_months),
  CONSTRAINT loan_settings_loan_months CHECK (loan_min_months <= loan_max_months)
);
COMMENT ON TABLE loan_settings IS 'Per company: the loan and advance policy (IMP-164; owner decision 2026-12-16 item 12, BR-LOAN-001). Provisional defaults: salary advances on, up to one month''s net pay, interest-free, 2 to 6 months; personal loans off, with the IMP-108 values kept for when they are switched on. A change applies to requests made after it.';
COMMENT ON COLUMN loan_settings.advances_enabled IS 'Whether employees may request a salary advance (on).';
COMMENT ON COLUMN loan_settings.advance_net_percent IS 'An advance is limited to this percentage of the net pay of the employee''s latest paid monthly payslip (100: one month''s net pay, the owner''s answer and the most allowed). Advances are always interest-free.';
COMMENT ON COLUMN loan_settings.advance_min_months IS 'The fewest months an advance is recovered over (2).';
COMMENT ON COLUMN loan_settings.advance_max_months IS 'The most months an advance is recovered over (6).';
COMMENT ON COLUMN loan_settings.personal_loans_enabled IS 'Whether employees may request a personal loan (off: the owner''s answer; can be turned on later).';
COMMENT ON COLUMN loan_settings.loan_limit IS 'The largest personal loan, in whole rupees (Rs 3,00,000, IMP-108 provisional default).';
COMMENT ON COLUMN loan_settings.loan_min_service_years IS 'The years of service a personal loan needs (1).';
COMMENT ON COLUMN loan_settings.loan_min_months IS 'The fewest months a personal loan is recovered over (2).';
COMMENT ON COLUMN loan_settings.loan_max_months IS 'The most months a personal loan is recovered over (24).';
COMMENT ON COLUMN loan_settings.loan_interest_free_up_to IS 'A personal loan up to this principal is interest-free (Rs 20,000); above it the rate applies to the whole principal.';
COMMENT ON COLUMN loan_settings.loan_annual_rate_bp IS 'The yearly interest of a personal loan above the interest-free amount, in basis points (600: 6%), as monthly reducing-balance instalments.';
COMMENT ON COLUMN loan_settings.share_guideline_percent IS 'An instalment above this share of net pay is flagged on the page, never refused (40).';
SELECT app.apply_tenant_policy('loan_settings');
INSERT INTO loan_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER loan_settings_updated_at BEFORE UPDATE ON loan_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER loan_settings_no_delete BEFORE DELETE ON loan_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_loan_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.loan_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_loan_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_loan_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_loan_settings();

REVOKE ALL ON loan_settings FROM acube_app, acube_platform;
GRANT SELECT ON loan_settings TO acube_app;
GRANT UPDATE (advances_enabled, advance_net_percent, advance_min_months, advance_max_months, personal_loans_enabled, loan_limit,
              loan_min_service_years, loan_min_months, loan_max_months, loan_interest_free_up_to, loan_annual_rate_bp, share_guideline_percent)
  ON loan_settings TO acube_app;
-- Read by the settings holder and salary readers (payroll's loans page); changed by the settings
-- holder only (all branches). Employees read the values in force through app.loan_rules().
CREATE POLICY loan_settings_select ON loan_settings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage') OR app.bound_user_all_scope('payroll.salary.manage')
         OR app.bound_user_all_scope('payroll.salary.view'));
CREATE POLICY loan_settings_update ON loan_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.settings.manage')) WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('loans', 'Loans and advances', 'loan_settings', '{loan_settings}', 'payroll.settings.manage', 'none', false,
   'Owner decision 2026-12-16 (item 12); provisional default (BR-LOAN-001)', '/payroll/settings/loans', 13);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'loans', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'loans'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'loans') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON loan_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('loans');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON loan_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('loans');

-- 2. The values in force for a new request: the company's row (the area changes from the company's
--    today, so the row is the latest version once committed), with the latest version's number,
--    source and date (its effective_from, or the day it was recorded for the baseline); version 0
--    before the first version commits.
-- +goose StatementBegin
CREATE FUNCTION app.loan_rules_of(p_tenant uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.to_jsonb(s) - ARRAY['tenant_id', 'updated_at']
         || pg_catalog.jsonb_build_object(
              'version', coalesce(v.version, 0),
              'source', coalesce(v.source, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'loans')),
              'effective_from', coalesce(v.effective_from, (v.changed_at AT TIME ZONE t.timezone)::date, (now() AT TIME ZONE t.timezone)::date))
    FROM public.loan_settings s
    JOIN public.tenants t ON t.id = s.tenant_id
    LEFT JOIN LATERAL (SELECT x.version, x.source, x.effective_from, x.changed_at FROM public.policy_setting_versions x
                        WHERE x.tenant_id = s.tenant_id AND x.area = 'loans' ORDER BY x.version DESC LIMIT 1) v ON true
   WHERE s.tenant_id = p_tenant
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.loan_rules_of(uuid) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.loan_rules_of(uuid) IS 'The loan and advance values a company''s new request follows (IMP-164): its loan_settings, with the loans area''s latest version, source and effective_from. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.loan_rules() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.loan_rules_of(app.current_tenant_id()) WHERE app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.loan_rules() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.loan_rules() TO acube_app;
COMMENT ON FUNCTION app.loan_rules() IS 'The loan and advance values a new request of the bound company follows (IMP-164), as app.loan_rules_of; for any bound user (employees see which products are offered).';

-- 3.
ALTER TABLE employee_loans ADD COLUMN settings_version integer CHECK (settings_version >= 0);
COMMENT ON COLUMN employee_loans.settings_version IS 'The loans settings version the request was made under (IMP-164); null for requests before 00077 (IMP-108''s coded rule). Set by the database.';

-- +goose StatementBegin
CREATE FUNCTION app.employee_loan_settings_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v jsonb := app.loan_rules_of(NEW.tenant_id);
  v_rate integer;
  v_net numeric;
BEGIN
  NEW.settings_version := (v->>'version')::integer;
  IF app.current_user_id() IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); bound requests are checked below
  END IF;
  IF v IS NULL THEN
    RAISE EXCEPTION 'the company has no loan settings' USING ERRCODE = '23514';
  END IF;
  IF (NEW.kind = 'advance' AND NOT (v->>'advances_enabled')::boolean)
     OR (NEW.kind = 'loan' AND NOT (v->>'personal_loans_enabled')::boolean) THEN
    RAISE EXCEPTION 'the company does not offer this product (%)', NEW.kind USING ERRCODE = 'ACB13';
  END IF;
  IF NEW.kind = 'advance' THEN
    IF NEW.months NOT BETWEEN (v->>'advance_min_months')::integer AND (v->>'advance_max_months')::integer THEN
      RAISE EXCEPTION 'an advance is recovered over % to % months', v->>'advance_min_months', v->>'advance_max_months' USING ERRCODE = '23514';
    END IF;
    -- The net pay of the latest paid regular payslip, as the API reads it; the share is floored to the paisa.
    SELECT l.net INTO v_net
      FROM public.payroll_run_lines l JOIN public.payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
     WHERE l.tenant_id = NEW.tenant_id AND l.employee_id = NEW.employee_id AND p.kind = 'regular' AND p.status = 'disbursed' AND l.error IS NULL
     ORDER BY p.period DESC LIMIT 1;
    IF v_net IS NULL THEN
      RAISE EXCEPTION 'an advance needs a paid payslip' USING ERRCODE = '23514';
    END IF;
    IF NEW.principal > pg_catalog.floor(v_net * (v->>'advance_net_percent')::numeric) / 100 THEN
      RAISE EXCEPTION 'an advance is limited to % percent of the latest paid net pay', v->>'advance_net_percent' USING ERRCODE = '23514';
    END IF;
    v_rate := 0;
  ELSE
    IF NEW.months NOT BETWEEN (v->>'loan_min_months')::integer AND (v->>'loan_max_months')::integer THEN
      RAISE EXCEPTION 'a personal loan is recovered over % to % months', v->>'loan_min_months', v->>'loan_max_months' USING ERRCODE = '23514';
    END IF;
    IF NEW.principal > (v->>'loan_limit')::numeric THEN
      RAISE EXCEPTION 'a personal loan is limited to %', v->>'loan_limit' USING ERRCODE = '23514';
    END IF;
    v_rate := CASE WHEN NEW.principal > (v->>'loan_interest_free_up_to')::numeric THEN (v->>'loan_annual_rate_bp')::integer ELSE 0 END;
  END IF;
  IF NEW.annual_rate_bp IS DISTINCT FROM v_rate THEN
    RAISE EXCEPTION 'the rate is the settings'' (% basis points)', v_rate USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_loan_settings_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER employee_loans_settings BEFORE INSERT ON employee_loans FOR EACH ROW EXECUTE FUNCTION app.employee_loan_settings_guard();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00077 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER employee_loans_settings ON employee_loans;
DROP FUNCTION app.employee_loan_settings_guard();
ALTER TABLE employee_loans DROP COLUMN settings_version;
DROP FUNCTION app.loan_rules();
DROP FUNCTION app.loan_rules_of(uuid);
DROP TRIGGER a_policy_setting_lock ON loan_settings;
DROP TRIGGER zz_policy_setting_version ON loan_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'loans';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'loans';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'loans';
DROP TRIGGER tenants_loan_settings ON tenants;
DROP FUNCTION app.add_loan_settings();
DROP TABLE loan_settings;
DELETE FROM app.application_audit_actions WHERE action = 'loan.settings_updated';
