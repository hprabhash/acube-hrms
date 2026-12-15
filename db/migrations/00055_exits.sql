-- Migration 00055 (IMP-124; HR-010, HR-011, AUTH-013): exit cases, clearance and the end of
-- sign-in. An employee resigns; their manager accepts the resignation as an approvals-inbox step
-- (exit.resignation), possibly proposing another last working day; HR confirms the separation type,
-- the final last working day (LWD) and any waiver, or starts an employer-initiated exit directly;
-- four teams clear in parallel; sign-in ends after the final LWD. The rules are the provisional
-- defaults of BR-EXT-001 (research EXIT_SETTLEMENT_RESEARCH_2026-12-15 section 8; IMPLEMENTATION_
-- DECISIONS "IMP-124 to IMP-126"); no compliance is claimed. The settlement (settling, settled,
-- closed) comes with IMP-125.
--
-- 1. exits.manage (sensitive: it ends employment and access and reads the exit interview) for hr;
--    exits.clear.it for it_admin; exits.clear.finance for payroll. All tenant, admin-assignable,
--    branch-scoped (the employee's branch today); org_admin may assign each; existing companies'
--    system roles get the same. The employee's manager clears the manager item.
-- 2. The employee record: a person serving notice (on_notice) carries their exit date, the final
--    LWD, so payroll pays them to that day and no further and reports count them until then; an
--    exited person still always has one. (Before, only an exited person had an exit date.)
-- 3. exit_cases: the employee, the separation type, the reason and an optional note, the
--    submission date, the requested LWD, the notice owed (by the employee's tier, from the company's
--    exit settings) and the policy LWD (the submission date plus that notice), the manager's
--    proposed LWD, the final LWD, the shortfall and waived days with the waiver's reason, the
--    recovery-consent and buyout-request flags, the approval request, who created, accepted and
--    confirmed it and when, and the status: submitted, accepted, confirmed, clearing, settling,
--    settled, closed, withdrawn or cancelled. One open case per employee (withdrawn and cancelled
--    ones are closed).
-- 4. The lifecycle, checked by the guard (who may write; fired first, triggers fire by name) and
--    the checks: the employee resigns (submitted; a resignation, from today, never before today)
--    with their manager's approval step; the step's approver accepts it (accepted), optionally with
--    another LWD; the employee withdraws while submitted; HR (exits.manage covering the employee,
--    never their own case) confirms from accepted, or from submitted when there is no manager step,
--    and may confirm again while confirmed or clearing (a later LWD, say); HR starts any type
--    directly, confirmed. Confirming sets the employee to on_notice with the final LWD as their
--    exit date; settling (IMP-125) sets them to exited. The first clearance change moves confirmed
--    to clearing. Settling, settled and closed are refused to the application until IMP-125.
-- 5. exit_clearance_items: one per team (it, finance, manager, hr), created on confirming, pending,
--    cleared or flagged (with a note); each team clears its own, in parallel, never the leaver;
--    while confirmed, clearing or settling. Clearance never holds the settlement (research 8.1).
-- 6. exit_interviews: the interview date, the notes (sensitive) and fit to rehire, read and written
--    only by exits.manage covering the employee, never the leaver.
-- 7. exit_settings: the notice per tier and the separation types a shortfall is counted on; written
--    by all-branch exits.manage holders, read by the company. No row means the provisional defaults,
--    held by the API (apps/api/internal/settlement, DefaultSettings, with their sources).
-- 8. Reading: exits.manage covering the employee reads every case; the employee their own; their
--    manager and the approval step's approver theirs; IT and finance clearers the cases confirmed
--    in their branches. Only exit managers and the employee read the reason, the note, the consent,
--    the buyout request, the shortfall, the waiver and the cancellation's reason: acube_app has no
--    SELECT on those columns, and app.exit_case_private serves them to those two (Codex review of
--    IMP-124). A manager sees their own clearance item only. app.exit_clearance_context gives a clearer the assets still held, the loans
--    outstanding and the claims open.
-- 9. AUTH-013: sign-in and the session end after the final LWD in the company's time zone, or once
--    the employee is exited (app.user_access_ended): checked when signing in (audited
--    auth.sign_in_refused_exited, unauthenticated) and when binding a session, which revokes the
--    user's sessions (audited auth.session_ended_exited, system).
-- 10. Audit actions exit.resigned, .withdrawn, .started, .accepted, .confirmed, .clearance_updated,
--    .interview_saved, .interview_viewed, .settings_updated and .cancelled.
-- 11. Cancelling (Codex review of IMP-124): HR covering the employee cancels an accepted, confirmed
--    or clearing exit, with a reason, while the final LWD has not passed in the company's time zone
--    (so no session has ended), never once settling (payroll has acted). The status becomes
--    cancelled, not withdrawn: withdrawing is the employee's while submitted. The employee returns
--    to the status they had before notice (kept on confirming as prior_status) without an exit date;
--    the clearance stays as history. No manager step can be pending then: accepting approves it,
--    and HR confirms from submitted only without one.

-- +goose Up
-- Rule 1.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('exits.manage', 'tenant', 'admin_assignable', true),
  ('exits.clear.it', 'tenant', 'admin_assignable', false),
  ('exits.clear.finance', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'exits.manage', 'use'), ('it_admin', 'exits.clear.it', 'use'), ('payroll', 'exits.clear.finance', 'use'),
  ('org_admin', 'exits.manage', 'may_assign'), ('org_admin', 'exits.clear.it', 'may_assign'), ('org_admin', 'exits.clear.finance', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code LIKE 'exits.%'
ON CONFLICT DO NOTHING;

-- Rule 10 and rule 9.
INSERT INTO app.application_audit_actions (action) VALUES
  ('exit.resigned'), ('exit.withdrawn'), ('exit.started'), ('exit.accepted'), ('exit.confirmed'), ('exit.clearance_updated'),
  ('exit.interview_saved'), ('exit.interview_viewed'), ('exit.settings_updated'), ('exit.cancelled');
INSERT INTO app.database_audit_actions (action) VALUES ('auth.sign_in_refused_exited'), ('auth.session_ended_exited');
ALTER TABLE audit_events DROP CONSTRAINT audit_events_unauthenticated_actions;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_unauthenticated_actions
  CHECK ((actor_type = 'unauthenticated')
         = (action IN ('auth.sign_in_failed', 'auth.two_step_failed', 'auth.oidc_sign_in_failed', 'auth.password_reset_requested',
                       'auth.sign_in_refused_exited')));

-- Rule 2.
ALTER TABLE employees DROP CONSTRAINT employees_check;
ALTER TABLE employees ADD CONSTRAINT employees_exit_date_check
  CHECK ((status <> 'exited' OR exit_date IS NOT NULL) AND (exit_date IS NULL OR status IN ('on_notice', 'exited')));

-- Rule 7.
CREATE TABLE exit_settings (
  tenant_id             uuid PRIMARY KEY REFERENCES tenants (id),
  notice_days_probation integer NOT NULL CHECK (notice_days_probation BETWEEN 0 AND 365),
  notice_days_confirmed integer NOT NULL CHECK (notice_days_confirmed BETWEEN 0 AND 365),
  notice_recovery_types text[] NOT NULL DEFAULT '{}'
                        CHECK (notice_recovery_types <@ ARRAY['resignation', 'termination', 'retirement', 'end_of_contract', 'absconding', 'medical', 'death']
                               AND array_position(notice_recovery_types, NULL) IS NULL),
  updated_by            uuid NOT NULL,
  version               integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE exit_settings IS 'A company''s exit settings: notice per tier and the types a shortfall counts on (IMP-124; BR-EXT-001 provisional defaults, held by the API, when absent).';
SELECT app.apply_tenant_policy('exit_settings');

-- Who and when are stamped; each change counts a version. The owner may record history.
-- +goose StatementBegin
CREATE FUNCTION app.exit_settings_guard() RETURNS trigger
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
REVOKE EXECUTE ON FUNCTION app.exit_settings_guard() FROM PUBLIC;
CREATE TRIGGER exit_settings_guard BEFORE INSERT OR UPDATE ON exit_settings FOR EACH ROW EXECUTE FUNCTION app.exit_settings_guard();
CREATE TRIGGER exit_settings_no_delete BEFORE DELETE ON exit_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER exit_settings_no_truncate BEFORE TRUNCATE ON exit_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON exit_settings FROM acube_app;
GRANT SELECT ON exit_settings TO acube_app;
GRANT INSERT (tenant_id, notice_days_probation, notice_days_confirmed, notice_recovery_types),
  UPDATE (notice_days_probation, notice_days_confirmed, notice_recovery_types) ON exit_settings TO acube_app;
CREATE POLICY exit_settings_insert ON exit_settings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('exits.manage'));
CREATE POLICY exit_settings_update ON exit_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('exits.manage')) WITH CHECK (app.bound_user_all_scope('exits.manage'));

-- Rule 3.
CREATE TABLE exit_cases (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  separation_type     text NOT NULL CHECK (separation_type IN ('resignation', 'termination', 'retirement', 'end_of_contract', 'absconding', 'medical', 'death')),
  reason              text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 200),
  note                text CHECK (length(btrim(note)) BETWEEN 1 AND 2000),
  submitted_on        date NOT NULL,
  requested_lwd       date NOT NULL,
  notice_days         integer NOT NULL CHECK (notice_days BETWEEN 0 AND 365),
  policy_lwd          date NOT NULL,
  manager_lwd         date,
  final_lwd           date,
  shortfall_days      integer CHECK (shortfall_days >= 0),
  waived_days         integer NOT NULL DEFAULT 0 CHECK (waived_days >= 0),
  waiver_reason       text CHECK (length(btrim(waiver_reason)) BETWEEN 1 AND 500),
  recovery_consent    boolean NOT NULL DEFAULT false,
  buyout_requested    boolean NOT NULL DEFAULT false,
  status              text NOT NULL DEFAULT 'submitted'
                      CHECK (status IN ('submitted', 'accepted', 'confirmed', 'clearing', 'settling', 'settled', 'closed', 'withdrawn', 'cancelled')),
  approval_request_id uuid,
  created_by          uuid NOT NULL,
  accepted_by         uuid,
  accepted_at         timestamptz,
  confirmed_by        uuid,
  confirmed_at        timestamptz,
  withdrawn_at        timestamptz,
  prior_status        text CHECK (prior_status IN ('probation', 'active')),
  cancelled_by        uuid,
  cancelled_at        timestamptz,
  cancel_reason       text CHECK (length(btrim(cancel_reason)) BETWEEN 1 AND 500),
  updated_by          uuid NOT NULL,
  version             integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, approval_request_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, accepted_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, confirmed_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, cancelled_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id),
  CHECK (policy_lwd = submitted_on + notice_days),
  CHECK ((accepted_at IS NULL) = (accepted_by IS NULL)),
  CHECK ((confirmed_at IS NULL) = (confirmed_by IS NULL)),
  CHECK (status <> 'accepted' OR accepted_at IS NOT NULL),
  CHECK (status NOT IN ('confirmed', 'clearing', 'settling', 'settled', 'closed')
         OR (final_lwd IS NOT NULL AND confirmed_at IS NOT NULL AND shortfall_days IS NOT NULL)),
  CHECK (status IN ('confirmed', 'clearing', 'settling', 'settled', 'closed', 'cancelled')
         OR (final_lwd IS NULL AND confirmed_at IS NULL AND shortfall_days IS NULL)),
  CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL)),
  CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
  CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL),
  CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL)),
  CHECK (waived_days = 0 OR waiver_reason IS NOT NULL),
  CHECK (waived_days <= coalesce(shortfall_days, 0))
);
COMMENT ON TABLE exit_cases IS 'An employee''s exit: type, dates, notice, waiver, consent and status (IMP-124, HR-010; BR-EXT-001 provisional). Confidential: HR, the employee, their manager and the clearing teams.';
CREATE UNIQUE INDEX exit_cases_one_open ON exit_cases (tenant_id, employee_id) WHERE status NOT IN ('withdrawn', 'cancelled');
CREATE INDEX exit_cases_by_status ON exit_cases (tenant_id, status);
SELECT app.apply_tenant_policy('exit_cases');

