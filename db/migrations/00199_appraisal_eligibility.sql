-- +goose Up
-- Z-39a (owner decision D-31; KL-165): who an appraisal cycle includes.
-- 1. appraisal_settings.min_service_days (90; 0 to 365), copied by each cycle when it opens
--    (appraisal_cycles.min_service_days; earlier cycles 0, as they were opened).
-- 2. Opening includes people on probation or confirmed with the minimum service by the end of the
--    period; never those serving notice (D-31 (1) to (3)). app.appraisal_manager(company, employee, day)
--    is the reporting manager in post that day.
-- 3. appraisals.removed_at, removed_by, removed_reason, added_by, added_reason: HR (appraisals.manage
--    covering the employee, never their own) removes someone with a reason and adds them, or adds them
--    back, with a reason, while the cycle is open; a removed appraisal never moves on (D-31 (7)).
-- 4. appraisals.appraiser_named: HR named the appraiser. app.appraisal_daily_run(day), for the worker:
--    in an open cycle, an appraisal not yet rated moves to the employee's new reporting manager unless
--    HR named the appraiser (D-31 (5)), and a person who joined after the cycle opened is added once
--    they reach the minimum service, up to the self-review due date (D-31 (4)).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
ALTER TABLE appraisal_settings ADD COLUMN min_service_days smallint NOT NULL DEFAULT 90
  CONSTRAINT appraisal_settings_min_service_days_check CHECK (min_service_days BETWEEN 0 AND 365);
COMMENT ON COLUMN appraisal_settings.min_service_days IS 'Z-39a (D-31 (1)): the service a person needs by the end of the appraisal period to be included (90 days). A cycle copies it when it opens.';
GRANT UPDATE (min_service_days) ON appraisal_settings TO acube_app;
ALTER TABLE appraisal_cycles ADD COLUMN min_service_days smallint NOT NULL DEFAULT 0
  CONSTRAINT appraisal_cycles_min_service_days_check CHECK (min_service_days BETWEEN 0 AND 365);
COMMENT ON COLUMN appraisal_cycles.min_service_days IS 'Z-39a (D-31 (1)): the minimum service copied from the settings when the cycle opened (0 for cycles opened before it).';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.appraisal_cycle_guard() RETURNS trigger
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
    SELECT s.rating_labels, s.self_review_enabled, s.min_service_days INTO v_settings FROM public.appraisal_settings s WHERE s.tenant_id = NEW.tenant_id;
    NEW.rating_labels := v_settings.rating_labels;
    NEW.self_review_enabled := v_settings.self_review_enabled;
    NEW.min_service_days := v_settings.min_service_days; -- Z-39a, D-31 (1)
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
  NEW.min_service_days := OLD.min_service_days;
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

-- 2.
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_manager(p_tenant uuid, p_employee uuid, p_day date) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT m.id FROM public.employee_positions p
    JOIN public.employees m ON m.tenant_id = p.tenant_id AND m.id = p.reporting_manager_id
   WHERE p.tenant_id = p_tenant AND p.employee_id = p_employee AND p.effective_from <= p_day
     AND (p.effective_to IS NULL OR p.effective_to > p_day)
     AND m.id <> p_employee AND m.status NOT IN ('onboarding', 'exited')
   ORDER BY p.effective_from DESC LIMIT 1
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_manager(uuid, uuid, date) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.appraisal_manager(uuid, uuid, date) IS 'Z-39a: an employee''s reporting manager in post on a day (never themselves), the appraiser by default. Internal.';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.appraisal_cycle_open() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_today date := app.company_today(NEW.tenant_id);
BEGIN
  -- Z-39a (D-31 (1) to (3)): on probation or confirmed (never serving notice), with the minimum
  -- service by the end of the period.
  INSERT INTO public.appraisals (tenant_id, cycle_id, employee_id, appraiser_employee_id, stage)
  SELECT NEW.tenant_id, NEW.id, e.id, app.appraisal_manager(NEW.tenant_id, e.id, v_today),
         CASE WHEN NEW.self_review_enabled THEN 'self_review' ELSE 'manager_review' END
    FROM public.employees e
   WHERE e.tenant_id = NEW.tenant_id AND e.status IN ('probation', 'active')
     AND e.joining_date + NEW.min_service_days <= NEW.period_end;
  RETURN NULL;
