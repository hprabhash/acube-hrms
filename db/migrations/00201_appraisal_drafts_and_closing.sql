-- +goose Up
-- Z-39c (KL-166, KL-168): appraisal drafts and closing.
-- 1. appraisal_self_review_drafts: the employee's draft of their self-review, saved as often as they
--    like while it is still to be written in an open cycle; read, changed and cleared by them alone
--    (never the appraiser or HR). Submitting the self-review is unchanged: the API clears the draft.
-- 2. app.appraisal_guard (00199) replaced: in a closed cycle, HR covering the employee may still sign
--    off an appraisal already rated (hr_review), so the employee sees the rating; nothing else in a
--    closed cycle changes. Agent defaults, provisional (IMP-330).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
CREATE TABLE appraisal_self_review_drafts (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  appraisal_id uuid NOT NULL,
  employee_id  uuid NOT NULL,
  body         text NOT NULL CONSTRAINT appraisal_self_review_drafts_body CHECK (length(btrim(body)) BETWEEN 1 AND 4000 AND length(body) <= 4000),
  saved_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, appraisal_id),
  FOREIGN KEY (tenant_id, appraisal_id) REFERENCES appraisals (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE appraisal_self_review_drafts IS 'Z-39c (KL-166): an employee''s draft of their self-review, while it is still to be written in an open cycle. Confidential: read, changed and cleared by the employee alone; HR and the appraiser never read it.';
SELECT app.apply_tenant_policy('appraisal_self_review_drafts');
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_self_review_draft_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  a record;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.appraisal_id <> OLD.appraisal_id) THEN
    RAISE EXCEPTION 'a draft stays on its appraisal' USING ERRCODE = '42501';
  END IF;
  SELECT p.employee_id, p.stage, p.self_review, p.removed_at, c.status INTO a
    FROM public.appraisals p JOIN public.appraisal_cycles c ON c.tenant_id = p.tenant_id AND c.id = p.cycle_id
   WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.appraisal_id FOR SHARE OF p, c;
  IF NOT FOUND OR app.current_user_id() IS NULL OR NOT app.bound_user_is_employee(a.employee_id) THEN
    RAISE EXCEPTION 'only the employee drafts their self-review' USING ERRCODE = '42501';
  END IF;
  IF a.status <> 'open' OR a.stage <> 'self_review' OR a.self_review IS NOT NULL OR a.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a draft is for a self-review still to be written in an open cycle' USING ERRCODE = '23514';
  END IF;
  NEW.employee_id := a.employee_id;
  NEW.saved_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_self_review_draft_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER appraisal_self_review_drafts_guard BEFORE INSERT OR UPDATE ON appraisal_self_review_drafts FOR EACH ROW EXECUTE FUNCTION app.appraisal_self_review_draft_guard();
REVOKE ALL ON appraisal_self_review_drafts FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON appraisal_self_review_drafts TO acube_app;
GRANT INSERT (tenant_id, appraisal_id, body) ON appraisal_self_review_drafts TO acube_app;
GRANT UPDATE (body) ON appraisal_self_review_drafts TO acube_app;
CREATE POLICY appraisal_self_review_drafts_own ON appraisal_self_review_drafts AS RESTRICTIVE FOR ALL TO acube_app
  USING (app.bound_user_is_employee(employee_id)) WITH CHECK (app.bound_user_is_employee(employee_id));

-- 2.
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
  -- Z-39c (KL-168): after closing, HR's sign-off of a rated appraisal is the one change allowed.
  IF v_status IS DISTINCT FROM 'open' AND NOT (v_status = 'closed' AND OLD.stage = 'hr_review' AND NEW.stage = 'signed_off'
       AND OLD.removed_at IS NULL AND NEW.removed_reason IS NOT DISTINCT FROM OLD.removed_reason
       AND NEW.added_reason IS NOT DISTINCT FROM OLD.added_reason AND NEW.self_review IS NOT DISTINCT FROM OLD.self_review
       AND NEW.appraiser_employee_id IS NOT DISTINCT FROM OLD.appraiser_employee_id) THEN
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

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00201 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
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
DROP TABLE appraisal_self_review_drafts;
DROP FUNCTION app.appraisal_self_review_draft_guard();
