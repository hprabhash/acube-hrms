-- S12 migration 00026 (IMP-068): weekly timesheets on provisional rules (BR-TIM-001 and
-- BR-APR-001 open). A week runs Monday to Sunday. Its entries are hours against projects the
-- employee is assigned to on the entry's date, with an optional plain-text Jira reference
-- (TIME-002, no Jira API), a short title, and estimated and actual hours in quarter hours.
-- A day's actual hours are at most 12 (the design's sample policy value; the handbook's 8
-- hours and extra-hours approval wait for BR-TIM-001). The employee edits a week while it is
-- a draft or rejected, and submits it; the same approver as leave (app.leave_approver; X-18
-- open) approves it, which locks it, or rejects it with a reason, which returns it to the
-- employee. Reopening an approved week waits for BR-TIM-001.
-- Permission code timesheets.view maps onto the role matrix row "Timesheets", V a
-- (docs/product/ROLE_PERMISSION_MATRIX.md): hr uses it and org_admin may assign it (matrix 5a).
-- Existing companies' system roles get the same.

-- +goose Up
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('timesheets.view', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'timesheets.view', 'use'), ('org_admin', 'timesheets.view', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code = 'timesheets.view'
ON CONFLICT DO NOTHING;

INSERT INTO app.application_audit_actions (action) VALUES
  ('timesheet.entry_added'), ('timesheet.entry_updated'), ('timesheet.entry_deleted'),
  ('timesheet.week_copied'), ('timesheet.week_submitted');

CREATE TABLE timesheet_weeks (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  week_start          date NOT NULL CHECK (extract(isodow FROM week_start) = 1),
  status              text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'rejected')),
  approval_request_id uuid,
  decision_comment    text CHECK (length(decision_comment) <= 2000),
  submitted_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, employee_id, week_start),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests (tenant_id, id),
  CHECK ((status = 'draft') = (approval_request_id IS NULL))
);
COMMENT ON TABLE timesheet_weeks IS 'An employee''s week of timesheet entries and its approval (IMP-068).';
CREATE INDEX timesheet_weeks_status_idx ON timesheet_weeks (tenant_id, status, week_start DESC);
SELECT app.apply_tenant_policy('timesheet_weeks');
CREATE TRIGGER timesheet_weeks_updated_at BEFORE UPDATE ON timesheet_weeks FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE timesheet_entries (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  week_id         uuid NOT NULL,
  employee_id     uuid NOT NULL,
  work_date       date NOT NULL,
  project_id      uuid NOT NULL,
  jira_ref        text CHECK (jira_ref ~ '^[A-Z][A-Z0-9_]{0,19}-[0-9]{1,9}$'),
  title           text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  estimated_hours numeric(4, 2) NOT NULL CHECK (estimated_hours >= 0 AND estimated_hours <= 24 AND estimated_hours * 4 = trunc(estimated_hours * 4)),
  actual_hours    numeric(4, 2) NOT NULL CHECK (actual_hours >= 0 AND actual_hours <= 24 AND actual_hours * 4 = trunc(actual_hours * 4)),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, week_id) REFERENCES timesheet_weeks (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects (tenant_id, id)
);
COMMENT ON TABLE timesheet_entries IS 'Hours against an assigned project on a day of a timesheet week (IMP-068).';
CREATE INDEX timesheet_entries_week_idx ON timesheet_entries (tenant_id, week_id, work_date);
CREATE INDEX timesheet_entries_project_idx ON timesheet_entries (tenant_id, project_id, work_date);
SELECT app.apply_tenant_policy('timesheet_entries');
CREATE TRIGGER timesheet_entries_updated_at BEFORE UPDATE ON timesheet_entries FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- An entry belongs to an editable week of the same employee, falls in that week, uses a
-- project (not closed) the employee is assigned to on that day, and keeps the day within 12 actual hours.
-- Invoker: everything it reads is readable by the employee who writes the entry.
-- +goose StatementBegin
CREATE FUNCTION app.guard_timesheet_entry() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  w record;
  day_total numeric;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT x.status INTO w FROM public.timesheet_weeks x WHERE x.tenant_id = OLD.tenant_id AND x.id = OLD.week_id;
    IF w.status NOT IN ('draft', 'rejected') THEN
      RAISE EXCEPTION 'timesheet week % is %; its entries cannot change', OLD.week_id, w.status USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    IF NEW.week_id <> OLD.week_id OR NEW.employee_id <> OLD.employee_id THEN
      RAISE EXCEPTION 'a timesheet entry stays in its week' USING ERRCODE = '23514';
    END IF;
  END IF;
  SELECT x.employee_id, x.week_start, x.status INTO w FROM public.timesheet_weeks x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.week_id;
  IF w.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'timesheet week % is %; its entries cannot change', NEW.week_id, w.status USING ERRCODE = '23514';
  END IF;
  IF w.employee_id <> NEW.employee_id OR NEW.work_date NOT BETWEEN w.week_start AND w.week_start + 6 THEN
    RAISE EXCEPTION 'timesheet entry is outside its week' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.project_assignments a
                   JOIN public.projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id AND p.status <> 'closed'
                  WHERE a.tenant_id = NEW.tenant_id AND a.employee_id = NEW.employee_id AND a.project_id = NEW.project_id
                    AND a.start_date <= NEW.work_date AND (a.end_date IS NULL OR a.end_date >= NEW.work_date)) THEN
    RAISE EXCEPTION 'not assigned to project % on %', NEW.project_id, NEW.work_date USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(sum(e.actual_hours), 0) INTO day_total FROM public.timesheet_entries e
   WHERE e.tenant_id = NEW.tenant_id AND e.employee_id = NEW.employee_id AND e.work_date = NEW.work_date AND e.id <> NEW.id;
  IF day_total + NEW.actual_hours > 12 THEN
    RAISE EXCEPTION 'more than 12 hours on %', NEW.work_date USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER timesheet_entries_guard BEFORE INSERT OR UPDATE OR DELETE ON timesheet_entries FOR EACH ROW EXECUTE FUNCTION app.guard_timesheet_entry();

