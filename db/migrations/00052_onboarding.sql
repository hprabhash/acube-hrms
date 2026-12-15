-- Migration 00052 (IMP-121, HR-006): onboarding. HR adds a new joiner as an employee record in
-- status onboarding, keeps their checklist and moves them through the stages until they join.
-- The design (Onboarding.dc.html) leaves gaps; each is filled with the recommended default of
-- IMPLEMENTATION_DECISIONS "IMP-121 and IMP-122" and BR-ONB-001 (provisional, owner directives
-- 2026-12-13 and 2026-12-15). Welcome emails and reminders are only recorded: delivery waits for
-- the notification unit (KL-108). Document uploads wait for IMP-119: items are ticked and verified.
--
-- 1. onboarding.manage (sensitive: it creates employee records and reads offered pay) for hr;
--    onboarding.it for it_admin (IT's items); onboarding.view for payroll (payroll items). All
--    tenant, admin-assignable, branch-scoped; org_admin may assign each; existing companies'
--    system roles get the same.
-- 2. The employee status list gains onboarding: a person before their joining day. Only
--    app.app_create_joiner creates one (onboarding.manage covering the branch); their first
--    position starts on the joining day, so their branch for scope is the one they join
--    (app.joiner_branch). app.app_set_joining_date moves the joining day (record and position
--    together) while not joined.
-- 3. onboardings: one per such employee, with the personal email, buddy, blocker note, the time a
--    welcome email was asked for, reminders, and the stage: offer_accepted, documents, it_setup,
--    joined or withdrawn. Stages move forward one at a time; joined needs the joining day to have
--    come and sets the employee to the company's joining status (probation by default,
--    BR-ONB-001); withdrawn (from any stage before joined, with a reason) closes the employee
--    record on its joining day (exited). After joined or withdrawn nothing changes. The guard
--    (permission, stamps, version) fires before the checks (triggers fire by name).
-- 4. onboarding_offers: the annual CTC offered (sensitive, like salaries): written once by an
--    onboarding manager, read by onboarding managers covering the joiner and salary readers (all
--    branches, as salaries). Not a salary revision: that stays in payroll.
-- 5. onboarding_checklist_templates (the company's items; the suggested set lives in the API until
--    a company saves its own) and onboarding_items (a copy per joiner): state pending, done or
--    verified. The joiner's items are ticked by the joiner or HR, HR's by HR, IT's only by IT;
--    HR verifies done items that need it (never their own). Nothing is ticked once withdrawn.
-- 6. onboarding_settings: the readiness thresholds, the attention and IT windows, the calendar
--    window, the joining status and the day-one agenda; written by all-branch managers, read by
--    the company. No row means the provisional defaults (the API holds them, with their source).
-- 7. Reading: managers, IT and payroll read the onboardings of their branches, IT only IT's items
--    and payroll only payroll items; the joiner reads their own. app.onboarding_counts gives the
--    progress over every item to anyone who reads the onboarding.
-- 8. Audit actions onboarding.created, .updated, .advanced, .withdrawn, .reminded, .item_done,
--    .item_undone, .item_verified, .offer_viewed and .settings_updated.

