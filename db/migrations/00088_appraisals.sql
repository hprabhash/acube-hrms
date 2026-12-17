-- +goose Up
-- IMP-182 (owner decision 2026-12-16 item 23; PERF-001): a simple yearly appraisal. HR opens a cycle
-- for a year; each employee in post writes a self-review (when the cycle asks for one); their manager,
-- the appraiser, rates them on the cycle's scale with comments; HR signs each appraisal off; the
-- employee sees the rating only after the sign-off. No goals, OKRs, calibration or pay linkage: nothing
-- here is read by payroll. Appraisal content is confidential: the database shows an appraisal to the
-- employee, their appraiser and HR covering them, and a rating to the employee only once signed off.
-- Nothing here is an HR rule or a compliance claim; the defaults are provisional (BR-PERF-001).
-- 1. Permission appraisals.manage (HR uses it, an org admin assigns it; sensitive: it reads ratings and
--    reviews): open, change and close cycles and keep the settings (all branches); see the appraisals of
--    the employees covered, change their appraiser and sign them off (the branches granted).
-- 2. appraisal_settings (area appraisals of the IMP-152 framework, owner appraisals.manage, not
--    period-based; the lock also covers appraisal_cycles): the rating scale's labels (3 to 10, the first
--    is 1; default the owner's 1 to 5), whether a cycle asks for a self-review (on), and the days each
--    stage gets by default when a cycle opens (14 and 14). Versioned, audited, lockable by an org admin.
-- 3. appraisal_cycles: one per year per company, one open at a time: the assessment period, the
--    self-review and manager review due dates, and the scale and self-review switch copied from the
--    settings when it opens (a cycle keeps them). HR changes an open cycle's dates and closes it; a
--    closed cycle never changes. Read by the company (no appraisal content); written by all-branch
--    appraisals.manage. Never deleted.
-- 4. appraisals: one per employee in post when the cycle opens, with the appraiser (their reporting
--    manager then; HR may change it before the rating), the stage (self_review, manager_review,
--    hr_review, signed_off, in that order), the self-review (written once by the employee) and HR's
--    sign-off. Read by the employee, the appraiser and appraisals.manage covering the employee.
-- 5. appraisal_ratings: the appraiser's rating on the cycle's scale with comments, changed by the
--    appraiser until HR signs off; read by the appraiser, HR covering the employee (never their own) and
--    the employee once signed off (app.bound_user_reads_appraisal_rating).
-- 6. Notification types appraisal.cycle_opened, appraisal.rating_due and appraisal.signed_off (titles
--    without content; email follows the company's sending switch, IMP-172).
-- 7. Audit actions appraisal.cycle_opened, .cycle_updated, .cycle_closed, .self_review_submitted, .rated,
--    .signed_off, .appraiser_changed, .viewed and .settings_updated (the API's; details never hold a
--    rating, a comment or a review).

-- 1.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('appraisals.manage', 'tenant', 'admin_assignable', true);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'appraisals.manage', 'use'), ('org_admin', 'appraisals.manage', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'appraisals.manage'
ON CONFLICT DO NOTHING;

-- 7.
INSERT INTO app.application_audit_actions (action) VALUES
  ('appraisal.cycle_opened'), ('appraisal.cycle_updated'), ('appraisal.cycle_closed'), ('appraisal.self_review_submitted'),
  ('appraisal.rated'), ('appraisal.signed_off'), ('appraisal.appraiser_changed'), ('appraisal.viewed'), ('appraisal.settings_updated');

-- 2.
CREATE TABLE appraisal_settings (
  tenant_id           uuid PRIMARY KEY REFERENCES tenants (id),
  rating_labels       text[] NOT NULL DEFAULT ARRAY['Not met', 'Partly met', 'Met', 'Exceeded', 'Far exceeded']
                      CHECK (array_ndims(rating_labels) = 1 AND cardinality(rating_labels) BETWEEN 3 AND 10 AND array_position(rating_labels, NULL) IS NULL),
  self_review_enabled boolean NOT NULL DEFAULT true,
  self_review_days    smallint NOT NULL DEFAULT 14 CHECK (self_review_days BETWEEN 1 AND 90),
  manager_review_days smallint NOT NULL DEFAULT 14 CHECK (manager_review_days BETWEEN 1 AND 90),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE appraisal_settings IS 'Per company: the appraisal settings (IMP-182; owner decision 2026-12-16 item 23, PERF-001). Area appraisals, which also versions and locks appraisal_cycles. Provisional defaults.';
COMMENT ON COLUMN appraisal_settings.rating_labels IS 'The rating scale: label i is rating i (3 to 10 points; default the owner''s 1 to 5, worded from the design export). A cycle copies it when it opens.';
COMMENT ON COLUMN appraisal_settings.self_review_enabled IS 'Whether a new cycle asks each employee for a self-review before the manager rates (on). A cycle copies it when it opens.';
COMMENT ON COLUMN appraisal_settings.self_review_days IS 'The days from opening a cycle to its self-review due date, as the opening form suggests it (14; agent default).';
COMMENT ON COLUMN appraisal_settings.manager_review_days IS 'The days from the self-review due date (or the opening, without a self-review) to the manager review due date, as suggested (14; agent default).';
SELECT app.apply_tenant_policy('appraisal_settings');
INSERT INTO appraisal_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER appraisal_settings_no_delete BEFORE DELETE ON appraisal_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- Each label 1 to 40 characters, trimmed, without control characters, distinct whatever the case.
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_settings_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.tenant_id <> OLD.tenant_id THEN
    RAISE EXCEPTION 'the appraisal settings keep their company' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.unnest(NEW.rating_labels) l
              WHERE l <> pg_catalog.btrim(l) OR pg_catalog.length(l) NOT BETWEEN 1 AND 40 OR l ~ '[[:cntrl:]]')
     OR (SELECT count(DISTINCT pg_catalog.lower(l)) FROM pg_catalog.unnest(NEW.rating_labels) l) <> pg_catalog.cardinality(NEW.rating_labels) THEN
    RAISE EXCEPTION 'each rating label is 1 to 40 characters and different' USING ERRCODE = '23514';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_settings_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER appraisal_settings_guard BEFORE INSERT OR UPDATE ON appraisal_settings FOR EACH ROW EXECUTE FUNCTION app.appraisal_settings_guard();

-- +goose StatementBegin
CREATE FUNCTION app.add_appraisal_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.appraisal_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_appraisal_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_appraisal_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_appraisal_settings();

REVOKE ALL ON appraisal_settings FROM acube_app, acube_platform;
GRANT SELECT ON appraisal_settings TO acube_app;
GRANT UPDATE (rating_labels, self_review_enabled, self_review_days, manager_review_days) ON appraisal_settings TO acube_app;
CREATE POLICY appraisal_settings_update ON appraisal_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('appraisals.manage')) WITH CHECK (app.bound_user_all_scope('appraisals.manage'));