-- The teams the bound user may clear for an employee: it and finance by their codes covering the
-- employee, manager for their manager today, hr by exits.manage; none for the employee themself
-- or when unbound.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_exit_teams(p_employee uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_user_id() IS NULL OR app.bound_user_is_employee(p_employee) THEN '{}'::text[]
    ELSE array_remove(ARRAY[
      CASE WHEN app.bound_user_covers_employee('exits.clear.it', p_employee) THEN 'it' END,
      CASE WHEN app.bound_user_covers_employee('exits.clear.finance', p_employee) THEN 'finance' END,
      CASE WHEN app.bound_user_manages_employee(p_employee) THEN 'manager' END,
      CASE WHEN app.bound_user_covers_employee('exits.manage', p_employee) THEN 'hr' END], NULL) END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_exit_teams(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_exit_teams(uuid) TO acube_app;

-- The guard: an exit manager covering the employee (never on their own case), the employee on
-- their own, the manager step's approver, or (moving confirmed to clearing) a clearer writes; who
-- and when are stamped, never typed in; the identity, the employee and the creation never change;
-- each change counts a version. An owner or maintenance connection binds nobody and may record
-- history (seeds).
-- +goose StatementBegin
CREATE FUNCTION app.exit_case_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_emp uuid := CASE WHEN TG_OP = 'INSERT' THEN NEW.employee_id ELSE OLD.employee_id END;
  v_self boolean;
BEGIN
  IF v_user IS NOT NULL THEN
    v_self := app.bound_user_is_employee(v_emp);
    IF NOT ((app.bound_user_covers_employee('exits.manage', v_emp) AND NOT v_self) OR v_self
            OR (TG_OP = 'UPDATE' AND app.bound_user_approves(OLD.approval_request_id))
            OR (TG_OP = 'UPDATE' AND OLD.status = 'confirmed' AND NEW.status = 'clearing' AND cardinality(app.bound_user_exit_teams(v_emp)) > 0)) THEN
      RAISE EXCEPTION 'only exit managers for the employee''s branch, the employee or their approver write exit cases' USING ERRCODE = '42501';
    END IF;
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

-- The checks, for a bound user (rule 4). Times and people are stamped here.
-- +goose StatementBegin
CREATE FUNCTION app.exit_case_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_today date;
  v_status text;
  v_joined date;
  v_self boolean;
  v_manage boolean;
BEGIN
  -- Rule 11: the employee's status before notice, kept when the exit is first confirmed so that
  -- cancelling restores it; it never changes after.
  IF NEW.status IN ('confirmed', 'clearing') AND (TG_OP = 'INSERT' OR OLD.status IN ('submitted', 'accepted')) THEN
    SELECT e.status INTO NEW.prior_status FROM public.employees e
     WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id AND e.status IN ('probation', 'active');
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.prior_status := OLD.prior_status;
  END IF;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds) may record history; the table's checks still hold
  END IF;
  -- The company's business date, as app.company_today computes it (not executable by the
  -- application, and this check runs as the caller).
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = NEW.tenant_id;
  SELECT e.status, e.joining_date INTO v_status, v_joined FROM public.employees e WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id;
  v_self := app.bound_user_is_employee(NEW.employee_id);
  v_manage := app.bound_user_covers_employee('exits.manage', NEW.employee_id) AND NOT v_self;
  IF TG_OP = 'INSERT' THEN
    IF v_status IS NULL OR v_status NOT IN ('probation', 'active') THEN
      RAISE EXCEPTION 'only an employee who has joined and is not leaving starts an exit' USING ERRCODE = '23514';
    END IF;
    IF NEW.submitted_on IS DISTINCT FROM v_today THEN
      RAISE EXCEPTION 'an exit is submitted today' USING ERRCODE = '23514';
    END IF;
    NEW.accepted_by := NULL; NEW.accepted_at := NULL; NEW.withdrawn_at := NULL; NEW.manager_lwd := NULL;
    IF v_self THEN
      -- The employee resigns.
      IF NEW.status <> 'submitted' OR NEW.separation_type <> 'resignation' THEN
        RAISE EXCEPTION 'an employee submits a resignation' USING ERRCODE = '23514';
      END IF;
      IF NEW.requested_lwd < v_today THEN
        RAISE EXCEPTION 'the last working day is today or later' USING ERRCODE = '23514';
      END IF;
      IF NEW.final_lwd IS NOT NULL OR NEW.shortfall_days IS NOT NULL OR NEW.waived_days <> 0 OR NEW.waiver_reason IS NOT NULL THEN
        RAISE EXCEPTION 'HR sets the final terms' USING ERRCODE = '23514';
      END IF;
      IF NEW.approval_request_id IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM public.approval_requests r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.approval_request_id
              AND r.request_type = 'exit.resignation' AND r.subject_id = NEW.id AND r.requested_by_user_id = v_user AND r.status = 'pending') THEN
        RAISE EXCEPTION 'the manager step is the resignation''s own' USING ERRCODE = '23514';
      END IF;
      NEW.confirmed_by := NULL; NEW.confirmed_at := NULL;
      RETURN NEW;
    END IF;
    -- HR starts an exit, confirmed.
    IF NEW.status <> 'confirmed' OR NEW.final_lwd IS NULL OR NEW.shortfall_days IS NULL THEN
      RAISE EXCEPTION 'HR starts an exit confirmed, with its final terms' USING ERRCODE = '23514';
    END IF;
    IF NEW.approval_request_id IS NOT NULL OR NEW.recovery_consent THEN
      RAISE EXCEPTION 'the manager step and the consent are the employee''s' USING ERRCODE = '23514';
    END IF;
    IF NEW.final_lwd < v_joined THEN
      RAISE EXCEPTION 'the last working day is on or after the joining date' USING ERRCODE = '23514';
    END IF;
    NEW.confirmed_by := v_user; NEW.confirmed_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status IN ('settling', 'settled', 'closed', 'withdrawn', 'cancelled') THEN
    RAISE EXCEPTION 'exit case % is %: it does not change here', OLD.id, OLD.status USING ERRCODE = '23514';
  END IF;
  NEW.cancelled_by := OLD.cancelled_by; NEW.cancelled_at := OLD.cancelled_at;
  -- Rule 11: HR cancels, with a reason, before the final LWD has passed.
  IF NEW.status = 'cancelled' THEN
    IF NOT v_manage THEN
      RAISE EXCEPTION 'only an exit manager covering the employee cancels an exit' USING ERRCODE = '42501';
    END IF;
    IF OLD.status NOT IN ('accepted', 'confirmed', 'clearing') THEN
      RAISE EXCEPTION 'an exit is cancelled while accepted, confirmed or clearing' USING ERRCODE = '23514';
    END IF;
    IF NEW.cancel_reason IS NULL THEN
      RAISE EXCEPTION 'a cancellation has its reason' USING ERRCODE = '23514';
    END IF;
    IF OLD.final_lwd IS NOT NULL AND OLD.final_lwd < v_today THEN
      RAISE EXCEPTION 'the last working day has passed: the exit is not cancelled' USING ERRCODE = '23514';
    END IF;
    IF OLD.status IN ('confirmed', 'clearing') AND OLD.prior_status IS NULL THEN
      RAISE EXCEPTION 'the employee''s status before notice is not known' USING ERRCODE = '23514';
    END IF;
    NEW.reason := OLD.reason; NEW.note := OLD.note; NEW.submitted_on := OLD.submitted_on; NEW.requested_lwd := OLD.requested_lwd;
    NEW.notice_days := OLD.notice_days; NEW.policy_lwd := OLD.policy_lwd; NEW.recovery_consent := OLD.recovery_consent;
    NEW.buyout_requested := OLD.buyout_requested; NEW.approval_request_id := OLD.approval_request_id;
    NEW.accepted_by := OLD.accepted_by; NEW.accepted_at := OLD.accepted_at; NEW.confirmed_by := OLD.confirmed_by;
    NEW.confirmed_at := OLD.confirmed_at; NEW.withdrawn_at := OLD.withdrawn_at;
    NEW.separation_type := OLD.separation_type; NEW.manager_lwd := OLD.manager_lwd; NEW.final_lwd := OLD.final_lwd;
    NEW.shortfall_days := OLD.shortfall_days; NEW.waived_days := OLD.waived_days; NEW.waiver_reason := OLD.waiver_reason;
    NEW.cancelled_by := v_user; NEW.cancelled_at := now();
    RETURN NEW;
  END IF;
  NEW.cancel_reason := OLD.cancel_reason;
  NEW.reason := OLD.reason; NEW.note := OLD.note; NEW.submitted_on := OLD.submitted_on; NEW.requested_lwd := OLD.requested_lwd;
  NEW.notice_days := OLD.notice_days; NEW.policy_lwd := OLD.policy_lwd; NEW.recovery_consent := OLD.recovery_consent;
  NEW.buyout_requested := OLD.buyout_requested; NEW.approval_request_id := OLD.approval_request_id;
  NEW.accepted_by := OLD.accepted_by; NEW.accepted_at := OLD.accepted_at; NEW.confirmed_by := OLD.confirmed_by;
  NEW.confirmed_at := OLD.confirmed_at; NEW.withdrawn_at := OLD.withdrawn_at;
  IF NEW.status = 'withdrawn' THEN
    IF OLD.status <> 'submitted' OR NOT v_self THEN
      RAISE EXCEPTION 'the employee withdraws a resignation while it is submitted' USING ERRCODE = '23514';
    END IF;
    NEW.separation_type := OLD.separation_type; NEW.manager_lwd := OLD.manager_lwd; NEW.final_lwd := OLD.final_lwd;
    NEW.shortfall_days := OLD.shortfall_days; NEW.waived_days := OLD.waived_days; NEW.waiver_reason := OLD.waiver_reason;
    NEW.withdrawn_at := now();
    RETURN NEW;
  END IF;
  IF NEW.status = 'accepted' THEN
    IF OLD.status <> 'submitted' OR v_self OR NOT EXISTS (
         SELECT 1 FROM public.approval_steps s WHERE s.tenant_id = OLD.tenant_id AND s.approval_request_id = OLD.approval_request_id
            AND s.approver_user_id = v_user AND s.status = 'approved') THEN
      RAISE EXCEPTION 'the manager step''s approver accepts a submitted resignation' USING ERRCODE = '23514';
    END IF;
    IF NEW.manager_lwd IS NOT NULL AND NEW.manager_lwd < v_today THEN
      RAISE EXCEPTION 'the proposed last working day is today or later' USING ERRCODE = '23514';
    END IF;
    NEW.separation_type := OLD.separation_type; NEW.final_lwd := OLD.final_lwd; NEW.shortfall_days := OLD.shortfall_days;
    NEW.waived_days := OLD.waived_days; NEW.waiver_reason := OLD.waiver_reason;
    NEW.accepted_by := v_user; NEW.accepted_at := now();
    RETURN NEW;
  END IF;
  IF NEW.status = 'clearing' AND OLD.status = 'confirmed' AND NOT v_manage THEN
    -- A clearer's first change (app.exit_clearance_progress): the status only.
    IF (NEW.separation_type, NEW.manager_lwd, NEW.final_lwd, NEW.shortfall_days, NEW.waived_days, NEW.waiver_reason)
       IS DISTINCT FROM (OLD.separation_type, OLD.manager_lwd, OLD.final_lwd, OLD.shortfall_days, OLD.waived_days, OLD.waiver_reason) THEN
      RAISE EXCEPTION 'a clearer changes only the case''s status' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  NEW.manager_lwd := OLD.manager_lwd;
  IF NOT v_manage THEN
    RAISE EXCEPTION 'only an exit manager covering the employee confirms an exit' USING ERRCODE = '42501';
  END IF;
  IF NOT ((OLD.status = 'accepted' AND NEW.status = 'confirmed')
          OR (OLD.status = 'submitted' AND NEW.status = 'confirmed' AND OLD.approval_request_id IS NULL)
          OR (OLD.status IN ('confirmed', 'clearing') AND NEW.status = OLD.status)
          OR (OLD.status = 'confirmed' AND NEW.status = 'clearing')) THEN
    RAISE EXCEPTION 'exit case % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.final_lwd IS NULL OR NEW.shortfall_days IS NULL THEN
    RAISE EXCEPTION 'confirming sets the final last working day and the shortfall' USING ERRCODE = '23514';
  END IF;
  IF NEW.final_lwd < v_joined THEN
    RAISE EXCEPTION 'the last working day is on or after the joining date' USING ERRCODE = '23514';
  END IF;
  IF OLD.status IN ('submitted', 'accepted') THEN
    NEW.confirmed_by := v_user; NEW.confirmed_at := now();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- Confirming (or confirming again) puts the employee on notice with the final LWD as their exit
