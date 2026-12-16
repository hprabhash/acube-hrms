-- +goose Up
-- IMP-156 (owner decisions 2026-12-16, items 2 and 3; BR-ATT-001; ATT-004): half-day and
-- "Absent?" flags for HR. Late marks stay recorded only. Never automatic: a flag is only a
-- question for HR, and only HR's confirmation makes it loss of pay. Provisional defaults, each a
-- company setting in the attendance policy area (versioned, audited, lockable, IMP-152).
-- 1. attendance_settings gains half_day_minutes (270: a working day with under 4 h 30 m worked is
--    flagged as a half day; 0 turns the flag off) and absent_flag_enabled (on: a working day with
--    no punches and no leave is flagged "Absent?").
-- 2. attendance_flags: each flagged day (one a day per employee), kind half_day or absent, open
--    until an attendance manager covering the employee confirms it as loss of pay
--    (confirmed_lop) or dismisses it, with who, when and a reason (3-500 characters). The API
--    computes the flags (working days of the shift that are not holidays, weekly offs, leave or
--    work from home) and keeps the open ones in step; a decided flag is never deleted and never
--    returns to open, and nobody decides their own.
-- 3. An approved payroll month freezes its flags (SQLSTATE ACB12); a change of a flag into or out
--    of confirmed_lop takes the payroll-leave lock, as a leave decision does (00038), so a run is
--    never approved on a count a concurrent decision is about to change.
-- 4. app.payroll_unpaid_leave also returns confirmed flags: an absence a whole day, a half day
--    half, read by payroll as unpaid leave is (IMP-095), on days no approved leave or work from home
--    covers (Codex IMP-156: no day counts twice).
-- 5. A work-from-home decision takes the payroll-leave lock too (app.leave_payroll_lock, 00038).

INSERT INTO app.application_audit_actions (action) VALUES ('attendance.flag_decided');

-- 1.
ALTER TABLE attendance_settings
  ADD COLUMN half_day_minutes integer NOT NULL DEFAULT 270 CHECK (half_day_minutes BETWEEN 0 AND 720),
  ADD COLUMN absent_flag_enabled boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN attendance_settings.half_day_minutes IS 'IMP-156 (item 3): a working day with fewer minutes worked is flagged as a half day for HR; 0 turns the flag off. Provisional default 270 (4 h 30 m, BR-ATT-001).';
COMMENT ON COLUMN attendance_settings.absent_flag_enabled IS 'IMP-156 (item 3): a working day with no punches and no leave is flagged "Absent?" for HR to confirm as loss of pay. Provisional default on (BR-ATT-001).';
GRANT UPDATE (half_day_minutes, absent_flag_enabled) ON attendance_settings TO acube_app;

-- 2.
CREATE TABLE attendance_flags (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  employee_id    uuid NOT NULL,
  work_date      date NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('half_day', 'absent')),
  worked_minutes integer NOT NULL DEFAULT 0 CHECK (worked_minutes BETWEEN 0 AND 1440),
  status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'confirmed_lop', 'dismissed')),
  decided_by     uuid,
  decided_at     timestamptz,
  reason         text CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, employee_id, work_date),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id),
  CHECK ((status = 'open') = (decided_by IS NULL) AND (decided_by IS NULL) = (decided_at IS NULL) AND (decided_by IS NULL) = (reason IS NULL))
);
COMMENT ON TABLE attendance_flags IS 'IMP-156 (items 2, 3; BR-ATT-001): a working day flagged for HR, half_day (under the threshold worked) or absent (no punches, no leave). Open until HR confirms it as loss of pay or dismisses it with a reason; only a confirmed flag reaches payroll (app.payroll_unpaid_leave). Frozen once its payroll month is approved.';
COMMENT ON COLUMN attendance_flags.worked_minutes IS 'The minutes worked when the day was flagged (0 for an absence).';
CREATE INDEX attendance_flags_queue_idx ON attendance_flags (tenant_id, status, work_date DESC);
SELECT app.apply_tenant_policy('attendance_flags');
CREATE TRIGGER attendance_flags_updated_at BEFORE UPDATE ON attendance_flags FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER attendance_flags_no_truncate BEFORE TRUNCATE ON attendance_flags FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON attendance_flags FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON attendance_flags TO acube_app;
GRANT INSERT (tenant_id, employee_id, work_date, kind, worked_minutes) ON attendance_flags TO acube_app;
GRANT UPDATE (status, decided_by, decided_at, reason) ON attendance_flags TO acube_app;
CREATE POLICY attendance_flags_select ON attendance_flags AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR app.bound_user_covers_employee('attendance.view', employee_id) OR app.bound_user_covers_employee('attendance.manage', employee_id));
CREATE POLICY attendance_flags_insert ON attendance_flags AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('attendance.manage', employee_id) AND status = 'open');
-- A decision is the caller's own, never on their own flag. An open flag that no longer applies
-- (or whose kind changed) is deleted and flagged again by an attendance manager covering the employee.
CREATE POLICY attendance_flags_update ON attendance_flags AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('attendance.manage', employee_id) AND NOT app.bound_user_is_employee(employee_id))
  WITH CHECK (app.bound_user_covers_employee('attendance.manage', employee_id) AND NOT app.bound_user_is_employee(employee_id)
              AND (decided_by IS NULL OR decided_by = (SELECT app.current_user_id())));