-- 3.
CREATE TABLE appraisal_cycles (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  year                integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  period_start        date NOT NULL,
  period_end          date NOT NULL,
  self_review_enabled boolean NOT NULL,
  self_review_due     date,
  manager_review_due  date NOT NULL,
  rating_labels       text[] NOT NULL
                      CHECK (array_ndims(rating_labels) = 1 AND cardinality(rating_labels) BETWEEN 3 AND 10 AND array_position(rating_labels, NULL) IS NULL),
  status              text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opened_by           uuid,
  opened_at           timestamptz NOT NULL DEFAULT now(),
  closed_by           uuid,
  closed_at           timestamptz,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  version             integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, year),
  FOREIGN KEY (tenant_id, opened_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, closed_by) REFERENCES users (tenant_id, id),
  CHECK (period_start <= period_end AND period_end - period_start <= 731),
  CHECK ((self_review_due IS NULL) = (NOT self_review_enabled)),
  CHECK (self_review_due IS NULL OR self_review_due <= manager_review_due),
  CHECK ((status = 'closed') = (closed_at IS NOT NULL))
);
COMMENT ON TABLE appraisal_cycles IS 'A yearly appraisal cycle (IMP-182; item 23, PERF-001): its assessment period, due dates, and the scale and self-review switch copied from the settings when it opened. One per year, one open at a time; a closed cycle never changes. Versioned and locked with the appraisals area. Never deleted.';
COMMENT ON COLUMN appraisal_cycles.self_review_due IS 'The day self-reviews are due; null when the cycle asks for none. After it the appraiser may rate without one.';
COMMENT ON COLUMN appraisal_cycles.manager_review_due IS 'The day ratings are due (shown to appraisers and HR; a later rating is still taken).';
COMMENT ON COLUMN appraisal_cycles.rating_labels IS 'The scale of this cycle, copied from the settings when it opened: label i is rating i.';
COMMENT ON COLUMN appraisal_cycles.version IS 'The row version for If-Match; counts every change.';
CREATE UNIQUE INDEX appraisal_cycles_one_open ON appraisal_cycles (tenant_id) WHERE status = 'open';
SELECT app.apply_tenant_policy('appraisal_cycles');
CREATE TRIGGER appraisal_cycles_no_delete BEFORE DELETE ON appraisal_cycles FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- The scale and the self-review switch are the settings' when the cycle opens; who opened and closed
-- it, when, the status moves and the row version are the database's. A closed cycle keeps its values.
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_cycle_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_settings record;
BEGIN
  IF v_user IS NOT NULL AND NOT app.bound_user_all_scope('appraisals.manage') THEN
    RAISE EXCEPTION 'only appraisals.manage for all branches keeps appraisal cycles' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT s.rating_labels, s.self_review_enabled INTO v_settings FROM public.appraisal_settings s WHERE s.tenant_id = NEW.tenant_id;
    NEW.rating_labels := v_settings.rating_labels;
    NEW.self_review_enabled := v_settings.self_review_enabled;
    IF NOT NEW.self_review_enabled THEN
      NEW.self_review_due := NULL;
    END IF;
    NEW.status := 'open';
    NEW.opened_by := v_user;
    NEW.opened_at := now();
    NEW.closed_by := NULL;
    NEW.closed_at := NULL;
    NEW.version := 1;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.year <> OLD.year THEN
    RAISE EXCEPTION 'an appraisal cycle keeps its identity' USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'a closed appraisal cycle keeps its values' USING ERRCODE = '23514';
  END IF;
  NEW.rating_labels := OLD.rating_labels;
  NEW.self_review_enabled := OLD.self_review_enabled;
  NEW.opened_by := OLD.opened_by;
  NEW.opened_at := OLD.opened_at;
  IF NEW.status = 'closed' THEN
    -- Closing changes nothing else.
    NEW.period_start := OLD.period_start;
    NEW.period_end := OLD.period_end;
    NEW.self_review_due := OLD.self_review_due;
    NEW.manager_review_due := OLD.manager_review_due;
    NEW.closed_by := v_user;
    NEW.closed_at := now();
  ELSE
    NEW.status := 'open';
    NEW.closed_by := NULL;
    NEW.closed_at := NULL;
    IF NOT NEW.self_review_enabled THEN
      NEW.self_review_due := NULL;
    END IF;
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_cycle_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER appraisal_cycles_guard BEFORE INSERT OR UPDATE ON appraisal_cycles FOR EACH ROW EXECUTE FUNCTION app.appraisal_cycle_guard();

