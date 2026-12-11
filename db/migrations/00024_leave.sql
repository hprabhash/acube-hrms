-- S10 migration 00024 (IMP-066): leave on provisional rules, and the approval engine's access
-- rules. Leave types and yearly allowances are the company's own settings; the policy year is
-- January to December and balances never go below zero except for unpaid types (design
-- leave.md). Weekly off days default to Saturday and Sunday (DEFAULT, changeable).
-- Permission codes leave.view and leave.manage map onto the role matrix rows "Leave and WFH"
-- and "Leave policy" (docs/product/ROLE_PERMISSION_MATRIX.md): hr uses both, payroll views,
-- and org_admin may assign both (matrix 5a). Existing companies' system roles get the same.
-- A request is decided through approval_requests/approval_steps (request type leave.request),
-- by the reporting manager or, without one, an all-branch leave.manage holder (IMP-066).

-- +goose Up
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('leave.view', 'tenant', 'admin_assignable', false),
  ('leave.manage', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('hr', 'leave.view', 'use'), ('hr', 'leave.manage', 'use'), ('payroll', 'leave.view', 'use'),
  ('org_admin', 'leave.view', 'may_assign'), ('org_admin', 'leave.manage', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code IN ('leave.view', 'leave.manage')
ON CONFLICT DO NOTHING;

INSERT INTO app.application_audit_actions (action) VALUES
  ('leave.settings_updated'), ('leave.type_created'), ('leave.type_updated'), ('leave.requested'),
  ('leave.cancelled'), ('leave.balance_adjusted');

-- ---- Tables ----

CREATE TABLE leave_settings (
  tenant_id       uuid PRIMARY KEY REFERENCES tenants (id),
  weekly_off_days smallint[] NOT NULL DEFAULT '{6,7}'
                  CHECK (weekly_off_days <@ '{1,2,3,4,5,6,7}'::smallint[] AND cardinality(weekly_off_days) <= 6),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE leave_settings IS 'Per company: weekly off days never counted as leave (IMP-066 default Saturday and Sunday).';
SELECT app.apply_tenant_policy('leave_settings');
INSERT INTO leave_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER leave_settings_updated_at BEFORE UPDATE ON leave_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- Every new company gets its settings row.
-- +goose StatementBegin
CREATE FUNCTION app.add_leave_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.leave_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_leave_settings() FROM PUBLIC;
CREATE TRIGGER tenants_leave_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_leave_settings();

CREATE TABLE leave_types (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  code        text NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_]{0,9}$'),
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  paid        boolean NOT NULL,
  annual_days numeric(4,1) CHECK (annual_days >= 0 AND annual_days * 2 = trunc(annual_days * 2)),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  CHECK (NOT paid OR annual_days IS NOT NULL)
);
COMMENT ON TABLE leave_types IS 'Company leave types. Null annual_days means unlimited, only for unpaid types (design leave.md: no negative balances except leave without pay).';
SELECT app.apply_tenant_policy('leave_types');
CREATE TRIGGER leave_types_updated_at BEFORE UPDATE ON leave_types FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE leave_requests (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  leave_type_id       uuid NOT NULL,
  start_date          date NOT NULL,
  end_date            date NOT NULL,
  start_half          text NOT NULL DEFAULT 'full' CHECK (start_half IN ('full', 'second_half')),
  end_half            text NOT NULL DEFAULT 'full' CHECK (end_half IN ('full', 'first_half')),
  days                numeric(4,1) NOT NULL CHECK (days > 0 AND days * 2 = trunc(days * 2)),
  reason              text CHECK (length(reason) <= 1000),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  approval_request_id uuid,
  decision_comment    text CHECK (length(decision_comment) <= 2000),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types (tenant_id, id),
  FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests (tenant_id, id),
  CHECK (end_date >= start_date AND end_date < start_date + 366),
  CHECK (NOT (start_date = end_date AND start_half = 'second_half' AND end_half = 'first_half'))
);
CREATE INDEX leave_requests_employee_idx ON leave_requests (tenant_id, employee_id, start_date DESC);
CREATE INDEX leave_requests_status_idx ON leave_requests (tenant_id, status, start_date DESC);
SELECT app.apply_tenant_policy('leave_requests');
CREATE TRIGGER leave_requests_updated_at BEFORE UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

CREATE TABLE leave_adjustments (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  employee_id        uuid NOT NULL,
  leave_type_id      uuid NOT NULL,
  year               integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  days               numeric(4,1) NOT NULL CHECK (days <> 0 AND days * 2 = trunc(days * 2)),
  reason             text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  created_by_user_id uuid NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES users (tenant_id, id)
);
CREATE INDEX leave_adjustments_employee_idx ON leave_adjustments (tenant_id, employee_id, year);
SELECT app.apply_tenant_policy('leave_adjustments');

-- ---- Who is who, for the policies (definer: they read employees and positions) ----

-- +goose StatementBegin
CREATE FUNCTION app.bound_user_is_employee(p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.employees e WHERE e.id = p_employee AND e.tenant_id = app.current_tenant_id() AND e.user_id = app.current_user_id())
$$;
CREATE FUNCTION app.bound_user_manages_employee(p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.employee_positions p JOIN public.employees m ON m.id = p.reporting_manager_id
     WHERE p.employee_id = p_employee AND p.tenant_id = app.current_tenant_id() AND m.user_id = app.current_user_id()
       AND p.effective_from <= app.company_today(app.current_tenant_id()) AND (p.effective_to IS NULL OR p.effective_to > app.company_today(app.current_tenant_id())))
$$;
CREATE FUNCTION app.bound_user_approves(p_request uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.approval_steps s
     WHERE s.approval_request_id = p_request AND s.tenant_id = app.current_tenant_id() AND s.approver_user_id = app.current_user_id())
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_is_employee(uuid), app.bound_user_manages_employee(uuid), app.bound_user_approves(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_is_employee(uuid), app.bound_user_manages_employee(uuid), app.bound_user_approves(uuid) TO acube_app;

-- ---- Grants and policies ----

REVOKE INSERT, UPDATE, DELETE ON leave_settings, leave_types, leave_requests, leave_adjustments FROM acube_app;
GRANT SELECT ON leave_settings, leave_types, leave_requests, leave_adjustments TO acube_app;
GRANT UPDATE (weekly_off_days) ON leave_settings TO acube_app;
GRANT INSERT (tenant_id, code, name, paid, annual_days) ON leave_types TO acube_app;
GRANT UPDATE (name, annual_days, status) ON leave_types TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days, reason, approval_request_id) ON leave_requests TO acube_app;
GRANT UPDATE (status, decision_comment) ON leave_requests TO acube_app;
GRANT INSERT (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id) ON leave_adjustments TO acube_app;

CREATE POLICY leave_settings_update ON leave_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('leave.manage')) WITH CHECK (app.bound_user_all_scope('leave.manage'));
CREATE POLICY leave_types_insert ON leave_types AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('leave.manage'));
CREATE POLICY leave_types_update ON leave_types AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('leave.manage')) WITH CHECK (app.bound_user_all_scope('leave.manage'));