-- date; settling (IMP-125) makes them exited (definer: the application never updates employees).
-- +goose StatementBegin
CREATE FUNCTION app.exit_case_employee_status() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status IN ('confirmed', 'clearing')
     AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('confirmed', 'clearing') OR OLD.final_lwd IS DISTINCT FROM NEW.final_lwd) THEN
    UPDATE public.employees e SET status = 'on_notice', exit_date = NEW.final_lwd
     WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id AND e.status IN ('probation', 'active', 'on_notice');
  ELSIF NEW.status = 'settling' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'settling') THEN
    UPDATE public.employees e SET status = 'exited', exit_date = NEW.final_lwd
     WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id AND e.status <> 'exited';
  ELSIF NEW.status = 'cancelled' AND TG_OP = 'UPDATE' AND OLD.status IN ('confirmed', 'clearing') AND NEW.prior_status IS NOT NULL THEN
    -- Rule 11: back to the status before notice, without an exit date.
    UPDATE public.employees e SET status = NEW.prior_status, exit_date = NULL
     WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employee_id AND e.status = 'on_notice';
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.exit_case_guard(), app.exit_case_check(), app.exit_case_employee_status() FROM PUBLIC;
-- The guard is named to fire before the checks (triggers fire by name), so permission is told
-- before state.
CREATE TRIGGER exit_cases_guard BEFORE INSERT OR UPDATE ON exit_cases FOR EACH ROW EXECUTE FUNCTION app.exit_case_guard();
CREATE TRIGGER exit_cases_verify BEFORE INSERT OR UPDATE ON exit_cases FOR EACH ROW EXECUTE FUNCTION app.exit_case_check();
CREATE TRIGGER exit_cases_employee_status AFTER INSERT OR UPDATE OF status, final_lwd ON exit_cases FOR EACH ROW EXECUTE FUNCTION app.exit_case_employee_status();
CREATE TRIGGER exit_cases_no_delete BEFORE DELETE ON exit_cases FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER exit_cases_no_truncate BEFORE TRUNCATE ON exit_cases FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON exit_cases FROM acube_app;
-- Rule 8: every column but the private ones (reason, note, recovery_consent, buyout_requested,
-- shortfall_days, waived_days, waiver_reason, cancel_reason), which app.exit_case_private serves.
GRANT SELECT (id, tenant_id, employee_id, separation_type, submitted_on, requested_lwd, notice_days, policy_lwd, manager_lwd,
              final_lwd, status, approval_request_id, created_by, accepted_by, accepted_at, confirmed_by, confirmed_at,
              withdrawn_at, prior_status, cancelled_by, cancelled_at, updated_by, version, created_at, updated_at) ON exit_cases TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, separation_type, reason, note, submitted_on, requested_lwd, notice_days, policy_lwd,
              final_lwd, shortfall_days, waived_days, waiver_reason, recovery_consent, buyout_requested, status, approval_request_id),
  UPDATE (separation_type, status, manager_lwd, final_lwd, shortfall_days, waived_days, waiver_reason, cancel_reason)
  ON exit_cases TO acube_app;
