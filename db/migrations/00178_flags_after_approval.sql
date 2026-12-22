-- +goose Up
-- Z-32f (owner decision D-22b (4); KL-93 part): payroll uses the flags decided when it runs; flags
-- still undecided when a month's payroll is approved carry to a later month as an adjustment (D-16).
-- Before this, every flag up to the closed period was frozen, so a flag left open at approval could
-- never count. Now, in an approved payroll month:
--   - a flag may still be raised, open, when HR lists the month (a day that qualified but was never
--     listed is undecided too), and an open flag that no longer applies is removed;
--   - an open flag may be decided once, confirmed as loss of pay or dismissed; the decision is final;
--   - a decided flag stays as it is (no change of decision, no raising again, no removal).
-- A confirmed late flag is loss of pay on its day in app.payroll_unpaid_leave, so the next monthly run
-- computed after the decision charges it as late unpaid leave on its own payslip line (Z-23b, 00134).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.attendance_flag_period_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid;
  v_closed date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant := OLD.tenant_id;
  ELSE
    v_tenant := NEW.tenant_id;
  END IF;
  -- The lock payroll approval takes before re-counting unpaid leave (00038): taken first, so a
  -- run approved meanwhile is seen below (each statement reads afresh under READ COMMITTED).
  IF (TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND 'confirmed_lop' IN (NEW.status, OLD.status))
     OR (TG_OP = 'DELETE' AND OLD.status = 'confirmed_lop') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-leave:' || v_tenant::text, 0));
  END IF;
  v_closed := app.policy_closed_through_of(v_tenant, 'attendance');
  IF v_closed IS NOT NULL AND ((TG_OP <> 'INSERT' AND OLD.work_date <= v_closed) OR (TG_OP <> 'DELETE' AND NEW.work_date <= v_closed)) THEN
    -- Z-32f (D-22b (4)): open flags of an approved month are raised, removed and decided once.
    IF NOT ((TG_OP = 'INSERT' AND NEW.status = 'open')
         OR (TG_OP = 'DELETE' AND OLD.status = 'open')
         OR (TG_OP = 'UPDATE' AND OLD.status = 'open' AND NEW.status <> 'open'
             AND NEW.work_date = OLD.work_date AND NEW.employee_id = OLD.employee_id
             AND NEW.kind = OLD.kind AND NEW.worked_minutes = OLD.worked_minutes)) THEN
      RAISE EXCEPTION 'the payroll month of this day is approved: its decided flags are final' USING ERRCODE = 'ACB12';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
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
    RAISE EXCEPTION '00178 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.attendance_flag_period_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid;
  v_closed date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant := OLD.tenant_id;
  ELSE
    v_tenant := NEW.tenant_id;
  END IF;
  -- The lock payroll approval takes before re-counting unpaid leave (00038): taken first, so a
  -- run approved meanwhile is seen below (each statement reads afresh under READ COMMITTED).
  IF (TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND 'confirmed_lop' IN (NEW.status, OLD.status))
     OR (TG_OP = 'DELETE' AND OLD.status = 'confirmed_lop') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-leave:' || v_tenant::text, 0));
  END IF;
  v_closed := app.policy_closed_through_of(v_tenant, 'attendance');
  IF v_closed IS NOT NULL AND ((TG_OP <> 'INSERT' AND OLD.work_date <= v_closed) OR (TG_OP <> 'DELETE' AND NEW.work_date <= v_closed)) THEN
    RAISE EXCEPTION 'the payroll month of this day is approved: its flags are frozen' USING ERRCODE = 'ACB12';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
