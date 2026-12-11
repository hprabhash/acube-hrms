-- S9 migration 00025 (IMP-067): attendance on provisional rules. Web check-in and check-out
-- only: no location (BR-DATA-001), no device punches (ATT-006), and no shifts, grace period,
-- late marks or half-day threshold (BR-ATT-001), so days show only facts. A punch is always
-- now, on the company's date (the database sets both); in and out alternate within a day.
-- A correction asks to set a day's check-in and check-out; it is decided through
-- approval_requests/approval_steps (request type attendance.correction) by the same approver
-- as leave (app.leave_approver), and once approved replaces the day's punches.
-- Permission codes attendance.view and attendance.manage map onto the role matrix rows
-- "Attendance: own punches and corrections" and "Attendance rules"
-- (docs/product/ROLE_PERMISSION_MATRIX.md): hr uses both, payroll views, and org_admin may
-- assign both (matrix 5a). Existing companies' system roles get the same.

-- +goose Up
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('attendance.view', 'tenant', 'admin_assignable', false),
  ('attendance.manage', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'attendance.view', 'use'), ('hr', 'attendance.manage', 'use'), ('payroll', 'attendance.view', 'use'),
  ('org_admin', 'attendance.view', 'may_assign'), ('org_admin', 'attendance.manage', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code IN ('attendance.view', 'attendance.manage')
ON CONFLICT DO NOTHING;

INSERT INTO app.application_audit_actions (action) VALUES
  ('attendance.punched'), ('attendance.correction_requested'), ('attendance.correction_cancelled');

CREATE TABLE attendance_punches (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  employee_id uuid NOT NULL,
  work_date   date NOT NULL,
  punched_at  timestamptz NOT NULL DEFAULT now(),
  direction   text NOT NULL CHECK (direction IN ('in', 'out')),
  source      text NOT NULL DEFAULT 'web' CHECK (source IN ('web')),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE attendance_punches IS 'Web check-ins and check-outs (IMP-067). Never changed or deleted; a correction overrides a day.';
CREATE INDEX attendance_punches_employee_idx ON attendance_punches (tenant_id, employee_id, work_date, punched_at);
SELECT app.apply_tenant_policy('attendance_punches');

-- A punch is on the company's date of its time, and the opposite of the day's last punch.
-- The application cannot set the time, date or source (column grants), so its punches are
-- always now, on the web; only the owner (demo and test data) records earlier ones.
-- +goose StatementBegin
CREATE FUNCTION app.stamp_attendance_punch() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  last text;
BEGIN
  SELECT (NEW.punched_at AT TIME ZONE t.timezone)::date INTO NEW.work_date FROM public.tenants t WHERE t.id = NEW.tenant_id;
  SELECT p.direction INTO last FROM public.attendance_punches p
   WHERE p.tenant_id = NEW.tenant_id AND p.employee_id = NEW.employee_id AND p.work_date = NEW.work_date
   ORDER BY p.punched_at DESC, p.id DESC LIMIT 1;
  IF NEW.direction = coalesce(last, 'out') THEN
    RAISE EXCEPTION 'punch % repeats the last punch of the day', NEW.direction USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER attendance_punches_stamp BEFORE INSERT ON attendance_punches FOR EACH ROW EXECUTE FUNCTION app.stamp_attendance_punch();

CREATE TABLE attendance_corrections (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  work_date           date NOT NULL,
  check_in            time(0) NOT NULL,
  check_out           time(0) NOT NULL,
  reason              text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  approval_request_id uuid,
  decision_comment    text CHECK (length(decision_comment) <= 2000),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests (tenant_id, id),
  CHECK (check_out > check_in),
  CHECK (extract(minute FROM check_in)::int % 15 = 0 AND extract(minute FROM check_out)::int % 15 = 0)
);
COMMENT ON TABLE attendance_corrections IS 'Requested check-in and check-out for a day (IMP-067); an approved one replaces the day''s punches.';
CREATE UNIQUE INDEX attendance_corrections_one_pending ON attendance_corrections (tenant_id, employee_id, work_date) WHERE status = 'pending';
CREATE INDEX attendance_corrections_employee_idx ON attendance_corrections (tenant_id, employee_id, work_date DESC);
CREATE INDEX attendance_corrections_status_idx ON attendance_corrections (tenant_id, status, work_date DESC);
SELECT app.apply_tenant_policy('attendance_corrections');
CREATE TRIGGER attendance_corrections_updated_at BEFORE UPDATE ON attendance_corrections FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- A correction leaves pending once, and never comes back.
-- +goose StatementBegin
CREATE FUNCTION app.guard_correction_status() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'attendance correction % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  -- A decision's comment is fixed with it (review CL-S9-1 #4).
  IF OLD.status <> 'pending' AND NEW.decision_comment IS DISTINCT FROM OLD.decision_comment THEN
    RAISE EXCEPTION 'attendance correction % is decided; its comment cannot change', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER attendance_corrections_status BEFORE UPDATE ON attendance_corrections FOR EACH ROW EXECUTE FUNCTION app.guard_correction_status();
REVOKE EXECUTE ON FUNCTION app.stamp_attendance_punch(), app.guard_correction_status() FROM PUBLIC;

REVOKE INSERT, UPDATE, DELETE ON attendance_punches, attendance_corrections FROM acube_app;
GRANT SELECT ON attendance_punches, attendance_corrections TO acube_app;
GRANT INSERT (tenant_id, employee_id, direction) ON attendance_punches TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, work_date, check_in, check_out, reason, approval_request_id) ON attendance_corrections TO acube_app;
GRANT UPDATE (status, decision_comment) ON attendance_corrections TO acube_app;

-- Punches and corrections are seen by the employee, their reporting manager and
-- attendance.view or attendance.manage holders covering them; a correction also by its
-- approver. Only the employee punches and files corrections; the employee (cancel) and the
-- approver (decide) change a correction's status.
CREATE POLICY attendance_punches_select ON attendance_punches AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR app.bound_user_covers_employee('attendance.view', employee_id) OR app.bound_user_covers_employee('attendance.manage', employee_id));
CREATE POLICY attendance_punches_insert ON attendance_punches AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id));
CREATE POLICY attendance_corrections_select ON attendance_corrections AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id))
         OR app.bound_user_covers_employee('attendance.view', employee_id) OR app.bound_user_covers_employee('attendance.manage', employee_id));
