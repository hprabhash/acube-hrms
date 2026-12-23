-- +goose Up
-- Migration 00236 (Z-92c; owner decision D-43, 2026-12-23; KL-122; IMP-378): leave encashment on
-- request. In the last month of the leave year an employee may ask to encash earned days of a paid
-- leave type, up to a company limit set on Leave > Policy (default: the days above the
-- carry-forward cap). HR (leave.manage covering the employee, never the employee) approves or
-- rejects it; an approved request takes its days off the year's balance as a leave adjustment, and
-- payroll pays it in the next monthly run at the leave policy's encashment rate, like the year-end
-- encashment of 00155. Provisional until a CA confirms; no compliance is claimed.
--   1. leave_policy_settings.encash_request_limit: the days a year an employee may ask to encash of
--      one leave type; null (the default) means the days above the carry-forward cap; 0 offers none.
--      Part of the leave_policy area, so every change is a version and the area's lock holds it.
--   2. leave_encashment_requests: the requests, pending, then approved, rejected or cancelled once.
--      The employee asks and cancels; HR decides. An approved one names its leave adjustment.
--   3. payroll_run_leave_encashments also pays a request (request_id), exactly one of a closing line
--      or a request per row; a run pays all its days, to its own employee, in a run of December of
--      its year or later (or a leaver's settlement). Approval refuses a request another approved or
--      paid run has paid, as for closing lines.
--   4. app.leave_encashments_due(period) also lists approved requests no approved or paid run has
--      paid, with a request flag (its return type changes, so it is dropped and created again).
--   5. Notice types leave.encashment_requested (to HR covering the employee), and
--      leave.encashment_approved and _rejected (to the employee); audit actions leave.encashment_requested, _cancelled, _approved and _rejected.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
ALTER TABLE leave_policy_settings ADD COLUMN encash_request_limit numeric(5, 1)
  CHECK (encash_request_limit IS NULL OR (encash_request_limit BETWEEN 0 AND 365 AND encash_request_limit * 2 = trunc(encash_request_limit * 2)));
GRANT UPDATE (encash_request_limit) ON leave_policy_settings TO acube_app;
COMMENT ON COLUMN leave_policy_settings.encash_request_limit IS 'D-43 (Z-92c, IMP-378): the days a leave year an employee may ask to encash of one leave type, in its last month; null: the days above the carry-forward cap; 0: none. Provisional.';

-- 2.
CREATE TABLE leave_encashment_requests (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  employee_id        uuid NOT NULL,
  leave_type_id      uuid NOT NULL,
  year               integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  days               numeric(5, 1) NOT NULL CHECK (days > 0 AND days <= 365 AND days * 2 = trunc(days * 2)),
  reason             text CHECK (reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 500),
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by_user_id uuid,
  decided_at         timestamptz,
  decision_comment   text CHECK (decision_comment IS NULL OR length(btrim(decision_comment)) BETWEEN 1 AND 2000),
  adjustment_id      uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, adjustment_id) REFERENCES leave_adjustments (tenant_id, id),
  CHECK ((status = 'approved') = (adjustment_id IS NOT NULL)),
  CHECK ((status IN ('approved', 'rejected')) = (decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL))
);
COMMENT ON TABLE leave_encashment_requests IS 'D-43 (Z-92c, KL-122, IMP-378): an employee''s request, in the leave year''s last month, to encash earned days of a paid leave type; HR decides; an approved one is a leave adjustment and is paid by payroll. Provisional.';
CREATE INDEX leave_encashment_requests_employee_idx ON leave_encashment_requests (tenant_id, employee_id, year DESC);
CREATE INDEX leave_encashment_requests_pending_idx ON leave_encashment_requests (tenant_id, created_at) WHERE status = 'pending';
CREATE UNIQUE INDEX leave_encashment_requests_one_pending ON leave_encashment_requests (tenant_id, employee_id, leave_type_id, year) WHERE status = 'pending';
SELECT app.apply_tenant_policy('leave_encashment_requests');