-- +goose Up
-- Rule 1.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('onboarding.manage', 'tenant', 'admin_assignable', true),
  ('onboarding.it', 'tenant', 'admin_assignable', false),
  ('onboarding.view', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'onboarding.manage', 'use'), ('it_admin', 'onboarding.it', 'use'), ('payroll', 'onboarding.view', 'use'),
  ('org_admin', 'onboarding.manage', 'may_assign'), ('org_admin', 'onboarding.it', 'may_assign'), ('org_admin', 'onboarding.view', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code LIKE 'onboarding.%'
ON CONFLICT DO NOTHING;

-- Rule 8.
INSERT INTO app.application_audit_actions (action) VALUES
  ('onboarding.created'), ('onboarding.updated'), ('onboarding.advanced'), ('onboarding.withdrawn'), ('onboarding.reminded'),
  ('onboarding.item_done'), ('onboarding.item_undone'), ('onboarding.item_verified'), ('onboarding.offer_viewed'),
  ('onboarding.settings_updated');

-- Rule 2.
ALTER TABLE employees DROP CONSTRAINT employees_status_check;
ALTER TABLE employees ADD CONSTRAINT employees_status_check CHECK (status IN ('onboarding', 'probation', 'active', 'on_notice', 'exited'));

-- The branch a joiner joins: their position in effect on the joining day, or today once that has
-- passed. NULL without one. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.joiner_branch(p_tenant uuid, p_employee uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.branch_id FROM public.employees e
    JOIN public.employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
   WHERE e.tenant_id = p_tenant AND e.id = p_employee
     AND p.effective_from <= greatest(app.company_today(p_tenant), e.joining_date)
     AND (p.effective_to IS NULL OR p.effective_to > greatest(app.company_today(p_tenant), e.joining_date))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.joiner_branch(uuid, uuid) FROM PUBLIC;

-- The bound user may use the code now (with the 11.5 two-step rule) through a grant for all
-- branches or for the joiner's branch. False when unbound.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_covers_joiner(p_code text, p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_user_id() IS NULL THEN false
    ELSE app.current_user_has_permission(p_code)
         AND app.current_user_code_covers(p_code, app.joiner_branch(app.current_tenant_id(), p_employee)) END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_covers_joiner(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_covers_joiner(text, uuid) TO acube_app;

-- Adding a joiner: onboarding.manage covering the branch; an active branch; calendar dates. The
-- company comes from the binding and the ID from the sequence; no account is linked. The first
-- position starts on the joining day. Audited as employee.created, as app_create_employee is.
-- +goose StatementBegin
CREATE FUNCTION app.app_create_joiner(p_first_name text, p_last_name text, p_joining_date date, p_branch_id uuid,
                                      p_department_id uuid, p_designation_id uuid, p_reporting_manager_id uuid)
RETURNS TABLE (employee_id uuid, employee_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; e_id uuid; code text;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR p_branch_id IS NULL OR NOT app.current_user_has_permission('onboarding.manage')
     OR NOT app.current_user_code_covers('onboarding.manage', p_branch_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_joining_date IS NULL OR NOT isfinite(p_joining_date) THEN
    RAISE EXCEPTION 'dates must be calendar dates' USING ERRCODE = '22023';
  END IF;
  PERFORM app.require_active_branch(b.tenant_id, p_branch_id);
  code := app.next_employee_code();
  INSERT INTO public.employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
  VALUES (b.tenant_id, NULL, code, p_first_name, p_last_name, p_joining_date, 'onboarding')
  RETURNING id INTO e_id;
  INSERT INTO public.employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
  VALUES (b.tenant_id, e_id, p_joining_date, p_branch_id, p_department_id, p_designation_id, p_reporting_manager_id);
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.created', 'employee', e_id,
                          jsonb_build_object('employee_code', code));
  RETURN QUERY SELECT e_id, code;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_create_joiner(text, text, date, uuid, uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_create_joiner(text, text, date, uuid, uuid, uuid, uuid) TO acube_app;

-- Rule 3.
CREATE TABLE onboardings (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL REFERENCES tenants (id),
  employee_id          uuid NOT NULL,
  stage                text NOT NULL DEFAULT 'offer_accepted'
                       CHECK (stage IN ('offer_accepted', 'documents', 'it_setup', 'joined', 'withdrawn')),
  personal_email       text NOT NULL CHECK (personal_email LIKE '%_@_%' AND length(personal_email) <= 320),
  buddy_employee_id    uuid,
  blocker_note         text CHECK (length(btrim(blocker_note)) BETWEEN 1 AND 200),
  welcome_requested_at timestamptz,
  reminder_count       integer NOT NULL DEFAULT 0 CHECK (reminder_count >= 0),
  last_reminded_at     timestamptz,
  joined_at            timestamptz,
  withdrawn_at         timestamptz,
  withdrawn_reason     text CHECK (length(btrim(withdrawn_reason)) BETWEEN 1 AND 500),
  created_by           uuid NOT NULL,
  updated_by           uuid NOT NULL,
  version              integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, employee_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, buddy_employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id),
  CHECK (buddy_employee_id IS DISTINCT FROM employee_id),
  CHECK ((stage = 'joined') = (joined_at IS NOT NULL)),
  CHECK ((stage = 'withdrawn') = (withdrawn_at IS NOT NULL AND withdrawn_reason IS NOT NULL)),
  CHECK ((reminder_count = 0) = (last_reminded_at IS NULL))
);
COMMENT ON TABLE onboardings IS 'A new joiner''s onboarding: stage, personal email, buddy, blocker and reminders (IMP-121, HR-006; BR-ONB-001 provisional).';
CREATE INDEX onboardings_by_stage ON onboardings (tenant_id, stage);
SELECT app.apply_tenant_policy('onboardings');

-- The guard: an onboarding manager covering the joiner writes; who and when are stamped, never
-- typed in; the identity, the employee and the creation never change; each change counts a
-- version. An owner or maintenance connection binds nobody and may record history (seeds).
-- +goose StatementBegin
CREATE FUNCTION app.onboarding_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NOT NULL AND NOT app.bound_user_covers_joiner('onboarding.manage', CASE WHEN TG_OP = 'INSERT' THEN NEW.employee_id ELSE OLD.employee_id END) THEN
    RAISE EXCEPTION 'only onboarding managers for the joiner''s branch write onboardings' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
    IF v_user IS NOT NULL THEN
      NEW.created_by := v_user; NEW.updated_by := v_user;
      NEW.created_at := now(); NEW.updated_at := now();
    END IF;
    RETURN NEW;
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id;
  NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
  NEW.version := OLD.version + 1;
  NEW.updated_at := clock_timestamp();
  IF v_user IS NOT NULL THEN
    NEW.updated_by := v_user;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- The checks, for a bound user: an onboarding starts at offer accepted for an employee in
-- onboarding; a buddy is someone who has joined and not left; a reminder is counted one at a
-- time and stamped; stages move one step forward, or to withdrawn with a reason; joined needs the
-- joining day to have come; nothing changes after joined or withdrawn. Times are stamped here.
-- +goose StatementBegin
CREATE FUNCTION app.onboarding_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_next text;
  v_joining date;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds) may record history; the table's checks still hold
  END IF;
  IF NEW.buddy_employee_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.buddy_employee_id IS DISTINCT FROM OLD.buddy_employee_id)
     AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.buddy_employee_id
                       AND e.status IN ('probation', 'active', 'on_notice')) THEN
    RAISE EXCEPTION 'a buddy is someone who has joined and not left' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.stage <> 'offer_accepted' THEN
      RAISE EXCEPTION 'an onboarding starts at offer accepted' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id AND e.status = 'onboarding') THEN
      RAISE EXCEPTION 'only an employee before their joining day is onboarded' USING ERRCODE = '23514';
    END IF;
    NEW.reminder_count := 0; NEW.last_reminded_at := NULL; NEW.joined_at := NULL;
    NEW.withdrawn_at := NULL; NEW.withdrawn_reason := NULL;
    RETURN NEW;
  END IF;

  IF OLD.stage IN ('joined', 'withdrawn') THEN
    RAISE EXCEPTION 'onboarding % is %: it does not change', OLD.id, OLD.stage USING ERRCODE = '23514';
  END IF;
  NEW.personal_email := OLD.personal_email; NEW.welcome_requested_at := OLD.welcome_requested_at;
  NEW.joined_at := OLD.joined_at; NEW.withdrawn_at := OLD.withdrawn_at;
  IF NEW.reminder_count IS DISTINCT FROM OLD.reminder_count THEN
    IF NEW.reminder_count IS DISTINCT FROM OLD.reminder_count + 1 THEN
      RAISE EXCEPTION 'one reminder at a time' USING ERRCODE = '23514';
    END IF;
    NEW.last_reminded_at := now();
  ELSE
    NEW.last_reminded_at := OLD.last_reminded_at;
  END IF;
  IF NEW.stage IS NOT DISTINCT FROM OLD.stage THEN
    NEW.withdrawn_reason := OLD.withdrawn_reason;
    RETURN NEW;
  END IF;
  IF NEW.stage = 'withdrawn' THEN
    IF NEW.withdrawn_reason IS NULL OR length(btrim(NEW.withdrawn_reason)) = 0 THEN
      RAISE EXCEPTION 'withdrawing needs a reason' USING ERRCODE = '23514';
    END IF;
    NEW.withdrawn_at := now();
    RETURN NEW;
  END IF;
  NEW.withdrawn_reason := OLD.withdrawn_reason;
  v_next := CASE OLD.stage WHEN 'offer_accepted' THEN 'documents' WHEN 'documents' THEN 'it_setup' WHEN 'it_setup' THEN 'joined' END;
  IF NEW.stage IS DISTINCT FROM v_next THEN
    RAISE EXCEPTION 'onboarding % cannot go from % to %', OLD.id, OLD.stage, NEW.stage USING ERRCODE = '23514';
  END IF;
  IF NEW.stage = 'joined' THEN
    SELECT e.joining_date INTO v_joining FROM public.employees e WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id;
    -- The company's business date, as app.company_today computes it (not executable by the
    -- application, and this check runs as the caller).
    IF v_joining IS NULL OR v_joining > (SELECT (now() AT TIME ZONE t.timezone)::date FROM public.tenants t WHERE t.id = NEW.tenant_id) THEN
      RAISE EXCEPTION 'the joiner joins on %, not before', v_joining USING ERRCODE = '23514';
    END IF;
    NEW.joined_at := now();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- Joining and withdrawing change the employee record (definer: the application never updates
-- employees). Joined: the company's joining status (probation by default, BR-ONB-001).
-- Withdrawn: exited, on the joining day the record never reached.
-- +goose StatementBegin
CREATE FUNCTION app.onboarding_employee_status() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.stage IS NOT DISTINCT FROM OLD.stage THEN
    RETURN NULL;
  END IF;
  IF NEW.stage = 'joined' THEN
    UPDATE public.employees e
       SET status = coalesce((SELECT s.joined_status FROM public.onboarding_settings s WHERE s.tenant_id = NEW.tenant_id), 'probation')
     WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id AND e.status = 'onboarding';
  ELSIF NEW.stage = 'withdrawn' THEN
    UPDATE public.employees e SET status = 'exited', exit_date = e.joining_date
     WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id AND e.status = 'onboarding';
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.onboarding_guard(), app.onboarding_check(), app.onboarding_employee_status() FROM PUBLIC;
-- The guard is named to fire before the checks (triggers fire by name), so permission is told
-- before state.
CREATE TRIGGER onboardings_guard BEFORE INSERT OR UPDATE ON onboardings FOR EACH ROW EXECUTE FUNCTION app.onboarding_guard();
CREATE TRIGGER onboardings_verify BEFORE INSERT OR UPDATE ON onboardings FOR EACH ROW EXECUTE FUNCTION app.onboarding_check();
CREATE TRIGGER onboardings_employee_status AFTER UPDATE OF stage ON onboardings FOR EACH ROW EXECUTE FUNCTION app.onboarding_employee_status();
CREATE TRIGGER onboardings_no_delete BEFORE DELETE ON onboardings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER onboardings_no_truncate BEFORE TRUNCATE ON onboardings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON onboardings FROM acube_app;
GRANT SELECT ON onboardings TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, stage, personal_email, buddy_employee_id, blocker_note, welcome_requested_at),
  UPDATE (stage, buddy_employee_id, blocker_note, reminder_count, withdrawn_reason)
  ON onboardings TO acube_app;
