-- Migration 00285 (UX-A-034; owner decision D-82, 2026-12-27; IMP-400): on duty. An employee asks to
-- be on duty away from the office (a client visit, an event, travel for work) for whole days or part
-- of one day, with the place and the reason; the leave approver decides it, as for work from home
-- (approval request type on_duty.request). An approved on-duty day counts as present: a whole day is
-- worked, and a part day counts its hours as worked (the API's day view and flags apply that).
-- Provisional (BR-ATT-ONDUTY).
--   1. on_duty_requests, with the payroll lock leave and work from home take.
--   2. app.attendance_on_duty_days, the approved on-duty days of one employee, for the day view.
--   3. app.attendance_today_on_duty, who is on duty today, for the people overview.
--   4. app.payroll_unpaid_leave: a flag's loss of pay never falls on an approved on-duty day.
--   5. The decision notices on_duty.approved and on_duty.rejected; the audit names.

-- +goose Up
-- 1.
CREATE TABLE on_duty_requests (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  start_date          date NOT NULL,
  end_date            date NOT NULL,
  from_time           time,
  to_time             time,
  days                smallint CHECK (days BETWEEN 1 AND 31),
  place               text NOT NULL CHECK (length(btrim(place)) BETWEEN 2 AND 120),
  reason              text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  approval_request_id uuid,
  decision_comment    text CHECK (length(decision_comment) <= 2000),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests (tenant_id, id),
  CONSTRAINT on_duty_requests_dates CHECK (end_date >= start_date AND end_date - start_date <= 30),
  -- A part day is one day with its hours; whole days count their working days.
  CONSTRAINT on_duty_requests_part CHECK (
    (from_time IS NULL AND to_time IS NULL AND days IS NOT NULL)
    OR (from_time IS NOT NULL AND to_time IS NOT NULL AND to_time > from_time AND start_date = end_date AND days IS NULL))
);
COMMENT ON TABLE on_duty_requests IS 'UX-A-034 (D-82): on duty away from the office, whole days (days = the working days) or part of one day (from_time to to_time), with the place and the reason, decided by the leave approver (approval request type on_duty.request). An approved day counts as present; a part day counts its hours as worked. Provisional (BR-ATT-ONDUTY).';
CREATE INDEX on_duty_requests_employee_idx ON on_duty_requests (tenant_id, employee_id, start_date DESC);
SELECT app.apply_tenant_policy('on_duty_requests');
CREATE TRIGGER on_duty_requests_updated_at BEFORE UPDATE ON on_duty_requests FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER on_duty_requests_status BEFORE UPDATE ON on_duty_requests FOR EACH ROW EXECUTE FUNCTION app.guard_leave_status();
-- Approving or cancelling an approved day changes a month's attendance, so it waits for a payroll
-- computation in progress, as leave and work from home do.
CREATE TRIGGER on_duty_requests_payroll_lock AFTER INSERT OR UPDATE OF status ON on_duty_requests FOR EACH ROW EXECUTE FUNCTION app.leave_payroll_lock();
REVOKE ALL ON on_duty_requests FROM acube_app, acube_platform;
GRANT SELECT ON on_duty_requests TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, start_date, end_date, from_time, to_time, days, place, reason, approval_request_id) ON on_duty_requests TO acube_app;
GRANT UPDATE (status, decision_comment) ON on_duty_requests TO acube_app;
CREATE POLICY on_duty_requests_select ON on_duty_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING ((SELECT app.bound_user_all_scope('attendance.manage')) OR (SELECT app.bound_user_all_scope('attendance.view'))
         OR employee_id IN (SELECT app.bound_user_employees()) OR employee_id IN (SELECT app.bound_user_reports())
         OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id))
         OR employee_id IN (SELECT app.bound_user_covered_employees('attendance.view'))
         OR employee_id IN (SELECT app.bound_user_covered_employees('attendance.manage')));
CREATE POLICY on_duty_requests_insert ON on_duty_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id) AND status = 'pending');
CREATE POLICY on_duty_requests_update ON on_duty_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id)))
  WITH CHECK ((app.bound_user_is_employee(employee_id) AND status = 'cancelled')
              OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id) AND NOT app.bound_user_is_employee(employee_id)));