-- Rule 8 and the writers.
CREATE POLICY exit_cases_select ON exit_cases AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('exits.manage', employee_id) OR app.bound_user_is_employee(employee_id)
         OR app.bound_user_manages_employee(employee_id) OR app.bound_user_approves(approval_request_id)
         OR (confirmed_at IS NOT NULL -- confirmed at some point (a later status, or cancelled after it)
             AND (app.bound_user_covers_employee('exits.clear.it', employee_id) OR app.bound_user_covers_employee('exits.clear.finance', employee_id))));
CREATE POLICY exit_cases_insert ON exit_cases AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('exits.manage', employee_id) OR (app.bound_user_is_employee(employee_id) AND status = 'submitted'));
CREATE POLICY exit_cases_update ON exit_cases AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('exits.manage', employee_id) OR app.bound_user_is_employee(employee_id)
         OR app.bound_user_approves(approval_request_id));

-- Rule 5.
CREATE TABLE exit_clearance_items (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  case_id    uuid NOT NULL,
  team       text NOT NULL CHECK (team IN ('it', 'finance', 'manager', 'hr')),
  state      text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'cleared', 'flagged')),
  note       text CHECK (length(btrim(note)) BETWEEN 1 AND 500),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, case_id, team),
  FOREIGN KEY (tenant_id, case_id) REFERENCES exit_cases (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id),
  CHECK (state <> 'flagged' OR note IS NOT NULL)
);
COMMENT ON TABLE exit_clearance_items IS 'A team''s exit clearance (IT, finance, manager, HR): pending, cleared or flagged with a note (IMP-124). Never holds the settlement.';
SELECT app.apply_tenant_policy('exit_clearance_items');