-- Rule 7 and the writers.
CREATE POLICY onboardings_select ON onboardings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_joiner('onboarding.manage', employee_id) OR app.bound_user_covers_joiner('onboarding.it', employee_id)
         OR app.bound_user_covers_joiner('onboarding.view', employee_id) OR app.bound_user_is_employee(employee_id));
CREATE POLICY onboardings_insert ON onboardings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_joiner('onboarding.manage', employee_id));
CREATE POLICY onboardings_update ON onboardings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_joiner('onboarding.manage', employee_id))
  WITH CHECK (app.bound_user_covers_joiner('onboarding.manage', employee_id));

-- Moving the joining day while not joined: onboarding.manage covering the joiner (ACB04
-- otherwise, so another company's looks absent); a calendar date; the record and its only
-- position move together. Audited as employee.updated, as app_update_employee is.
-- +goose StatementBegin
CREATE FUNCTION app.app_set_joining_date(p_onboarding uuid, p_joining_date date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; o record; n integer;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('onboarding.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT x.employee_id, x.stage INTO o FROM public.onboardings x WHERE x.tenant_id = b.tenant_id AND x.id = p_onboarding FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT app.bound_user_covers_joiner('onboarding.manage', o.employee_id) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF o.stage IN ('joined', 'withdrawn') THEN
    RAISE EXCEPTION 'the joining day of a % onboarding does not move', o.stage USING ERRCODE = '23514';
  END IF;
  IF p_joining_date IS NULL OR NOT isfinite(p_joining_date) THEN
    RAISE EXCEPTION 'dates must be calendar dates' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.employees e WHERE e.tenant_id = b.tenant_id AND e.id = o.employee_id FOR NO KEY UPDATE;
  SELECT count(*) INTO n FROM public.employee_positions p WHERE p.tenant_id = b.tenant_id AND p.employee_id = o.employee_id;
  IF n <> 1 THEN
    RAISE EXCEPTION 'the joiner''s position has changed; move the joining day on their record' USING ERRCODE = '23514';
  END IF;
  UPDATE public.employee_positions p SET effective_from = p_joining_date WHERE p.tenant_id = b.tenant_id AND p.employee_id = o.employee_id;
  UPDATE public.employees e SET joining_date = p_joining_date WHERE e.tenant_id = b.tenant_id AND e.id = o.employee_id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.updated', 'employee', o.employee_id,
                          jsonb_build_object('fields', jsonb_build_array('joining_date')));
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_set_joining_date(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_set_joining_date(uuid, date) TO acube_app;

-- Rule 4.
CREATE TABLE onboarding_offers (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  onboarding_id uuid NOT NULL,
  ctc_offered   numeric(12, 2) NOT NULL CHECK (ctc_offered > 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, onboarding_id),
  FOREIGN KEY (tenant_id, onboarding_id) REFERENCES onboardings (tenant_id, id)
);
COMMENT ON TABLE onboarding_offers IS 'The annual CTC offered to a joiner (IMP-121): sensitive pay data, read by onboarding managers and salary readers. Not a salary revision.';
SELECT app.apply_tenant_policy('onboarding_offers');
CREATE TRIGGER onboarding_offers_append_only BEFORE UPDATE OR DELETE ON onboarding_offers FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER onboarding_offers_no_truncate BEFORE TRUNCATE ON onboarding_offers FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON onboarding_offers FROM acube_app;
GRANT SELECT ON onboarding_offers TO acube_app;
GRANT INSERT (tenant_id, onboarding_id, ctc_offered) ON onboarding_offers TO acube_app;
CREATE POLICY onboarding_offers_select ON onboarding_offers AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.salary.manage') OR app.bound_user_all_scope('payroll.salary.view')
         OR EXISTS (SELECT 1 FROM public.onboardings o WHERE o.tenant_id = onboarding_offers.tenant_id AND o.id = onboarding_offers.onboarding_id
                      AND app.bound_user_covers_joiner('onboarding.manage', o.employee_id)));
CREATE POLICY onboarding_offers_insert ON onboarding_offers AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM public.onboardings o WHERE o.tenant_id = onboarding_offers.tenant_id AND o.id = onboarding_offers.onboarding_id
                        AND app.bound_user_covers_joiner('onboarding.manage', o.employee_id)));