-- 2.
-- +goose StatementBegin
CREATE FUNCTION app.attendance_on_duty_days(p_employee uuid, p_from date, p_to date)
 RETURNS TABLE(start_date date, end_date date, from_time time, to_time time, place text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT o.start_date, o.end_date, o.from_time, o.to_time, o.place
    FROM public.on_duty_requests o
   WHERE o.tenant_id = app.current_tenant_id() AND o.employee_id = p_employee AND o.status = 'approved'
     AND o.start_date <= p_to AND o.end_date >= p_from
     AND (app.bound_user_is_employee(p_employee) OR app.bound_user_manages_employee(p_employee)
          OR app.bound_user_covers_employee('attendance.view', p_employee) OR app.bound_user_covers_employee('attendance.manage', p_employee))
$function$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.attendance_on_duty_days(uuid, date, date) IS 'UX-A-034 (D-82): one employee''s approved on-duty days overlapping p_from..p_to, as app.attendance_wfh_days, for those who see the employee''s attendance.';
REVOKE ALL ON FUNCTION app.attendance_on_duty_days(uuid, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.attendance_on_duty_days(uuid, date, date) TO acube_app;

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.attendance_today_on_duty(p_day date, p_branch uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF app.current_user_id() IS NULL OR NOT app.current_user_has_permission('attendance.view') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  -- On duty today: approved for the whole day, or for part of it without a check-in today, over
  -- the people the grant covers and employed today, never also working from home.
  RETURN (
    WITH emp AS MATERIALIZED (
      SELECT e.id FROM app.bound_user_covered_employees('attendance.view') c(id)
        JOIN public.employees e ON e.tenant_id = app.current_tenant_id() AND e.id = c.id
       WHERE e.joining_date <= p_day AND (e.exit_date IS NULL OR e.exit_date >= p_day)
         AND (p_branch IS NULL OR p_branch = (SELECT ep.branch_id FROM public.employee_positions ep
                                               WHERE ep.tenant_id = e.tenant_id AND ep.employee_id = e.id
                                                 AND ep.effective_from <= p_day AND (ep.effective_to IS NULL OR ep.effective_to > p_day)
                                               ORDER BY ep.effective_from DESC LIMIT 1)))
    SELECT count(DISTINCT o.employee_id)::integer
      FROM public.on_duty_requests o JOIN emp ON emp.id = o.employee_id
     WHERE o.tenant_id = app.current_tenant_id() AND o.status = 'approved' AND o.start_date <= p_day AND o.end_date >= p_day
       AND (o.from_time IS NULL
            OR NOT EXISTS (SELECT 1 FROM public.attendance_punches x WHERE x.tenant_id = o.tenant_id AND x.employee_id = o.employee_id
                            AND x.work_date = p_day AND x.direction = 'in'))
       AND NOT EXISTS (SELECT 1 FROM public.work_from_home_requests w WHERE w.tenant_id = o.tenant_id AND w.employee_id = o.employee_id
                        AND w.status = 'approved' AND w.start_date <= p_day AND w.end_date >= p_day));
END
$function$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.attendance_today_on_duty(date, uuid) IS 'UX-A-034 (D-82): how many of the people attendance.view covers are on duty on p_day: approved for the whole day, or for part of it without a check-in, and not working from home. Counts only.';
REVOKE ALL ON FUNCTION app.attendance_today_on_duty(date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.attendance_today_on_duty(date, uuid) TO acube_app;

-- 4.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_unpaid_leave(p_employees uuid[], p_from date, p_to date)
 RETURNS TABLE(employee_id uuid, request_id uuid, leave_type text, start_date date, end_date date, day date, tenths integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT r.employee_id, r.id, t.name, r.start_date, r.end_date, g.ts::date,
         10 - CASE WHEN g.ts::date = r.start_date AND r.start_half = 'second_half' THEN 5 ELSE 0 END
            - CASE WHEN g.ts::date = r.end_date AND r.end_half = 'first_half' THEN 5 ELSE 0 END
    FROM public.leave_requests r
    JOIN public.leave_types t ON t.tenant_id = r.tenant_id AND t.id = r.leave_type_id AND NOT t.paid
    JOIN public.employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
    CROSS JOIN LATERAL generate_series(GREATEST(r.start_date, p_from, e.joining_date)::timestamp,
                                       LEAST(r.end_date, p_to, coalesce(e.exit_date, r.end_date))::timestamp, interval '1 day') AS g(ts)
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND r.tenant_id = app.current_tenant_id() AND r.employee_id = ANY (p_employees) AND r.status = 'approved'
     AND p_to >= p_from AND p_to - p_from <= 62
     AND NOT EXISTS (SELECT 1 FROM public.leave_settings s
                      WHERE s.tenant_id = r.tenant_id AND extract(isodow FROM g.ts)::smallint = ANY (s.weekly_off_days))
     AND NOT EXISTS (
       SELECT 1 FROM public.holidays h
         JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
        WHERE h.tenant_id = r.tenant_id AND h.holiday_date = g.ts::date AND c.status = 'published'
          AND (c.branch_id IS NULL OR c.branch_id = (
               SELECT p.branch_id FROM public.employee_positions p
                WHERE p.tenant_id = r.tenant_id AND p.employee_id = r.employee_id AND p.effective_from <= g.ts::date
                  AND (p.effective_to IS NULL OR p.effective_to > g.ts::date)
                ORDER BY p.effective_from DESC LIMIT 1)))
  UNION ALL
  SELECT f.employee_id, f.id, CASE f.kind WHEN 'absent' THEN 'Absent (confirmed by HR)' WHEN 'missed_check_out' THEN 'Missed check-out (confirmed by HR)' ELSE 'Half day (confirmed by HR)' END,
         f.work_date, f.work_date, f.work_date, CASE f.kind WHEN 'half_day' THEN 5 ELSE 10 END
    FROM public.attendance_flags f
    JOIN public.employees e ON e.tenant_id = f.tenant_id AND e.id = f.employee_id
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND f.tenant_id = app.current_tenant_id() AND f.employee_id = ANY (p_employees) AND f.status = 'confirmed_lop'
     AND p_to >= p_from AND p_to - p_from <= 62
     AND f.work_date BETWEEN p_from AND p_to
     AND f.work_date >= e.joining_date AND (e.exit_date IS NULL OR f.work_date <= e.exit_date)
     -- Codex IMP-156: a day approved leave (any type, a half day too) or approved work from home
     -- covers is not a flag's loss of pay, as such a day is never flagged; no day counts twice.
     AND NOT EXISTS (SELECT 1 FROM public.leave_requests r
                      WHERE r.tenant_id = f.tenant_id AND r.employee_id = f.employee_id AND r.status = 'approved'
                        AND f.work_date BETWEEN r.start_date AND r.end_date)
     AND NOT EXISTS (SELECT 1 FROM public.work_from_home_requests w
                      WHERE w.tenant_id = f.tenant_id AND w.employee_id = f.employee_id AND w.status = 'approved'
                        AND f.work_date BETWEEN w.start_date AND w.end_date)
     -- D-82 (UX-A-034): nor a day approved on duty covers, a part day too (it counts as present).
     AND NOT EXISTS (SELECT 1 FROM public.on_duty_requests o
                      WHERE o.tenant_id = f.tenant_id AND o.employee_id = f.employee_id AND o.status = 'approved'
                        AND f.work_date BETWEEN o.start_date AND o.end_date)
$function$;
-- +goose StatementEnd

-- 5.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'on_duty.approved', 'approvals', 'Your on-duty request was approved', '/attendance', true, false, 'Leave & attendance', 'On duty approved',
       'When an approver approves on duty', 'Your on-duty request was approved',
       'Hi {first_name}, your on-duty request was approved. Those days count as present.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'on_duty.rejected', 'approvals', 'Your on-duty request was not approved', '/attendance', true, false, 'Leave & attendance', 'On duty not approved',
       'When an approver rejects on duty', 'Your on-duty request was not approved',
       'Hi {first_name}, your on-duty request was not approved. Sign in to see the details.'
  FROM app.notification_types;
INSERT INTO app.application_audit_actions (action) VALUES ('on_duty.requested'), ('on_duty.cancelled');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00285 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('on_duty.requested', 'on_duty.cancelled');
DELETE FROM app.notification_types WHERE notification_type IN ('on_duty.approved', 'on_duty.rejected');
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_unpaid_leave(p_employees uuid[], p_from date, p_to date)
 RETURNS TABLE(employee_id uuid, request_id uuid, leave_type text, start_date date, end_date date, day date, tenths integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT r.employee_id, r.id, t.name, r.start_date, r.end_date, g.ts::date,
         10 - CASE WHEN g.ts::date = r.start_date AND r.start_half = 'second_half' THEN 5 ELSE 0 END
            - CASE WHEN g.ts::date = r.end_date AND r.end_half = 'first_half' THEN 5 ELSE 0 END
    FROM public.leave_requests r
    JOIN public.leave_types t ON t.tenant_id = r.tenant_id AND t.id = r.leave_type_id AND NOT t.paid
    JOIN public.employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
    CROSS JOIN LATERAL generate_series(GREATEST(r.start_date, p_from, e.joining_date)::timestamp,
                                       LEAST(r.end_date, p_to, coalesce(e.exit_date, r.end_date))::timestamp, interval '1 day') AS g(ts)
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND r.tenant_id = app.current_tenant_id() AND r.employee_id = ANY (p_employees) AND r.status = 'approved'
     AND p_to >= p_from AND p_to - p_from <= 62
     AND NOT EXISTS (SELECT 1 FROM public.leave_settings s
                      WHERE s.tenant_id = r.tenant_id AND extract(isodow FROM g.ts)::smallint = ANY (s.weekly_off_days))
     AND NOT EXISTS (
       SELECT 1 FROM public.holidays h
         JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
        WHERE h.tenant_id = r.tenant_id AND h.holiday_date = g.ts::date AND c.status = 'published'
          AND (c.branch_id IS NULL OR c.branch_id = (
               SELECT p.branch_id FROM public.employee_positions p
                WHERE p.tenant_id = r.tenant_id AND p.employee_id = r.employee_id AND p.effective_from <= g.ts::date
                  AND (p.effective_to IS NULL OR p.effective_to > g.ts::date)
                ORDER BY p.effective_from DESC LIMIT 1)))
  UNION ALL
  SELECT f.employee_id, f.id, CASE f.kind WHEN 'absent' THEN 'Absent (confirmed by HR)' WHEN 'missed_check_out' THEN 'Missed check-out (confirmed by HR)' ELSE 'Half day (confirmed by HR)' END,
         f.work_date, f.work_date, f.work_date, CASE f.kind WHEN 'half_day' THEN 5 ELSE 10 END
    FROM public.attendance_flags f
    JOIN public.employees e ON e.tenant_id = f.tenant_id AND e.id = f.employee_id
   WHERE (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
     AND f.tenant_id = app.current_tenant_id() AND f.employee_id = ANY (p_employees) AND f.status = 'confirmed_lop'
     AND p_to >= p_from AND p_to - p_from <= 62
     AND f.work_date BETWEEN p_from AND p_to
     AND f.work_date >= e.joining_date AND (e.exit_date IS NULL OR f.work_date <= e.exit_date)
     -- Codex IMP-156: a day approved leave (any type, a half day too) or approved work from home
     -- covers is not a flag's loss of pay, as such a day is never flagged; no day counts twice.
     AND NOT EXISTS (SELECT 1 FROM public.leave_requests r
                      WHERE r.tenant_id = f.tenant_id AND r.employee_id = f.employee_id AND r.status = 'approved'
                        AND f.work_date BETWEEN r.start_date AND r.end_date)
     AND NOT EXISTS (SELECT 1 FROM public.work_from_home_requests w
                      WHERE w.tenant_id = f.tenant_id AND w.employee_id = f.employee_id AND w.status = 'approved'
                        AND f.work_date BETWEEN w.start_date AND w.end_date)
$function$;
-- +goose StatementEnd
DROP FUNCTION app.attendance_today_on_duty(date, uuid);
DROP FUNCTION app.attendance_on_duty_days(uuid, date, date);
DROP TABLE on_duty_requests;
