-- UX-D-003, UX-D-005, UX-D-010 (audit docs/quality/audit/04-payroll.md; Payslips.dc.html L1307-1321):
-- the payslip shows the employee's UAN and the bank account the net pay was credited to, each masked
-- to its last four digits. The employee reads neither today: employee_statutory_numbers is read with
-- the financial-identifier permissions only (00085, 00102), and payroll_bank_advice_payments with
-- payroll.runs.manage only (00032). This adds one narrow read:
--
-- app.payslip_own_identifiers(p_line) returns, for one payslip line of the bound user's own, in the
-- bound company, in a run marked paid: the last four digits of their UAN (null when none is recorded)
-- and the last four digits of the account the run's bank advice paid (the latest batch that paid
-- them), or, when no advice paid the line, of their primary account (null when none). For any other
-- line, someone else's included, no row. Only the last four digits ever leave the database; the full
-- UAN and the account number (stored encrypted, 00005) are never read.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.payslip_own_identifiers(p_line uuid)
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
REVOKE EXECUTE ON FUNCTION app.payslip_own_identifiers(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.payslip_own_identifiers(uuid) TO acube_app;
COMMENT ON FUNCTION app.payslip_own_identifiers(uuid) IS 'UX-D-003, UX-D-005: the last four digits of the UAN and of the credited bank account, for the bound user''s own payslip line in a paid run of the bound company; no row for any other line.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00251 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.payslip_own_identifiers(uuid);