-- A request is seen by its employee, its approvers, the employee's reporting manager, and
-- leave.view holders covering the employee. Only the employee files one, pending; the
-- employee (cancel) and the approvers (decide) change its status.
CREATE POLICY leave_requests_select ON leave_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id))
         OR app.bound_user_covers_employee('leave.view', employee_id) OR app.bound_user_covers_employee('leave.manage', employee_id));
CREATE POLICY leave_requests_insert ON leave_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id) AND status = 'pending');
CREATE POLICY leave_requests_update ON leave_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id)))
  WITH CHECK ((app.bound_user_is_employee(employee_id) AND status = 'cancelled')
              OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id) AND NOT app.bound_user_is_employee(employee_id)));
-- A request leaves pending once, to approved, rejected or cancelled; an approved one may still
-- be cancelled; nothing else changes a decided request.
-- +goose StatementBegin
CREATE FUNCTION app.guard_leave_status() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       OLD.status = 'pending' OR (OLD.status = 'approved' AND NEW.status = 'cancelled')) THEN
    RAISE EXCEPTION 'leave request % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'pending' AND OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'leave request % cannot return to pending', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER leave_requests_status BEFORE UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION app.guard_leave_status();

-- Who approves an employee's leave (IMP-066 DEFAULT): the reporting manager in the position in
-- effect today, if they have an active account holding approvals.decide; otherwise the first
-- active all-branch holder of leave.manage, by user ID; never the employee. NULL if nobody.
-- +goose StatementBegin
CREATE FUNCTION app.leave_approver(p_employee uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH me AS (SELECT e.tenant_id, e.user_id FROM public.employees e
               WHERE e.id = p_employee AND e.tenant_id = app.current_tenant_id() AND app.current_user_id() IS NOT NULL),
  holders AS (
    SELECT ur.user_id, rp.permission_code, ur.all_branches FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id AND rp.grant_kind = 'use'
      JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
     WHERE ur.tenant_id = (SELECT tenant_id FROM me))
  SELECT coalesce(
    (SELECT m.user_id FROM public.employee_positions p JOIN public.employees m ON m.tenant_id = p.tenant_id AND m.id = p.reporting_manager_id
      WHERE p.tenant_id = (SELECT tenant_id FROM me) AND p.employee_id = p_employee
        AND p.effective_from <= app.company_today(app.current_tenant_id()) AND (p.effective_to IS NULL OR p.effective_to > app.company_today(app.current_tenant_id()))
        AND m.user_id IS DISTINCT FROM (SELECT user_id FROM me)
        AND EXISTS (SELECT 1 FROM holders h WHERE h.user_id = m.user_id AND h.permission_code = 'approvals.decide')
      ORDER BY p.effective_from DESC LIMIT 1),
    (SELECT h.user_id FROM holders h WHERE h.permission_code = 'leave.manage' AND h.all_branches
        AND h.user_id IS DISTINCT FROM (SELECT user_id FROM me) ORDER BY h.user_id LIMIT 1))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_approver(uuid), app.guard_leave_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.leave_approver(uuid) TO acube_app;

CREATE POLICY leave_adjustments_select ON leave_adjustments AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('leave.view', employee_id)
         OR app.bound_user_covers_employee('leave.manage', employee_id));