-- A request is decided or cancelled once; the employee only cancels; HR, never the employee, decides.
-- +goose StatementBegin
CREATE FUNCTION app.leave_encashment_request_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.decided_by_user_id IS NOT NULL OR NEW.adjustment_id IS NOT NULL THEN
      RAISE EXCEPTION 'a leave encashment request starts pending' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'a decided or cancelled leave encashment request does not change' USING ERRCODE = '23514';
  END IF;
  IF (NEW.tenant_id, NEW.employee_id, NEW.leave_type_id, NEW.year, NEW.days, NEW.reason, NEW.created_at)
     IS DISTINCT FROM (OLD.tenant_id, OLD.employee_id, OLD.leave_type_id, OLD.year, OLD.days, OLD.reason, OLD.created_at) THEN
    RAISE EXCEPTION 'only a leave encashment request''s decision changes' USING ERRCODE = '23514';
  END IF;
  IF app.bound_user_is_employee(NEW.employee_id) THEN
    IF NEW.status <> 'cancelled' THEN
      RAISE EXCEPTION 'an employee does not decide their own leave encashment request' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.status = 'cancelled' THEN
    RAISE EXCEPTION 'only the employee cancels a leave encashment request' USING ERRCODE = '42501';
  ELSIF NEW.decided_by_user_id IS DISTINCT FROM app.current_user_id() THEN
    RAISE EXCEPTION 'the decider is the bound user' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.leave_encashment_request_guard() FROM PUBLIC;
CREATE TRIGGER leave_encashment_requests_guard BEFORE INSERT OR UPDATE ON leave_encashment_requests
  FOR EACH ROW EXECUTE FUNCTION app.leave_encashment_request_guard();

REVOKE ALL ON leave_encashment_requests FROM acube_app;
GRANT SELECT ON leave_encashment_requests TO acube_app;
GRANT INSERT (tenant_id, employee_id, leave_type_id, year, days, reason) ON leave_encashment_requests TO acube_app;
GRANT UPDATE (status, decided_by_user_id, decided_at, decision_comment, adjustment_id) ON leave_encashment_requests TO acube_app;
CREATE POLICY leave_encashment_requests_select ON leave_encashment_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (employee_id IN (SELECT app.bound_user_employees())
         OR app.bound_user_covers_employee('leave.manage', employee_id) OR app.bound_user_covers_employee('leave.view', employee_id));
CREATE POLICY leave_encashment_requests_insert ON leave_encashment_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (employee_id IN (SELECT app.bound_user_employees()));
CREATE POLICY leave_encashment_requests_update ON leave_encashment_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (employee_id IN (SELECT app.bound_user_employees()) OR app.bound_user_covers_employee('leave.manage', employee_id))
  WITH CHECK (employee_id IN (SELECT app.bound_user_employees()) OR app.bound_user_covers_employee('leave.manage', employee_id));

-- 3.
ALTER TABLE payroll_run_leave_encashments DROP CONSTRAINT payroll_run_leave_encashments_pkey;
ALTER TABLE payroll_run_leave_encashments ALTER COLUMN closing_line_id DROP NOT NULL;
ALTER TABLE payroll_run_leave_encashments ADD COLUMN request_id uuid;
ALTER TABLE payroll_run_leave_encashments ADD CONSTRAINT payroll_run_leave_encashments_request_fkey
  FOREIGN KEY (tenant_id, request_id) REFERENCES leave_encashment_requests (tenant_id, id);
ALTER TABLE payroll_run_leave_encashments ADD CONSTRAINT payroll_run_leave_encashments_one_source
  CHECK (num_nonnulls(closing_line_id, request_id) = 1);
CREATE UNIQUE INDEX payroll_run_leave_encashments_line_key ON payroll_run_leave_encashments (tenant_id, run_id, closing_line_id) WHERE closing_line_id IS NOT NULL;
CREATE UNIQUE INDEX payroll_run_leave_encashments_request_key ON payroll_run_leave_encashments (tenant_id, run_id, request_id) WHERE request_id IS NOT NULL;
CREATE INDEX payroll_run_leave_encashments_request_idx ON payroll_run_leave_encashments (tenant_id, request_id) WHERE request_id IS NOT NULL;
COMMENT ON TABLE payroll_run_leave_encashments IS 'Leave days encashed, paid by a monthly run or a leaver''s settlement: a closed year''s OSH encashment (Z-27g, KL-122; F2), or an approved request (Z-92c, D-43).';
GRANT INSERT (request_id) ON payroll_run_leave_encashments TO acube_app;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_leave_encashment_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_kind text;
  v_period date;
  v_employee uuid;
  v_days numeric;
  v_year integer;
  v_status text;