-- The guard and checks: an exit manager covering the employee adds the four items, pending, on
-- confirming; each team changes its own (state and note), never the leaver, while the case is
-- confirmed, clearing or settling; who and when stamped. The owner may record history.
-- +goose StatementBegin
CREATE FUNCTION app.exit_clearance_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_emp uuid;
  v_status text;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT c.employee_id, c.status INTO v_emp, v_status FROM public.exit_cases c
   WHERE c.tenant_id = NEW.tenant_id AND c.id = CASE WHEN TG_OP = 'INSERT' THEN NEW.case_id ELSE OLD.case_id END;
  IF TG_OP = 'INSERT' THEN
    IF v_emp IS NULL OR NOT app.bound_user_covers_employee('exits.manage', v_emp) OR app.bound_user_is_employee(v_emp) THEN
      RAISE EXCEPTION 'only exit managers for the employee''s branch add clearance items' USING ERRCODE = '42501';
    END IF;
    IF v_status NOT IN ('confirmed', 'clearing') THEN
      RAISE EXCEPTION 'clearance starts once the exit is confirmed' USING ERRCODE = '23514';
    END IF;
    NEW.state := 'pending'; NEW.note := NULL; NEW.updated_by := NULL; NEW.updated_at := now();
    RETURN NEW;
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.case_id := OLD.case_id; NEW.team := OLD.team;
  IF v_emp IS NULL OR NOT (OLD.team = ANY (app.bound_user_exit_teams(v_emp))) THEN
    RAISE EXCEPTION 'not this caller''s team' USING ERRCODE = '42501';
  END IF;
  IF v_status NOT IN ('confirmed', 'clearing', 'settling') THEN
    RAISE EXCEPTION 'clearance changes while the exit is confirmed, clearing or settling' USING ERRCODE = '23514';
  END IF;
  NEW.updated_by := app.current_user_id(); NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- The first clearance change moves a confirmed case to clearing (definer: clearers do not write
-- cases; the case's guard and checks allow this one move to a clearer).
-- +goose StatementBegin
CREATE FUNCTION app.exit_clearance_progress() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.state IS DISTINCT FROM OLD.state OR NEW.note IS DISTINCT FROM OLD.note THEN
    UPDATE public.exit_cases c SET status = 'clearing' WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.case_id AND c.status = 'confirmed';
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.exit_clearance_guard(), app.exit_clearance_progress() FROM PUBLIC;
CREATE TRIGGER exit_clearance_items_guard BEFORE INSERT OR UPDATE ON exit_clearance_items FOR EACH ROW EXECUTE FUNCTION app.exit_clearance_guard();
CREATE TRIGGER exit_clearance_items_progress AFTER UPDATE ON exit_clearance_items FOR EACH ROW EXECUTE FUNCTION app.exit_clearance_progress();
CREATE TRIGGER exit_clearance_items_no_delete BEFORE DELETE ON exit_clearance_items FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER exit_clearance_items_no_truncate BEFORE TRUNCATE ON exit_clearance_items FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON exit_clearance_items FROM acube_app;
GRANT SELECT ON exit_clearance_items TO acube_app;
GRANT INSERT (tenant_id, case_id, team), UPDATE (state, note) ON exit_clearance_items TO acube_app;
-- Items follow their case (the case's own row security applies inside the policy).
CREATE POLICY exit_clearance_items_select ON exit_clearance_items AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM public.exit_cases c WHERE c.tenant_id = exit_clearance_items.tenant_id AND c.id = exit_clearance_items.case_id
                   -- Everyone who reads the case sees the manager's item; the manager (or the step's
                   -- approver) only that one (Codex review of IMP-124).
                   AND (exit_clearance_items.team = 'manager' OR app.bound_user_is_employee(c.employee_id)
                        OR app.bound_user_covers_employee('exits.manage', c.employee_id)
                        OR app.bound_user_covers_employee('exits.clear.it', c.employee_id)
                        OR app.bound_user_covers_employee('exits.clear.finance', c.employee_id))));
CREATE POLICY exit_clearance_items_insert ON exit_clearance_items AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM public.exit_cases c WHERE c.tenant_id = exit_clearance_items.tenant_id AND c.id = exit_clearance_items.case_id
                        AND app.bound_user_covers_employee('exits.manage', c.employee_id)));
CREATE POLICY exit_clearance_items_update ON exit_clearance_items AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (EXISTS (SELECT 1 FROM public.exit_cases c WHERE c.tenant_id = exit_clearance_items.tenant_id AND c.id = exit_clearance_items.case_id
                   AND exit_clearance_items.team = ANY (app.bound_user_exit_teams(c.employee_id))));