REVOKE ALL ON appraisal_cycles FROM acube_app, acube_platform;
GRANT SELECT ON appraisal_cycles TO acube_app;
GRANT INSERT (tenant_id, year, period_start, period_end, self_review_due, manager_review_due),
  UPDATE (period_start, period_end, self_review_due, manager_review_due, status) ON appraisal_cycles TO acube_app;
-- The company reads its cycles (years and dates, no appraisal content); all-branch appraisals.manage writes them.
CREATE POLICY appraisal_cycles_insert ON appraisal_cycles AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('appraisals.manage'));
CREATE POLICY appraisal_cycles_update ON appraisal_cycles AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('appraisals.manage')) WITH CHECK (app.bound_user_all_scope('appraisals.manage'));

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('appraisals', 'Appraisals', 'appraisal_settings', '{appraisal_settings,appraisal_cycles}', 'appraisals.manage', 'none', false,
   'Owner decision 2026-12-16 (item 23): a simple yearly appraisal, self-review, manager rating 1 to 5 with comments, HR sign-off; provisional default (IMP-182)',
   '/hr/appraisals/settings', (SELECT max(sort_order) + 1 FROM app.policy_setting_areas));
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'appraisals', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'appraisals'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'appraisals') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON appraisal_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('appraisals');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON appraisal_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('appraisals');
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON appraisal_cycles
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('appraisals');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON appraisal_cycles
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('appraisals');