-- Rule 5. The company's template.
CREATE TABLE onboarding_checklist_templates (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  key                text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  item_group         text NOT NULL CHECK (item_group IN ('documents', 'payroll', 'day_one')),
  title              text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  detail             text NOT NULL DEFAULT '' CHECK (length(detail) <= 300),
  owner              text NOT NULL CHECK (owner IN ('joiner', 'hr', 'it')),
  needs_verification boolean NOT NULL DEFAULT false,
  position           integer NOT NULL CHECK (position BETWEEN 1 AND 100),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, key)
);
COMMENT ON TABLE onboarding_checklist_templates IS 'The company''s onboarding checklist, copied to each new joiner (IMP-121; BR-ONB-001: the design''s 13 items are the suggested set).';
SELECT app.apply_tenant_policy('onboarding_checklist_templates');
REVOKE ALL ON onboarding_checklist_templates FROM acube_app;
GRANT SELECT, DELETE ON onboarding_checklist_templates TO acube_app;
GRANT INSERT (tenant_id, key, item_group, title, detail, owner, needs_verification, position) ON onboarding_checklist_templates TO acube_app;
CREATE POLICY onboarding_templates_insert ON onboarding_checklist_templates AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('onboarding.manage'));
CREATE POLICY onboarding_templates_delete ON onboarding_checklist_templates AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_all_scope('onboarding.manage'));

-- The items of one joiner.
CREATE TABLE onboarding_items (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  onboarding_id      uuid NOT NULL,
  key                text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  item_group         text NOT NULL CHECK (item_group IN ('documents', 'payroll', 'day_one')),
  title              text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  detail             text NOT NULL DEFAULT '' CHECK (length(detail) <= 300),
  owner              text NOT NULL CHECK (owner IN ('joiner', 'hr', 'it')),
  needs_verification boolean NOT NULL DEFAULT false,
  position           integer NOT NULL CHECK (position BETWEEN 1 AND 100),
  state              text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'done', 'verified')),
  done_by            uuid,
  done_at            timestamptz,
  verified_by        uuid,
  verified_at        timestamptz,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, onboarding_id, key),
  FOREIGN KEY (tenant_id, onboarding_id) REFERENCES onboardings (tenant_id, id),
  FOREIGN KEY (tenant_id, done_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, verified_by) REFERENCES users (tenant_id, id),
  CHECK ((state = 'pending') = (done_at IS NULL)),
  CHECK (state <> 'pending' OR done_by IS NULL),
  CHECK ((state = 'verified') = (verified_at IS NOT NULL)),
  CHECK (state = 'verified' OR verified_by IS NULL),
  CHECK (state <> 'verified' OR needs_verification)
);
COMMENT ON TABLE onboarding_items IS 'A joiner''s checklist item, copied from the template: pending, done or verified, and by whom (IMP-121).';
CREATE INDEX onboarding_items_by_onboarding ON onboarding_items (tenant_id, onboarding_id, position);
SELECT app.apply_tenant_policy('onboarding_items');

