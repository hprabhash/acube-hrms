-- 00288: two hardenings from the independent review of 00276 to 00287 (2026-12-28).
-- 1. app.attendance_locked (00277) took the company as an argument and answered for any company: a
--    bound caller now asks about its own only (another company's payroll state is not its to read).
-- 2. app.exit_asset_recovery_guard (00283) checked that the settlement was not approved without
--    locking it: the settlement run is now read FOR SHARE first, so adding or withdrawing a recovery
--    and approving the settlement happen one after the other, never both at once.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.attendance_locked(p_tenant uuid, p_day date) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  -- A bound caller asks about its own company only (00288): another company's payroll state is not
  -- its to read. Unbound callers are the database's own (triggers run bound; tests and the owner).
  IF app.current_tenant_id() IS NOT NULL AND p_tenant IS DISTINCT FROM app.current_tenant_id() THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  RETURN p_day <= coalesce(app.policy_closed_through_of(p_tenant, 'attendance'), '-infinity'::date)
     AND NOT EXISTS (SELECT 1 FROM public.attendance_unlocks u
                      WHERE u.tenant_id = p_tenant AND u.period = date_trunc('month', p_day)::date AND u.relocked_at IS NULL);
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.exit_asset_recovery_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_emp uuid;
  v_status text;
BEGIN
  SELECT c.employee_id, c.status INTO v_emp, v_status FROM public.exit_cases c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.exit_case_id;
  -- FOR SHARE: a settlement being approved now is waited for and then seen approved (00288).
  PERFORM 1 FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.exit_case_id = NEW.exit_case_id
     AND r.kind = 'settlement' FOR SHARE;
  IF EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.exit_case_id = NEW.exit_case_id
               AND r.kind = 'settlement' AND r.status IN ('approved', 'disbursed')) THEN
    RAISE EXCEPTION 'the settlement is approved' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF v_status IN ('withdrawn', 'cancelled') THEN
      RAISE EXCEPTION 'the exit is %', v_status USING ERRCODE = '55000';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.asset_custody a WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.custody_id
                     AND a.employee_id = v_emp AND a.returned_on IS NULL) THEN
      RAISE EXCEPTION 'a recovery is for an asset the leaver still holds' USING ERRCODE = '23514';
    END IF;
    NEW.employee_id := v_emp;
    SELECT left(a.name || ' (' || a.tag || ')', 200) INTO NEW.asset_label
      FROM public.asset_custody k JOIN public.assets a ON a.tenant_id = k.tenant_id AND a.id = k.asset_id
     WHERE k.tenant_id = NEW.tenant_id AND k.id = NEW.custody_id;
    NEW.status := 'active';
    NEW.added_at := now();
    NEW.withdrawn_by := NULL; NEW.withdrawn_at := NULL;
    IF v_user IS NOT NULL THEN
      IF app.bound_user_is_employee(v_emp) THEN
        RAISE EXCEPTION 'nobody adds a recovery on their own exit' USING ERRCODE = '42501';
      END IF;
      NEW.added_by := v_user;
    END IF;
    RETURN NEW;
  END IF;
  -- Only withdrawn, once; nothing else changes.
  IF OLD.status <> 'active' OR NEW.status <> 'withdrawn' THEN
    RAISE EXCEPTION 'a recovery is only withdrawn, once' USING ERRCODE = '55000';
  END IF;
  IF v_user IS NOT NULL AND app.bound_user_is_employee(OLD.employee_id) THEN
    RAISE EXCEPTION 'nobody withdraws a recovery on their own exit' USING ERRCODE = '42501';
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.exit_case_id := OLD.exit_case_id; NEW.employee_id := OLD.employee_id;
  NEW.custody_id := OLD.custody_id; NEW.asset_label := OLD.asset_label; NEW.amount := OLD.amount; NEW.note := OLD.note; NEW.added_by := OLD.added_by; NEW.added_at := OLD.added_at;
  NEW.withdrawn_at := now();
  NEW.withdrawn_by := coalesce(v_user, NEW.withdrawn_by);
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
    RAISE EXCEPTION '00288 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.attendance_locked(p_tenant uuid, p_day date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_day <= coalesce(app.policy_closed_through_of(p_tenant, 'attendance'), '-infinity'::date)
     AND NOT EXISTS (SELECT 1 FROM public.attendance_unlocks u
                      WHERE u.tenant_id = p_tenant AND u.period = date_trunc('month', p_day)::date AND u.relocked_at IS NULL)
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.exit_asset_recovery_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_emp uuid;
  v_status text;
BEGIN
  SELECT c.employee_id, c.status INTO v_emp, v_status FROM public.exit_cases c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.exit_case_id;
  IF EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.exit_case_id = NEW.exit_case_id
               AND r.kind = 'settlement' AND r.status IN ('approved', 'disbursed')) THEN
    RAISE EXCEPTION 'the settlement is approved' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF v_status IN ('withdrawn', 'cancelled') THEN
      RAISE EXCEPTION 'the exit is %', v_status USING ERRCODE = '55000';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.asset_custody a WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.custody_id
                     AND a.employee_id = v_emp AND a.returned_on IS NULL) THEN
      RAISE EXCEPTION 'a recovery is for an asset the leaver still holds' USING ERRCODE = '23514';
    END IF;
    NEW.employee_id := v_emp;
    SELECT left(a.name || ' (' || a.tag || ')', 200) INTO NEW.asset_label
      FROM public.asset_custody k JOIN public.assets a ON a.tenant_id = k.tenant_id AND a.id = k.asset_id
     WHERE k.tenant_id = NEW.tenant_id AND k.id = NEW.custody_id;
    NEW.status := 'active';
    NEW.added_at := now();
    NEW.withdrawn_by := NULL; NEW.withdrawn_at := NULL;
    IF v_user IS NOT NULL THEN
      IF app.bound_user_is_employee(v_emp) THEN
        RAISE EXCEPTION 'nobody adds a recovery on their own exit' USING ERRCODE = '42501';
      END IF;
      NEW.added_by := v_user;
    END IF;
    RETURN NEW;
  END IF;
  -- Only withdrawn, once; nothing else changes.
  IF OLD.status <> 'active' OR NEW.status <> 'withdrawn' THEN
    RAISE EXCEPTION 'a recovery is only withdrawn, once' USING ERRCODE = '55000';
  END IF;
  IF v_user IS NOT NULL AND app.bound_user_is_employee(OLD.employee_id) THEN
    RAISE EXCEPTION 'nobody withdraws a recovery on their own exit' USING ERRCODE = '42501';
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.exit_case_id := OLD.exit_case_id; NEW.employee_id := OLD.employee_id;
  NEW.custody_id := OLD.custody_id; NEW.asset_label := OLD.asset_label; NEW.amount := OLD.amount; NEW.note := OLD.note; NEW.added_by := OLD.added_by; NEW.added_at := OLD.added_at;
  NEW.withdrawn_at := now();
  NEW.withdrawn_by := coalesce(v_user, NEW.withdrawn_by);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