-- 4.
CREATE TABLE appraisals (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id             uuid NOT NULL REFERENCES tenants (id),
  cycle_id              uuid NOT NULL,
  employee_id           uuid NOT NULL,
  appraiser_employee_id uuid,
  stage                 text NOT NULL CHECK (stage IN ('self_review', 'manager_review', 'hr_review', 'signed_off')),
  self_review           text CHECK (self_review IS NULL OR length(btrim(self_review)) BETWEEN 1 AND 4000),
  self_submitted_at     timestamptz,
  signed_off_by         uuid,
  signed_off_at         timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  version               integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, cycle_id, employee_id),
  FOREIGN KEY (tenant_id, cycle_id) REFERENCES appraisal_cycles (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, appraiser_employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, signed_off_by) REFERENCES users (tenant_id, id),
  CHECK (appraiser_employee_id IS NULL OR appraiser_employee_id <> employee_id),
  CHECK ((self_review IS NULL) = (self_submitted_at IS NULL)),
  CHECK ((stage = 'signed_off') = (signed_off_at IS NOT NULL))
);
COMMENT ON TABLE appraisals IS 'An employee''s appraisal in a cycle (IMP-182; item 23, PERF-001): the appraiser, the stage, the self-review and HR''s sign-off. Confidential: read by the employee, the appraiser and appraisals.manage covering the employee. Added when the cycle opens; never deleted. Nothing in payroll reads it.';
COMMENT ON COLUMN appraisals.appraiser_employee_id IS 'Who rates: the employee''s reporting manager when the cycle opened (null without one in post); HR may change it before the rating.';
COMMENT ON COLUMN appraisals.stage IS 'self_review (waiting for the employee), manager_review (waiting for the appraiser), hr_review (rated, waiting for HR''s sign-off), signed_off; in that order, without a self-review when the cycle asks for none or its due date passed.';
COMMENT ON COLUMN appraisals.self_review IS 'The employee''s self-review, written once (up to 4,000 characters).';
CREATE INDEX appraisals_by_employee ON appraisals (tenant_id, employee_id);
CREATE INDEX appraisals_by_appraiser ON appraisals (tenant_id, appraiser_employee_id);
SELECT app.apply_tenant_policy('appraisals');
CREATE TRIGGER appraisals_no_delete BEFORE DELETE ON appraisals FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER appraisals_no_truncate BEFORE TRUNCATE ON appraisals FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- Opening a cycle adds an appraisal for each employee in post (not joining, not gone), with their
-- reporting manager in post today as the appraiser.
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_cycle_open() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_today date := app.company_today(NEW.tenant_id);
BEGIN
  INSERT INTO public.appraisals (tenant_id, cycle_id, employee_id, appraiser_employee_id, stage)
  SELECT NEW.tenant_id, NEW.id, e.id,
         (SELECT m.id FROM public.employee_positions p
            JOIN public.employees m ON m.tenant_id = p.tenant_id AND m.id = p.reporting_manager_id
           WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.effective_from <= v_today
             AND (p.effective_to IS NULL OR p.effective_to > v_today)
             AND m.id <> e.id AND m.status NOT IN ('onboarding', 'exited')
           ORDER BY p.effective_from DESC LIMIT 1),
         CASE WHEN NEW.self_review_enabled THEN 'self_review' ELSE 'manager_review' END
    FROM public.employees e
   WHERE e.tenant_id = NEW.tenant_id AND e.status NOT IN ('onboarding', 'exited');
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_cycle_open() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER appraisal_cycles_open AFTER INSERT ON appraisal_cycles FOR EACH ROW EXECUTE FUNCTION app.appraisal_cycle_open();