CREATE POLICY attendance_flags_delete ON attendance_flags AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_covers_employee('attendance.manage', employee_id) AND status = 'open');

-- 3. The freeze and the payroll-leave lock (BEFORE, per row; definer: it reads the closed period).
-- +goose StatementBegin
CREATE FUNCTION app.attendance_flag_period_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid;
  v_closed date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant := OLD.tenant_id;
  ELSE
    v_tenant := NEW.tenant_id;
  END IF;
  -- The lock payroll approval takes before re-counting unpaid leave (00038): taken first, so a
  -- run approved meanwhile is seen below (each statement reads afresh under READ COMMITTED).
  IF (TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND 'confirmed_lop' IN (NEW.status, OLD.status))
     OR (TG_OP = 'DELETE' AND OLD.status = 'confirmed_lop') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-leave:' || v_tenant::text, 0));
  END IF;
  v_closed := app.policy_closed_through_of(v_tenant, 'attendance');
  IF v_closed IS NOT NULL AND ((TG_OP <> 'INSERT' AND OLD.work_date <= v_closed) OR (TG_OP <> 'DELETE' AND NEW.work_date <= v_closed)) THEN
    RAISE EXCEPTION 'the payroll month of this day is approved: its flags are frozen' USING ERRCODE = 'ACB12';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.attendance_flag_period_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER attendance_flags_period BEFORE INSERT OR UPDATE OR DELETE ON attendance_flags FOR EACH ROW EXECUTE FUNCTION app.attendance_flag_period_guard();

-- 4. Unpaid leave (00038), and HR-confirmed flags on the days the employee was employed.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_unpaid_leave(p_employees uuid[], p_from date, p_to date)
RETURNS TABLE (employee_id uuid, request_id uuid, leave_type text, start_date date, end_date date, day date, tenths integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
  SELECT f.employee_id, f.id, CASE f.kind WHEN 'absent' THEN 'Absent (confirmed by HR)' ELSE 'Half day (confirmed by HR)' END,
         f.work_date, f.work_date, f.work_date, CASE f.kind WHEN 'absent' THEN 10 ELSE 5 END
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
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.payroll_unpaid_leave(uuid[], date, date) IS 'Loss of pay by day for payroll readers (IMP-095, IMP-156): approved unpaid leave on working days (half days 5 tenths), and attendance flags HR confirmed as loss of pay (an absence 10, a half day 5) on days no approved leave or work from home covers. Never an open or dismissed flag.';

-- 5. A work-from-home decision into or out of approved now changes loss of pay (a confirmed flag on
--    the day stops counting), so it takes the payroll-leave lock as a leave decision does (00038).
CREATE TRIGGER work_from_home_requests_payroll_lock AFTER INSERT OR UPDATE OF status ON work_from_home_requests
  FOR EACH ROW EXECUTE FUNCTION app.leave_payroll_lock();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00073 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_unpaid_leave(p_employees uuid[], p_from date, p_to date)
RETURNS TABLE (employee_id uuid, request_id uuid, leave_type text, start_date date, end_date date, day date, tenths integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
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
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.payroll_unpaid_leave(uuid[], date, date) IS NULL;
DROP TRIGGER work_from_home_requests_payroll_lock ON work_from_home_requests;
DROP TABLE attendance_flags;
DROP FUNCTION app.attendance_flag_period_guard();
REVOKE UPDATE (half_day_minutes, absent_flag_enabled) ON attendance_settings FROM acube_app;
ALTER TABLE attendance_settings DROP COLUMN half_day_minutes, DROP COLUMN absent_flag_enabled;
DELETE FROM audit_events WHERE action = 'attendance.flag_decided';
DELETE FROM app.application_audit_actions WHERE action = 'attendance.flag_decided';
