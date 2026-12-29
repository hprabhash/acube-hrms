-- NFR-004, the 75 ms target (docs/quality/performance/BASELINE_2026-12-25.md, follow-up 3): a policy
-- that calls a permission check with constant arguments, such as
-- app.bound_user_all_scope('payroll.salary.view'), ran that check once for every row the statement
-- read: about 0.08 ms a row, and the whole cost of the reads still over the target (the payroll
-- reports, the payroll runs, the saved reports, the tax proofs, the audit log).
--
-- Each such call is now wrapped in a scalar subquery, (SELECT app.f('code')), which PostgreSQL
-- evaluates once per statement (an InitPlan). This is how every policy already reads the bound
-- company, (SELECT app.current_tenant_id()), and what 00102 did for the all-branch checks of the
-- employee-record lists. The four functions are STABLE and take no row value: the bound user's
-- id, whether they hold a permission, whether they hold it for all branches, and whether they read
-- declarations. Their answer cannot differ between two rows of one statement, so no row becomes
-- visible or writable that was not, and none stops being.
--
-- Written by a script from the catalog at 00254, not by hand: 238 of the 657 policies, 397 calls.
-- Checked on a scratch copy before and after: every policy's command, roles and kind are the same,
-- and its expressions are the same text once the wrap is taken away again (one digest over all 657,
-- dada451ad07178d5f3975127ad96c32d, before and after); no bare call is left; the Down restores the
-- catalog exactly. db test 266 keeps the rule for policies written later.
--
-- Locks (independent review, 2026-12-26). Each ALTER POLICY changes the catalog only and takes
-- milliseconds, but it takes an ACCESS EXCLUSIVE lock on its table and the migration is one
-- transaction, so the locks on all 110 tables are held until it commits. A transaction left open on
-- any one of them would make the migration wait while it already blocks reads on the tables done.
-- lock_timeout bounds that: after 3 seconds of waiting the migration fails and rolls back, with
-- nothing changed, and is run again (docs/database/MIGRATION_STRATEGY.md, rule 3). Run it at a quiet
-- time.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
SET LOCAL lock_timeout = '3s';
ALTER POLICY aadhaar_settings_update ON public.aadhaar_settings
  USING ((SELECT app.bound_user_all_scope('employees.records.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('employees.records.manage'::text)));
ALTER POLICY accessory_assignments_insert ON public.accessory_assignments
  WITH CHECK (((SELECT app.bound_user_all_scope('assets.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY accessory_assignments_select ON public.accessory_assignments
  USING (((SELECT app.bound_user_all_scope('assets.view'::text)) OR (SELECT app.bound_user_all_scope('assets.manage'::text)) OR app.bound_user_is_employee(employee_id)));
ALTER POLICY accessory_assignments_update ON public.accessory_assignments
  USING (((SELECT app.bound_user_all_scope('assets.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))))
  WITH CHECK (((SELECT app.bound_user_all_scope('assets.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY accessory_categories_insert ON public.accessory_categories
  WITH CHECK ((SELECT app.bound_user_all_scope('assets.manage'::text)));
ALTER POLICY accessory_categories_update ON public.accessory_categories
  USING ((SELECT app.bound_user_all_scope('assets.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('assets.manage'::text)));
ALTER POLICY accessory_items_insert ON public.accessory_items
  WITH CHECK ((SELECT app.bound_user_all_scope('assets.manage'::text)));
ALTER POLICY accessory_items_select ON public.accessory_items
  USING (((SELECT app.bound_user_all_scope('assets.view'::text)) OR (SELECT app.bound_user_all_scope('assets.manage'::text)) OR (EXISTS ( SELECT 1
   FROM public.accessory_assignments x
  WHERE ((x.tenant_id = accessory_items.tenant_id) AND (x.item_id = accessory_items.id) AND app.bound_user_is_employee(x.employee_id))))));
ALTER POLICY accessory_items_update ON public.accessory_items
  USING ((SELECT app.bound_user_all_scope('assets.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('assets.manage'::text)));
ALTER POLICY accessory_part_returns_insert ON public.accessory_part_returns
  WITH CHECK ((SELECT app.bound_user_all_scope('assets.manage'::text)));
ALTER POLICY accessory_part_returns_select ON public.accessory_part_returns
  USING (((SELECT app.bound_user_all_scope('assets.view'::text)) OR (SELECT app.bound_user_all_scope('assets.manage'::text)) OR (EXISTS ( SELECT 1
   FROM public.accessory_assignments x
  WHERE ((x.tenant_id = accessory_part_returns.tenant_id) AND (x.id = accessory_part_returns.assignment_id) AND app.bound_user_is_employee(x.employee_id))))));
ALTER POLICY announcement_reads_insert ON public.announcement_reads
  WITH CHECK (((user_id = (SELECT app.current_user_id())) AND (EXISTS ( SELECT 1
   FROM public.announcements a
  WHERE ((a.tenant_id = announcement_reads.tenant_id) AND (a.id = announcement_reads.announcement_id) AND (app.announcement_state(a.status, a.publish_at) = 'published'::text) AND app.bound_user_in_audience(a.audience_kind, a.branch_id, a.department_id))))));
ALTER POLICY announcement_reads_select ON public.announcement_reads
  USING (((user_id = (SELECT app.current_user_id())) OR (SELECT app.bound_user_all_scope('announcements.manage'::text))));
ALTER POLICY announcements_insert ON public.announcements
  WITH CHECK ((SELECT app.bound_user_all_scope('announcements.manage'::text)));
ALTER POLICY announcements_select ON public.announcements
  USING (((SELECT app.bound_user_all_scope('announcements.manage'::text)) OR ((app.announcement_state(status, publish_at) = 'published'::text) AND app.bound_user_in_audience(audience_kind, branch_id, department_id))));
ALTER POLICY announcements_update ON public.announcements
  USING ((SELECT app.bound_user_all_scope('announcements.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('announcements.manage'::text)));
ALTER POLICY appraisal_cycles_insert ON public.appraisal_cycles
  WITH CHECK ((SELECT app.bound_user_all_scope('appraisals.manage'::text)));
ALTER POLICY appraisal_cycles_update ON public.appraisal_cycles
  USING ((SELECT app.bound_user_all_scope('appraisals.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('appraisals.manage'::text)));
ALTER POLICY appraisal_nudges_insert ON public.appraisal_nudges
  WITH CHECK ((SELECT app.current_user_has_permission('appraisals.manage'::text)));
ALTER POLICY appraisal_nudges_select ON public.appraisal_nudges
  USING ((SELECT app.current_user_has_permission('appraisals.manage'::text)));
ALTER POLICY appraisal_reminder_runs_select ON public.appraisal_reminder_runs
  USING ((SELECT app.current_user_has_permission('appraisals.manage'::text)));
ALTER POLICY appraisal_settings_update ON public.appraisal_settings
  USING ((SELECT app.bound_user_all_scope('appraisals.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('appraisals.manage'::text)));
ALTER POLICY approval_delegations_insert ON public.approval_delegations
  WITH CHECK (((from_user_id = ( SELECT app.current_user_id() AS current_user_id)) AND ((SELECT app.current_user_has_permission('approvals.decide'::text)) OR (SELECT app.current_user_has_permission('leave.manage'::text)))));
ALTER POLICY approval_settings_update ON public.approval_settings
  USING (((SELECT app.bound_user_all_scope('organization.settings.manage'::text)) OR (SELECT app.bound_user_all_scope('leave.manage'::text))))
  WITH CHECK (((SELECT app.bound_user_all_scope('organization.settings.manage'::text)) OR (SELECT app.bound_user_all_scope('leave.manage'::text))));
ALTER POLICY asset_settings_select ON public.asset_settings
  USING (((SELECT app.bound_user_all_scope('assets.view'::text)) OR (SELECT app.bound_user_all_scope('assets.manage'::text))));
ALTER POLICY asset_settings_update ON public.asset_settings
  USING ((SELECT app.bound_user_all_scope('assets.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('assets.manage'::text)));
ALTER POLICY write_permission_update ON public.attendance_settings
  USING (( SELECT app.bound_user_all_scope('attendance.manage'::text) AS bound_user_all_scope))
  WITH CHECK ((( SELECT app.bound_user_all_scope('attendance.manage'::text) AS bound_user_all_scope) AND ((safeguards_confirmed_by IS NULL) OR (safeguards_confirmed_by = (SELECT app.current_user_id())))));
ALTER POLICY audit_containment_hidden ON public.audit_events
  USING (((entity_id IS NULL) OR (entity_id IS DISTINCT FROM (SELECT app.current_user_id())) OR (NOT (((action = 'account_action.requested'::text) AND ((details ->> 'action'::text) ~~ 'contain\_%'::text)) OR ((action = 'user.action_refused'::text) AND ((details ->> 'reason_code'::text) = 'no_eligible_approver'::text)) OR (action ~~ 'company\_suspension.%'::text)))));
ALTER POLICY audit_reader ON public.audit_events
  USING ((SELECT app.bound_user_all_scope('audit.view'::text)));
ALTER POLICY claim_settings_select ON public.claim_settings
  USING (((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text))));
ALTER POLICY claim_settings_update ON public.claim_settings
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY claim_types_insert ON public.claim_types
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY claim_types_update ON public.claim_types
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY client_scope_insert ON public.clients
  WITH CHECK ((SELECT app.bound_user_all_scope('projects.master.manage'::text)));
ALTER POLICY client_scope_update ON public.clients
  USING ((SELECT app.bound_user_all_scope('projects.master.manage'::text)));
ALTER POLICY email_sender_settings_select ON public.email_sender_settings
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY email_sender_settings_update ON public.email_sender_settings
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY email_test_sends_select ON public.email_test_sends
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY employee_certifications_delete ON public.employee_certifications
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_certifications_insert ON public.employee_certifications
  WITH CHECK ((((SELECT app.current_user_id()) IS NOT NULL) AND (created_by = (SELECT app.current_user_id())) AND (updated_by = (SELECT app.current_user_id())) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_certifications_select ON public.employee_certifications
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_certifications_update ON public.employee_certifications
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((updated_by = (SELECT app.current_user_id())));
ALTER POLICY employee_documents_insert ON public.employee_documents
  WITH CHECK (((uploaded_by = (SELECT app.current_user_id())) AND (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.documents.manage'::text, employee_id))));
ALTER POLICY employee_family_members_delete ON public.employee_family_members
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_family_members_insert ON public.employee_family_members
  WITH CHECK ((((SELECT app.current_user_id()) IS NOT NULL) AND (created_by = (SELECT app.current_user_id())) AND (updated_by = (SELECT app.current_user_id())) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_family_members_select ON public.employee_family_members
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_family_members_update ON public.employee_family_members
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((updated_by = (SELECT app.current_user_id())));
ALTER POLICY employee_loans_select ON public.employee_loans
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_reads_declarations())));
ALTER POLICY employee_loans_update ON public.employee_loans
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text))))
  WITH CHECK ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text))));
ALTER POLICY employee_nomination_filings_delete ON public.employee_nomination_filings
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nomination_filings_insert ON public.employee_nomination_filings
  WITH CHECK ((((SELECT app.current_user_id()) IS NOT NULL) AND (submitted_by = (SELECT app.current_user_id())) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nomination_filings_select ON public.employee_nomination_filings
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nomination_filings_update ON public.employee_nomination_filings
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((((verified_by IS NULL) AND (submitted_by = (SELECT app.current_user_id()))) OR ((verified_by = (SELECT app.current_user_id())) AND (NOT app.bound_user_is_employee(employee_id)) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nominations_delete ON public.employee_nominations
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nominations_insert ON public.employee_nominations
  WITH CHECK ((((SELECT app.current_user_id()) IS NOT NULL) AND (created_by = (SELECT app.current_user_id())) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nominations_select ON public.employee_nominations
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_passports_delete ON public.employee_passports
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_passports_insert ON public.employee_passports
  WITH CHECK ((((SELECT app.current_user_id()) IS NOT NULL) AND (created_by = (SELECT app.current_user_id())) AND (updated_by = (SELECT app.current_user_id())) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_passports_select ON public.employee_passports
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_passports_update ON public.employee_passports
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((updated_by = (SELECT app.current_user_id())));
ALTER POLICY employee_previous_employment_delete ON public.employee_previous_employment
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)));
ALTER POLICY employee_previous_employment_insert ON public.employee_previous_employment
  WITH CHECK ((((SELECT app.current_user_id()) IS NOT NULL) AND (created_by = (SELECT app.current_user_id())) AND (updated_by = (SELECT app.current_user_id())) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)));
ALTER POLICY employee_previous_employment_select ON public.employee_previous_employment
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_previous_employment_update ON public.employee_previous_employment
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)))
  WITH CHECK ((updated_by = (SELECT app.current_user_id())));
ALTER POLICY employee_qualifications_delete ON public.employee_qualifications
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)));
ALTER POLICY employee_qualifications_insert ON public.employee_qualifications
  WITH CHECK ((((SELECT app.current_user_id()) IS NOT NULL) AND (created_by = (SELECT app.current_user_id())) AND (updated_by = (SELECT app.current_user_id())) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)));
ALTER POLICY employee_qualifications_select ON public.employee_qualifications
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_qualifications_update ON public.employee_qualifications
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)))
  WITH CHECK ((updated_by = (SELECT app.current_user_id())));
ALTER POLICY employee_record_settings_update ON public.employee_record_settings
  USING ((SELECT app.bound_user_all_scope('employees.records.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('employees.records.manage'::text)));
ALTER POLICY employee_salaries_insert ON public.employee_salaries
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY employee_salaries_select ON public.employee_salaries
  USING (((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR app.bound_user_is_employee(employee_id)));
ALTER POLICY employee_salary_lines_insert ON public.employee_salary_lines
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) AND (EXISTS ( SELECT 1
   FROM public.employee_salaries s
  WHERE ((s.tenant_id = employee_salary_lines.tenant_id) AND (s.id = employee_salary_lines.salary_id) AND (NOT app.bound_user_is_employee(s.employee_id)))))));
ALTER POLICY employee_salary_lines_select ON public.employee_salary_lines
  USING (((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (EXISTS ( SELECT 1
   FROM public.employee_salaries s
  WHERE ((s.tenant_id = employee_salary_lines.tenant_id) AND (s.id = employee_salary_lines.salary_id) AND app.bound_user_is_employee(s.employee_id))))));
ALTER POLICY employee_skills_delete ON public.employee_skills
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_skills_insert ON public.employee_skills
  WITH CHECK ((((SELECT app.current_user_id()) IS NOT NULL) AND (created_by = (SELECT app.current_user_id())) AND (updated_by = (SELECT app.current_user_id())) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_skills_select ON public.employee_skills
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_skills_update ON public.employee_skills
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((updated_by = (SELECT app.current_user_id())));
ALTER POLICY employee_visas_delete ON public.employee_visas
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_visas_insert ON public.employee_visas
  WITH CHECK ((((SELECT app.current_user_id()) IS NOT NULL) AND (created_by = (SELECT app.current_user_id())) AND (updated_by = (SELECT app.current_user_id())) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_visas_select ON public.employee_visas
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_visas_update ON public.employee_visas
  USING ((((SELECT app.current_user_id()) IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((updated_by = (SELECT app.current_user_id())));
ALTER POLICY erasure_requests_insert ON public.erasure_requests
  WITH CHECK ((SELECT app.bound_user_all_scope('employees.erasure.manage'::text)));
ALTER POLICY erasure_requests_select ON public.erasure_requests
  USING ((SELECT app.bound_user_all_scope('employees.erasure.manage'::text)));
ALTER POLICY erasure_requests_update ON public.erasure_requests
  USING ((SELECT app.bound_user_all_scope('employees.erasure.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('employees.erasure.manage'::text)));
ALTER POLICY exit_cases_select ON public.exit_cases
  USING ((( SELECT app.bound_user_all_scope('exits.manage'::text) AS bound_user_all_scope) OR ((employee_id IN ( SELECT app.bound_user_covered_employees('exits.manage'::text) AS bound_user_covered_employees)) OR (employee_id IN ( SELECT app.bound_user_employees() AS bound_user_employees)) OR (employee_id IN ( SELECT app.bound_user_reports() AS bound_user_reports)) OR app.bound_user_approves(approval_request_id) OR ((confirmed_at IS NOT NULL) AND ((employee_id IN ( SELECT app.bound_user_covered_employees('exits.clear.it'::text) AS bound_user_covered_employees)) OR (employee_id IN ( SELECT app.bound_user_covered_employees('exits.clear.finance'::text) AS bound_user_covered_employees)) OR (SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text)))))));
ALTER POLICY exit_settings_insert ON public.exit_settings
  WITH CHECK ((SELECT app.bound_user_all_scope('exits.manage'::text)));
ALTER POLICY exit_settings_update ON public.exit_settings
  USING ((SELECT app.bound_user_all_scope('exits.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('exits.manage'::text)));
ALTER POLICY files_insert ON public.files
  WITH CHECK ((uploaded_by_user_id = (SELECT app.current_user_id())));
ALTER POLICY files_select ON public.files
  USING (((uploaded_by_user_id = (SELECT app.current_user_id())) OR app.bound_user_reads_file(purpose, id)));
ALTER POLICY files_update ON public.files
  USING ((uploaded_by_user_id = (SELECT app.current_user_id())))
  WITH CHECK ((uploaded_by_user_id = (SELECT app.current_user_id())));
ALTER POLICY grade_ctc_bands_delete ON public.grade_ctc_bands
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY grade_ctc_bands_insert ON public.grade_ctc_bands
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY grade_ctc_bands_select ON public.grade_ctc_bands
  USING (((SELECT app.bound_user_all_scope('payroll.salary.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.settings.manage'::text))));
ALTER POLICY grade_ctc_bands_update ON public.grade_ctc_bands
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY helpdesk_messages_insert ON public.helpdesk_messages
  WITH CHECK (((author_user_id = (SELECT app.current_user_id())) AND (EXISTS ( SELECT 1
   FROM public.helpdesk_tickets t
  WHERE ((t.tenant_id = helpdesk_messages.tenant_id) AND (t.id = helpdesk_messages.ticket_id))))));
ALTER POLICY helpdesk_messages_note_insert ON public.helpdesk_messages
  WITH CHECK (((kind <> 'note'::text) OR (EXISTS ( SELECT 1
   FROM public.helpdesk_tickets t
  WHERE ((t.tenant_id = helpdesk_messages.tenant_id) AND (t.id = helpdesk_messages.ticket_id) AND (t.requester_user_id IS DISTINCT FROM (SELECT app.current_user_id())) AND app.bound_user_handles_ticket(t.category, t.branch_id))))));
ALTER POLICY helpdesk_messages_note_select ON public.helpdesk_messages
  USING (((kind <> 'note'::text) OR (EXISTS ( SELECT 1
   FROM public.helpdesk_tickets t
  WHERE ((t.tenant_id = helpdesk_messages.tenant_id) AND (t.id = helpdesk_messages.ticket_id) AND (t.requester_user_id IS DISTINCT FROM (SELECT app.current_user_id())) AND app.bound_user_handles_ticket(t.category, t.branch_id))))));
ALTER POLICY helpdesk_settings_insert ON public.helpdesk_settings
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY helpdesk_settings_update ON public.helpdesk_settings
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY helpdesk_ticket_files_insert ON public.helpdesk_ticket_files
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.helpdesk_tickets t
  WHERE ((t.tenant_id = helpdesk_ticket_files.tenant_id) AND (t.id = helpdesk_ticket_files.ticket_id) AND ((t.requester_user_id = (SELECT app.current_user_id())) OR app.bound_user_handles_ticket(t.category, t.branch_id))))));
ALTER POLICY helpdesk_ticket_ratings_select ON public.helpdesk_ticket_ratings
  USING ((EXISTS ( SELECT 1
   FROM public.helpdesk_tickets t
  WHERE ((t.tenant_id = helpdesk_ticket_ratings.tenant_id) AND (t.id = helpdesk_ticket_ratings.ticket_id) AND ((t.requester_user_id = (SELECT app.current_user_id())) OR app.bound_user_handles_ticket(t.category, t.branch_id))))));
ALTER POLICY helpdesk_tickets_insert ON public.helpdesk_tickets
  WITH CHECK ((requester_user_id = (SELECT app.current_user_id())));
ALTER POLICY helpdesk_tickets_select ON public.helpdesk_tickets
  USING (((requester_user_id = (SELECT app.current_user_id())) OR app.bound_user_handles_ticket(category, branch_id)));
ALTER POLICY helpdesk_tickets_update ON public.helpdesk_tickets
  USING (((requester_user_id = (SELECT app.current_user_id())) OR app.bound_user_handles_ticket(category, branch_id)))
  WITH CHECK (((requester_user_id = (SELECT app.current_user_id())) OR app.bound_user_handles_ticket(category, branch_id)));
ALTER POLICY leave_policy_settings_update ON public.leave_policy_settings
  USING ((SELECT app.bound_user_all_scope('leave.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('leave.manage'::text)));
ALTER POLICY leave_settings_update ON public.leave_settings
  USING ((SELECT app.bound_user_all_scope('leave.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('leave.manage'::text)));
ALTER POLICY leave_types_insert ON public.leave_types
  WITH CHECK ((SELECT app.bound_user_all_scope('leave.manage'::text)));
ALTER POLICY leave_types_update ON public.leave_types
  USING ((SELECT app.bound_user_all_scope('leave.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('leave.manage'::text)));
ALTER POLICY leave_year_closing_lines_insert ON public.leave_year_closing_lines
  WITH CHECK ((SELECT app.bound_user_all_scope('leave.manage'::text)));
ALTER POLICY leave_year_closings_insert ON public.leave_year_closings
  WITH CHECK (((SELECT app.bound_user_all_scope('leave.manage'::text)) AND (closed_by = ( SELECT app.current_user_id() AS current_user_id))));
ALTER POLICY legal_texts_update ON public.legal_texts
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY loan_perquisite_terms_insert ON public.loan_perquisite_terms
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY loan_perquisite_terms_select ON public.loan_perquisite_terms
  USING (((SELECT app.bound_user_reads_declarations()) OR (EXISTS ( SELECT 1
   FROM public.employee_loans l
  WHERE ((l.tenant_id = loan_perquisite_terms.tenant_id) AND (l.id = loan_perquisite_terms.loan_id) AND app.bound_user_is_employee(l.employee_id))))));
ALTER POLICY loan_perquisite_terms_update ON public.loan_perquisite_terms
  USING ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY loan_settings_select ON public.loan_settings
  USING (((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text))));
ALTER POLICY loan_settings_update ON public.loan_settings
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY notification_settings_insert ON public.notification_settings
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY notification_settings_select ON public.notification_settings
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY notification_settings_update ON public.notification_settings
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY notification_templates_insert ON public.notification_templates
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY notification_templates_select ON public.notification_templates
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY notification_templates_update ON public.notification_templates
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY onboarding_templates_delete ON public.onboarding_checklist_templates
  USING ((SELECT app.bound_user_all_scope('onboarding.manage'::text)));
ALTER POLICY onboarding_templates_insert ON public.onboarding_checklist_templates
  WITH CHECK ((SELECT app.bound_user_all_scope('onboarding.manage'::text)));
ALTER POLICY onboarding_offers_select ON public.onboarding_offers
  USING (((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text)) OR (EXISTS ( SELECT 1
   FROM public.onboardings o
  WHERE ((o.tenant_id = onboarding_offers.tenant_id) AND (o.id = onboarding_offers.onboarding_id) AND app.bound_user_covers_joiner('onboarding.manage'::text, o.employee_id))))));
ALTER POLICY onboarding_settings_insert ON public.onboarding_settings
  WITH CHECK ((SELECT app.bound_user_all_scope('onboarding.manage'::text)));
ALTER POLICY onboarding_settings_update ON public.onboarding_settings
  USING ((SELECT app.bound_user_all_scope('onboarding.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('onboarding.manage'::text)));
ALTER POLICY organization_legal_details_select ON public.organization_legal_details
  USING (((SELECT app.current_user_has_permission('organization.settings.view'::text)) OR (SELECT app.current_user_has_permission('organization.settings.manage'::text))));
ALTER POLICY organization_legal_details_update ON public.organization_legal_details
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY overtime_approvals_select ON public.overtime_approvals
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_covers_employee('attendance.view'::text, employee_id) OR app.bound_user_covers_employee('attendance.manage'::text, employee_id) OR (SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY payroll_bank_advice_payments_insert ON public.payroll_bank_advice_payments
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (EXISTS ( SELECT 1
   FROM public.payroll_bank_advices a
  WHERE ((a.tenant_id = payroll_bank_advice_payments.tenant_id) AND (a.id = payroll_bank_advice_payments.advice_id) AND (a.created_at = now()))))));
ALTER POLICY payroll_bank_advice_payments_select ON public.payroll_bank_advice_payments
  USING ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_bank_advices_insert ON public.payroll_bank_advices
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (EXISTS ( SELECT 1
   FROM public.payroll_runs r
  WHERE ((r.tenant_id = payroll_bank_advices.tenant_id) AND (r.id = payroll_bank_advices.run_id) AND (r.status = ANY (ARRAY['approved'::text, 'disbursed'::text])))))));
ALTER POLICY payroll_bank_advices_select ON public.payroll_bank_advices
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY payroll_hold_releases_insert ON public.payroll_hold_releases
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.runs.approve'::text)) AND (NOT app.bound_user_is_employee(employee_id)) AND (EXISTS ( SELECT 1
   FROM (public.payroll_run_lines l
     JOIN public.payroll_runs r ON (((r.tenant_id = l.tenant_id) AND (r.id = l.run_id))))
  WHERE ((l.tenant_id = payroll_hold_releases.tenant_id) AND (l.run_id = payroll_hold_releases.run_id) AND (l.employee_id = payroll_hold_releases.employee_id) AND l.held AND (l.net > (0)::numeric) AND (r.status = ANY (ARRAY['approved'::text, 'disbursed'::text])) AND (r.computed_by IS DISTINCT FROM (SELECT app.current_user_id()))))) AND app.payroll_release_has_bank(employee_id)));
ALTER POLICY payroll_hold_releases_select ON public.payroll_hold_releases
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY payroll_run_arrears_delete ON public.payroll_run_arrears
  USING ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_arrears_insert ON public.payroll_run_arrears
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_arrears_select ON public.payroll_run_arrears
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY payroll_run_claim_payments_insert ON public.payroll_run_claim_payments
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_claim_payments_select ON public.payroll_run_claim_payments
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text)) OR (SELECT app.bound_user_reads_declarations()) OR (app.bound_user_is_employee(employee_id) AND (EXISTS ( SELECT 1
   FROM public.payroll_runs p
  WHERE ((p.tenant_id = payroll_run_claim_payments.tenant_id) AND (p.id = payroll_run_claim_payments.run_id) AND (p.status = 'disbursed'::text)))))));
ALTER POLICY payroll_run_holds_delete ON public.payroll_run_holds
  USING (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_holds_insert ON public.payroll_run_holds
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_holds_select ON public.payroll_run_holds
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY payroll_run_leave_adjustments_delete ON public.payroll_run_leave_adjustments
  USING ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_leave_adjustments_insert ON public.payroll_run_leave_adjustments
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_leave_adjustments_select ON public.payroll_run_leave_adjustments
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY payroll_run_leave_encashments_delete ON public.payroll_run_leave_encashments
  USING ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_leave_encashments_insert ON public.payroll_run_leave_encashments
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_leave_encashments_select ON public.payroll_run_leave_encashments
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY payroll_run_line_items_delete ON public.payroll_run_line_items
  USING ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_line_items_insert ON public.payroll_run_line_items
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_line_items_select ON public.payroll_run_line_items
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text)) OR (EXISTS ( SELECT 1
   FROM (public.payroll_run_lines l
     JOIN public.payroll_runs p ON (((p.tenant_id = l.tenant_id) AND (p.id = l.run_id))))
  WHERE ((l.tenant_id = payroll_run_line_items.tenant_id) AND (l.id = payroll_run_line_items.line_id) AND (p.status = 'disbursed'::text) AND app.bound_user_is_employee(l.employee_id))))));
ALTER POLICY payroll_run_line_salaries_delete ON public.payroll_run_line_salaries
  USING ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_line_salaries_insert ON public.payroll_run_line_salaries
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_line_salaries_select ON public.payroll_run_line_salaries
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text)) OR (EXISTS ( SELECT 1
   FROM (public.payroll_run_lines l
     JOIN public.payroll_runs p ON (((p.tenant_id = l.tenant_id) AND (p.id = l.run_id))))
  WHERE ((l.tenant_id = payroll_run_line_salaries.tenant_id) AND (l.id = payroll_run_line_salaries.line_id) AND (p.status = 'disbursed'::text) AND app.bound_user_is_employee(l.employee_id))))));
ALTER POLICY payroll_run_lines_delete ON public.payroll_run_lines
  USING ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_lines_insert ON public.payroll_run_lines
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_lines_select ON public.payroll_run_lines
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text)) OR (app.bound_user_is_employee(employee_id) AND (EXISTS ( SELECT 1
   FROM public.payroll_runs p
  WHERE ((p.tenant_id = payroll_run_lines.tenant_id) AND (p.id = payroll_run_lines.run_id) AND (p.status = 'disbursed'::text)))))));
ALTER POLICY payroll_run_loan_recoveries_insert ON public.payroll_run_loan_recoveries
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_loan_recoveries_select ON public.payroll_run_loan_recoveries
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text)) OR (SELECT app.bound_user_reads_declarations()) OR (app.bound_user_is_employee(employee_id) AND (EXISTS ( SELECT 1
   FROM public.payroll_runs p
  WHERE ((p.tenant_id = payroll_run_loan_recoveries.tenant_id) AND (p.id = payroll_run_loan_recoveries.run_id) AND (p.status = 'disbursed'::text)))))));
ALTER POLICY payroll_run_lop_delete ON public.payroll_run_lop
  USING (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_lop_insert ON public.payroll_run_lop
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_lop_select ON public.payroll_run_lop
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY payroll_run_lop_update ON public.payroll_run_lop
  USING (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))))
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_unlocks_insert ON public.payroll_run_unlocks
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_run_unlocks_select ON public.payroll_run_unlocks
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY payroll_run_unlocks_update ON public.payroll_run_unlocks
  USING (((SELECT app.bound_user_all_scope('payroll.runs.approve'::text)) AND (requested_by IS DISTINCT FROM (SELECT app.current_user_id()))))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_run_variable_delete ON public.payroll_run_variable
  USING (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_variable_insert ON public.payroll_run_variable
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_variable_select ON public.payroll_run_variable
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY payroll_runs_insert ON public.payroll_runs
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (status = 'draft'::text)));
ALTER POLICY payroll_runs_select ON public.payroll_runs
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text)) OR ((status = 'disbursed'::text) AND app.bound_user_paid_in(id))));
ALTER POLICY payroll_runs_update ON public.payroll_runs
  USING (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))))
  WITH CHECK (
CASE
    WHEN (status = 'approved'::text) THEN (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))
    ELSE (SELECT app.bound_user_all_scope('payroll.runs.manage'::text))
END);
ALTER POLICY payroll_settings_insert ON public.payroll_settings
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY payroll_settings_select ON public.payroll_settings
  USING (((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text))));
ALTER POLICY payroll_settings_update ON public.payroll_settings
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY payroll_ytd_openings_insert ON public.payroll_ytd_openings
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id)) AND (created_by = (SELECT app.current_user_id()))));
ALTER POLICY payroll_ytd_openings_select ON public.payroll_ytd_openings
  USING (((SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY policy_acknowledgements_select ON public.policy_acknowledgements
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('policies.manage'::text))));
ALTER POLICY policy_document_versions_insert ON public.policy_document_versions
  WITH CHECK ((SELECT app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_document_versions_select ON public.policy_document_versions
  USING (((SELECT app.bound_user_all_scope('policies.manage'::text)) OR (EXISTS ( SELECT 1
   FROM public.policy_documents d
  WHERE ((d.tenant_id = policy_document_versions.tenant_id) AND (d.id = policy_document_versions.document_id))))));
ALTER POLICY policy_documents_insert ON public.policy_documents
  WITH CHECK ((SELECT app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_documents_select ON public.policy_documents
  USING (((NOT archived) OR (SELECT app.bound_user_all_scope('policies.manage'::text))));
ALTER POLICY policy_documents_update ON public.policy_documents
  USING ((SELECT app.bound_user_all_scope('policies.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_draft_chapters_all ON public.policy_draft_chapters
  USING ((SELECT app.bound_user_all_scope('policies.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_reminder_runs_select ON public.policy_reminder_runs
  USING ((SELECT app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_reminders_insert ON public.policy_reminders
  WITH CHECK ((SELECT app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_reminders_select ON public.policy_reminders
  USING ((SELECT app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_settings_update ON public.policy_settings
  USING ((SELECT app.bound_user_all_scope('policies.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_version_chapters_insert ON public.policy_version_chapters
  WITH CHECK ((SELECT app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_version_drafts_all ON public.policy_version_drafts
  USING ((SELECT app.bound_user_all_scope('policies.manage'::text)))
  WITH CHECK (((SELECT app.bound_user_all_scope('policies.manage'::text)) AND (updated_by = (SELECT app.current_user_id()))));
ALTER POLICY rate_scope_insert ON public.project_assignment_rates
  WITH CHECK ((SELECT app.bound_user_all_scope('projects.billing.manage'::text)));
ALTER POLICY rate_scope_select ON public.project_assignment_rates
  USING (((SELECT app.bound_user_all_scope('projects.billing.view'::text)) OR (SELECT app.bound_user_all_scope('projects.billing.manage'::text))));
ALTER POLICY rate_scope_update ON public.project_assignment_rates
  USING ((SELECT app.bound_user_all_scope('projects.billing.manage'::text)));
ALTER POLICY project_settings_insert ON public.project_settings
  WITH CHECK ((SELECT app.bound_user_all_scope('projects.master.manage'::text)));
ALTER POLICY project_settings_update ON public.project_settings
  USING ((SELECT app.bound_user_all_scope('projects.master.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('projects.master.manage'::text)));
ALTER POLICY reimbursement_claim_files_select ON public.reimbursement_claim_files
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (EXISTS ( SELECT 1
   FROM public.reimbursement_claims c
  WHERE ((c.tenant_id = reimbursement_claim_files.tenant_id) AND (c.id = reimbursement_claim_files.claim_id) AND (c.approval_request_id IS NOT NULL) AND app.bound_user_approves(c.approval_request_id))))));
ALTER POLICY reimbursement_claims_select ON public.reimbursement_claims
  USING ((app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR (SELECT app.bound_user_reads_declarations())));
ALTER POLICY reimbursement_claims_update ON public.reimbursement_claims
  USING ((app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text))))
  WITH CHECK ((app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text))));
ALTER POLICY retention_runs_select ON public.retention_runs
  USING (((SELECT app.bound_user_all_scope('organization.settings.view'::text)) OR (SELECT app.bound_user_all_scope('organization.settings.manage'::text))));
ALTER POLICY retention_settings_update ON public.retention_settings
  USING ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY salary_components_insert ON public.salary_components
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY salary_components_select ON public.salary_components
  USING (((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (EXISTS ( SELECT 1
   FROM (public.employee_salary_lines l
     JOIN public.employee_salaries s ON (((s.tenant_id = l.tenant_id) AND (s.id = l.salary_id))))
  WHERE ((l.tenant_id = salary_components.tenant_id) AND (l.component_id = salary_components.id) AND app.bound_user_is_employee(s.employee_id))))));
ALTER POLICY salary_components_update ON public.salary_components
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY salary_structure_lines_delete ON public.salary_structure_lines
  USING ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY salary_structure_lines_insert ON public.salary_structure_lines
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY salary_structure_lines_select ON public.salary_structure_lines
  USING (((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.settings.manage'::text))));
ALTER POLICY salary_structure_lines_update ON public.salary_structure_lines
  USING ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY salary_structures_insert ON public.salary_structures
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY salary_structures_select ON public.salary_structures
  USING (((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.settings.manage'::text)) OR (EXISTS ( SELECT 1
   FROM public.employee_salaries s
  WHERE ((s.tenant_id = salary_structures.tenant_id) AND (s.structure_id = salary_structures.id) AND app.bound_user_is_employee(s.employee_id))))));
ALTER POLICY salary_structures_update ON public.salary_structures
  USING ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY saved_reports_delete ON public.saved_reports
  USING (((owner_user_id = (SELECT app.current_user_id())) AND (SELECT app.current_user_has_permission('reports.view'::text))));
ALTER POLICY saved_reports_insert ON public.saved_reports
  WITH CHECK (((owner_user_id = (SELECT app.current_user_id())) AND (SELECT app.current_user_has_permission('reports.view'::text))));
ALTER POLICY saved_reports_select ON public.saved_reports
  USING (((SELECT app.current_user_has_permission('reports.view'::text)) AND ((owner_user_id = (SELECT app.current_user_id())) OR app.bound_user_holds_report_share(id))));
ALTER POLICY saved_reports_update ON public.saved_reports
  USING (((owner_user_id = (SELECT app.current_user_id())) AND (SELECT app.current_user_has_permission('reports.view'::text))))
  WITH CHECK ((owner_user_id = (SELECT app.current_user_id())));
ALTER POLICY settlement_lines_insert ON public.settlement_lines
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY settlements_delete ON public.settlements
  USING ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY settlements_insert ON public.settlements
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY staffing_requests_insert ON public.staffing_requests
  WITH CHECK (((requested_by_user_id = (SELECT app.current_user_id())) AND (project_id IN ( SELECT app.bound_user_managed_projects() AS bound_user_managed_projects))));
ALTER POLICY staffing_requests_select ON public.staffing_requests
  USING (((requested_by_user_id = (SELECT app.current_user_id())) OR app.bound_user_covers_project('projects.assignments.manage'::text, ( SELECT p.manager_employee_id
   FROM public.projects p
  WHERE ((p.tenant_id = staffing_requests.tenant_id) AND (p.id = staffing_requests.project_id))))));
ALTER POLICY statutory_output_settings_select ON public.statutory_output_settings
  USING (((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.manage'::text)) OR (SELECT app.bound_user_all_scope('payroll.runs.approve'::text))));
ALTER POLICY statutory_output_settings_update ON public.statutory_output_settings
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY tax_declaration_changes_insert ON public.tax_declaration_changes
  WITH CHECK (((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY tax_declaration_changes_select ON public.tax_declaration_changes
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_reads_declarations())));
ALTER POLICY tax_declaration_submissions_select ON public.tax_declaration_submissions
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_reads_declarations())));
ALTER POLICY tax_declaration_windows_update ON public.tax_declaration_windows
  USING ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY tax_declaration_windows_write ON public.tax_declaration_windows
  WITH CHECK ((SELECT app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY tax_declarations_insert ON public.tax_declarations
  WITH CHECK ((app.bound_user_is_employee(employee_id) OR ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id)))));
ALTER POLICY tax_declarations_select ON public.tax_declarations
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_reads_declarations())));
ALTER POLICY tax_declarations_update ON public.tax_declarations
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text))))
  WITH CHECK ((app.bound_user_is_employee(employee_id) OR ((SELECT app.bound_user_all_scope('payroll.salary.manage'::text)) AND (NOT app.bound_user_is_employee(employee_id)))));
ALTER POLICY tax_proof_events_select ON public.tax_proof_events
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text))));
ALTER POLICY tax_proof_files_select ON public.tax_proof_files
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.salary.view'::text)) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text))));
ALTER POLICY tax_proof_reminders_insert ON public.tax_proof_reminders
  WITH CHECK (((sent_by = (SELECT app.current_user_id())) AND (SELECT app.bound_user_all_scope('payroll.salary.manage'::text))));
ALTER POLICY tax_proof_reminders_select ON public.tax_proof_reminders
  USING ((SELECT app.bound_user_reads_declarations()));
ALTER POLICY tax_proofs_select ON public.tax_proofs
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_reads_declarations())));
ALTER POLICY tax_proofs_update ON public.tax_proofs
  USING ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text))))
  WITH CHECK ((app.bound_user_is_employee(employee_id) OR (SELECT app.bound_user_all_scope('payroll.salary.manage'::text))));
ALTER POLICY timesheet_settings_update ON public.timesheet_settings
  USING ((SELECT app.bound_user_all_scope('timesheets.settings.manage'::text)))
  WITH CHECK ((SELECT app.bound_user_all_scope('timesheets.settings.manage'::text)));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00255 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER POLICY aadhaar_settings_update ON public.aadhaar_settings
  USING (app.bound_user_all_scope('employees.records.manage'::text))
  WITH CHECK (app.bound_user_all_scope('employees.records.manage'::text));
ALTER POLICY accessory_assignments_insert ON public.accessory_assignments
  WITH CHECK ((app.bound_user_all_scope('assets.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY accessory_assignments_select ON public.accessory_assignments
  USING ((app.bound_user_all_scope('assets.view'::text) OR app.bound_user_all_scope('assets.manage'::text) OR app.bound_user_is_employee(employee_id)));
ALTER POLICY accessory_assignments_update ON public.accessory_assignments
  USING ((app.bound_user_all_scope('assets.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))))
  WITH CHECK ((app.bound_user_all_scope('assets.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY accessory_categories_insert ON public.accessory_categories
  WITH CHECK (app.bound_user_all_scope('assets.manage'::text));
ALTER POLICY accessory_categories_update ON public.accessory_categories
  USING (app.bound_user_all_scope('assets.manage'::text))
  WITH CHECK (app.bound_user_all_scope('assets.manage'::text));
ALTER POLICY accessory_items_insert ON public.accessory_items
  WITH CHECK (app.bound_user_all_scope('assets.manage'::text));
ALTER POLICY accessory_items_select ON public.accessory_items
  USING ((app.bound_user_all_scope('assets.view'::text) OR app.bound_user_all_scope('assets.manage'::text) OR (EXISTS ( SELECT 1
   FROM public.accessory_assignments x
  WHERE ((x.tenant_id = accessory_items.tenant_id) AND (x.item_id = accessory_items.id) AND app.bound_user_is_employee(x.employee_id))))));
ALTER POLICY accessory_items_update ON public.accessory_items
  USING (app.bound_user_all_scope('assets.manage'::text))
  WITH CHECK (app.bound_user_all_scope('assets.manage'::text));
ALTER POLICY accessory_part_returns_insert ON public.accessory_part_returns
  WITH CHECK (app.bound_user_all_scope('assets.manage'::text));
ALTER POLICY accessory_part_returns_select ON public.accessory_part_returns
  USING ((app.bound_user_all_scope('assets.view'::text) OR app.bound_user_all_scope('assets.manage'::text) OR (EXISTS ( SELECT 1
   FROM public.accessory_assignments x
  WHERE ((x.tenant_id = accessory_part_returns.tenant_id) AND (x.id = accessory_part_returns.assignment_id) AND app.bound_user_is_employee(x.employee_id))))));
ALTER POLICY announcement_reads_insert ON public.announcement_reads
  WITH CHECK (((user_id = app.current_user_id()) AND (EXISTS ( SELECT 1
   FROM public.announcements a
  WHERE ((a.tenant_id = announcement_reads.tenant_id) AND (a.id = announcement_reads.announcement_id) AND (app.announcement_state(a.status, a.publish_at) = 'published'::text) AND app.bound_user_in_audience(a.audience_kind, a.branch_id, a.department_id))))));
ALTER POLICY announcement_reads_select ON public.announcement_reads
  USING (((user_id = app.current_user_id()) OR app.bound_user_all_scope('announcements.manage'::text)));
ALTER POLICY announcements_insert ON public.announcements
  WITH CHECK (app.bound_user_all_scope('announcements.manage'::text));
ALTER POLICY announcements_select ON public.announcements
  USING ((app.bound_user_all_scope('announcements.manage'::text) OR ((app.announcement_state(status, publish_at) = 'published'::text) AND app.bound_user_in_audience(audience_kind, branch_id, department_id))));
ALTER POLICY announcements_update ON public.announcements
  USING (app.bound_user_all_scope('announcements.manage'::text))
  WITH CHECK (app.bound_user_all_scope('announcements.manage'::text));
ALTER POLICY appraisal_cycles_insert ON public.appraisal_cycles
  WITH CHECK (app.bound_user_all_scope('appraisals.manage'::text));
ALTER POLICY appraisal_cycles_update ON public.appraisal_cycles
  USING (app.bound_user_all_scope('appraisals.manage'::text))
  WITH CHECK (app.bound_user_all_scope('appraisals.manage'::text));
ALTER POLICY appraisal_nudges_insert ON public.appraisal_nudges
  WITH CHECK (app.current_user_has_permission('appraisals.manage'::text));
ALTER POLICY appraisal_nudges_select ON public.appraisal_nudges
  USING (app.current_user_has_permission('appraisals.manage'::text));
ALTER POLICY appraisal_reminder_runs_select ON public.appraisal_reminder_runs
  USING (app.current_user_has_permission('appraisals.manage'::text));
ALTER POLICY appraisal_settings_update ON public.appraisal_settings
  USING (app.bound_user_all_scope('appraisals.manage'::text))
  WITH CHECK (app.bound_user_all_scope('appraisals.manage'::text));
ALTER POLICY approval_delegations_insert ON public.approval_delegations
  WITH CHECK (((from_user_id = ( SELECT app.current_user_id() AS current_user_id)) AND (app.current_user_has_permission('approvals.decide'::text) OR app.current_user_has_permission('leave.manage'::text))));
ALTER POLICY approval_settings_update ON public.approval_settings
  USING ((app.bound_user_all_scope('organization.settings.manage'::text) OR app.bound_user_all_scope('leave.manage'::text)))
  WITH CHECK ((app.bound_user_all_scope('organization.settings.manage'::text) OR app.bound_user_all_scope('leave.manage'::text)));
ALTER POLICY asset_settings_select ON public.asset_settings
  USING ((app.bound_user_all_scope('assets.view'::text) OR app.bound_user_all_scope('assets.manage'::text)));
ALTER POLICY asset_settings_update ON public.asset_settings
  USING (app.bound_user_all_scope('assets.manage'::text))
  WITH CHECK (app.bound_user_all_scope('assets.manage'::text));
ALTER POLICY write_permission_update ON public.attendance_settings
  USING (( SELECT app.bound_user_all_scope('attendance.manage'::text) AS bound_user_all_scope))
  WITH CHECK ((( SELECT app.bound_user_all_scope('attendance.manage'::text) AS bound_user_all_scope) AND ((safeguards_confirmed_by IS NULL) OR (safeguards_confirmed_by = app.current_user_id()))));
ALTER POLICY audit_containment_hidden ON public.audit_events
  USING (((entity_id IS NULL) OR (entity_id IS DISTINCT FROM app.current_user_id()) OR (NOT (((action = 'account_action.requested'::text) AND ((details ->> 'action'::text) ~~ 'contain\_%'::text)) OR ((action = 'user.action_refused'::text) AND ((details ->> 'reason_code'::text) = 'no_eligible_approver'::text)) OR (action ~~ 'company\_suspension.%'::text)))));
ALTER POLICY audit_reader ON public.audit_events
  USING (app.bound_user_all_scope('audit.view'::text));
ALTER POLICY claim_settings_select ON public.claim_settings
  USING ((app.bound_user_all_scope('payroll.settings.manage'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text)));
ALTER POLICY claim_settings_update ON public.claim_settings
  USING (app.bound_user_all_scope('payroll.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY claim_types_insert ON public.claim_types
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY claim_types_update ON public.claim_types
  USING (app.bound_user_all_scope('payroll.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY client_scope_insert ON public.clients
  WITH CHECK (app.bound_user_all_scope('projects.master.manage'::text));
ALTER POLICY client_scope_update ON public.clients
  USING (app.bound_user_all_scope('projects.master.manage'::text));
ALTER POLICY email_sender_settings_select ON public.email_sender_settings
  USING (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY email_sender_settings_update ON public.email_sender_settings
  USING (app.bound_user_all_scope('organization.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY email_test_sends_select ON public.email_test_sends
  USING (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY employee_certifications_delete ON public.employee_certifications
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_certifications_insert ON public.employee_certifications
  WITH CHECK (((app.current_user_id() IS NOT NULL) AND (created_by = app.current_user_id()) AND (updated_by = app.current_user_id()) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_certifications_select ON public.employee_certifications
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_certifications_update ON public.employee_certifications
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((updated_by = app.current_user_id()));
ALTER POLICY employee_documents_insert ON public.employee_documents
  WITH CHECK (((uploaded_by = app.current_user_id()) AND (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.documents.manage'::text, employee_id))));
ALTER POLICY employee_family_members_delete ON public.employee_family_members
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_family_members_insert ON public.employee_family_members
  WITH CHECK (((app.current_user_id() IS NOT NULL) AND (created_by = app.current_user_id()) AND (updated_by = app.current_user_id()) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_family_members_select ON public.employee_family_members
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_family_members_update ON public.employee_family_members
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((updated_by = app.current_user_id()));
ALTER POLICY employee_loans_select ON public.employee_loans
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations()));
ALTER POLICY employee_loans_update ON public.employee_loans
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'::text)))
  WITH CHECK ((app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY employee_nomination_filings_delete ON public.employee_nomination_filings
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nomination_filings_insert ON public.employee_nomination_filings
  WITH CHECK (((app.current_user_id() IS NOT NULL) AND (submitted_by = app.current_user_id()) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nomination_filings_select ON public.employee_nomination_filings
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nomination_filings_update ON public.employee_nomination_filings
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((((verified_by IS NULL) AND (submitted_by = app.current_user_id())) OR ((verified_by = app.current_user_id()) AND (NOT app.bound_user_is_employee(employee_id)) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nominations_delete ON public.employee_nominations
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nominations_insert ON public.employee_nominations
  WITH CHECK (((app.current_user_id() IS NOT NULL) AND (created_by = app.current_user_id()) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_nominations_select ON public.employee_nominations
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_passports_delete ON public.employee_passports
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_passports_insert ON public.employee_passports
  WITH CHECK (((app.current_user_id() IS NOT NULL) AND (created_by = app.current_user_id()) AND (updated_by = app.current_user_id()) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_passports_select ON public.employee_passports
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_passports_update ON public.employee_passports
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((updated_by = app.current_user_id()));
ALTER POLICY employee_previous_employment_delete ON public.employee_previous_employment
  USING (((app.current_user_id() IS NOT NULL) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)));
ALTER POLICY employee_previous_employment_insert ON public.employee_previous_employment
  WITH CHECK (((app.current_user_id() IS NOT NULL) AND (created_by = app.current_user_id()) AND (updated_by = app.current_user_id()) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)));
ALTER POLICY employee_previous_employment_select ON public.employee_previous_employment
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_previous_employment_update ON public.employee_previous_employment
  USING (((app.current_user_id() IS NOT NULL) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)))
  WITH CHECK ((updated_by = app.current_user_id()));
ALTER POLICY employee_qualifications_delete ON public.employee_qualifications
  USING (((app.current_user_id() IS NOT NULL) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)));
ALTER POLICY employee_qualifications_insert ON public.employee_qualifications
  WITH CHECK (((app.current_user_id() IS NOT NULL) AND (created_by = app.current_user_id()) AND (updated_by = app.current_user_id()) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)));
ALTER POLICY employee_qualifications_select ON public.employee_qualifications
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_qualifications_update ON public.employee_qualifications
  USING (((app.current_user_id() IS NOT NULL) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)))
  WITH CHECK ((updated_by = app.current_user_id()));
ALTER POLICY employee_record_settings_update ON public.employee_record_settings
  USING (app.bound_user_all_scope('employees.records.manage'::text))
  WITH CHECK (app.bound_user_all_scope('employees.records.manage'::text));
ALTER POLICY employee_salaries_insert ON public.employee_salaries
  WITH CHECK ((app.bound_user_all_scope('payroll.salary.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY employee_salaries_select ON public.employee_salaries
  USING ((app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_is_employee(employee_id)));
ALTER POLICY employee_salary_lines_insert ON public.employee_salary_lines
  WITH CHECK ((app.bound_user_all_scope('payroll.salary.manage'::text) AND (EXISTS ( SELECT 1
   FROM public.employee_salaries s
  WHERE ((s.tenant_id = employee_salary_lines.tenant_id) AND (s.id = employee_salary_lines.salary_id) AND (NOT app.bound_user_is_employee(s.employee_id)))))));
ALTER POLICY employee_salary_lines_select ON public.employee_salary_lines
  USING ((app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR (EXISTS ( SELECT 1
   FROM public.employee_salaries s
  WHERE ((s.tenant_id = employee_salary_lines.tenant_id) AND (s.id = employee_salary_lines.salary_id) AND app.bound_user_is_employee(s.employee_id))))));
ALTER POLICY employee_skills_delete ON public.employee_skills
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_skills_insert ON public.employee_skills
  WITH CHECK (((app.current_user_id() IS NOT NULL) AND (created_by = app.current_user_id()) AND (updated_by = app.current_user_id()) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_skills_select ON public.employee_skills
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_skills_update ON public.employee_skills
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((updated_by = app.current_user_id()));
ALTER POLICY employee_visas_delete ON public.employee_visas
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_visas_insert ON public.employee_visas
  WITH CHECK (((app.current_user_id() IS NOT NULL) AND (created_by = app.current_user_id()) AND (updated_by = app.current_user_id()) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_visas_select ON public.employee_visas
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.view'::text, employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))));
ALTER POLICY employee_visas_update ON public.employee_visas
  USING (((app.current_user_id() IS NOT NULL) AND (app.bound_user_is_employee(employee_id) OR app.current_user_covers_employee('employees.records.manage'::text, employee_id))))
  WITH CHECK ((updated_by = app.current_user_id()));
ALTER POLICY erasure_requests_insert ON public.erasure_requests
  WITH CHECK (app.bound_user_all_scope('employees.erasure.manage'::text));
ALTER POLICY erasure_requests_select ON public.erasure_requests
  USING (app.bound_user_all_scope('employees.erasure.manage'::text));
ALTER POLICY erasure_requests_update ON public.erasure_requests
  USING (app.bound_user_all_scope('employees.erasure.manage'::text))
  WITH CHECK (app.bound_user_all_scope('employees.erasure.manage'::text));
ALTER POLICY exit_cases_select ON public.exit_cases
  USING ((( SELECT app.bound_user_all_scope('exits.manage'::text) AS bound_user_all_scope) OR ((employee_id IN ( SELECT app.bound_user_covered_employees('exits.manage'::text) AS bound_user_covered_employees)) OR (employee_id IN ( SELECT app.bound_user_employees() AS bound_user_employees)) OR (employee_id IN ( SELECT app.bound_user_reports() AS bound_user_reports)) OR app.bound_user_approves(approval_request_id) OR ((confirmed_at IS NOT NULL) AND ((employee_id IN ( SELECT app.bound_user_covered_employees('exits.clear.it'::text) AS bound_user_covered_employees)) OR (employee_id IN ( SELECT app.bound_user_covered_employees('exits.clear.finance'::text) AS bound_user_covered_employees)) OR app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))))));
ALTER POLICY exit_settings_insert ON public.exit_settings
  WITH CHECK (app.bound_user_all_scope('exits.manage'::text));
ALTER POLICY exit_settings_update ON public.exit_settings
  USING (app.bound_user_all_scope('exits.manage'::text))
  WITH CHECK (app.bound_user_all_scope('exits.manage'::text));
ALTER POLICY files_insert ON public.files
  WITH CHECK ((uploaded_by_user_id = app.current_user_id()));
ALTER POLICY files_select ON public.files
  USING (((uploaded_by_user_id = app.current_user_id()) OR app.bound_user_reads_file(purpose, id)));
ALTER POLICY files_update ON public.files
  USING ((uploaded_by_user_id = app.current_user_id()))
  WITH CHECK ((uploaded_by_user_id = app.current_user_id()));
ALTER POLICY grade_ctc_bands_delete ON public.grade_ctc_bands
  USING (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY grade_ctc_bands_insert ON public.grade_ctc_bands
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY grade_ctc_bands_select ON public.grade_ctc_bands
  USING ((app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY grade_ctc_bands_update ON public.grade_ctc_bands
  USING (app.bound_user_all_scope('payroll.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY helpdesk_messages_insert ON public.helpdesk_messages
  WITH CHECK (((author_user_id = app.current_user_id()) AND (EXISTS ( SELECT 1
   FROM public.helpdesk_tickets t
  WHERE ((t.tenant_id = helpdesk_messages.tenant_id) AND (t.id = helpdesk_messages.ticket_id))))));
ALTER POLICY helpdesk_messages_note_insert ON public.helpdesk_messages
  WITH CHECK (((kind <> 'note'::text) OR (EXISTS ( SELECT 1
   FROM public.helpdesk_tickets t
  WHERE ((t.tenant_id = helpdesk_messages.tenant_id) AND (t.id = helpdesk_messages.ticket_id) AND (t.requester_user_id IS DISTINCT FROM app.current_user_id()) AND app.bound_user_handles_ticket(t.category, t.branch_id))))));
ALTER POLICY helpdesk_messages_note_select ON public.helpdesk_messages
  USING (((kind <> 'note'::text) OR (EXISTS ( SELECT 1
   FROM public.helpdesk_tickets t
  WHERE ((t.tenant_id = helpdesk_messages.tenant_id) AND (t.id = helpdesk_messages.ticket_id) AND (t.requester_user_id IS DISTINCT FROM app.current_user_id()) AND app.bound_user_handles_ticket(t.category, t.branch_id))))));
ALTER POLICY helpdesk_settings_insert ON public.helpdesk_settings
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY helpdesk_settings_update ON public.helpdesk_settings
  USING (app.bound_user_all_scope('organization.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY helpdesk_ticket_files_insert ON public.helpdesk_ticket_files
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.helpdesk_tickets t
  WHERE ((t.tenant_id = helpdesk_ticket_files.tenant_id) AND (t.id = helpdesk_ticket_files.ticket_id) AND ((t.requester_user_id = app.current_user_id()) OR app.bound_user_handles_ticket(t.category, t.branch_id))))));
ALTER POLICY helpdesk_ticket_ratings_select ON public.helpdesk_ticket_ratings
  USING ((EXISTS ( SELECT 1
   FROM public.helpdesk_tickets t
  WHERE ((t.tenant_id = helpdesk_ticket_ratings.tenant_id) AND (t.id = helpdesk_ticket_ratings.ticket_id) AND ((t.requester_user_id = app.current_user_id()) OR app.bound_user_handles_ticket(t.category, t.branch_id))))));
ALTER POLICY helpdesk_tickets_insert ON public.helpdesk_tickets
  WITH CHECK ((requester_user_id = app.current_user_id()));
ALTER POLICY helpdesk_tickets_select ON public.helpdesk_tickets
  USING (((requester_user_id = app.current_user_id()) OR app.bound_user_handles_ticket(category, branch_id)));
ALTER POLICY helpdesk_tickets_update ON public.helpdesk_tickets
  USING (((requester_user_id = app.current_user_id()) OR app.bound_user_handles_ticket(category, branch_id)))
  WITH CHECK (((requester_user_id = app.current_user_id()) OR app.bound_user_handles_ticket(category, branch_id)));
ALTER POLICY leave_policy_settings_update ON public.leave_policy_settings
  USING (app.bound_user_all_scope('leave.manage'::text))
  WITH CHECK (app.bound_user_all_scope('leave.manage'::text));
ALTER POLICY leave_settings_update ON public.leave_settings
  USING (app.bound_user_all_scope('leave.manage'::text))
  WITH CHECK (app.bound_user_all_scope('leave.manage'::text));
ALTER POLICY leave_types_insert ON public.leave_types
  WITH CHECK (app.bound_user_all_scope('leave.manage'::text));
ALTER POLICY leave_types_update ON public.leave_types
  USING (app.bound_user_all_scope('leave.manage'::text))
  WITH CHECK (app.bound_user_all_scope('leave.manage'::text));
ALTER POLICY leave_year_closing_lines_insert ON public.leave_year_closing_lines
  WITH CHECK (app.bound_user_all_scope('leave.manage'::text));
ALTER POLICY leave_year_closings_insert ON public.leave_year_closings
  WITH CHECK ((app.bound_user_all_scope('leave.manage'::text) AND (closed_by = ( SELECT app.current_user_id() AS current_user_id))));
ALTER POLICY legal_texts_update ON public.legal_texts
  USING (app.bound_user_all_scope('organization.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY loan_perquisite_terms_insert ON public.loan_perquisite_terms
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage'::text));
ALTER POLICY loan_perquisite_terms_select ON public.loan_perquisite_terms
  USING ((app.bound_user_reads_declarations() OR (EXISTS ( SELECT 1
   FROM public.employee_loans l
  WHERE ((l.tenant_id = loan_perquisite_terms.tenant_id) AND (l.id = loan_perquisite_terms.loan_id) AND app.bound_user_is_employee(l.employee_id))))));
ALTER POLICY loan_perquisite_terms_update ON public.loan_perquisite_terms
  USING (app.bound_user_all_scope('payroll.salary.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage'::text));
ALTER POLICY loan_settings_select ON public.loan_settings
  USING ((app.bound_user_all_scope('payroll.settings.manage'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text)));
ALTER POLICY loan_settings_update ON public.loan_settings
  USING (app.bound_user_all_scope('payroll.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY notification_settings_insert ON public.notification_settings
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY notification_settings_select ON public.notification_settings
  USING (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY notification_settings_update ON public.notification_settings
  USING (app.bound_user_all_scope('organization.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY notification_templates_insert ON public.notification_templates
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY notification_templates_select ON public.notification_templates
  USING (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY notification_templates_update ON public.notification_templates
  USING (app.bound_user_all_scope('organization.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY onboarding_templates_delete ON public.onboarding_checklist_templates
  USING (app.bound_user_all_scope('onboarding.manage'::text));
ALTER POLICY onboarding_templates_insert ON public.onboarding_checklist_templates
  WITH CHECK (app.bound_user_all_scope('onboarding.manage'::text));
ALTER POLICY onboarding_offers_select ON public.onboarding_offers
  USING ((app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR (EXISTS ( SELECT 1
   FROM public.onboardings o
  WHERE ((o.tenant_id = onboarding_offers.tenant_id) AND (o.id = onboarding_offers.onboarding_id) AND app.bound_user_covers_joiner('onboarding.manage'::text, o.employee_id))))));
ALTER POLICY onboarding_settings_insert ON public.onboarding_settings
  WITH CHECK (app.bound_user_all_scope('onboarding.manage'::text));
ALTER POLICY onboarding_settings_update ON public.onboarding_settings
  USING (app.bound_user_all_scope('onboarding.manage'::text))
  WITH CHECK (app.bound_user_all_scope('onboarding.manage'::text));
ALTER POLICY organization_legal_details_select ON public.organization_legal_details
  USING ((app.current_user_has_permission('organization.settings.view'::text) OR app.current_user_has_permission('organization.settings.manage'::text)));
ALTER POLICY organization_legal_details_update ON public.organization_legal_details
  USING (app.bound_user_all_scope('organization.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY overtime_approvals_select ON public.overtime_approvals
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_covers_employee('attendance.view'::text, employee_id) OR app.bound_user_covers_employee('attendance.manage'::text, employee_id) OR app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_bank_advice_payments_insert ON public.payroll_bank_advice_payments
  WITH CHECK ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (EXISTS ( SELECT 1
   FROM public.payroll_bank_advices a
  WHERE ((a.tenant_id = payroll_bank_advice_payments.tenant_id) AND (a.id = payroll_bank_advice_payments.advice_id) AND (a.created_at = now()))))));
ALTER POLICY payroll_bank_advice_payments_select ON public.payroll_bank_advice_payments
  USING (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_bank_advices_insert ON public.payroll_bank_advices
  WITH CHECK ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (EXISTS ( SELECT 1
   FROM public.payroll_runs r
  WHERE ((r.tenant_id = payroll_bank_advices.tenant_id) AND (r.id = payroll_bank_advices.run_id) AND (r.status = ANY (ARRAY['approved'::text, 'disbursed'::text])))))));
ALTER POLICY payroll_bank_advices_select ON public.payroll_bank_advices
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_hold_releases_insert ON public.payroll_hold_releases
  WITH CHECK ((app.bound_user_all_scope('payroll.runs.approve'::text) AND (NOT app.bound_user_is_employee(employee_id)) AND (EXISTS ( SELECT 1
   FROM (public.payroll_run_lines l
     JOIN public.payroll_runs r ON (((r.tenant_id = l.tenant_id) AND (r.id = l.run_id))))
  WHERE ((l.tenant_id = payroll_hold_releases.tenant_id) AND (l.run_id = payroll_hold_releases.run_id) AND (l.employee_id = payroll_hold_releases.employee_id) AND l.held AND (l.net > (0)::numeric) AND (r.status = ANY (ARRAY['approved'::text, 'disbursed'::text])) AND (r.computed_by IS DISTINCT FROM app.current_user_id())))) AND app.payroll_release_has_bank(employee_id)));
ALTER POLICY payroll_hold_releases_select ON public.payroll_hold_releases
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_run_arrears_delete ON public.payroll_run_arrears
  USING (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_arrears_insert ON public.payroll_run_arrears
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_arrears_select ON public.payroll_run_arrears
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_run_claim_payments_insert ON public.payroll_run_claim_payments
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_claim_payments_select ON public.payroll_run_claim_payments
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR app.bound_user_reads_declarations() OR (app.bound_user_is_employee(employee_id) AND (EXISTS ( SELECT 1
   FROM public.payroll_runs p
  WHERE ((p.tenant_id = payroll_run_claim_payments.tenant_id) AND (p.id = payroll_run_claim_payments.run_id) AND (p.status = 'disbursed'::text)))))));
ALTER POLICY payroll_run_holds_delete ON public.payroll_run_holds
  USING ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_holds_insert ON public.payroll_run_holds
  WITH CHECK ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_holds_select ON public.payroll_run_holds
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_run_leave_adjustments_delete ON public.payroll_run_leave_adjustments
  USING (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_leave_adjustments_insert ON public.payroll_run_leave_adjustments
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_leave_adjustments_select ON public.payroll_run_leave_adjustments
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_run_leave_encashments_delete ON public.payroll_run_leave_encashments
  USING (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_leave_encashments_insert ON public.payroll_run_leave_encashments
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_leave_encashments_select ON public.payroll_run_leave_encashments
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_run_line_items_delete ON public.payroll_run_line_items
  USING (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_line_items_insert ON public.payroll_run_line_items
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_line_items_select ON public.payroll_run_line_items
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR (EXISTS ( SELECT 1
   FROM (public.payroll_run_lines l
     JOIN public.payroll_runs p ON (((p.tenant_id = l.tenant_id) AND (p.id = l.run_id))))
  WHERE ((l.tenant_id = payroll_run_line_items.tenant_id) AND (l.id = payroll_run_line_items.line_id) AND (p.status = 'disbursed'::text) AND app.bound_user_is_employee(l.employee_id))))));
ALTER POLICY payroll_run_line_salaries_delete ON public.payroll_run_line_salaries
  USING (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_line_salaries_insert ON public.payroll_run_line_salaries
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_line_salaries_select ON public.payroll_run_line_salaries
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR (EXISTS ( SELECT 1
   FROM (public.payroll_run_lines l
     JOIN public.payroll_runs p ON (((p.tenant_id = l.tenant_id) AND (p.id = l.run_id))))
  WHERE ((l.tenant_id = payroll_run_line_salaries.tenant_id) AND (l.id = payroll_run_line_salaries.line_id) AND (p.status = 'disbursed'::text) AND app.bound_user_is_employee(l.employee_id))))));
ALTER POLICY payroll_run_lines_delete ON public.payroll_run_lines
  USING (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_lines_insert ON public.payroll_run_lines
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_lines_select ON public.payroll_run_lines
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR (app.bound_user_is_employee(employee_id) AND (EXISTS ( SELECT 1
   FROM public.payroll_runs p
  WHERE ((p.tenant_id = payroll_run_lines.tenant_id) AND (p.id = payroll_run_lines.run_id) AND (p.status = 'disbursed'::text)))))));
ALTER POLICY payroll_run_loan_recoveries_insert ON public.payroll_run_loan_recoveries
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_loan_recoveries_select ON public.payroll_run_loan_recoveries
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR app.bound_user_reads_declarations() OR (app.bound_user_is_employee(employee_id) AND (EXISTS ( SELECT 1
   FROM public.payroll_runs p
  WHERE ((p.tenant_id = payroll_run_loan_recoveries.tenant_id) AND (p.id = payroll_run_loan_recoveries.run_id) AND (p.status = 'disbursed'::text)))))));
ALTER POLICY payroll_run_lop_delete ON public.payroll_run_lop
  USING ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_lop_insert ON public.payroll_run_lop
  WITH CHECK ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_lop_select ON public.payroll_run_lop
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_run_lop_update ON public.payroll_run_lop
  USING ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))))
  WITH CHECK ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_unlocks_insert ON public.payroll_run_unlocks
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY payroll_run_unlocks_select ON public.payroll_run_unlocks
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_run_unlocks_update ON public.payroll_run_unlocks
  USING ((app.bound_user_all_scope('payroll.runs.approve'::text) AND (requested_by IS DISTINCT FROM app.current_user_id())))
  WITH CHECK (app.bound_user_all_scope('payroll.runs.approve'::text));
ALTER POLICY payroll_run_variable_delete ON public.payroll_run_variable
  USING ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_variable_insert ON public.payroll_run_variable
  WITH CHECK ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY payroll_run_variable_select ON public.payroll_run_variable
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY payroll_runs_insert ON public.payroll_runs
  WITH CHECK ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (status = 'draft'::text)));
ALTER POLICY payroll_runs_select ON public.payroll_runs
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR ((status = 'disbursed'::text) AND app.bound_user_paid_in(id))));
ALTER POLICY payroll_runs_update ON public.payroll_runs
  USING ((app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)))
  WITH CHECK (
CASE
    WHEN (status = 'approved'::text) THEN app.bound_user_all_scope('payroll.runs.approve'::text)
    ELSE app.bound_user_all_scope('payroll.runs.manage'::text)
END);
ALTER POLICY payroll_settings_insert ON public.payroll_settings
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY payroll_settings_select ON public.payroll_settings
  USING ((app.bound_user_all_scope('payroll.settings.manage'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text)));
ALTER POLICY payroll_settings_update ON public.payroll_settings
  USING (app.bound_user_all_scope('payroll.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY payroll_ytd_openings_insert ON public.payroll_ytd_openings
  WITH CHECK ((app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)) AND (created_by = app.current_user_id())));
ALTER POLICY payroll_ytd_openings_select ON public.payroll_ytd_openings
  USING ((app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY policy_acknowledgements_select ON public.policy_acknowledgements
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_document_versions_insert ON public.policy_document_versions
  WITH CHECK (app.bound_user_all_scope('policies.manage'::text));
ALTER POLICY policy_document_versions_select ON public.policy_document_versions
  USING ((app.bound_user_all_scope('policies.manage'::text) OR (EXISTS ( SELECT 1
   FROM public.policy_documents d
  WHERE ((d.tenant_id = policy_document_versions.tenant_id) AND (d.id = policy_document_versions.document_id))))));
ALTER POLICY policy_documents_insert ON public.policy_documents
  WITH CHECK (app.bound_user_all_scope('policies.manage'::text));
ALTER POLICY policy_documents_select ON public.policy_documents
  USING (((NOT archived) OR app.bound_user_all_scope('policies.manage'::text)));
ALTER POLICY policy_documents_update ON public.policy_documents
  USING (app.bound_user_all_scope('policies.manage'::text))
  WITH CHECK (app.bound_user_all_scope('policies.manage'::text));
ALTER POLICY policy_draft_chapters_all ON public.policy_draft_chapters
  USING (app.bound_user_all_scope('policies.manage'::text))
  WITH CHECK (app.bound_user_all_scope('policies.manage'::text));
ALTER POLICY policy_reminder_runs_select ON public.policy_reminder_runs
  USING (app.bound_user_all_scope('policies.manage'::text));
ALTER POLICY policy_reminders_insert ON public.policy_reminders
  WITH CHECK (app.bound_user_all_scope('policies.manage'::text));
ALTER POLICY policy_reminders_select ON public.policy_reminders
  USING (app.bound_user_all_scope('policies.manage'::text));
ALTER POLICY policy_settings_update ON public.policy_settings
  USING (app.bound_user_all_scope('policies.manage'::text))
  WITH CHECK (app.bound_user_all_scope('policies.manage'::text));
ALTER POLICY policy_version_chapters_insert ON public.policy_version_chapters
  WITH CHECK (app.bound_user_all_scope('policies.manage'::text));
ALTER POLICY policy_version_drafts_all ON public.policy_version_drafts
  USING (app.bound_user_all_scope('policies.manage'::text))
  WITH CHECK ((app.bound_user_all_scope('policies.manage'::text) AND (updated_by = app.current_user_id())));
ALTER POLICY rate_scope_insert ON public.project_assignment_rates
  WITH CHECK (app.bound_user_all_scope('projects.billing.manage'::text));
ALTER POLICY rate_scope_select ON public.project_assignment_rates
  USING ((app.bound_user_all_scope('projects.billing.view'::text) OR app.bound_user_all_scope('projects.billing.manage'::text)));
ALTER POLICY rate_scope_update ON public.project_assignment_rates
  USING (app.bound_user_all_scope('projects.billing.manage'::text));
ALTER POLICY project_settings_insert ON public.project_settings
  WITH CHECK (app.bound_user_all_scope('projects.master.manage'::text));
ALTER POLICY project_settings_update ON public.project_settings
  USING (app.bound_user_all_scope('projects.master.manage'::text))
  WITH CHECK (app.bound_user_all_scope('projects.master.manage'::text));
ALTER POLICY reimbursement_claim_files_select ON public.reimbursement_claim_files
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text) OR (EXISTS ( SELECT 1
   FROM public.reimbursement_claims c
  WHERE ((c.tenant_id = reimbursement_claim_files.tenant_id) AND (c.id = reimbursement_claim_files.claim_id) AND (c.approval_request_id IS NOT NULL) AND app.bound_user_approves(c.approval_request_id))))));
ALTER POLICY reimbursement_claims_select ON public.reimbursement_claims
  USING ((app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_reads_declarations()));
ALTER POLICY reimbursement_claims_update ON public.reimbursement_claims
  USING ((app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_all_scope('payroll.salary.manage'::text)))
  WITH CHECK ((app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY retention_runs_select ON public.retention_runs
  USING ((app.bound_user_all_scope('organization.settings.view'::text) OR app.bound_user_all_scope('organization.settings.manage'::text)));
ALTER POLICY retention_settings_update ON public.retention_settings
  USING (app.bound_user_all_scope('organization.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'::text));
ALTER POLICY salary_components_insert ON public.salary_components
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY salary_components_select ON public.salary_components
  USING ((app.bound_user_all_scope('payroll.settings.manage'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR (EXISTS ( SELECT 1
   FROM (public.employee_salary_lines l
     JOIN public.employee_salaries s ON (((s.tenant_id = l.tenant_id) AND (s.id = l.salary_id))))
  WHERE ((l.tenant_id = salary_components.tenant_id) AND (l.component_id = salary_components.id) AND app.bound_user_is_employee(s.employee_id))))));
ALTER POLICY salary_components_update ON public.salary_components
  USING (app.bound_user_all_scope('payroll.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY salary_structure_lines_delete ON public.salary_structure_lines
  USING (app.bound_user_all_scope('payroll.salary.manage'::text));
ALTER POLICY salary_structure_lines_insert ON public.salary_structure_lines
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage'::text));
ALTER POLICY salary_structure_lines_select ON public.salary_structure_lines
  USING ((app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.settings.manage'::text)));
ALTER POLICY salary_structure_lines_update ON public.salary_structure_lines
  USING (app.bound_user_all_scope('payroll.salary.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage'::text));
ALTER POLICY salary_structures_insert ON public.salary_structures
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage'::text));
ALTER POLICY salary_structures_select ON public.salary_structures
  USING ((app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.settings.manage'::text) OR (EXISTS ( SELECT 1
   FROM public.employee_salaries s
  WHERE ((s.tenant_id = salary_structures.tenant_id) AND (s.structure_id = salary_structures.id) AND app.bound_user_is_employee(s.employee_id))))));
ALTER POLICY salary_structures_update ON public.salary_structures
  USING (app.bound_user_all_scope('payroll.salary.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.salary.manage'::text));
ALTER POLICY saved_reports_delete ON public.saved_reports
  USING (((owner_user_id = app.current_user_id()) AND app.current_user_has_permission('reports.view'::text)));
ALTER POLICY saved_reports_insert ON public.saved_reports
  WITH CHECK (((owner_user_id = app.current_user_id()) AND app.current_user_has_permission('reports.view'::text)));
ALTER POLICY saved_reports_select ON public.saved_reports
  USING ((app.current_user_has_permission('reports.view'::text) AND ((owner_user_id = app.current_user_id()) OR app.bound_user_holds_report_share(id))));
ALTER POLICY saved_reports_update ON public.saved_reports
  USING (((owner_user_id = app.current_user_id()) AND app.current_user_has_permission('reports.view'::text)))
  WITH CHECK ((owner_user_id = app.current_user_id()));
ALTER POLICY settlement_lines_insert ON public.settlement_lines
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY settlements_delete ON public.settlements
  USING (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY settlements_insert ON public.settlements
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'::text));
ALTER POLICY staffing_requests_insert ON public.staffing_requests
  WITH CHECK (((requested_by_user_id = app.current_user_id()) AND (project_id IN ( SELECT app.bound_user_managed_projects() AS bound_user_managed_projects))));
ALTER POLICY staffing_requests_select ON public.staffing_requests
  USING (((requested_by_user_id = app.current_user_id()) OR app.bound_user_covers_project('projects.assignments.manage'::text, ( SELECT p.manager_employee_id
   FROM public.projects p
  WHERE ((p.tenant_id = staffing_requests.tenant_id) AND (p.id = staffing_requests.project_id))))));
ALTER POLICY statutory_output_settings_select ON public.statutory_output_settings
  USING ((app.bound_user_all_scope('payroll.settings.manage'::text) OR app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text)));
ALTER POLICY statutory_output_settings_update ON public.statutory_output_settings
  USING (app.bound_user_all_scope('payroll.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY tax_declaration_changes_insert ON public.tax_declaration_changes
  WITH CHECK ((app.bound_user_all_scope('payroll.salary.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))));
ALTER POLICY tax_declaration_changes_select ON public.tax_declaration_changes
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations()));
ALTER POLICY tax_declaration_submissions_select ON public.tax_declaration_submissions
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations()));
ALTER POLICY tax_declaration_windows_update ON public.tax_declaration_windows
  USING (app.bound_user_all_scope('payroll.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY tax_declaration_windows_write ON public.tax_declaration_windows
  WITH CHECK (app.bound_user_all_scope('payroll.settings.manage'::text));
ALTER POLICY tax_declarations_insert ON public.tax_declarations
  WITH CHECK ((app.bound_user_is_employee(employee_id) OR (app.bound_user_all_scope('payroll.salary.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))));
ALTER POLICY tax_declarations_select ON public.tax_declarations
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations()));
ALTER POLICY tax_declarations_update ON public.tax_declarations
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'::text)))
  WITH CHECK ((app.bound_user_is_employee(employee_id) OR (app.bound_user_all_scope('payroll.salary.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))));
ALTER POLICY tax_proof_events_select ON public.tax_proof_events
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY tax_proof_files_select ON public.tax_proof_files
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY tax_proof_reminders_insert ON public.tax_proof_reminders
  WITH CHECK (((sent_by = app.current_user_id()) AND app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY tax_proof_reminders_select ON public.tax_proof_reminders
  USING (app.bound_user_reads_declarations());
ALTER POLICY tax_proofs_select ON public.tax_proofs
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations()));
ALTER POLICY tax_proofs_update ON public.tax_proofs
  USING ((app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'::text)))
  WITH CHECK ((app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'::text)));
ALTER POLICY timesheet_settings_update ON public.timesheet_settings
  USING (app.bound_user_all_scope('timesheets.settings.manage'::text))
  WITH CHECK (app.bound_user_all_scope('timesheets.settings.manage'::text));