-- The stages in order, each moved by its owner: the employee's self-review (once, while waiting for
-- it), HR's change of appraiser (before the rating), the appraiser's rating (app.appraisal_rating_stage)
-- and HR's sign-off (never of their own appraisal or one they rated). A closed cycle's appraisals
-- never change. The stamps and the row version are the database's.
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_status text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.self_review := NULL;
    NEW.self_submitted_at := NULL;
    NEW.signed_off_by := NULL;
    NEW.signed_off_at := NULL;
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.version := 1;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.cycle_id <> OLD.cycle_id OR NEW.employee_id <> OLD.employee_id THEN
    RAISE EXCEPTION 'an appraisal keeps its identity' USING ERRCODE = '23514';
  END IF;
  -- FOR SHARE: a close in progress (it holds the cycle FOR UPDATE) finishes first, so a change never
  -- lands in a cycle that closes meanwhile (the Claude reviewer's M1, 2026-12-17).
  SELECT c.status INTO v_status FROM public.appraisal_cycles c WHERE c.tenant_id = OLD.tenant_id AND c.id = OLD.cycle_id FOR SHARE;
  IF v_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'a closed appraisal cycle keeps its values' USING ERRCODE = '23514';
  END IF;
  NEW.created_at := OLD.created_at;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); the table's checks still hold
  END IF;
  IF NEW.self_review IS DISTINCT FROM OLD.self_review THEN
    IF NEW.stage <> OLD.stage OR NEW.appraiser_employee_id IS DISTINCT FROM OLD.appraiser_employee_id THEN
      RAISE EXCEPTION 'one change at a time' USING ERRCODE = '23514';
    END IF;
    IF NOT app.bound_user_is_employee(OLD.employee_id) THEN
      RAISE EXCEPTION 'only the employee writes their self-review' USING ERRCODE = '42501';
    END IF;
    IF OLD.stage <> 'self_review' OR OLD.self_review IS NOT NULL OR NEW.self_review IS NULL THEN
      RAISE EXCEPTION 'the self-review is written once, before the rating' USING ERRCODE = '23514';
    END IF;
    NEW.self_submitted_at := now();
    NEW.stage := 'manager_review';
  ELSIF NEW.appraiser_employee_id IS DISTINCT FROM OLD.appraiser_employee_id THEN
    IF NEW.stage <> OLD.stage THEN
      RAISE EXCEPTION 'one change at a time' USING ERRCODE = '23514';
    END IF;
    IF NOT app.bound_user_covers_employee('appraisals.manage', OLD.employee_id) OR app.bound_user_is_employee(OLD.employee_id) THEN
      RAISE EXCEPTION 'only appraisals.manage covering the employee changes the appraiser, never their own' USING ERRCODE = '42501';
    END IF;
    IF OLD.stage NOT IN ('self_review', 'manager_review') THEN
      RAISE EXCEPTION 'the appraiser changes before the rating' USING ERRCODE = '23514';
    END IF;
    IF NEW.appraiser_employee_id IS NULL OR NOT EXISTS (
         SELECT 1 FROM public.employees e WHERE e.tenant_id = OLD.tenant_id AND e.id = NEW.appraiser_employee_id
            AND e.status NOT IN ('onboarding', 'exited')) THEN
      RAISE EXCEPTION 'the appraiser is someone in post' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.stage <> OLD.stage THEN
    IF NEW.stage = 'hr_review' AND OLD.stage IN ('self_review', 'manager_review') THEN
      IF NOT app.bound_user_is_employee(OLD.appraiser_employee_id) THEN
        RAISE EXCEPTION 'only the appraiser''s rating moves an appraisal to HR' USING ERRCODE = '42501';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.appraisal_ratings r WHERE r.tenant_id = OLD.tenant_id AND r.appraisal_id = OLD.id) THEN
        RAISE EXCEPTION 'an appraisal goes to HR once rated' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW.stage = 'signed_off' AND OLD.stage = 'hr_review' THEN
      IF NOT app.bound_user_covers_employee('appraisals.manage', OLD.employee_id)
         OR app.bound_user_is_employee(OLD.employee_id) OR app.bound_user_is_employee(OLD.appraiser_employee_id) THEN
        RAISE EXCEPTION 'only appraisals.manage covering the employee signs off, never their own appraisal or one they rated' USING ERRCODE = '42501';
      END IF;
      NEW.signed_off_by := v_user;
      NEW.signed_off_at := now();
    ELSE
      RAISE EXCEPTION 'appraisals move through their stages in order' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER appraisals_guard BEFORE INSERT OR UPDATE ON appraisals FOR EACH ROW EXECUTE FUNCTION app.appraisal_guard();