BEGIN
  SELECT r.kind, r.period INTO v_kind, v_period FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id;
  IF v_kind IS NULL OR v_kind NOT IN ('regular', 'settlement') THEN
    RAISE EXCEPTION 'leave encashment is paid by a monthly run or a settlement' USING ERRCODE = '23514';
  END IF;
  IF NEW.request_id IS NOT NULL THEN
    SELECT q.employee_id, q.days, q.year, q.status INTO v_employee, v_days, v_year, v_status
      FROM public.leave_encashment_requests q WHERE q.tenant_id = NEW.tenant_id AND q.id = NEW.request_id;
    IF v_status IS DISTINCT FROM 'approved' THEN
      RAISE EXCEPTION 'a run pays only an approved leave encashment request' USING ERRCODE = '23514';
    END IF;
    IF v_employee IS DISTINCT FROM NEW.employee_id OR v_days IS DISTINCT FROM NEW.days THEN
      RAISE EXCEPTION 'a run pays all the days a request encashed, to its own employee' USING ERRCODE = '23514';
    END IF;
    IF v_kind = 'regular' AND v_period < make_date(v_year, 12, 1) THEN
      RAISE EXCEPTION 'a leave encashment request is paid in December of its year or later' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  SELECT l.employee_id, l.encashed, c.year INTO v_employee, v_days, v_year
    FROM public.leave_year_closing_lines l JOIN public.leave_year_closings c ON c.tenant_id = l.tenant_id AND c.id = l.closing_id
   WHERE l.tenant_id = NEW.tenant_id AND l.id = NEW.closing_line_id;
  IF v_employee IS DISTINCT FROM NEW.employee_id OR v_days IS DISTINCT FROM NEW.days THEN
    RAISE EXCEPTION 'a run pays all the days a closing line encashed, to its own employee' USING ERRCODE = '23514';
  END IF;
  IF v_year >= extract(year FROM v_period) THEN
    RAISE EXCEPTION 'year-end leave encashment is paid in a month after the closed year' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_leave_encashments_unpaid() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved'
     AND EXISTS (SELECT 1 FROM public.payroll_run_leave_encashments a WHERE a.tenant_id = NEW.tenant_id AND a.run_id = NEW.id) THEN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'approve a payroll run with leave encashment under READ COMMITTED' USING ERRCODE = '25001';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-arrears:' || NEW.tenant_id::text, 0));
    IF EXISTS (SELECT 1 FROM public.payroll_run_leave_encashments a
                 JOIN public.payroll_run_leave_encashments o ON o.tenant_id = a.tenant_id AND o.run_id <> a.run_id
                  AND (o.closing_line_id = a.closing_line_id OR o.request_id = a.request_id)
                 JOIN public.payroll_runs p ON p.tenant_id = o.tenant_id AND p.id = o.run_id
                WHERE a.tenant_id = NEW.tenant_id AND a.run_id = NEW.id AND p.status IN ('approved', 'disbursed')) THEN
      RAISE EXCEPTION 'payroll run % pays leave encashment another run has paid', NEW.id USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- 4.
