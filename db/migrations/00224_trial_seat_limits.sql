-- Migration 00224 (Z-50a; owner decision D-33; PLAT-003; IMP-359): a company's trial and seat limit.
--
-- 1. tenants gains trial_ends_on (a date in the company's calendar) and seat_limit, both optional:
--    without them there are no limits (D-33 (1)). Only platform administrators set them, through
--    app.platform_set_tenant_limits, with a reason, in the platform log (D-33 (5): no billing).
-- 2. app.tenant_plan(tenant): the company's state. 'none' without a trial; 'trial' up to and on
--    its last day; 'grace' for the 14 days after (D-33 (3)); 'read_only' from then until a platform
--    administrator extends it or clears it (converts the trial). Data is never deleted. Seats used
--    are employees on probation, active or on notice (D-33 (4): "a seat is an active employee";
--    joiners before their joining day and leavers are not seats; a provisional reading, IMP-359).
--    app.current_tenant_plan() is the bound company's; app.platform_tenant_limits(token, tenant)
--    the platform's view of one company.
-- 3. At the seat limit no employee is added (D-33 (4)): a trigger on employees refuses an insert (ACB14)
--    while the seats used reach the limit; everything else keeps working. Z-50b words the refusal
--    in the API and enforces read-only.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
-- 1.
ALTER TABLE tenants
  ADD COLUMN trial_ends_on date,
  ADD COLUMN seat_limit    integer CHECK (seat_limit BETWEEN 1 AND 1000000);
COMMENT ON COLUMN tenants.trial_ends_on IS 'Z-50a (D-33): the trial''s last day in the company''s calendar; 14 days of grace follow, then read-only until extended or cleared. NULL: no trial.';
COMMENT ON COLUMN tenants.seat_limit IS 'Z-50a (D-33): the most employees on probation, active or on notice; at the limit none is added. NULL: no limit.';

-- 2.
-- +goose StatementBegin
CREATE FUNCTION app.tenant_plan(p_tenant uuid, OUT state text, OUT trial_ends_on date, OUT grace_ends_on date,
                                OUT seat_limit integer, OUT seats_used integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_today date;
BEGIN
  SELECT t.trial_ends_on, t.seat_limit, (now() AT TIME ZONE t.timezone)::date INTO trial_ends_on, seat_limit, v_today
    FROM public.tenants t WHERE t.id = p_tenant;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  grace_ends_on := trial_ends_on + 14;
  state := CASE WHEN trial_ends_on IS NULL THEN 'none'
                WHEN v_today <= trial_ends_on THEN 'trial'
                WHEN v_today <= grace_ends_on THEN 'grace'
                ELSE 'read_only' END;
  SELECT count(*)::integer INTO seats_used FROM public.employees e
   WHERE e.tenant_id = p_tenant AND e.status IN ('probation', 'active', 'on_notice');
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.tenant_plan(uuid) FROM PUBLIC, acube_app, acube_platform;

-- +goose StatementBegin
CREATE FUNCTION app.current_tenant_plan(OUT state text, OUT trial_ends_on date, OUT grace_ends_on date,
                                        OUT seat_limit integer, OUT seats_used integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.state, p.trial_ends_on, p.grace_ends_on, p.seat_limit, p.seats_used FROM app.tenant_plan(app.current_tenant_id()) p
   WHERE app.current_tenant_id() IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.current_tenant_plan() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.current_tenant_plan() TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.platform_tenant_limits(p_token text, p_tenant uuid, OUT state text, OUT trial_ends_on date,
                                           OUT grace_ends_on date, OUT seat_limit integer, OUT seats_used integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (app.platform_check(p_token, true)).id IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT p.state, p.trial_ends_on, p.grace_ends_on, p.seat_limit, p.seats_used
    INTO state, trial_ends_on, grace_ends_on, seat_limit, seats_used FROM app.tenant_plan(p_tenant) p;
  IF state IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_tenant_limits(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_tenant_limits(text, uuid) TO acube_platform;

-- Sets both limits at once (NULL clears one), with a reason of 1 to 500 characters (22023 otherwise,
-- or for a seat limit out of range or a trial end more than ten years ahead); a verified platform
-- session (ACB04). Logged as platform.tenant_limits_set with the old and new values.
-- +goose StatementBegin
CREATE FUNCTION app.platform_set_tenant_limits(p_token text, p_tenant uuid, p_trial_ends_on date, p_seat_limit integer, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE st record;
BEGIN
  SELECT * INTO st FROM app.platform_status_change_start(p_token, p_tenant, p_reason);
  IF (p_seat_limit IS NOT NULL AND p_seat_limit NOT BETWEEN 1 AND 1000000)
     OR (p_trial_ends_on IS NOT NULL AND p_trial_ends_on > (now() AT TIME ZONE (st.t).timezone)::date + 3650) THEN
    RAISE EXCEPTION 'invalid parameter' USING ERRCODE = '22023';
  END IF;
  UPDATE public.tenants SET trial_ends_on = p_trial_ends_on, seat_limit = p_seat_limit WHERE id = (st.t).id;
  PERFORM app.write_platform_audit((st.s).platform_user_id, 'platform.tenant_limits_set', (st.t).id,
    pg_catalog.jsonb_build_object('reason', st.why,
      'trialEndsOn', p_trial_ends_on, 'seatLimit', p_seat_limit,
      'previousTrialEndsOn', (st.t).trial_ends_on, 'previousSeatLimit', (st.t).seat_limit));
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.platform_set_tenant_limits(text, uuid, date, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_set_tenant_limits(text, uuid, date, integer, text) TO acube_platform;

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.employee_seat_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE p record;
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds)
  END IF;
  SELECT * INTO p FROM app.tenant_plan(NEW.tenant_id);
  IF p.seat_limit IS NOT NULL AND p.seats_used >= p.seat_limit THEN
    RAISE EXCEPTION 'the company has used all % seats', p.seat_limit USING ERRCODE = 'ACB14', CONSTRAINT = 'employees_seat_limit';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_seat_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER employees_seat_guard BEFORE INSERT ON employees FOR EACH ROW EXECUTE FUNCTION app.employee_seat_guard();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00224 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER employees_seat_guard ON employees;
DROP FUNCTION app.employee_seat_guard();
DROP FUNCTION app.platform_set_tenant_limits(text, uuid, date, integer, text);
DROP FUNCTION app.platform_tenant_limits(text, uuid);
DROP FUNCTION app.current_tenant_plan();
DROP FUNCTION app.tenant_plan(uuid);
ALTER TABLE tenants DROP COLUMN seat_limit, DROP COLUMN trial_ends_on;
