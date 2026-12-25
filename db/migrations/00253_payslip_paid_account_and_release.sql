-- Review of 2026-12-25, two findings on the payslip of 00251 (UX-D-003, UX-D-005):
--
-- 1. app.payslip_own_identifiers named the employee's primary account when no bank advice paid the
--    line, and the payslip printed it as the account the pay was credited to. The primary account on
--    file today is not where a past month was credited (it can have changed since, and a run can be
--    marked paid with no advice). The account is now only the one the run's latest advice batch paid
--    them into; with none, null, and the payslip names no account.
--
-- 2. A held salary that was released (00033) still read as on hold on the employee's payslip: the
--    employee cannot read payroll_hold_releases (payroll.runs.* only). This adds one narrow read:
--    app.payslip_own_hold_released(p_line), true when the bound user's own held line, in the bound
--    company, in a run marked paid, has a release; false for any other line, someone else's included.
--    It tells nothing but that fact: not who released it, when, or why.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payslip_own_identifiers(p_line uuid)
RETURNS TABLE (uan_last4 text, account_last4 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT right(sn.uan, 4), paid.last4
    FROM public.payroll_run_lines l
    JOIN public.payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id AND r.status = 'disbursed'
    JOIN public.employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
    LEFT JOIN public.employee_statutory_numbers sn ON sn.tenant_id = l.tenant_id AND sn.employee_id = l.employee_id
    LEFT JOIN LATERAL (SELECT ba.account_number_last4 AS last4
                         FROM public.payroll_bank_advice_payments p
                         JOIN public.payroll_bank_advices a ON a.tenant_id = p.tenant_id AND a.id = p.advice_id
                         JOIN public.employee_bank_accounts ba ON ba.tenant_id = p.tenant_id AND ba.id = p.bank_account_id
                        WHERE p.tenant_id = l.tenant_id AND a.run_id = l.run_id AND p.employee_id = l.employee_id
                        ORDER BY a.sequence DESC LIMIT 1) paid ON true
   WHERE l.id = p_line
     AND l.tenant_id = app.current_tenant_id()
     AND e.user_id IS NOT NULL AND e.user_id = app.current_user_id()
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.payslip_own_identifiers(uuid) IS 'UX-D-003, UX-D-005: the last four digits of the UAN and of the bank account the run''s advice paid, for the bound user''s own payslip line in a paid run of the bound company; no row for any other line, and no account when no advice paid the line (00253).';

-- +goose StatementBegin
CREATE FUNCTION app.payslip_own_hold_released(p_line uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.payroll_run_lines l
      JOIN public.payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id AND r.status = 'disbursed'
      JOIN public.employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
      JOIN public.payroll_hold_releases h ON h.tenant_id = l.tenant_id AND h.run_id = l.run_id AND h.employee_id = l.employee_id
     WHERE l.id = p_line
       AND l.held
       AND l.tenant_id = app.current_tenant_id()
       AND e.user_id IS NOT NULL AND e.user_id = app.current_user_id())
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payslip_own_hold_released(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.payslip_own_hold_released(uuid) TO acube_app;
COMMENT ON FUNCTION app.payslip_own_hold_released(uuid) IS 'Whether the hold on the bound user''s own held payslip line, in a paid run, was released (00033); false for any other line. The payslip no longer says "on hold" once it was.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00253 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.payslip_own_hold_released(uuid);
-- The body of 00251.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payslip_own_identifiers(p_line uuid)
RETURNS TABLE (uan_last4 text, account_last4 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT right(sn.uan, 4), coalesce(paid.last4, prim.last4)
    FROM public.payroll_run_lines l
    JOIN public.payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id AND r.status = 'disbursed'
    JOIN public.employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
    LEFT JOIN public.employee_statutory_numbers sn ON sn.tenant_id = l.tenant_id AND sn.employee_id = l.employee_id
    LEFT JOIN LATERAL (SELECT ba.account_number_last4 AS last4
                         FROM public.payroll_bank_advice_payments p
                         JOIN public.payroll_bank_advices a ON a.tenant_id = p.tenant_id AND a.id = p.advice_id
                         JOIN public.employee_bank_accounts ba ON ba.tenant_id = p.tenant_id AND ba.id = p.bank_account_id
                        WHERE p.tenant_id = l.tenant_id AND a.run_id = l.run_id AND p.employee_id = l.employee_id
                        ORDER BY a.sequence DESC LIMIT 1) paid ON true
    LEFT JOIN LATERAL (SELECT b.account_number_last4 AS last4
                         FROM public.employee_bank_accounts b
                        WHERE b.tenant_id = l.tenant_id AND b.employee_id = l.employee_id AND b.is_primary) prim ON true
   WHERE l.id = p_line
     AND l.tenant_id = app.current_tenant_id()
     AND e.user_id IS NOT NULL AND e.user_id = app.current_user_id()
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.payslip_own_identifiers(uuid) IS 'UX-D-003, UX-D-005: the last four digits of the UAN and of the credited bank account, for the bound user''s own payslip line in a paid run of the bound company; no row for any other line.';
