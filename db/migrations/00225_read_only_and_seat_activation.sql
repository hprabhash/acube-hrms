-- Migration 00225 (Z-50b; owner decision D-33; IMP-360): enforcing a company's plan.
--
-- 1. app.current_tenant_read_only(): whether the bound company is past its trial and the 14 days
--    of grace (00224's 'read_only'), without counting seats, so the API can ask on every request
--    and refuse changes (D-33 (3): sign-in, viewing and downloads still work). VOLATILE, as
--    app.bound_session_former (00154): it is read in the binding's own statement, after
--    app.bind_session, and a STABLE function would not see the binding that statement made.
-- 2. At the seat limit an employee who is not a seat (onboarding or exited) does not become one
--    (D-33 (4)): a joiner's activation or a rehire is refused (ACB14), as 00224 refuses a new
--    employee. A seat changing status, and any other change, goes on.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
-- 1.
-- +goose StatementBegin
CREATE FUNCTION app.current_tenant_read_only() RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((SELECT (now() AT TIME ZONE t.timezone)::date > t.trial_ends_on + 14
                     FROM public.tenants t WHERE t.id = app.current_tenant_id()), false)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.current_tenant_read_only() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.current_tenant_read_only() TO acube_app;

-- 2.
-- +goose StatementBegin
CREATE FUNCTION app.employee_seat_activation_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE p record;
BEGIN
  IF app.current_user_id() IS NULL
     OR OLD.status IN ('probation', 'active', 'on_notice') OR NEW.status NOT IN ('probation', 'active', 'on_notice') THEN
    RETURN NEW;
  END IF;
  SELECT * INTO p FROM app.tenant_plan(NEW.tenant_id);
  IF p.seat_limit IS NOT NULL AND p.seats_used >= p.seat_limit THEN
    RAISE EXCEPTION 'the company has used all % seats', p.seat_limit USING ERRCODE = 'ACB14', CONSTRAINT = 'employees_seat_limit';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_seat_activation_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER employees_seat_activation_guard BEFORE UPDATE OF status ON employees
  FOR EACH ROW EXECUTE FUNCTION app.employee_seat_activation_guard();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00225 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER employees_seat_activation_guard ON employees;
DROP FUNCTION app.employee_seat_activation_guard();
DROP FUNCTION app.current_tenant_read_only();
