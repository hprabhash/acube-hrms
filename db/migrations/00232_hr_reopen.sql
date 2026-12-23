-- +goose Up
-- Migration 00232 (Z-92b; owner decision D-44, 2026-12-23; KL-137; IMP-375): HR reopens a week.
-- An all-branch holder of timesheets.settings.manage (HR and org admins by default) may reopen an
-- approved timesheet week they did not approve, with the same reason, the same company switch and
-- the same audit as the approver. The employee is never allowed to reopen their own week, whatever
-- they hold. When the reopener is not one of the week's deciders, the function tells them (the new
-- notice type timesheet.reopened_by_hr, in-app and email), because the API cannot read the approval
-- steps of a week the caller did not decide (row security). Signature and grants are unchanged.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.reopen_timesheet_week(p_week uuid, p_reason text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  v_reason text := btrim(p_reason);
  w record;
  v_deciders uuid[];
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  SELECT x.id, x.employee_id, x.week_start, x.status, x.approval_request_id, x.rules_version INTO w
    FROM public.timesheet_weeks x WHERE x.tenant_id = v_tenant AND x.id = p_week FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF w.status <> 'approved' THEN
    RETURN 'not_approved';
  END IF;
  SELECT coalesce(array_agg(DISTINCT d), '{}') INTO v_deciders
    FROM public.approval_steps s, LATERAL unnest(ARRAY[s.approver_user_id, s.decided_by_user_id]) d
   WHERE s.tenant_id = v_tenant AND s.approval_request_id = w.approval_request_id AND d IS NOT NULL;
  IF app.bound_user_is_employee(w.employee_id) OR NOT (
       app.bound_user_all_scope('timesheets.settings.manage')
       OR EXISTS (SELECT 1 FROM public.approval_steps s
                   WHERE s.tenant_id = v_tenant AND s.approval_request_id = w.approval_request_id
                     AND (s.approver_user_id = v_user OR s.decided_by_user_id = v_user))) THEN
    RETURN 'not_approver';
  END IF;
  IF NOT coalesce((app.timesheet_rules_of(v_tenant, w.week_start, w.rules_version)->>'reopen_enabled')::boolean, false) THEN
    RETURN 'reopen_off';
  END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 3 AND 500 THEN
    RETURN 'reason';
  END IF;
  UPDATE public.timesheet_weeks
     SET status = 'draft', approval_request_id = NULL, decision_comment = NULL,
         reopened_at = now(), reopened_by = v_user, reopen_reason = v_reason
   WHERE tenant_id = v_tenant AND id = w.id;
  -- Reopened by HR rather than a decider: the week's deciders are told (D-44).
  IF NOT v_user = ANY (v_deciders) THEN
    PERFORM app.notify('timesheet.reopened_by_hr', v_deciders, '{}'::uuid[],
      jsonb_build_object('date', to_char(w.week_start, 'FMDD Mon YYYY')), true);
  END IF;
  RETURN 'reopened';
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.reopen_timesheet_week(uuid, text) IS 'Returns an approved timesheet week of the bound company to draft with a reason (IMP-160, IMP-375): its approver or whoever decided it, or (D-44) an all-branch holder of timesheets.settings.manage; never the employee; while the week''s rules allow reopening. When the reopener did not decide the week, its deciders are told (timesheet.reopened_by_hr). not_found, not_approved, not_approver, reopen_off, reason or reopened.';

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (99, 'timesheet.reopened_by_hr', 'approvals', 'A timesheet you approved for the week of {date} was reopened by HR', '/team/timesheets', true, false, 'Timesheets', 'Timesheet reopened by HR',
     'To the week''s approver when HR reopens a week they approved', 'A timesheet you approved was reopened', 'Hi {first_name}, HR at {company} reopened a timesheet week you approved, for correction. It comes back to you when it is submitted again.');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00232 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.notification_types WHERE notification_type = 'timesheet.reopened_by_hr';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.reopen_timesheet_week(p_week uuid, p_reason text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  v_reason text := btrim(p_reason);
  w record;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  SELECT x.id, x.employee_id, x.week_start, x.status, x.approval_request_id, x.rules_version INTO w
    FROM public.timesheet_weeks x WHERE x.tenant_id = v_tenant AND x.id = p_week FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF w.status <> 'approved' THEN
    RETURN 'not_approved';
  END IF;
  IF app.bound_user_is_employee(w.employee_id) OR NOT EXISTS (
       SELECT 1 FROM public.approval_steps s
        WHERE s.tenant_id = v_tenant AND s.approval_request_id = w.approval_request_id
          AND (s.approver_user_id = v_user OR s.decided_by_user_id = v_user)) THEN
    RETURN 'not_approver';
  END IF;
  IF NOT coalesce((app.timesheet_rules_of(v_tenant, w.week_start, w.rules_version)->>'reopen_enabled')::boolean, false) THEN
    RETURN 'reopen_off';
  END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 3 AND 500 THEN
    RETURN 'reason';
  END IF;
  UPDATE public.timesheet_weeks
     SET status = 'draft', approval_request_id = NULL, decision_comment = NULL,
         reopened_at = now(), reopened_by = v_user, reopen_reason = v_reason
   WHERE tenant_id = v_tenant AND id = w.id;
  RETURN 'reopened';
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.reopen_timesheet_week(uuid, text) IS 'Returns an approved timesheet week of the bound company to draft with a reason (IMP-160): its approver or whoever decided it, never the employee, while the week''s rules allow reopening. not_found, not_approved, not_approver, reopen_off, reason or reopened.';
