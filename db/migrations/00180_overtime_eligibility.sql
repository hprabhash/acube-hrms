-- +goose Up
-- Z-32g2 (owner decision D-22b (5), second part): overtime is paid only for employees HR marks as
-- overtime-eligible, with their consent recorded and the manager's approval; no one is eligible
-- until HR marks them.
--   1. overtime_eligibility: HR's mark, from a date, with the date the employee's written consent
--      was given (on or before the mark's start; OSH Code s.27 first proviso), ended on a date
--      when consent is withdrawn or HR ends it. One open mark per employee; never deleted. HR never
--      marks themselves.
--   2. overtime_approvals: the employee's current direct manager approves a month's overtime, up to
--      what was counted in the weeks the employee was eligible, once per employee and month; it may
--      be changed or withdrawn until the month's payroll is approved (then frozen, ACB12). Nobody
--      approves their own. Payroll pays only approved minutes (Z-32g3).
CREATE TABLE overtime_eligibility (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  eligible_from       date NOT NULL,
  consent_on          date NOT NULL CHECK (consent_on <= eligible_from),
  ended_on            date CHECK (ended_on IS NULL OR ended_on >= eligible_from),
  end_reason          text CHECK (end_reason IS NULL OR length(end_reason) BETWEEN 3 AND 500),
  marked_by_user_id   uuid,
  ended_by_user_id    uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK ((ended_on IS NULL) = (end_reason IS NULL)),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, marked_by_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, ended_by_user_id) REFERENCES users (tenant_id, id)
);
CREATE UNIQUE INDEX overtime_eligibility_open ON overtime_eligibility (tenant_id, employee_id) WHERE ended_on IS NULL;
CREATE INDEX overtime_eligibility_employee_idx ON overtime_eligibility (tenant_id, employee_id, eligible_from);
COMMENT ON TABLE overtime_eligibility IS 'Z-32g2 (D-22b (5)): HR marks an employee overtime-eligible from a date, with the date of their written consent; ended when consent is withdrawn or HR ends it. One open mark per employee; never deleted.';
CREATE TRIGGER overtime_eligibility_no_delete BEFORE DELETE ON overtime_eligibility FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER overtime_eligibility_no_truncate BEFORE TRUNCATE ON overtime_eligibility FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
SELECT app.apply_tenant_policy('overtime_eligibility');
REVOKE ALL ON overtime_eligibility FROM acube_app, acube_platform;
GRANT SELECT ON overtime_eligibility TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, eligible_from, consent_on), UPDATE (ended_on, end_reason) ON overtime_eligibility TO acube_app;
CREATE POLICY overtime_eligibility_select ON overtime_eligibility AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR app.bound_user_covers_employee('attendance.view', employee_id) OR app.bound_user_covers_employee('attendance.manage', employee_id));
CREATE POLICY overtime_eligibility_insert ON overtime_eligibility AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('attendance.manage', employee_id) AND NOT app.bound_user_is_employee(employee_id));
CREATE POLICY overtime_eligibility_update ON overtime_eligibility AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('attendance.manage', employee_id) AND NOT app.bound_user_is_employee(employee_id))
  WITH CHECK (app.bound_user_covers_employee('attendance.manage', employee_id) AND NOT app.bound_user_is_employee(employee_id));
-- +goose StatementBegin
CREATE FUNCTION app.overtime_eligibility_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.marked_by_user_id := app.current_user_id();
    NEW.ended_on := NULL; NEW.end_reason := NULL; NEW.ended_by_user_id := NULL;
  ELSE
    IF OLD.ended_on IS NOT NULL THEN
      RAISE EXCEPTION 'an ended overtime eligibility stays ended' USING ERRCODE = '23514';
    END IF;
    NEW.ended_by_user_id := app.current_user_id();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.overtime_eligibility_stamp() FROM PUBLIC;
CREATE TRIGGER overtime_eligibility_stamp BEFORE INSERT OR UPDATE ON overtime_eligibility FOR EACH ROW EXECUTE FUNCTION app.overtime_eligibility_stamp();