CREATE POLICY leave_adjustments_insert ON leave_adjustments AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('leave.manage', employee_id) AND created_by_user_id = (SELECT app.current_user_id())
              AND NOT app.bound_user_is_employee(employee_id));

-- The approval engine: requests are read by their requester and approvers; a requester files
-- their own, with steps whose approver is someone else; only a step's approver decides it,
-- and the request's status follows from its approver's decision or its requester's cancel.
REVOKE INSERT, UPDATE, DELETE ON approval_requests, approval_steps FROM acube_app;
GRANT INSERT (tenant_id, request_type, subject_id, requested_by_user_id) ON approval_requests TO acube_app;
GRANT UPDATE (status, decided_at) ON approval_requests TO acube_app;
GRANT INSERT (tenant_id, approval_request_id, step_number, approver_user_id) ON approval_steps TO acube_app;
GRANT UPDATE (status, decided_by_user_id, decided_at, comment) ON approval_steps TO acube_app;
CREATE POLICY approval_requests_select ON approval_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (requested_by_user_id = (SELECT app.current_user_id()) OR app.bound_user_approves(id));
CREATE POLICY approval_requests_insert ON approval_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (requested_by_user_id = (SELECT app.current_user_id()) AND status = 'pending');
CREATE POLICY approval_requests_update ON approval_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (requested_by_user_id = (SELECT app.current_user_id()) OR app.bound_user_approves(id))
  WITH CHECK ((requested_by_user_id = (SELECT app.current_user_id()) AND status = 'cancelled')
              OR (app.bound_user_approves(id) AND requested_by_user_id <> (SELECT app.current_user_id())));
CREATE POLICY approval_steps_select ON approval_steps AS RESTRICTIVE FOR SELECT TO acube_app
  USING (approver_user_id = (SELECT app.current_user_id()) OR app.bound_user_approves(approval_request_id)
         OR EXISTS (SELECT 1 FROM approval_requests r WHERE r.id = approval_steps.approval_request_id
                     AND r.requested_by_user_id = (SELECT app.current_user_id())));
CREATE POLICY approval_steps_insert ON approval_steps AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (approver_user_id <> (SELECT app.current_user_id())
              AND EXISTS (SELECT 1 FROM approval_requests r WHERE r.id = approval_steps.approval_request_id
                           AND r.requested_by_user_id = (SELECT app.current_user_id())));
CREATE POLICY approval_steps_update ON approval_steps AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (approver_user_id = (SELECT app.current_user_id()) AND status = 'pending')
  WITH CHECK (approver_user_id = (SELECT app.current_user_id()) AND decided_by_user_id = (SELECT app.current_user_id()));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00024 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP POLICY approval_steps_update ON approval_steps;
DROP POLICY approval_steps_insert ON approval_steps;
DROP POLICY approval_steps_select ON approval_steps;
DROP POLICY approval_requests_update ON approval_requests;
DROP POLICY approval_requests_insert ON approval_requests;
DROP POLICY approval_requests_select ON approval_requests;
GRANT INSERT, UPDATE, DELETE ON approval_requests, approval_steps TO acube_app;
DROP TABLE leave_adjustments;
DROP TABLE leave_requests;
DROP FUNCTION app.leave_approver(uuid);
DROP FUNCTION app.guard_leave_status();
DROP TABLE leave_types;
DROP TRIGGER tenants_leave_settings ON tenants;
DROP FUNCTION app.add_leave_settings();
DROP TABLE leave_settings;
DROP FUNCTION app.bound_user_approves(uuid);
DROP FUNCTION app.bound_user_manages_employee(uuid);
DROP FUNCTION app.bound_user_is_employee(uuid);
DELETE FROM app.application_audit_actions WHERE action LIKE 'leave.%';
DELETE FROM public.role_permissions WHERE permission_code IN ('leave.view', 'leave.manage');
DELETE FROM app.default_role_permissions WHERE permission_code IN ('leave.view', 'leave.manage');
DELETE FROM app.permission_codes WHERE code IN ('leave.view', 'leave.manage');