-- Rule 6.
CREATE TABLE exit_interviews (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  case_id      uuid NOT NULL,
  interview_on date,
  notes        text CHECK (length(btrim(notes)) BETWEEN 1 AND 4000),
  rehire       text CHECK (rehire IN ('yes', 'no', 'review')),
  updated_by   uuid NOT NULL,
  version      integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, case_id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES exit_cases (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE exit_interviews IS 'The exit interview: date, notes (sensitive) and fit to rehire, for exit managers only (IMP-124).';
SELECT app.apply_tenant_policy('exit_interviews');

-- Who and when stamped; the case never changes; not on a withdrawn case. The owner may record history.
-- +goose StatementBegin
CREATE FUNCTION app.exit_interview_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_status text;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.case_id := OLD.case_id; NEW.created_at := OLD.created_at;
    NEW.version := OLD.version + 1; NEW.updated_at := clock_timestamp();
  ELSE
    NEW.version := 1; NEW.created_at := now(); NEW.updated_at := now();
  END IF;
  SELECT c.status INTO v_status FROM public.exit_cases c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.case_id;
  IF v_status IS NULL OR v_status = 'withdrawn' THEN
    RAISE EXCEPTION 'no interview on a withdrawn exit' USING ERRCODE = '23514';
  END IF;
  NEW.updated_by := app.current_user_id();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.exit_interview_guard() FROM PUBLIC;
CREATE TRIGGER exit_interviews_guard BEFORE INSERT OR UPDATE ON exit_interviews FOR EACH ROW EXECUTE FUNCTION app.exit_interview_guard();
CREATE TRIGGER exit_interviews_no_delete BEFORE DELETE ON exit_interviews FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER exit_interviews_no_truncate BEFORE TRUNCATE ON exit_interviews FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON exit_interviews FROM acube_app;
GRANT SELECT ON exit_interviews TO acube_app;
GRANT INSERT (tenant_id, case_id, interview_on, notes, rehire), UPDATE (interview_on, notes, rehire) ON exit_interviews TO acube_app;
CREATE POLICY exit_interviews_select ON exit_interviews AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM public.exit_cases c WHERE c.tenant_id = exit_interviews.tenant_id AND c.id = exit_interviews.case_id
                   AND app.bound_user_covers_employee('exits.manage', c.employee_id) AND NOT app.bound_user_is_employee(c.employee_id)));
CREATE POLICY exit_interviews_insert ON exit_interviews AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM public.exit_cases c WHERE c.tenant_id = exit_interviews.tenant_id AND c.id = exit_interviews.case_id
                        AND app.bound_user_covers_employee('exits.manage', c.employee_id) AND NOT app.bound_user_is_employee(c.employee_id)));
CREATE POLICY exit_interviews_update ON exit_interviews AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (EXISTS (SELECT 1 FROM public.exit_cases c WHERE c.tenant_id = exit_interviews.tenant_id AND c.id = exit_interviews.case_id
                   AND app.bound_user_covers_employee('exits.manage', c.employee_id) AND NOT app.bound_user_is_employee(c.employee_id)));