CREATE TABLE overtime_approvals (
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  month               date NOT NULL CHECK (extract(day FROM month) = 1),
  minutes             integer NOT NULL CHECK (minutes BETWEEN 1 AND 44640),
  counted_minutes     integer NOT NULL CHECK (counted_minutes >= minutes),
  approved_by_user_id uuid NOT NULL,
  approved_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, employee_id, month),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, approved_by_user_id) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE overtime_approvals IS 'Z-32g2 (D-22b (5)): the direct manager''s approval of an eligible employee''s overtime for a month, up to the payable minutes counted when approved; changed or withdrawn until the month''s payroll is approved. Payroll pays these minutes (Z-32g3).';
SELECT app.apply_tenant_policy('overtime_approvals');
REVOKE ALL ON overtime_approvals FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON overtime_approvals TO acube_app;
GRANT INSERT (tenant_id, employee_id, month, minutes, counted_minutes, approved_by_user_id), UPDATE (minutes, counted_minutes, approved_by_user_id, approved_at) ON overtime_approvals TO acube_app;
CREATE POLICY overtime_approvals_select ON overtime_approvals AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR app.bound_user_covers_employee('attendance.view', employee_id) OR app.bound_user_covers_employee('attendance.manage', employee_id)
         OR app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage') OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY overtime_approvals_insert ON overtime_approvals AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_manages_employee(employee_id) AND NOT app.bound_user_is_employee(employee_id) AND approved_by_user_id = (SELECT app.current_user_id()));
CREATE POLICY overtime_approvals_update ON overtime_approvals AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_manages_employee(employee_id) AND NOT app.bound_user_is_employee(employee_id))
  WITH CHECK (app.bound_user_manages_employee(employee_id) AND NOT app.bound_user_is_employee(employee_id) AND approved_by_user_id = (SELECT app.current_user_id()));
CREATE POLICY overtime_approvals_delete ON overtime_approvals AS RESTRICTIVE FOR DELETE TO acube_app
  USING (app.bound_user_manages_employee(employee_id) AND NOT app.bound_user_is_employee(employee_id));
-- +goose StatementBegin
CREATE FUNCTION app.overtime_approval_period_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.tenant_id ELSE NEW.tenant_id END;
  v_closed date;
BEGIN
  -- The lock payroll approval takes before reading its inputs (00038), so an approval racing a run's
  -- approval is seen by one or the other.
  PERFORM pg_advisory_xact_lock(hashtextextended('payroll-leave:' || v_tenant::text, 0));
  v_closed := app.policy_closed_through_of(v_tenant, 'attendance');
  IF v_closed IS NOT NULL AND ((TG_OP <> 'INSERT' AND OLD.month <= v_closed) OR (TG_OP <> 'DELETE' AND NEW.month <= v_closed)) THEN
    RAISE EXCEPTION 'the payroll month is approved: its overtime approvals are final' USING ERRCODE = 'ACB12';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.overtime_approval_period_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER overtime_approvals_period BEFORE INSERT OR UPDATE OR DELETE ON overtime_approvals FOR EACH ROW EXECUTE FUNCTION app.overtime_approval_period_guard();
CREATE TRIGGER overtime_approvals_no_truncate BEFORE TRUNCATE ON overtime_approvals FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

INSERT INTO app.application_audit_actions (action) VALUES
  ('attendance.overtime_eligibility_set'), ('attendance.overtime_eligibility_ended'), ('attendance.overtime_approved'), ('attendance.overtime_approval_withdrawn');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00180 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN
  ('attendance.overtime_eligibility_set', 'attendance.overtime_eligibility_ended', 'attendance.overtime_approved', 'attendance.overtime_approval_withdrawn');
DROP TABLE overtime_approvals;
DROP FUNCTION app.overtime_approval_period_guard();
DROP TABLE overtime_eligibility;
DROP FUNCTION app.overtime_eligibility_stamp();
