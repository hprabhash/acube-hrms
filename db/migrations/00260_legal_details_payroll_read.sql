-- +goose Up
-- Owner decision D-77 (UX-D-028): Payroll settings shows the statutory registrations payslips and
-- filings print, from the company's legal details, so a payroll settings manager may read them.
-- Reading only: the update policy is unchanged (all-branch organization.settings.manage).
ALTER POLICY organization_legal_details_select ON public.organization_legal_details
  USING (((SELECT app.current_user_has_permission('organization.settings.view'::text))
       OR (SELECT app.current_user_has_permission('organization.settings.manage'::text))
       OR (SELECT app.current_user_has_permission('payroll.settings.manage'::text))));

-- +goose Down
ALTER POLICY organization_legal_details_select ON public.organization_legal_details
  USING (((SELECT app.current_user_has_permission('organization.settings.view'::text))
       OR (SELECT app.current_user_has_permission('organization.settings.manage'::text))));