-- The guard: an onboarding manager covering the joiner adds items, pending; the copy's content
-- never changes. The owner connection may record history.
-- +goose StatementBegin
CREATE FUNCTION app.onboarding_item_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_emp uuid;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT o.employee_id INTO v_emp FROM public.onboardings o WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.onboarding_id;
    IF NOT app.bound_user_covers_joiner('onboarding.manage', v_emp) THEN
      RAISE EXCEPTION 'only onboarding managers for the joiner''s branch add items' USING ERRCODE = '42501';
    END IF;
    NEW.state := 'pending'; NEW.done_by := NULL; NEW.done_at := NULL; NEW.verified_by := NULL; NEW.verified_at := NULL;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.onboarding_id := OLD.onboarding_id; NEW.key := OLD.key;
  NEW.item_group := OLD.item_group; NEW.title := OLD.title; NEW.detail := OLD.detail; NEW.owner := OLD.owner;
  NEW.needs_verification := OLD.needs_verification; NEW.position := OLD.position;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- The checks, for a bound user: pending <-> done by the item's owner (the joiner's items by the
-- joiner or an onboarding manager, HR's by a manager, IT's by IT), done -> verified by a manager
-- who is not the joiner, for an item that needs it; nothing once withdrawn; who and when stamped.
-- +goose StatementBegin
CREATE FUNCTION app.onboarding_item_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_emp uuid;
  v_stage text;
  v_manage boolean;
  v_joiner boolean;
  v_allowed boolean;
BEGIN
  IF app.current_user_id() IS NULL OR TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;
  IF NEW.state IS NOT DISTINCT FROM OLD.state THEN
    NEW.done_by := OLD.done_by; NEW.done_at := OLD.done_at; NEW.verified_by := OLD.verified_by; NEW.verified_at := OLD.verified_at;
    RETURN NEW;
  END IF;
  SELECT o.employee_id, o.stage INTO v_emp, v_stage FROM public.onboardings o WHERE o.tenant_id = OLD.tenant_id AND o.id = OLD.onboarding_id;
  IF v_stage IS NULL OR v_stage = 'withdrawn' THEN
    RAISE EXCEPTION 'the onboarding was withdrawn' USING ERRCODE = '23514';
  END IF;
  v_manage := app.bound_user_covers_joiner('onboarding.manage', v_emp);
  v_joiner := app.bound_user_is_employee(v_emp);
  IF (OLD.state = 'pending' AND NEW.state = 'done') OR (OLD.state = 'done' AND NEW.state = 'pending') THEN
    v_allowed := CASE OLD.owner WHEN 'joiner' THEN v_joiner OR v_manage
                                WHEN 'hr' THEN v_manage
                                WHEN 'it' THEN app.bound_user_covers_joiner('onboarding.it', v_emp) ELSE false END;
  ELSIF OLD.state = 'done' AND NEW.state = 'verified' THEN
    IF NOT OLD.needs_verification THEN
      RAISE EXCEPTION 'item % needs no check', OLD.key USING ERRCODE = '23514';
    END IF;
    v_allowed := v_manage AND NOT v_joiner;
  ELSE
    RAISE EXCEPTION 'item % cannot go from % to %', OLD.key, OLD.state, NEW.state USING ERRCODE = '23514';
  END IF;
  IF NOT coalesce(v_allowed, false) THEN
    RAISE EXCEPTION 'not this caller''s item' USING ERRCODE = '42501';
  END IF;
  IF NEW.state = 'done' THEN
    NEW.done_by := app.current_user_id(); NEW.done_at := now(); NEW.verified_by := NULL; NEW.verified_at := NULL;
  ELSIF NEW.state = 'pending' THEN
    NEW.done_by := NULL; NEW.done_at := NULL; NEW.verified_by := NULL; NEW.verified_at := NULL;
  ELSE
    NEW.done_by := OLD.done_by; NEW.done_at := OLD.done_at; NEW.verified_by := app.current_user_id(); NEW.verified_at := now();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.onboarding_item_guard(), app.onboarding_item_check() FROM PUBLIC;
CREATE TRIGGER onboarding_items_guard BEFORE INSERT OR UPDATE ON onboarding_items FOR EACH ROW EXECUTE FUNCTION app.onboarding_item_guard();
CREATE TRIGGER onboarding_items_verify BEFORE INSERT OR UPDATE ON onboarding_items FOR EACH ROW EXECUTE FUNCTION app.onboarding_item_check();
CREATE TRIGGER onboarding_items_no_delete BEFORE DELETE ON onboarding_items FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER onboarding_items_no_truncate BEFORE TRUNCATE ON onboarding_items FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON onboarding_items FROM acube_app;
GRANT SELECT ON onboarding_items TO acube_app;
GRANT INSERT (tenant_id, onboarding_id, key, item_group, title, detail, owner, needs_verification, position),
  UPDATE (state) ON onboarding_items TO acube_app;
CREATE POLICY onboarding_items_select ON onboarding_items AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM public.onboardings o WHERE o.tenant_id = onboarding_items.tenant_id AND o.id = onboarding_items.onboarding_id
                   AND (app.bound_user_covers_joiner('onboarding.manage', o.employee_id) OR app.bound_user_is_employee(o.employee_id)
                        OR (onboarding_items.owner = 'it' AND app.bound_user_covers_joiner('onboarding.it', o.employee_id))
                        OR (onboarding_items.item_group = 'payroll' AND app.bound_user_covers_joiner('onboarding.view', o.employee_id)))));
CREATE POLICY onboarding_items_insert ON onboarding_items AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM public.onboardings o WHERE o.tenant_id = onboarding_items.tenant_id AND o.id = onboarding_items.onboarding_id
                        AND app.bound_user_covers_joiner('onboarding.manage', o.employee_id)));