-- Rule 8: what a clearer needs to know, for exit managers and IT and finance clearers covering the
-- employee (no row otherwise): devices still held (the assets module), approved loans and advances
-- not fully recovered by approved or paid runs, and claims not yet paid (the payroll data).
-- +goose StatementBegin
CREATE FUNCTION app.exit_clearance_context(p_case uuid)
RETURNS TABLE (assets_held integer, loans_open integer, claims_open integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT
    (SELECT count(*) FROM public.asset_custody a WHERE a.tenant_id = c.tenant_id AND a.employee_id = c.employee_id AND a.returned_on IS NULL)::integer,
    (SELECT count(*) FROM public.employee_loans o WHERE o.tenant_id = c.tenant_id AND o.employee_id = c.employee_id AND o.status = 'approved'
        AND o.total_repayable > coalesce((SELECT sum(x.amount) FROM public.payroll_run_loan_recoveries x
                                            JOIN public.payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id
                                           WHERE x.tenant_id = o.tenant_id AND x.loan_id = o.id AND p.status IN ('approved', 'disbursed')), 0))::integer,
    (SELECT count(*) FROM public.reimbursement_claims r WHERE r.tenant_id = c.tenant_id AND r.employee_id = c.employee_id
        AND (r.status IN ('submitted', 'approved')
             OR (r.status = 'verified' AND NOT EXISTS (SELECT 1 FROM public.payroll_run_claim_payments x
                                                         JOIN public.payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id
                                                        WHERE x.tenant_id = r.tenant_id AND x.claim_id = r.id AND p.status IN ('approved', 'disbursed')))))::integer
    FROM public.exit_cases c
   WHERE c.tenant_id = app.current_tenant_id() AND c.id = p_case
     AND (app.bound_user_covers_employee('exits.manage', c.employee_id) OR app.bound_user_covers_employee('exits.clear.it', c.employee_id)
          OR app.bound_user_covers_employee('exits.clear.finance', c.employee_id))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.exit_clearance_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.exit_clearance_context(uuid) TO acube_app;

-- Rule 8: the private fields of an exit, for exit managers covering the employee (never on their
-- own case) and the employee themself; no row for anyone else.
-- +goose StatementBegin
CREATE FUNCTION app.exit_case_private(p_case uuid)
RETURNS TABLE (reason text, note text, recovery_consent boolean, buyout_requested boolean, shortfall_days integer,
               waived_days integer, waiver_reason text, cancel_reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.reason, c.note, c.recovery_consent, c.buyout_requested, c.shortfall_days, c.waived_days, c.waiver_reason, c.cancel_reason
    FROM public.exit_cases c
   WHERE c.tenant_id = app.current_tenant_id() AND c.id = p_case
     AND (app.bound_user_is_employee(c.employee_id) OR app.bound_user_covers_employee('exits.manage', c.employee_id))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.exit_case_private(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.exit_case_private(uuid) TO acube_app;

-- Rule 9 (AUTH-013): the user's access has ended: their employee record is exited, or its exit
-- date (the final LWD) has ended in the company's time zone. Internal.
-- +goose StatementBegin
CREATE FUNCTION app.user_access_ended(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.employees e JOIN public.tenants t ON t.id = e.tenant_id
                  WHERE e.tenant_id = p_tenant AND e.user_id = p_user
                    AND (e.status = 'exited'
                         OR (e.exit_date IS NOT NULL AND now() >= ((e.exit_date + 1)::timestamp AT TIME ZONE t.timezone))))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.user_access_ended(uuid, uuid) FROM PUBLIC;

-- Sign-in (00008) with AUTH-013 after the credential is verified: refused, and audited.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_sign_in(p_assertion app.assertion, p_keep_signed_in boolean, p_trusted_device_token text,
                                 p_ip inet, p_user_agent text)
RETURNS TABLE (outcome text, session_token text, challenge_token text, two_step_verified boolean, enrolment_required boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  u        public.users%ROWTYPE;
  st       public.organization_settings%ROWTYPE;
  priv     boolean;
  enrolled boolean;
  device   boolean := false;
  v        record;
  ns       record;
  ctoken   text;
  cur      bigint;
BEGIN
  IF p_assertion IS NULL OR p_assertion.sub IS NULL THEN RETURN; END IF;
  SELECT x.tenant_id INTO u.tenant_id FROM public.users x WHERE x.id = p_assertion.sub;
  IF u.tenant_id IS NULL THEN RETURN; END IF;
  -- Company lock first (11.17), then re-read the account and credential under it, so a
  -- credential change that committed while this call waited is always seen (no stale cv).
  PERFORM app.lock_company(u.tenant_id);
  SELECT x.* INTO u FROM public.users x JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.id = p_assertion.sub AND x.status = 'active';
  IF u.id IS NULL THEN RETURN; END IF;
  -- The verified credential must be unchanged since the lookup (cv, 11.17).
  IF p_assertion.amr = 'password' THEN
    SELECT c.set_epoch INTO cur FROM public.password_credentials c
     WHERE c.user_id = u.id AND (c.locked_until IS NULL OR c.locked_until <= now()) FOR UPDATE;
  ELSIF p_assertion.amr = 'google' THEN
    SELECT x.linked_epoch INTO cur FROM public.external_identities x
     WHERE x.user_id = u.id AND x.linked_epoch::text = p_assertion.cv;
  END IF;
  IF cur IS NULL OR p_assertion.cv IS DISTINCT FROM cur::text THEN RETURN; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'sign_in', u.id, '-', false);
  IF NOT v.ok THEN RETURN; END IF;
  -- AUTH-013 (00055): an employee whose last working day has ended, or who has exited, no longer
  -- signs in. Refused like any other refusal, and recorded.
  IF app.user_access_ended(u.tenant_id, u.id) THEN
    PERFORM app.write_unauthenticated_audit(u.tenant_id, 'auth.sign_in_refused_exited', u.id, NULL);
    RETURN;
  END IF;
  SELECT * INTO st FROM public.organization_settings o WHERE o.tenant_id = u.tenant_id;
  -- 1. Reset the failure counter.
  UPDATE public.password_credentials c SET failed_attempts = 0, first_failed_at = NULL, locked_until = NULL WHERE c.user_id = u.id;
  -- 2. Privilege is derived in the database.
  priv := app.user_is_privileged(u.tenant_id, u.id);
  -- 3. No "keep me signed in" for privileged users, or when the organization disabled it.
  IF coalesce(p_keep_signed_in, false) AND (priv OR st.keep_signed_in_days = 0) THEN RETURN; END IF;
  -- 4. Trusted device: same user and company, unrevoked, unexpired.
  IF p_trusted_device_token IS NOT NULL THEN
    device := EXISTS (SELECT 1 FROM public.trusted_devices d
                       WHERE d.token_hash = app.token_hash(p_trusted_device_token)
                         AND d.tenant_id = u.tenant_id AND d.user_id = u.id
                         AND d.revoked_at IS NULL AND d.expires_at > now());
  END IF;
  enrolled := EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = u.id AND m.confirmed_at IS NOT NULL);
  -- 5. Enrolled and no valid trusted device: a challenge, never a session.
  IF enrolled AND NOT device THEN
    ctoken := app.new_token();
    INSERT INTO public.two_step_challenges (tenant_id, user_id, token_hash, expires_at, sign_in_assertion_id, sign_in_amr, sign_in_cv)
    VALUES (u.tenant_id, u.id, app.token_hash(ctoken),
            now() + make_interval(secs => app.require_parameter('two_step_challenge_seconds')),
            p_assertion.aid, p_assertion.amr, p_assertion.cv::bigint);
    RETURN QUERY SELECT 'two_step_required'::text, NULL::text, ctoken, false, false;
    RETURN;
  END IF;
  -- 6. A session, verified only with a valid trusted device.
  SELECT * INTO ns FROM app.create_session(u.tenant_id, u.id, coalesce(p_keep_signed_in, false),
                                           CASE WHEN device THEN now() END, p_ip, p_user_agent);
  RETURN QUERY SELECT 'session'::text, ns.token, NULL::text, device, (priv AND NOT enrolled);
END
$$;
-- +goose StatementEnd

-- Binding (00008) with AUTH-013: a session of a user whose access has ended binds nothing; the
-- user's sessions are revoked and the end recorded once (the caller commits a refused binding).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bind_session(p_token text)
RETURNS TABLE (tenant_id uuid, user_id uuid, session_id uuid, mfa_verified_at timestamptz,
               keep_signed_in boolean, idle_expires_at timestamptz, absolute_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s record; n integer;
BEGIN
  IF pg_current_xact_id_if_assigned() IS NOT NULL THEN
    RAISE EXCEPTION 'bind_session must be the first statement of a fresh transaction' USING ERRCODE = 'ACB01';
  END IF;
  SELECT x.id, x.tenant_id, x.user_id, x.mfa_verified_at, x.keep_signed_in, x.idle_expires_at, x.absolute_expires_at
    INTO s
    FROM public.sessions x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.token_hash = app.token_hash(p_token)
     AND x.revoked_at IS NULL
     AND x.idle_expires_at > now()
     AND x.absolute_expires_at > now();
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF app.user_access_ended(s.tenant_id, s.user_id) THEN
    UPDATE public.sessions x SET revoked_at = now() WHERE x.tenant_id = s.tenant_id AND x.user_id = s.user_id AND x.revoked_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN
      PERFORM app.write_audit(s.tenant_id, 'system', NULL, 'auth.session_ended_exited', 'user', s.user_id, pg_catalog.jsonb_build_object('sessions', n));
    END IF;
    RETURN;
  END IF;
  INSERT INTO app.tenant_bindings AS b (backend_pid, postmaster_start, xact_id, tenant_id, user_id, session_id, bound_at)
  VALUES (pg_backend_pid(), pg_postmaster_start_time(), pg_current_xact_id(), s.tenant_id, s.user_id, s.id, now())
  ON CONFLICT (backend_pid) DO UPDATE
     SET postmaster_start = EXCLUDED.postmaster_start, xact_id = EXCLUDED.xact_id,
         tenant_id = EXCLUDED.tenant_id, user_id = EXCLUDED.user_id,
         session_id = EXCLUDED.session_id, bound_at = EXCLUDED.bound_at;
  RETURN QUERY SELECT s.tenant_id, s.user_id, s.id, s.mfa_verified_at, s.keep_signed_in,
                      s.idle_expires_at, s.absolute_expires_at;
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
    RAISE EXCEPTION 'migration 00055 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- Binding and sign-in as 00008 made them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.bind_session(p_token text)
RETURNS TABLE (tenant_id uuid, user_id uuid, session_id uuid, mfa_verified_at timestamptz,
               keep_signed_in boolean, idle_expires_at timestamptz, absolute_expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE s record;
BEGIN
  IF pg_current_xact_id_if_assigned() IS NOT NULL THEN
    RAISE EXCEPTION 'bind_session must be the first statement of a fresh transaction' USING ERRCODE = 'ACB01';
  END IF;
  SELECT x.id, x.tenant_id, x.user_id, x.mfa_verified_at, x.keep_signed_in, x.idle_expires_at, x.absolute_expires_at
    INTO s
    FROM public.sessions x
    JOIN public.users u ON u.tenant_id = x.tenant_id AND u.id = x.user_id AND u.status = 'active'
    JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.token_hash = app.token_hash(p_token)
     AND x.revoked_at IS NULL
     AND x.idle_expires_at > now()
     AND x.absolute_expires_at > now();
  IF NOT FOUND THEN
    RETURN;
  END IF;
  INSERT INTO app.tenant_bindings AS b (backend_pid, postmaster_start, xact_id, tenant_id, user_id, session_id, bound_at)
  VALUES (pg_backend_pid(), pg_postmaster_start_time(), pg_current_xact_id(), s.tenant_id, s.user_id, s.id, now())
  ON CONFLICT (backend_pid) DO UPDATE
     SET postmaster_start = EXCLUDED.postmaster_start, xact_id = EXCLUDED.xact_id,
         tenant_id = EXCLUDED.tenant_id, user_id = EXCLUDED.user_id,
         session_id = EXCLUDED.session_id, bound_at = EXCLUDED.bound_at;
  RETURN QUERY SELECT s.tenant_id, s.user_id, s.id, s.mfa_verified_at, s.keep_signed_in,
                      s.idle_expires_at, s.absolute_expires_at;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.auth_sign_in(p_assertion app.assertion, p_keep_signed_in boolean, p_trusted_device_token text,
                                 p_ip inet, p_user_agent text)
RETURNS TABLE (outcome text, session_token text, challenge_token text, two_step_verified boolean, enrolment_required boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  u        public.users%ROWTYPE;
  st       public.organization_settings%ROWTYPE;
  priv     boolean;
  enrolled boolean;
  device   boolean := false;
  v        record;
  ns       record;
  ctoken   text;
  cur      bigint;
BEGIN
  IF p_assertion IS NULL OR p_assertion.sub IS NULL THEN RETURN; END IF;
  SELECT x.tenant_id INTO u.tenant_id FROM public.users x WHERE x.id = p_assertion.sub;
  IF u.tenant_id IS NULL THEN RETURN; END IF;
  -- Company lock first (11.17), then re-read the account and credential under it, so a
  -- credential change that committed while this call waited is always seen (no stale cv).
  PERFORM app.lock_company(u.tenant_id);
  SELECT x.* INTO u FROM public.users x JOIN public.tenants t ON t.id = x.tenant_id AND t.status = 'active'
   WHERE x.id = p_assertion.sub AND x.status = 'active';
  IF u.id IS NULL THEN RETURN; END IF;
  -- The verified credential must be unchanged since the lookup (cv, 11.17).
  IF p_assertion.amr = 'password' THEN
    SELECT c.set_epoch INTO cur FROM public.password_credentials c
     WHERE c.user_id = u.id AND (c.locked_until IS NULL OR c.locked_until <= now()) FOR UPDATE;
  ELSIF p_assertion.amr = 'google' THEN
    SELECT x.linked_epoch INTO cur FROM public.external_identities x
     WHERE x.user_id = u.id AND x.linked_epoch::text = p_assertion.cv;
  END IF;
  IF cur IS NULL OR p_assertion.cv IS DISTINCT FROM cur::text THEN RETURN; END IF;
  SELECT * INTO v FROM app.verify_assertion(p_assertion, 'sign_in', u.id, '-', false);
  IF NOT v.ok THEN RETURN; END IF;
  SELECT * INTO st FROM public.organization_settings o WHERE o.tenant_id = u.tenant_id;
  -- 1. Reset the failure counter.
  UPDATE public.password_credentials c SET failed_attempts = 0, first_failed_at = NULL, locked_until = NULL WHERE c.user_id = u.id;
  -- 2. Privilege is derived in the database.
  priv := app.user_is_privileged(u.tenant_id, u.id);
  -- 3. No "keep me signed in" for privileged users, or when the organization disabled it.
  IF coalesce(p_keep_signed_in, false) AND (priv OR st.keep_signed_in_days = 0) THEN RETURN; END IF;
  -- 4. Trusted device: same user and company, unrevoked, unexpired.
  IF p_trusted_device_token IS NOT NULL THEN
    device := EXISTS (SELECT 1 FROM public.trusted_devices d
                       WHERE d.token_hash = app.token_hash(p_trusted_device_token)
                         AND d.tenant_id = u.tenant_id AND d.user_id = u.id
                         AND d.revoked_at IS NULL AND d.expires_at > now());
  END IF;
  enrolled := EXISTS (SELECT 1 FROM public.mfa_totp_factors m WHERE m.user_id = u.id AND m.confirmed_at IS NOT NULL);
  -- 5. Enrolled and no valid trusted device: a challenge, never a session.
  IF enrolled AND NOT device THEN
    ctoken := app.new_token();
    INSERT INTO public.two_step_challenges (tenant_id, user_id, token_hash, expires_at, sign_in_assertion_id, sign_in_amr, sign_in_cv)
    VALUES (u.tenant_id, u.id, app.token_hash(ctoken),
            now() + make_interval(secs => app.require_parameter('two_step_challenge_seconds')),
            p_assertion.aid, p_assertion.amr, p_assertion.cv::bigint);
    RETURN QUERY SELECT 'two_step_required'::text, NULL::text, ctoken, false, false;
    RETURN;
  END IF;
  -- 6. A session, verified only with a valid trusted device.
  SELECT * INTO ns FROM app.create_session(u.tenant_id, u.id, coalesce(p_keep_signed_in, false),
                                           CASE WHEN device THEN now() END, p_ip, p_user_agent);
  RETURN QUERY SELECT 'session'::text, ns.token, NULL::text, device, (priv AND NOT enrolled);
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.user_access_ended(uuid, uuid);
DROP FUNCTION app.exit_case_private(uuid);
DROP FUNCTION app.exit_clearance_context(uuid);
DROP TABLE exit_interviews;
DROP FUNCTION app.exit_interview_guard();
DROP TABLE exit_clearance_items;
DROP FUNCTION app.exit_clearance_progress();
DROP FUNCTION app.exit_clearance_guard();
DROP TABLE exit_cases;
DROP FUNCTION app.exit_case_employee_status();
DROP FUNCTION app.exit_case_check();
DROP FUNCTION app.exit_case_guard();
DROP FUNCTION app.bound_user_exit_teams(uuid);
DROP TABLE exit_settings;
DROP FUNCTION app.exit_settings_guard();
UPDATE employees SET exit_date = NULL WHERE status = 'on_notice';
ALTER TABLE employees DROP CONSTRAINT employees_exit_date_check;
ALTER TABLE employees ADD CONSTRAINT employees_check CHECK ((status = 'exited') = (exit_date IS NOT NULL));
ALTER TABLE audit_events DROP CONSTRAINT audit_events_unauthenticated_actions;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_unauthenticated_actions
  CHECK ((actor_type = 'unauthenticated')
         = (action IN ('auth.sign_in_failed', 'auth.two_step_failed', 'auth.oidc_sign_in_failed', 'auth.password_reset_requested')));
DELETE FROM app.database_audit_actions WHERE action IN ('auth.sign_in_refused_exited', 'auth.session_ended_exited');
DELETE FROM app.application_audit_actions WHERE action LIKE 'exit.%';
DELETE FROM public.role_permissions WHERE permission_code LIKE 'exits.%';
DELETE FROM app.default_role_permissions WHERE permission_code LIKE 'exits.%';
DELETE FROM app.permission_codes WHERE code LIKE 'exits.%';