CREATE POLICY attendance_corrections_insert ON attendance_corrections AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id) AND status = 'pending');
CREATE POLICY attendance_corrections_update ON attendance_corrections AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id)))
  WITH CHECK ((app.bound_user_is_employee(employee_id) AND status = 'cancelled')
              OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id) AND NOT app.bound_user_is_employee(employee_id)));

-- Approved leave in a date range, for an attendance month: whoever may read the employee's
-- punches sees which days were leave and its type's name, without a leave code (review
-- CL-S9-1 #1). Definer: it reads leave past the leave policies, for those readers only.
-- +goose StatementBegin
CREATE FUNCTION app.attendance_leave_days(p_employee uuid, p_from date, p_to date)
RETURNS TABLE (start_date date, end_date date, start_half text, end_half text, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT l.start_date, l.end_date, l.start_half, l.end_half, t.name
    FROM public.leave_requests l JOIN public.leave_types t ON t.tenant_id = l.tenant_id AND t.id = l.leave_type_id
   WHERE l.tenant_id = app.current_tenant_id() AND l.employee_id = p_employee AND l.status = 'approved'
     AND l.start_date <= p_to AND l.end_date >= p_from
     AND (app.bound_user_is_employee(p_employee) OR app.bound_user_manages_employee(p_employee)
          OR app.bound_user_covers_employee('attendance.view', p_employee) OR app.bound_user_covers_employee('attendance.manage', p_employee))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.attendance_leave_days(uuid, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.attendance_leave_days(uuid, date, date) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00025 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE attendance_corrections;
DROP TABLE attendance_punches;
DROP FUNCTION app.attendance_leave_days(uuid, date, date);
DROP FUNCTION app.guard_correction_status();
DROP FUNCTION app.stamp_attendance_punch();
DELETE FROM app.application_audit_actions WHERE action LIKE 'attendance.%';
DELETE FROM public.role_permissions WHERE permission_code IN ('attendance.view', 'attendance.manage');
DELETE FROM app.default_role_permissions WHERE permission_code IN ('attendance.view', 'attendance.manage');
DELETE FROM app.permission_codes WHERE code IN ('attendance.view', 'attendance.manage');