END
$$;
-- +goose StatementEnd

-- 3. and 4.
ALTER TABLE appraisals
  ADD COLUMN removed_at timestamptz,
  ADD COLUMN removed_by uuid,
  ADD COLUMN removed_reason text CONSTRAINT appraisals_removed_reason_check CHECK (removed_reason IS NULL OR length(removed_reason) BETWEEN 1 AND 500),
  ADD COLUMN added_by uuid,
  ADD COLUMN added_reason text CONSTRAINT appraisals_added_reason_check CHECK (added_reason IS NULL OR length(added_reason) BETWEEN 1 AND 500),
  ADD COLUMN appraiser_named boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT appraisals_removed_by_fkey FOREIGN KEY (tenant_id, removed_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT appraisals_added_by_fkey FOREIGN KEY (tenant_id, added_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT appraisals_removed CHECK ((removed_at IS NULL) = (removed_reason IS NULL));
COMMENT ON COLUMN appraisals.removed_reason IS 'Z-39a (D-31 (7)): why HR took the person out of the cycle; null while they are in it. The appraisal is kept, never deleted.';
COMMENT ON COLUMN appraisals.added_reason IS 'Z-39a (D-31 (3), (7)): why HR added the person by hand, or added them back; null when the cycle or the run added them.';
COMMENT ON COLUMN appraisals.appraiser_named IS 'Z-39a (D-31 (5)): HR named the appraiser, so a change of reporting manager does not move the appraisal.';
GRANT INSERT (tenant_id, cycle_id, employee_id, added_reason) ON appraisals TO acube_app;
GRANT UPDATE (removed_reason, added_reason) ON appraisals TO acube_app;
CREATE POLICY appraisals_insert ON appraisals AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('appraisals.manage', employee_id));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.appraisal_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_status text;
  v_cycle record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.self_review := NULL;
    NEW.self_submitted_at := NULL;
    NEW.signed_off_by := NULL;
    NEW.signed_off_at := NULL;
    NEW.removed_at := NULL;
    NEW.removed_by := NULL;
    NEW.removed_reason := NULL;
    NEW.appraiser_named := false;
    NEW.added_by := NULL;
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.version := 1;
    -- The cycle's opening and the worker's run give the stage; the application cannot (no column
    -- privilege), so an insert without one is HR adding someone by hand.
    IF NEW.stage IS NULL THEN
      -- Z-39a (D-31 (3), (7)): HR adds someone by hand, with a reason, while the cycle is open.
      IF v_user IS NULL THEN
        RAISE EXCEPTION 'only appraisals.manage adds someone by hand' USING ERRCODE = '42501';
      END IF;
      SELECT c.status, c.self_review_enabled, c.self_review_due INTO v_cycle
        FROM public.appraisal_cycles c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.cycle_id FOR SHARE;
      IF v_cycle.status IS DISTINCT FROM 'open' THEN
        RAISE EXCEPTION 'people are added to an open cycle' USING ERRCODE = '23514';
      END IF;
      IF NOT app.bound_user_covers_employee('appraisals.manage', NEW.employee_id) OR app.bound_user_is_employee(NEW.employee_id) THEN
        RAISE EXCEPTION 'only appraisals.manage covering the employee adds them, never themselves' USING ERRCODE = '42501';
      END IF;
      IF NEW.added_reason IS NULL OR length(btrim(NEW.added_reason)) NOT BETWEEN 1 AND 500 OR NEW.added_reason ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'adding someone needs a reason of 1 to 500 characters' USING ERRCODE = '23514';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id
                        AND e.status IN ('probation', 'active', 'on_notice')) THEN
        RAISE EXCEPTION 'the employee is in post' USING ERRCODE = '23514';
      END IF;
      NEW.added_reason := btrim(NEW.added_reason);
      NEW.added_by := v_user;
      NEW.appraiser_employee_id := app.appraisal_manager(NEW.tenant_id, NEW.employee_id, app.company_today(NEW.tenant_id));
      NEW.stage := CASE WHEN v_cycle.self_review_enabled AND v_cycle.self_review_due >= app.company_today(NEW.tenant_id)
                        THEN 'self_review' ELSE 'manager_review' END;
    ELSE
      NEW.added_reason := NULL;
    END IF;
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
  NEW.removed_at := OLD.removed_at;
  NEW.removed_by := OLD.removed_by;
  NEW.added_by := OLD.added_by;
  NEW.appraiser_named := OLD.appraiser_named;
  -- Z-39a (D-31 (7)): HR removes someone with a reason, or adds them back with another.
  IF NEW.removed_reason IS DISTINCT FROM OLD.removed_reason THEN
    IF NEW.stage <> OLD.stage OR NEW.appraiser_employee_id IS DISTINCT FROM OLD.appraiser_employee_id OR NEW.self_review IS DISTINCT FROM OLD.self_review THEN
      RAISE EXCEPTION 'one change at a time' USING ERRCODE = '23514';
    END IF;
    IF v_user IS NOT NULL AND (NOT app.bound_user_covers_employee('appraisals.manage', OLD.employee_id) OR app.bound_user_is_employee(OLD.employee_id)) THEN
      RAISE EXCEPTION 'only appraisals.manage covering the employee removes or adds them, never themselves' USING ERRCODE = '42501';
    END IF;
    IF OLD.stage = 'signed_off' THEN
      RAISE EXCEPTION 'a signed-off appraisal stays' USING ERRCODE = '23514';
    END IF;
    IF NEW.removed_reason IS NOT NULL THEN
      IF OLD.removed_at IS NOT NULL OR length(btrim(NEW.removed_reason)) NOT BETWEEN 1 AND 500 OR NEW.removed_reason ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'removing someone needs a reason of 1 to 500 characters' USING ERRCODE = '23514';
      END IF;
      NEW.removed_reason := btrim(NEW.removed_reason);
      NEW.removed_at := now();
      NEW.removed_by := v_user;
    ELSE
      IF NEW.added_reason IS NOT DISTINCT FROM OLD.added_reason OR NEW.added_reason IS NULL
         OR length(btrim(NEW.added_reason)) NOT BETWEEN 1 AND 500 OR NEW.added_reason ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'adding someone back needs a new reason of 1 to 500 characters' USING ERRCODE = '23514';
      END IF;
      NEW.added_reason := btrim(NEW.added_reason);
      NEW.removed_at := NULL;
      NEW.removed_by := NULL;
      NEW.added_by := v_user;
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a removed appraisal changes only when added back' USING ERRCODE = '23514';
  END IF;
  IF NEW.added_reason IS DISTINCT FROM OLD.added_reason THEN
    RAISE EXCEPTION 'the reason is given when adding someone' USING ERRCODE = '23514';
  END IF;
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
    NEW.appraiser_named := true; -- Z-39a (D-31 (5)): HR's choice is not moved by a manager change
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
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_daily_run(p_today date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  c record;
  r record;
  v_count integer := 0;
BEGIN
  FOR c IN SELECT y.*, t.timezone FROM public.appraisal_cycles y JOIN public.tenants t ON t.id = y.tenant_id WHERE y.status = 'open' LOOP
    -- D-31 (5): a manager change moves an appraisal not yet rated, unless HR named the appraiser.
    FOR r IN SELECT a.id, a.stage, a.appraiser_employee_id AS was, app.appraisal_manager(a.tenant_id, a.employee_id, p_today) AS now_manager
               FROM public.appraisals a
              WHERE a.tenant_id = c.tenant_id AND a.cycle_id = c.id AND a.removed_at IS NULL AND NOT a.appraiser_named
                AND a.stage IN ('self_review', 'manager_review') LOOP
      IF r.now_manager IS NOT NULL AND r.now_manager IS DISTINCT FROM r.was THEN
        UPDATE public.appraisals SET appraiser_employee_id = r.now_manager WHERE tenant_id = c.tenant_id AND id = r.id;
        v_count := v_count + 1;
        IF r.stage = 'manager_review' THEN
          PERFORM app.notify_in(c.tenant_id, 'appraisal.rating_due', '{}'::uuid[], ARRAY[r.now_manager], '{}'::jsonb, true);
        END IF;
      END IF;
    END LOOP;
    -- D-31 (4): joiners after the opening, once they reach the minimum service, up to the due date.
    IF p_today <= coalesce(c.self_review_due, c.manager_review_due) THEN
      FOR r IN SELECT e.id, app.appraisal_manager(e.tenant_id, e.id, p_today) AS manager FROM public.employees e
                WHERE e.tenant_id = c.tenant_id AND e.status IN ('probation', 'active')
                  AND e.joining_date > (c.opened_at AT TIME ZONE c.timezone)::date
                  AND e.joining_date + c.min_service_days <= p_today
                  AND NOT EXISTS (SELECT 1 FROM public.appraisals a WHERE a.tenant_id = c.tenant_id AND a.cycle_id = c.id AND a.employee_id = e.id) LOOP
        INSERT INTO public.appraisals (tenant_id, cycle_id, employee_id, appraiser_employee_id, stage)
        VALUES (c.tenant_id, c.id, r.id, r.manager, CASE WHEN c.self_review_enabled THEN 'self_review' ELSE 'manager_review' END);
        v_count := v_count + 1;
        IF c.self_review_enabled THEN
          PERFORM app.notify_in(c.tenant_id, 'appraisal.cycle_opened', '{}'::uuid[], ARRAY[r.id], jsonb_build_object('year', c.year::text), true);
        ELSIF r.manager IS NOT NULL THEN
          PERFORM app.notify_in(c.tenant_id, 'appraisal.rating_due', '{}'::uuid[], ARRAY[r.manager], '{}'::jsonb, true);
        END IF;
      END LOOP;
    END IF;
  END LOOP;
  RETURN v_count;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_daily_run(date) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.appraisal_daily_run(date) TO acube_worker;
INSERT INTO app.application_audit_actions (action) VALUES ('appraisal.person_added'), ('appraisal.person_removed');
COMMENT ON FUNCTION app.appraisal_daily_run(date) IS 'Z-39a (D-31 (4), (5)): for the worker, on the company''s day: moves appraisals not yet rated to a new reporting manager (unless HR named the appraiser) and adds joiners who reached the minimum service, up to the due date. Returns the changes.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00199 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('appraisal.person_added', 'appraisal.person_removed');
DROP FUNCTION app.appraisal_daily_run(date);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.appraisal_guard() RETURNS trigger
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
DROP POLICY appraisals_insert ON appraisals;
REVOKE INSERT ON appraisals FROM acube_app;
REVOKE UPDATE (removed_reason, added_reason) ON appraisals FROM acube_app;
ALTER TABLE appraisals DROP CONSTRAINT appraisals_removed, DROP CONSTRAINT appraisals_added_by_fkey, DROP CONSTRAINT appraisals_removed_by_fkey,
  DROP COLUMN appraiser_named, DROP COLUMN added_reason, DROP COLUMN added_by, DROP COLUMN removed_reason, DROP COLUMN removed_by, DROP COLUMN removed_at;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.appraisal_cycle_open() RETURNS trigger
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
DROP FUNCTION app.appraisal_manager(uuid, uuid, date);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.appraisal_cycle_guard() RETURNS trigger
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
ALTER TABLE appraisal_cycles DROP COLUMN min_service_days;
REVOKE UPDATE (min_service_days) ON appraisal_settings FROM acube_app;
ALTER TABLE appraisal_settings DROP COLUMN min_service_days;
