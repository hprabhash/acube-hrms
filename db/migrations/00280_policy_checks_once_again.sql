-- Migration 00280 (NFR-004, the 75 ms target; db test 266): the policies written since 00255 that
-- call a row-independent check (app.bound_user_all_scope, app.current_user_has_permission,
-- app.current_user_id) for every row now call it once a statement, as (SELECT app.f(...)), the rule
-- 00255 set: 11 policies on attendance_unlocks (00277), employee_document_requests,
-- employee_verifications, job_openings, payroll_report_schedules (00278), reminders_sent,
-- report_favourites and user_presence. Written by a script from the catalog at 00279: each
-- expression is the same once the wrap is taken away, so no row becomes visible or writable that was
-- not, and none stops being. Each ALTER POLICY is a catalog change taking milliseconds; lock_timeout
-- bounds a wait on a busy table (docs/database/MIGRATION_STRATEGY.md, rule 3).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
SET LOCAL lock_timeout = '3s';
ALTER POLICY attendance_unlocks_select ON public.attendance_unlocks
  USING ((( SELECT app.bound_user_all_scope('attendance.manage'::text)) OR ( SELECT app.bound_user_all_scope('attendance.view'::text)) OR ( SELECT app.bound_user_all_scope('payroll.runs.view'::text))));
ALTER POLICY employee_document_requests_insert ON public.employee_document_requests
  WITH CHECK ((app.bound_user_covers_employee('employees.documents.manage'::text, employee_id) AND (requested_by = ( SELECT app.current_user_id()))));
ALTER POLICY employee_document_requests_select ON public.employee_document_requests
  USING ((app.bound_user_covers_employee('employees.documents.manage'::text, employee_id) OR (employee_id IN ( SELECT e.id
   FROM employees e
  WHERE (e.user_id = ( SELECT app.current_user_id()))))));
ALTER POLICY employee_verifications_insert ON public.employee_verifications
  WITH CHECK (((verified_by = ( SELECT app.current_user_id())) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)));
ALTER POLICY employee_verifications_update ON public.employee_verifications
  USING (app.current_user_covers_employee('employees.records.manage'::text, employee_id))
  WITH CHECK (((verified_by = ( SELECT app.current_user_id())) AND (cleared_at IS NULL)));
ALTER POLICY job_openings_insert ON public.job_openings
  WITH CHECK ((app.bound_user_covers_branch('recruitment.manage'::text, branch_id) AND (created_by = ( SELECT app.current_user_id()))));
ALTER POLICY payroll_report_schedules_own ON public.payroll_report_schedules
  USING ((user_id = ( SELECT app.current_user_id())))
  WITH CHECK ((user_id = ( SELECT app.current_user_id())));
ALTER POLICY reminders_sent_insert ON public.reminders_sent
  WITH CHECK (((sent_by = ( SELECT app.current_user_id())) AND (sent_on = ((now() AT TIME ZONE ( SELECT t.timezone
   FROM tenants t
  WHERE (t.id = reminders_sent.tenant_id))))::date)));
ALTER POLICY reminders_sent_select ON public.reminders_sent
  USING ((sent_by = ( SELECT app.current_user_id())));
ALTER POLICY report_favourites_own ON public.report_favourites
  USING (((user_id = ( SELECT app.current_user_id())) AND ( SELECT app.current_user_has_permission('reports.view'::text))))
  WITH CHECK (((user_id = ( SELECT app.current_user_id())) AND ( SELECT app.current_user_has_permission('reports.view'::text))));
ALTER POLICY user_presence_select ON public.user_presence
  USING ((user_id = ( SELECT app.current_user_id())));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00280 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER POLICY attendance_unlocks_select ON public.attendance_unlocks
  USING ((app.bound_user_all_scope('attendance.manage'::text) OR app.bound_user_all_scope('attendance.view'::text) OR app.bound_user_all_scope('payroll.runs.view'::text)));
ALTER POLICY employee_document_requests_insert ON public.employee_document_requests
  WITH CHECK ((app.bound_user_covers_employee('employees.documents.manage'::text, employee_id) AND (requested_by = app.current_user_id())));
ALTER POLICY employee_document_requests_select ON public.employee_document_requests
  USING ((app.bound_user_covers_employee('employees.documents.manage'::text, employee_id) OR (employee_id IN ( SELECT e.id
   FROM employees e
  WHERE (e.user_id = app.current_user_id())))));
ALTER POLICY employee_verifications_insert ON public.employee_verifications
  WITH CHECK (((verified_by = app.current_user_id()) AND app.current_user_covers_employee('employees.records.manage'::text, employee_id)));
ALTER POLICY employee_verifications_update ON public.employee_verifications
  USING (app.current_user_covers_employee('employees.records.manage'::text, employee_id))
  WITH CHECK (((verified_by = app.current_user_id()) AND (cleared_at IS NULL)));
ALTER POLICY job_openings_insert ON public.job_openings
  WITH CHECK ((app.bound_user_covers_branch('recruitment.manage'::text, branch_id) AND (created_by = app.current_user_id())));
ALTER POLICY payroll_report_schedules_own ON public.payroll_report_schedules
  USING ((user_id = app.current_user_id()))
  WITH CHECK ((user_id = app.current_user_id()));
ALTER POLICY reminders_sent_insert ON public.reminders_sent
  WITH CHECK (((sent_by = app.current_user_id()) AND (sent_on = ((now() AT TIME ZONE ( SELECT t.timezone
   FROM tenants t
  WHERE (t.id = reminders_sent.tenant_id))))::date)));
ALTER POLICY reminders_sent_select ON public.reminders_sent
  USING ((sent_by = app.current_user_id()));
ALTER POLICY report_favourites_own ON public.report_favourites
  USING (((user_id = app.current_user_id()) AND app.current_user_has_permission('reports.view'::text)))
  WITH CHECK (((user_id = app.current_user_id()) AND app.current_user_has_permission('reports.view'::text)));
ALTER POLICY user_presence_select ON public.user_presence
  USING ((user_id = app.current_user_id()));
