-- Migration 00138 (Z-24, KL-143 and KL-140; owner decision D-16b, 2026-12-20): a CTC that holds the
-- employer's costs, under a statutory change (IMP-257).
--  1. The ESI ceiling for a person with a disability (₹25,000, D-10) is used when a salary's CTC
--     reserves the employer's ESI. Whoever records salaries (payroll.salary.manage) learns only
--     whether the employee is a person with a disability for ESI, from the professional-tax class
--     (00042, the same RPwD benchmark disability; a DEFAULT for the adviser, as the run uses it).
--  2. The review of CTC salaries after a statutory change, and each revision it confirms, are audited.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.payroll_esi_disabled(p_employees uuid[])
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT x.employee_id FROM public.employee_pt_exemptions x
   WHERE (app.bound_user_all_scope('payroll.salary.manage') OR app.bound_user_all_scope('payroll.runs.view')
          OR app.bound_user_all_scope('payroll.runs.manage') OR app.bound_user_all_scope('payroll.runs.approve'))
     AND x.tenant_id = app.current_tenant_id() AND x.employee_id = ANY (p_employees) AND x.class = 'disability'
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_esi_disabled(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payroll_esi_disabled(uuid[]) TO acube_app;
COMMENT ON FUNCTION app.payroll_esi_disabled(uuid[]) IS 'The employees, of those given, who are persons with a disability for the ESI ceiling (Z-24, D-16b): only to whoever records salaries or runs payroll.';

INSERT INTO app.application_audit_actions (action) VALUES ('employee_salary.ctc_review_viewed'), ('employee_salary.ctc_revised');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00138 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('employee_salary.ctc_review_viewed', 'employee_salary.ctc_revised');
DROP FUNCTION app.payroll_esi_disabled(uuid[]);