REVOKE ALL ON appraisals FROM acube_app, acube_platform;
GRANT SELECT ON appraisals TO acube_app;
GRANT UPDATE (self_review, appraiser_employee_id, stage) ON appraisals TO acube_app;
CREATE POLICY appraisals_select ON appraisals AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_is_employee(appraiser_employee_id)
         OR app.bound_user_covers_employee('appraisals.manage', employee_id));
CREATE POLICY appraisals_update ON appraisals AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_is_employee(appraiser_employee_id)
         OR app.bound_user_covers_employee('appraisals.manage', employee_id))
  WITH CHECK (app.bound_user_is_employee(employee_id) OR app.bound_user_is_employee(appraiser_employee_id)
         OR app.bound_user_covers_employee('appraisals.manage', employee_id));

-- 5.
CREATE TABLE appraisal_ratings (
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  appraisal_id uuid NOT NULL,
  rating       smallint NOT NULL CHECK (rating BETWEEN 1 AND 10),
  comments     text NOT NULL CHECK (length(btrim(comments)) BETWEEN 1 AND 4000),
  rated_by     uuid,
  rated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, appraisal_id),
  FOREIGN KEY (tenant_id, appraisal_id) REFERENCES appraisals (tenant_id, id),
  FOREIGN KEY (tenant_id, rated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE appraisal_ratings IS 'The appraiser''s rating of an appraisal on its cycle''s scale, with comments (IMP-182; item 23). Changed by the appraiser until HR signs off. Confidential: read by the appraiser, HR covering the employee (never their own) and the employee once signed off. Never deleted; no pay effect.';
COMMENT ON COLUMN appraisal_ratings.rating IS 'A point of the cycle''s scale: 1 to the number of its labels.';
SELECT app.apply_tenant_policy('appraisal_ratings');
CREATE TRIGGER appraisal_ratings_no_delete BEFORE DELETE ON appraisal_ratings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER appraisal_ratings_no_truncate BEFORE TRUNCATE ON appraisal_ratings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- The appraiser rates on the cycle's scale while the cycle is open, once the self-review is in (or its
-- due date has passed) and until HR signs off; who rated and when are the database's.
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_rating_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_a record;
  v_c record;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.tenant_id <> OLD.tenant_id OR NEW.appraisal_id <> OLD.appraisal_id) THEN
    RAISE EXCEPTION 'a rating keeps its appraisal' USING ERRCODE = '23514';
  END IF;
  SELECT a.employee_id, a.appraiser_employee_id, a.stage, a.cycle_id INTO v_a
    FROM public.appraisals a WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.appraisal_id FOR UPDATE;
  SELECT c.status, c.self_review_due, c.rating_labels INTO v_c
    FROM public.appraisal_cycles c WHERE c.tenant_id = NEW.tenant_id AND c.id = v_a.cycle_id FOR SHARE; -- as appraisal_guard
  IF v_c.status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'a closed appraisal cycle keeps its values' USING ERRCODE = '23514';
  END IF;
  IF NEW.rating > pg_catalog.cardinality(v_c.rating_labels) THEN
    RAISE EXCEPTION 'the rating is a point of the cycle''s scale' USING ERRCODE = '23514';
  END IF;
  NEW.rated_at := now();
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT app.bound_user_is_employee(v_a.appraiser_employee_id) THEN
    RAISE EXCEPTION 'only the appraiser rates' USING ERRCODE = '42501';
  END IF;
  IF v_a.stage = 'signed_off'
     OR (v_a.stage = 'self_review' AND v_c.self_review_due >= app.company_today(NEW.tenant_id)) THEN
    RAISE EXCEPTION 'rate after the self-review and before the sign-off' USING ERRCODE = '23514';
  END IF;
  NEW.rated_by := v_user;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_rating_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER appraisal_ratings_guard BEFORE INSERT OR UPDATE ON appraisal_ratings FOR EACH ROW EXECUTE FUNCTION app.appraisal_rating_guard();