CREATE POLICY onboarding_items_update ON onboarding_items AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (EXISTS (SELECT 1 FROM public.onboardings o WHERE o.tenant_id = onboarding_items.tenant_id AND o.id = onboarding_items.onboarding_id
                   AND (app.bound_user_covers_joiner('onboarding.manage', o.employee_id) OR app.bound_user_is_employee(o.employee_id)
                        OR (onboarding_items.owner = 'it' AND app.bound_user_covers_joiner('onboarding.it', o.employee_id)))));

-- Rule 7: done or verified out of the total, by group and owner, over every item, for anyone who
-- reads the onboarding (NULL rows otherwise), with the latest tick.
-- +goose StatementBegin
CREATE FUNCTION app.onboarding_counts(p_onboarding uuid)
RETURNS TABLE (item_group text, owner text, done integer, total integer, last_done_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.item_group, i.owner, (count(*) FILTER (WHERE i.state <> 'pending'))::integer, count(*)::integer,
         max(coalesce(i.verified_at, i.done_at))
    FROM public.onboarding_items i
    JOIN public.onboardings o ON o.tenant_id = i.tenant_id AND o.id = i.onboarding_id
   WHERE i.tenant_id = app.current_tenant_id() AND i.onboarding_id = p_onboarding
     AND (app.bound_user_covers_joiner('onboarding.manage', o.employee_id) OR app.bound_user_covers_joiner('onboarding.it', o.employee_id)
          OR app.bound_user_covers_joiner('onboarding.view', o.employee_id) OR app.bound_user_is_employee(o.employee_id))
   GROUP BY i.item_group, i.owner
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.onboarding_counts(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.onboarding_counts(uuid) TO acube_app;

-- Rule 6.
CREATE TABLE onboarding_settings (
  tenant_id       uuid PRIMARY KEY REFERENCES tenants (id),
  at_risk_days    integer NOT NULL CHECK (at_risk_days BETWEEN 1 AND 90),
  at_risk_percent integer NOT NULL CHECK (at_risk_percent BETWEEN 1 AND 100),
  behind_days     integer NOT NULL CHECK (behind_days BETWEEN 1 AND 180),
  behind_percent  integer NOT NULL CHECK (behind_percent BETWEEN 1 AND 100),
  attention_days  integer NOT NULL CHECK (attention_days BETWEEN 1 AND 90),
  it_due_days     integer NOT NULL CHECK (it_due_days BETWEEN 0 AND 90),
  calendar_weeks  integer NOT NULL CHECK (calendar_weeks BETWEEN 1 AND 26),
  joined_status   text NOT NULL CHECK (joined_status IN ('probation', 'active')),
  agenda          jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(agenda) = 'array' AND jsonb_array_length(agenda) <= 12),
  updated_by      uuid NOT NULL,
  version         integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id),
  CHECK (at_risk_days <= behind_days)
);
COMMENT ON TABLE onboarding_settings IS 'A company''s onboarding settings: readiness thresholds, windows, the joining status and the day-one agenda (IMP-121; BR-ONB-001 provisional defaults when absent).';
SELECT app.apply_tenant_policy('onboarding_settings');

-- Who and when are stamped; each change counts a version. The owner may record history.
-- +goose StatementBegin
CREATE FUNCTION app.onboarding_settings_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  NEW.updated_by := app.current_user_id();
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1; NEW.updated_at := now();
  ELSE
    NEW.tenant_id := OLD.tenant_id; NEW.version := OLD.version + 1; NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.onboarding_settings_guard() FROM PUBLIC;
CREATE TRIGGER onboarding_settings_guard BEFORE INSERT OR UPDATE ON onboarding_settings FOR EACH ROW EXECUTE FUNCTION app.onboarding_settings_guard();
CREATE TRIGGER onboarding_settings_no_delete BEFORE DELETE ON onboarding_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER onboarding_settings_no_truncate BEFORE TRUNCATE ON onboarding_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON onboarding_settings FROM acube_app;
GRANT SELECT ON onboarding_settings TO acube_app;
GRANT INSERT (tenant_id, at_risk_days, at_risk_percent, behind_days, behind_percent, attention_days, it_due_days, calendar_weeks, joined_status, agenda),
  UPDATE (at_risk_days, at_risk_percent, behind_days, behind_percent, attention_days, it_due_days, calendar_weeks, joined_status, agenda)
  ON onboarding_settings TO acube_app;
CREATE POLICY onboarding_settings_insert ON onboarding_settings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('onboarding.manage'));
CREATE POLICY onboarding_settings_update ON onboarding_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('onboarding.manage')) WITH CHECK (app.bound_user_all_scope('onboarding.manage'));


