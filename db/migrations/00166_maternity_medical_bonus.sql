-- Migration 00166 (Z-29a; KL-141; owner decision 2026-12-16 F3; Code on Social Security 2020 s.64): the
-- maternity medical bonus is paid by the regular payroll run of the month a birth's maternity leave
-- starts, at the leave policy's amount (medical_bonus), once a birth. s.64 pays it where the employer
-- provides no free pre-natal confinement and post-natal care: medical_bonus_free_care records that the
-- company does (then no bonus is paid). Off by default (false: the bonus is paid). Provisional.
-- app.payroll_maternity_births gives payroll the births of the run's people whose approved maternity
-- leave has started by a day, as app.payroll_unpaid_leave gives it unpaid leave: leave rows are not
-- payroll's to read.

-- +goose Up
ALTER TABLE leave_policy_settings ADD COLUMN medical_bonus_free_care boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN leave_policy_settings.medical_bonus_free_care IS 'Z-29a (s.64): true when the company provides pre-natal confinement and post-natal care free of charge; then no maternity medical bonus is paid. False (the default): the regular run of the month a birth''s maternity leave starts pays medical_bonus once.';
GRANT UPDATE (medical_bonus_free_care) ON leave_policy_settings TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.payroll_maternity_births(p_employees uuid[], p_until date)
RETURNS TABLE (employee_id uuid, delivery date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT DISTINCT r.employee_id, coalesce(r.expected_delivery_date, r.start_date)
    FROM public.leave_requests r
    JOIN public.leave_types t ON t.tenant_id = r.tenant_id AND t.id = r.leave_type_id
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND r.tenant_id = app.current_tenant_id() AND r.employee_id = ANY (p_employees)
     AND t.kind = 'maternity' AND r.maternity_case = 'birth' AND r.status = 'approved' AND r.start_date <= p_until
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.payroll_maternity_births(uuid[], date) IS 'Z-29a (s.64): the births (employee, expected delivery date, else the leave''s start) of the given people whose approved maternity leave for a birth starts on or before p_until; for all-branch payroll run users only.';
REVOKE EXECUTE ON FUNCTION app.payroll_maternity_births(uuid[], date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payroll_maternity_births(uuid[], date) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00166 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.payroll_maternity_births(uuid[], date);
ALTER TABLE leave_policy_settings DROP COLUMN medical_bonus_free_care;