-- A rating moves its appraisal to HR.
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_rating_stage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.appraisals SET stage = 'hr_review'
   WHERE tenant_id = NEW.tenant_id AND id = NEW.appraisal_id AND stage IN ('self_review', 'manager_review');
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_rating_stage() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER appraisal_ratings_stage AFTER INSERT OR UPDATE ON appraisal_ratings FOR EACH ROW EXECUTE FUNCTION app.appraisal_rating_stage();

-- Who reads a rating: the appraiser, appraisals.manage covering the employee (never their own), and the
-- employee once HR has signed it off.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_reads_appraisal_rating(p_appraisal uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.appraisals a
     WHERE a.tenant_id = app.current_tenant_id() AND a.id = p_appraisal
       AND (app.bound_user_is_employee(a.appraiser_employee_id)
            OR (a.stage = 'signed_off' AND app.bound_user_is_employee(a.employee_id))
            OR (app.bound_user_covers_employee('appraisals.manage', a.employee_id) AND NOT app.bound_user_is_employee(a.employee_id))))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_reads_appraisal_rating(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.bound_user_reads_appraisal_rating(uuid) TO acube_app;
COMMENT ON FUNCTION app.bound_user_reads_appraisal_rating(uuid) IS 'Whether the bound user reads an appraisal''s rating (IMP-182): its appraiser, appraisals.manage covering the employee (never their own), or the employee once HR signed it off.';

REVOKE ALL ON appraisal_ratings FROM acube_app, acube_platform;
GRANT SELECT ON appraisal_ratings TO acube_app;
GRANT INSERT (tenant_id, appraisal_id, rating, comments), UPDATE (rating, comments) ON appraisal_ratings TO acube_app;
CREATE POLICY appraisal_ratings_select ON appraisal_ratings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_reads_appraisal_rating(appraisal_id));
CREATE POLICY appraisal_ratings_insert ON appraisal_ratings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM appraisals a WHERE a.tenant_id = appraisal_ratings.tenant_id AND a.id = appraisal_ratings.appraisal_id
                        AND app.bound_user_is_employee(a.appraiser_employee_id)));