DROP FUNCTION app.leave_encashments_due(date);
-- +goose StatementBegin
CREATE FUNCTION app.leave_encashments_due(p_period date)
RETURNS TABLE (closing_line_id uuid, employee_id uuid, leave_type text, year integer, days numeric, request boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT * FROM (
    SELECT l.id, l.employee_id, t.name, c.year, l.encashed, false
      FROM public.leave_year_closing_lines l
      JOIN public.leave_year_closings c ON c.tenant_id = l.tenant_id AND c.id = l.closing_id
      JOIN public.leave_types t ON t.tenant_id = l.tenant_id AND t.id = l.leave_type_id
     WHERE l.tenant_id = app.current_tenant_id() AND l.encashed > 0 AND c.year < extract(year FROM p_period)
       AND app.current_user_id() IS NOT NULL AND app.bound_user_all_scope('payroll.runs.manage')
       AND NOT EXISTS (SELECT 1 FROM public.payroll_run_leave_encashments a
                         JOIN public.payroll_runs r ON r.tenant_id = a.tenant_id AND r.id = a.run_id
                        WHERE a.tenant_id = l.tenant_id AND a.closing_line_id = l.id AND r.status IN ('approved', 'disbursed'))
    UNION ALL
    SELECT q.id, q.employee_id, t.name, q.year, q.days, true
      FROM public.leave_encashment_requests q
      JOIN public.leave_types t ON t.tenant_id = q.tenant_id AND t.id = q.leave_type_id
     WHERE q.tenant_id = app.current_tenant_id() AND q.status = 'approved' AND p_period >= make_date(q.year, 12, 1)
       AND app.current_user_id() IS NOT NULL AND app.bound_user_all_scope('payroll.runs.manage')
       AND NOT EXISTS (SELECT 1 FROM public.payroll_run_leave_encashments a
                         JOIN public.payroll_runs r ON r.tenant_id = a.tenant_id AND r.id = a.run_id
                        WHERE a.tenant_id = q.tenant_id AND a.request_id = q.id AND r.status IN ('approved', 'disbursed'))
  ) d ORDER BY 2, 4, 6, 3
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_encashments_due(date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.leave_encashments_due(date) TO acube_app;
COMMENT ON FUNCTION app.leave_encashments_due(date) IS 'Leave days encashed that no approved or paid run has paid, for a run of the given month: closed years'' OSH encashment before it (F2, Z-27g), and approved requests of its year''s December or earlier (request true; D-43, Z-92c); the first column is the closing line or the request. To all-branch payroll run managers (KL-122).';

-- 5.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (100, 'leave.encashment_requested', 'approvals', 'Someone asked to encash leave', '/hr/leave/encashments', true, false, 'Leave & attendance', 'Leave encashment requested',
     'To HR covering the employee when they ask to encash leave', 'A leave encashment request is waiting', 'Hi {first_name}, an employee at {company} asked to encash earned leave. It waits for your decision on Leave policy, Encashment requests.'),
  (101, 'leave.encashment_approved', 'approvals', 'Your request to encash leave was approved', '/leave', true, false, 'Leave & attendance', 'Leave encashment approved',
     'To the employee when HR approves their leave encashment request', 'Your leave encashment request was approved', 'Hi {first_name}, HR at {company} approved your request to encash earned leave. It is paid with your next monthly salary.'),
  (102, 'leave.encashment_rejected', 'approvals', 'Your request to encash leave was rejected', '/leave', true, false, 'Leave & attendance', 'Leave encashment rejected',
     'To the employee when HR rejects their leave encashment request', 'Your leave encashment request was rejected', 'Hi {first_name}, HR at {company} rejected your request to encash earned leave. The days stay in your balance.');
INSERT INTO app.application_audit_actions (action) VALUES
  ('leave.encashment_requested'), ('leave.encashment_cancelled'), ('leave.encashment_approved'), ('leave.encashment_rejected');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00236 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('leave.encashment_requested', 'leave.encashment_cancelled', 'leave.encashment_approved', 'leave.encashment_rejected');
DELETE FROM app.notification_types WHERE notification_type IN ('leave.encashment_requested', 'leave.encashment_approved', 'leave.encashment_rejected');
DROP FUNCTION app.leave_encashments_due(date);
-- +goose StatementBegin
CREATE FUNCTION app.leave_encashments_due(p_period date)
RETURNS TABLE (closing_line_id uuid, employee_id uuid, leave_type text, year integer, days numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT l.id, l.employee_id, t.name, c.year, l.encashed
    FROM public.leave_year_closing_lines l
    JOIN public.leave_year_closings c ON c.tenant_id = l.tenant_id AND c.id = l.closing_id
    JOIN public.leave_types t ON t.tenant_id = l.tenant_id AND t.id = l.leave_type_id
   WHERE l.tenant_id = app.current_tenant_id() AND l.encashed > 0 AND c.year < extract(year FROM p_period)
     AND app.current_user_id() IS NOT NULL AND app.bound_user_all_scope('payroll.runs.manage')
     AND NOT EXISTS (SELECT 1 FROM public.payroll_run_leave_encashments a
                       JOIN public.payroll_runs r ON r.tenant_id = a.tenant_id AND r.id = a.run_id
                      WHERE a.tenant_id = l.tenant_id AND a.closing_line_id = l.id AND r.status IN ('approved', 'disbursed'))
   ORDER BY l.employee_id, c.year, t.name
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_encashments_due(date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.leave_encashments_due(date) TO acube_app;
DELETE FROM payroll_run_leave_encashments WHERE request_id IS NOT NULL;
DROP INDEX payroll_run_leave_encashments_request_idx;
DROP INDEX payroll_run_leave_encashments_request_key;
DROP INDEX payroll_run_leave_encashments_line_key;
ALTER TABLE payroll_run_leave_encashments DROP CONSTRAINT payroll_run_leave_encashments_one_source;
ALTER TABLE payroll_run_leave_encashments DROP COLUMN request_id;
ALTER TABLE payroll_run_leave_encashments ALTER COLUMN closing_line_id SET NOT NULL;
ALTER TABLE payroll_run_leave_encashments ADD PRIMARY KEY (tenant_id, run_id, closing_line_id);
-- The 00155 bodies of the two functions.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_leave_encashment_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_kind text;
  v_period date;
  v_employee uuid;
  v_days numeric;
  v_year integer;
BEGIN
  SELECT r.kind, r.period INTO v_kind, v_period FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id;
  IF v_kind IS NULL OR v_kind NOT IN ('regular', 'settlement') THEN
    RAISE EXCEPTION 'year-end leave encashment is paid by a monthly run or a settlement' USING ERRCODE = '23514';
  END IF;
  SELECT l.employee_id, l.encashed, c.year INTO v_employee, v_days, v_year
    FROM public.leave_year_closing_lines l JOIN public.leave_year_closings c ON c.tenant_id = l.tenant_id AND c.id = l.closing_id
   WHERE l.tenant_id = NEW.tenant_id AND l.id = NEW.closing_line_id;
  IF v_employee IS DISTINCT FROM NEW.employee_id OR v_days IS DISTINCT FROM NEW.days THEN
    RAISE EXCEPTION 'a run pays all the days a closing line encashed, to its own employee' USING ERRCODE = '23514';
  END IF;
  IF v_year >= extract(year FROM v_period) THEN
    RAISE EXCEPTION 'year-end leave encashment is paid in a month after the closed year' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_leave_encashments_unpaid() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved'
     AND EXISTS (SELECT 1 FROM public.payroll_run_leave_encashments a WHERE a.tenant_id = NEW.tenant_id AND a.run_id = NEW.id) THEN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'approve a payroll run with year-end leave encashment under READ COMMITTED' USING ERRCODE = '25001';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-arrears:' || NEW.tenant_id::text, 0));
    IF EXISTS (SELECT 1 FROM public.payroll_run_leave_encashments a
                 JOIN public.payroll_run_leave_encashments o ON o.tenant_id = a.tenant_id AND o.closing_line_id = a.closing_line_id AND o.run_id <> a.run_id
                 JOIN public.payroll_runs p ON p.tenant_id = o.tenant_id AND p.id = o.run_id
                WHERE a.tenant_id = NEW.tenant_id AND a.run_id = NEW.id AND p.status IN ('approved', 'disbursed')) THEN
      RAISE EXCEPTION 'payroll run % pays year-end leave encashment another run has paid', NEW.id USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
DROP TABLE leave_encashment_requests;
DROP FUNCTION app.leave_encashment_request_guard();
ALTER TABLE leave_policy_settings DROP COLUMN encash_request_limit;