-- BR-ONB-001 (provisional payroll rule, 2026-12-15): an employee is paid only once HR has
-- confirmed their joining. A joiner still onboarding, or one whose onboarding was withdrawn (closed
-- as exited on the joining date, never having worked), is in no run. Definer, so payroll readers
-- see it whatever onboarding rows they may read; the caller's company only.
-- +goose StatementBegin
CREATE FUNCTION app.joiner_never_joined(p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees e WHERE e.tenant_id = app.current_tenant_id() AND e.id = p_employee AND e.status = 'onboarding')
      OR EXISTS (SELECT 1 FROM public.onboardings o WHERE o.tenant_id = app.current_tenant_id() AND o.employee_id = p_employee AND o.stage = 'withdrawn')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.joiner_never_joined(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.joiner_never_joined(uuid) TO acube_app;

-- The run fingerprints (00050) choose their people by the same rule, so a joiner outside the run
-- does not make it stale, and confirming one does.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_input_marks(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
  v_last date;
  v_year date;
  v_people uuid[];
BEGIN
  IF NOT (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve')) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND tenant_id = app.current_tenant_id();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_last := (r.period + interval '1 month - 1 day')::date;
  v_year := make_date(extract(year FROM r.period - interval '3 months')::int, 4, 1);
  IF r.kind = 'off_cycle' THEN
    SELECT array_agg(DISTINCT v.employee_id) INTO v_people FROM public.payroll_run_variable v
     WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id AND NOT app.joiner_never_joined(v.employee_id);
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period)
       AND NOT app.joiner_never_joined(e.id); -- IMP-121: paid once HR confirms the joining
  END IF;
  v_people := coalesce(v_people, '{}');
  RETURN jsonb_build_object(
    'people', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', e.id, e.joining_date, e.exit_date, e.birth_date, e.gender), ',' ORDER BY e.id)
        FROM public.employees e WHERE e.tenant_id = r.tenant_id AND e.id = ANY (v_people)), ''), 'UTF8')), 'hex'),
    'salaries', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', s.id, s.employee_id, s.effective_from, s.annual_ctc, s.structure_id), ',' ORDER BY s.id)
         FROM public.employee_salaries s WHERE s.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last),
      (SELECT string_agg(concat_ws('|', l.id, l.salary_id, l.component_id, l.monthly_amount, c.code, c.name, c.kind, c.wage_class, c.taxable), ','
                         ORDER BY l.id)
         FROM public.employee_salary_lines l JOIN public.employee_salaries s ON s.tenant_id = l.tenant_id AND s.id = l.salary_id
         JOIN public.salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
        WHERE l.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last)), 'UTF8')), 'hex'),
    'leave', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', u.employee_id, u.request_id, u.day, u.tenths), ',' ORDER BY u.employee_id, u.day, u.request_id)
        FROM app.payroll_unpaid_leave(v_people, r.period, v_last) u), ''), 'UTF8')), 'hex'),
    'bank', encode(sha256(convert_to(coalesce((
      SELECT string_agg(DISTINCT b.employee_id::text, ',' ORDER BY b.employee_id::text)
        FROM public.employee_bank_accounts b WHERE b.tenant_id = r.tenant_id AND b.employee_id = ANY (v_people) AND b.is_primary), ''), 'UTF8')), 'hex'),
    'tax_ids', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', x.employee_id, x.pan_last5, x.pan_status), ',' ORDER BY x.employee_id)
         FROM public.employee_tax_ids x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people)),
      (SELECT string_agg(concat_ws('|', x.employee_id, x.class), ',' ORDER BY x.employee_id)
         FROM public.employee_pt_exemptions x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people))), 'UTF8')), 'hex'),
    'earlier_pay', encode(sha256(convert_to(coalesce((
      SELECT string_agg(o.id::text, ',' ORDER BY o.id)
        FROM public.payroll_runs o
       WHERE o.tenant_id = r.tenant_id AND o.id <> r.id AND o.status IN ('approved', 'disbursed') AND o.period >= v_year
         AND CASE WHEN r.kind = 'off_cycle' THEN o.period <= r.period
                  ELSE o.period < r.period OR (o.period = r.period AND o.kind = 'off_cycle') END), ''), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(coalesce((
      SELECT concat_ws('|', s.payable_days_basis, s.pf_enabled, s.esi_enabled, s.pt_code, s.lwf_state, s.default_regime)
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''), 'UTF8')), 'hex'),
    -- IMP-105: the tax year's submissions (append-only, so a new one changes the set).
    'declarations', encode(sha256(convert_to(coalesce((
      SELECT string_agg(d.id::text, ',' ORDER BY d.id)
        FROM public.tax_declaration_submissions d
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''), 'UTF8')), 'hex'),
    -- IMP-108: approved loans of the run's people (a decision or a settlement changes it), and
    -- their recoveries in other approved or paid runs.
    'loans', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', o.id, o.decided_at, o.settle_requested_at), ',' ORDER BY o.id)
         FROM public.employee_loans o WHERE o.tenant_id = r.tenant_id AND o.employee_id = ANY (v_people) AND o.status = 'approved'),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_loan_recoveries x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'),
    -- IMP-112: the people's verified claims up to the month's end, and their payments in other
    -- approved or paid runs.
    'claims', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', c.id, c.verified_at), ',' ORDER BY c.id)
         FROM public.reimbursement_claims c WHERE c.tenant_id = r.tenant_id AND c.employee_id = ANY (v_people)
          AND c.status = 'verified' AND c.expense_date <= v_last),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_claim_payments x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'));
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
    RAISE EXCEPTION 'migration 00052 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- The fingerprints as 00050 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_input_marks(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
  v_last date;
  v_year date;
  v_people uuid[];
BEGIN
  IF NOT (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve')) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND tenant_id = app.current_tenant_id();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_last := (r.period + interval '1 month - 1 day')::date;
  v_year := make_date(extract(year FROM r.period - interval '3 months')::int, 4, 1);
  IF r.kind = 'off_cycle' THEN
    SELECT array_agg(DISTINCT v.employee_id) INTO v_people FROM public.payroll_run_variable v
     WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id;
  ELSE
    SELECT array_agg(e.id) INTO v_people FROM public.employees e
     WHERE e.tenant_id = r.tenant_id AND e.joining_date <= v_last AND (e.exit_date IS NULL OR e.exit_date >= r.period);
  END IF;
  v_people := coalesce(v_people, '{}');
  RETURN jsonb_build_object(
    'people', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', e.id, e.joining_date, e.exit_date, e.birth_date, e.gender), ',' ORDER BY e.id)
        FROM public.employees e WHERE e.tenant_id = r.tenant_id AND e.id = ANY (v_people)), ''), 'UTF8')), 'hex'),
    'salaries', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', s.id, s.employee_id, s.effective_from, s.annual_ctc, s.structure_id), ',' ORDER BY s.id)
         FROM public.employee_salaries s WHERE s.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last),
      (SELECT string_agg(concat_ws('|', l.id, l.salary_id, l.component_id, l.monthly_amount, c.code, c.name, c.kind, c.wage_class, c.taxable), ','
                         ORDER BY l.id)
         FROM public.employee_salary_lines l JOIN public.employee_salaries s ON s.tenant_id = l.tenant_id AND s.id = l.salary_id
         JOIN public.salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
        WHERE l.tenant_id = r.tenant_id AND s.employee_id = ANY (v_people) AND s.effective_from <= v_last)), 'UTF8')), 'hex'),
    'leave', encode(sha256(convert_to(coalesce((
      SELECT string_agg(concat_ws('|', u.employee_id, u.request_id, u.day, u.tenths), ',' ORDER BY u.employee_id, u.day, u.request_id)
        FROM app.payroll_unpaid_leave(v_people, r.period, v_last) u), ''), 'UTF8')), 'hex'),
    'bank', encode(sha256(convert_to(coalesce((
      SELECT string_agg(DISTINCT b.employee_id::text, ',' ORDER BY b.employee_id::text)
        FROM public.employee_bank_accounts b WHERE b.tenant_id = r.tenant_id AND b.employee_id = ANY (v_people) AND b.is_primary), ''), 'UTF8')), 'hex'),
    'tax_ids', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', x.employee_id, x.pan_last5, x.pan_status), ',' ORDER BY x.employee_id)
         FROM public.employee_tax_ids x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people)),
      (SELECT string_agg(concat_ws('|', x.employee_id, x.class), ',' ORDER BY x.employee_id)
         FROM public.employee_pt_exemptions x WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people))), 'UTF8')), 'hex'),
    'earlier_pay', encode(sha256(convert_to(coalesce((
      SELECT string_agg(o.id::text, ',' ORDER BY o.id)
        FROM public.payroll_runs o
       WHERE o.tenant_id = r.tenant_id AND o.id <> r.id AND o.status IN ('approved', 'disbursed') AND o.period >= v_year
         AND CASE WHEN r.kind = 'off_cycle' THEN o.period <= r.period
                  ELSE o.period < r.period OR (o.period = r.period AND o.kind = 'off_cycle') END), ''), 'UTF8')), 'hex'),
    'settings', encode(sha256(convert_to(coalesce((
      SELECT concat_ws('|', s.payable_days_basis, s.pf_enabled, s.esi_enabled, s.pt_code, s.lwf_state, s.default_regime)
        FROM public.payroll_settings s WHERE s.tenant_id = r.tenant_id), ''), 'UTF8')), 'hex'),
    -- IMP-105: the tax year's submissions (append-only, so a new one changes the set).
    'declarations', encode(sha256(convert_to(coalesce((
      SELECT string_agg(d.id::text, ',' ORDER BY d.id)
        FROM public.tax_declaration_submissions d
       WHERE d.tenant_id = r.tenant_id AND d.employee_id = ANY (v_people) AND d.tax_year = extract(year FROM v_year)::int), ''), 'UTF8')), 'hex'),
    -- IMP-108: approved loans of the run's people (a decision or a settlement changes it), and
    -- their recoveries in other approved or paid runs.
    'loans', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', o.id, o.decided_at, o.settle_requested_at), ',' ORDER BY o.id)
         FROM public.employee_loans o WHERE o.tenant_id = r.tenant_id AND o.employee_id = ANY (v_people) AND o.status = 'approved'),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_loan_recoveries x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'),
    -- IMP-112: the people's verified claims up to the month's end, and their payments in other
    -- approved or paid runs.
    'claims', encode(sha256(convert_to(concat_ws(';',
      (SELECT string_agg(concat_ws('|', c.id, c.verified_at), ',' ORDER BY c.id)
         FROM public.reimbursement_claims c WHERE c.tenant_id = r.tenant_id AND c.employee_id = ANY (v_people)
          AND c.status = 'verified' AND c.expense_date <= v_last),
      (SELECT string_agg(x.id::text, ',' ORDER BY x.id)
         FROM public.payroll_run_claim_payments x JOIN public.payroll_runs o ON o.tenant_id = x.tenant_id AND o.id = x.run_id
        WHERE x.tenant_id = r.tenant_id AND x.employee_id = ANY (v_people) AND x.run_id <> r.id
          AND o.status IN ('approved', 'disbursed'))), 'UTF8')), 'hex'));
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.joiner_never_joined(uuid);
DROP TABLE onboarding_settings;
DROP FUNCTION app.onboarding_settings_guard();
DROP FUNCTION app.onboarding_counts(uuid);
DROP TABLE onboarding_items;
DROP FUNCTION app.onboarding_item_check();
DROP FUNCTION app.onboarding_item_guard();
DROP TABLE onboarding_checklist_templates;
DROP TABLE onboarding_offers;
DROP FUNCTION app.app_set_joining_date(uuid, date);
DROP TABLE onboardings;
DROP FUNCTION app.onboarding_employee_status();
DROP FUNCTION app.onboarding_check();
DROP FUNCTION app.onboarding_guard();
DROP FUNCTION app.app_create_joiner(text, text, date, uuid, uuid, uuid, uuid);
DROP FUNCTION app.bound_user_covers_joiner(text, uuid);
DROP FUNCTION app.joiner_branch(uuid, uuid);
ALTER TABLE employees DROP CONSTRAINT employees_status_check;
ALTER TABLE employees ADD CONSTRAINT employees_status_check CHECK (status IN ('probation', 'active', 'on_notice', 'exited'));
DELETE FROM app.application_audit_actions WHERE action LIKE 'onboarding.%';
DELETE FROM public.role_permissions WHERE permission_code LIKE 'onboarding.%';
DELETE FROM app.default_role_permissions WHERE permission_code LIKE 'onboarding.%';
DELETE FROM app.permission_codes WHERE code LIKE 'onboarding.%';