CREATE POLICY appraisal_ratings_update ON appraisal_ratings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (EXISTS (SELECT 1 FROM appraisals a WHERE a.tenant_id = appraisal_ratings.tenant_id AND a.id = appraisal_ratings.appraisal_id
                   AND app.bound_user_is_employee(a.appraiser_employee_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM appraisals a WHERE a.tenant_id = appraisal_ratings.tenant_id AND a.id = appraisal_ratings.appraisal_id
                        AND app.bound_user_is_employee(a.appraiser_employee_id)));

-- 6. Titles carry the year only: never a rating, a review or a name. Email follows the company's
-- sending switch and each person's choice (IMP-172).
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'appraisal.cycle_opened', 'system', 'Your appraisal for {year} is open', '/appraisals', true, false, 'Appraisals', 'Appraisal open',
       'To each employee in the cycle when HR opens it and asks for a self-review', 'Your appraisal is open',
       'Hi {first_name}, your appraisal at {company} is open. Sign in to write your self-review.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'appraisal.rating_due', 'approvals', 'An appraisal is waiting for your rating', '/appraisals/team', true, false, 'Appraisals', 'Rating due',
       'To the appraiser when the self-review is in, or when the cycle opens without self-reviews', 'An appraisal is waiting for you',
       'Hi {first_name}, an appraisal at {company} is waiting for your rating. Sign in to rate it.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'appraisal.signed_off', 'system', 'Your appraisal for {year} is complete', '/appraisals', true, false, 'Appraisals', 'Appraisal complete',
       'To the employee when HR signs off their appraisal', 'Your appraisal is complete',
       'Hi {first_name}, your appraisal at {company} is complete. Sign in to see it.'
  FROM app.notification_types;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00088 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM notification_deliveries d USING notifications n WHERE d.notification_id = n.id AND n.notification_type LIKE 'appraisal.%';
DELETE FROM notifications WHERE notification_type LIKE 'appraisal.%';
DELETE FROM notification_templates WHERE notification_type LIKE 'appraisal.%';
DELETE FROM app.notification_types WHERE notification_type LIKE 'appraisal.%';
DROP TABLE appraisal_ratings;
DROP FUNCTION app.bound_user_reads_appraisal_rating(uuid);
DROP FUNCTION app.appraisal_rating_stage();
DROP FUNCTION app.appraisal_rating_guard();
DROP TABLE appraisals;
DROP FUNCTION app.appraisal_guard();
DROP TRIGGER appraisal_cycles_open ON appraisal_cycles;
DROP FUNCTION app.appraisal_cycle_open();
DROP TRIGGER a_policy_setting_lock ON appraisal_cycles;
DROP TRIGGER zz_policy_setting_version ON appraisal_cycles;
DROP TRIGGER a_policy_setting_lock ON appraisal_settings;
DROP TRIGGER zz_policy_setting_version ON appraisal_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'appraisals';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'appraisals';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'appraisals';
DROP TABLE appraisal_cycles;
DROP FUNCTION app.appraisal_cycle_guard();
DROP TRIGGER tenants_appraisal_settings ON tenants;
DROP FUNCTION app.add_appraisal_settings();
DROP TABLE appraisal_settings;
DROP FUNCTION app.appraisal_settings_guard();
DELETE FROM app.application_audit_actions WHERE action IN ('appraisal.cycle_opened', 'appraisal.cycle_updated', 'appraisal.cycle_closed',
  'appraisal.self_review_submitted', 'appraisal.rated', 'appraisal.signed_off', 'appraisal.appraiser_changed', 'appraisal.viewed',
  'appraisal.settings_updated');
DELETE FROM public.role_permissions WHERE permission_code = 'appraisals.manage';
DELETE FROM app.default_role_permissions WHERE permission_code = 'appraisals.manage';
DELETE FROM app.permission_codes WHERE code = 'appraisals.manage';
