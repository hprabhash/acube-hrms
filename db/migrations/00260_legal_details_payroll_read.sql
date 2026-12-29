-- +goose Up
-- Owner decision D-77 (UX-D-028): Payroll settings shows the statutory registrations payslips and
-- filings print, from the company's legal details, so a payroll settings manager may read them.
-- Reading only: the update policy is unchanged (all-branch organization.settings.manage).
ALTER POLICY organization_legal_details_select ON public.organization_legal_details
  USING (((SELECT app.current_user_has_permission('organization.settings.view'::text))
       OR (SELECT app.current_user_has_permission('organization.settings.manage'::text))
       OR (SELECT app.current_user_has_permission('payroll.settings.manage'::text))));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00260 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER POLICY organization_legal_details_select ON public.organization_legal_details
  USING (((SELECT app.current_user_has_permission('organization.settings.view'::text))
       OR (SELECT app.current_user_has_permission('organization.settings.manage'::text))));