-- A week goes draft or rejected → submitted → approved or rejected. An approved week never
-- changes. The decision comment changes only with the status. A week is submitted only with
-- its own pending timesheet request (CL-S12-1 #3).
-- +goose StatementBegin
CREATE FUNCTION app.guard_timesheet_week() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.employee_id <> OLD.employee_id OR NEW.week_start <> OLD.week_start THEN
    RAISE EXCEPTION 'a timesheet week keeps its employee and dates' USING ERRCODE = '23514';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status IN ('draft', 'rejected') AND NEW.status = 'submitted')
       OR (OLD.status = 'submitted' AND NEW.status IN ('approved', 'rejected'))) THEN
    RAISE EXCEPTION 'timesheet week % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'submitted' AND OLD.status <> 'submitted' AND NOT EXISTS (
       SELECT 1 FROM public.approval_requests r
        WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.approval_request_id
          AND r.request_type = 'timesheet.week' AND r.subject_id = NEW.id AND r.status = 'pending') THEN
    RAISE EXCEPTION 'timesheet week % is submitted only with its own pending request', OLD.id USING ERRCODE = '23514';
  END IF;
  IF NEW.status = OLD.status AND (NEW.decision_comment IS DISTINCT FROM OLD.decision_comment
                                  OR NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id) THEN
    RAISE EXCEPTION 'timesheet week % changes its decision only with its status', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER timesheet_weeks_guard BEFORE UPDATE ON timesheet_weeks FOR EACH ROW EXECUTE FUNCTION app.guard_timesheet_week();
REVOKE EXECUTE ON FUNCTION app.guard_timesheet_entry(), app.guard_timesheet_week() FROM PUBLIC;

REVOKE INSERT, UPDATE, DELETE ON timesheet_weeks, timesheet_entries FROM acube_app;
GRANT SELECT ON timesheet_weeks, timesheet_entries TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, week_start) ON timesheet_weeks TO acube_app;
GRANT UPDATE (status, approval_request_id, decision_comment, submitted_at) ON timesheet_weeks TO acube_app;
GRANT INSERT (id, tenant_id, week_id, employee_id, work_date, project_id, jira_ref, title, estimated_hours, actual_hours) ON timesheet_entries TO acube_app;
GRANT UPDATE (work_date, project_id, jira_ref, title, estimated_hours, actual_hours) ON timesheet_entries TO acube_app;
GRANT DELETE ON timesheet_entries TO acube_app;

-- Weeks and entries are seen by the employee, their reporting manager, timesheets.view
-- holders covering them, and the week's approver. Only the employee writes entries and
-- submits; the approver (never the employee) decides.
CREATE POLICY timesheet_weeks_select ON timesheet_weeks AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR app.bound_user_covers_employee('timesheets.view', employee_id)
         OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id)));
CREATE POLICY timesheet_weeks_insert ON timesheet_weeks AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id) AND status = 'draft');
CREATE POLICY timesheet_weeks_update ON timesheet_weeks AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id)))
  WITH CHECK ((app.bound_user_is_employee(employee_id) AND status = 'submitted')
              OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id) AND NOT app.bound_user_is_employee(employee_id)
                  AND status IN ('approved', 'rejected')));
CREATE POLICY timesheet_entries_select ON timesheet_entries AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR app.bound_user_covers_employee('timesheets.view', employee_id)
         OR EXISTS (SELECT 1 FROM public.timesheet_weeks w WHERE w.tenant_id = timesheet_entries.tenant_id AND w.id = timesheet_entries.week_id
                       AND w.approval_request_id IS NOT NULL AND app.bound_user_approves(w.approval_request_id)));
CREATE POLICY timesheet_entries_insert ON timesheet_entries AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id));
CREATE POLICY timesheet_entries_update ON timesheet_entries AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id)) WITH CHECK (app.bound_user_is_employee(employee_id));
CREATE POLICY timesheet_entries_delete ON timesheet_entries AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_is_employee(employee_id));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00026 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE timesheet_entries;
DROP TABLE timesheet_weeks;
DROP FUNCTION app.guard_timesheet_week();
DROP FUNCTION app.guard_timesheet_entry();
DELETE FROM app.application_audit_actions WHERE action LIKE 'timesheet.%';
DELETE FROM public.role_permissions WHERE permission_code = 'timesheets.view';
DELETE FROM app.default_role_permissions WHERE permission_code = 'timesheets.view';
DELETE FROM app.permission_codes WHERE code = 'timesheets.view';
