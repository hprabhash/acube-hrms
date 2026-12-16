-- +goose Up
-- IMP-154 (owner decisions 2026-12-16, items 4, 5, 21, 30 and follow-ups F1 to F3; BR-LVE-001,
-- BR-LVE-002, BR-EXT-001): the leave policy. Every value is a company setting with the owner's
-- answer as its provisional default, versioned and lockable through the IMP-152 framework; no
-- statutory compliance is claimed (statutory values are flagged for the CA or legal adviser).
-- 1. leave_policy_settings: the company's leave policy (area leave_policy): the leave law (F1:
--    Karnataka Shops Act by default, or the OSH Code), the carry-forward cap under each law (F2:
--    45 and 30), the encashment rate, sick leave paid on discharge, the special leave quantities
--    (items 5, F3), the maternity medical bonus and an optional monthly work-from-home cap (item 21).
-- 2. leave_types gains kind, accrual (monthly, yearly_upfront, none), accrual_per_month,
--    carry_forward_cap (null: the leave law's cap), lapse_at_year_end and encash_on_exit. A
--    special kind (maternity and the rest) takes its quantity per event from the policy.
-- 3. leave_requests gains the maternity case, the surviving children and the expected delivery
--    date, for the per-event maternity quantity and the 80-day eligibility check (F3).
-- 4. leave_refusals: earned-leave days applied for and refused (F2), written by a trigger.
-- 5. leave_year_closings and leave_year_closing_lines: each leave year's close, with what each
--    balance carried, carried beyond the cap as refused days, lapsed or was encashed (F2).
-- 6. work_from_home_requests (item 21): dates, reason and the manager's decision (approval request
--    type wfh.request); an approved day counts as present.
-- 7. app.leave_entitlement: the days a type gives an employee in a year up to a day, read from the
--    leave type's values in force on each month's first day (a change changes the next accrual
--    only), plus the days carried in from the year before.
-- 8. The policy period leave_year: a closed leave year (or an approved payroll month) dates later
--    changes of the leave policy forward.

INSERT INTO app.application_audit_actions (action) VALUES
  ('leave.policy_updated'), ('leave.year_closed'), ('wfh.requested'), ('wfh.cancelled');

-- 1.
CREATE TABLE leave_policy_settings (
  tenant_id                       uuid PRIMARY KEY REFERENCES tenants (id),
  leave_law                       text NOT NULL DEFAULT 'karnataka_shops_act' CHECK (leave_law IN ('karnataka_shops_act', 'osh_code')),
  carry_forward_cap_shops_act     numeric(5,1) NOT NULL DEFAULT 45 CHECK (carry_forward_cap_shops_act BETWEEN 0 AND 365 AND carry_forward_cap_shops_act * 2 = trunc(carry_forward_cap_shops_act * 2)),
  carry_forward_cap_osh           numeric(5,1) NOT NULL DEFAULT 30 CHECK (carry_forward_cap_osh BETWEEN 0 AND 365 AND carry_forward_cap_osh * 2 = trunc(carry_forward_cap_osh * 2)),
  encashment_rate                 text NOT NULL DEFAULT 'higher_of_both' CHECK (encashment_rate IN ('higher_of_both', 'gross_26')),
  sick_leave_code                 text NOT NULL DEFAULT 'SL' CHECK (sick_leave_code ~ '^[A-Z][A-Z0-9_]{0,9}$'),
  sick_paid_on_discharge          boolean NOT NULL DEFAULT true,
  maternity_weeks                 smallint NOT NULL DEFAULT 26 CHECK (maternity_weeks BETWEEN 0 AND 52),
  maternity_weeks_two_children    smallint NOT NULL DEFAULT 12 CHECK (maternity_weeks_two_children BETWEEN 0 AND 52),
  maternity_weeks_adoption        smallint NOT NULL DEFAULT 12 CHECK (maternity_weeks_adoption BETWEEN 0 AND 52),
  maternity_eligibility_days      smallint NOT NULL DEFAULT 80 CHECK (maternity_eligibility_days BETWEEN 0 AND 365),
  miscarriage_weeks               smallint NOT NULL DEFAULT 6 CHECK (miscarriage_weeks BETWEEN 0 AND 52),
  tubectomy_weeks                 smallint NOT NULL DEFAULT 2 CHECK (tubectomy_weeks BETWEEN 0 AND 52),
  pregnancy_illness_months        smallint NOT NULL DEFAULT 1 CHECK (pregnancy_illness_months BETWEEN 0 AND 12),
  paternity_days                  smallint NOT NULL DEFAULT 5 CHECK (paternity_days BETWEEN 0 AND 60),
  bereavement_days                smallint NOT NULL DEFAULT 3 CHECK (bereavement_days BETWEEN 0 AND 60),
  medical_bonus                   numeric(10,2) NOT NULL DEFAULT 3500 CHECK (medical_bonus BETWEEN 0 AND 1000000),
  wfh_monthly_cap                 smallint CHECK (wfh_monthly_cap BETWEEN 0 AND 31),
  updated_at                      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE leave_policy_settings IS 'Per company: the leave policy (IMP-154; owner decisions 2026-12-16 items 4, 5, 21, 30, F1 to F3). Provisional defaults; statutory values flagged for the CA or legal adviser.';
COMMENT ON COLUMN leave_policy_settings.leave_law IS 'F1: the rule set for carry-forward and year-end: karnataka_shops_act (default; days above the cap lapse) or osh_code (days above the cap are encashed).';
COMMENT ON COLUMN leave_policy_settings.encashment_rate IS 'F2: earned leave encashed on exit at the higher of fixed gross / 26 and the daily average of the previous month''s earnings (higher_of_both), or at fixed gross / 26 only (gross_26).';
COMMENT ON COLUMN leave_policy_settings.wfh_monthly_cap IS 'Item 21: work-from-home days a month an employee may request; null for no cap (the default).';
SELECT app.apply_tenant_policy('leave_policy_settings');
INSERT INTO leave_policy_settings (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER leave_policy_settings_updated_at BEFORE UPDATE ON leave_policy_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();

-- +goose StatementBegin
CREATE FUNCTION app.add_leave_policy_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.leave_policy_settings (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_leave_policy_settings() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_leave_policy_settings AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_leave_policy_settings();

REVOKE INSERT, UPDATE, DELETE ON leave_policy_settings FROM acube_app;
GRANT SELECT ON leave_policy_settings TO acube_app;
GRANT UPDATE (leave_law, carry_forward_cap_shops_act, carry_forward_cap_osh, encashment_rate, sick_leave_code, sick_paid_on_discharge,
  maternity_weeks, maternity_weeks_two_children, maternity_weeks_adoption, maternity_eligibility_days, miscarriage_weeks, tubectomy_weeks,
  pregnancy_illness_months, paternity_days, bereavement_days, medical_bonus, wfh_monthly_cap) ON leave_policy_settings TO acube_app;
CREATE POLICY leave_policy_settings_update ON leave_policy_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('leave.manage')) WITH CHECK (app.bound_user_all_scope('leave.manage'));

-- 2.
ALTER TABLE leave_types
  ADD COLUMN kind text NOT NULL DEFAULT 'regular'
    CHECK (kind IN ('regular', 'unpaid', 'maternity', 'paternity', 'bereavement', 'miscarriage', 'tubectomy', 'pregnancy_illness')),
  ADD COLUMN accrual text NOT NULL DEFAULT 'yearly_upfront' CHECK (accrual IN ('monthly', 'yearly_upfront', 'none')),
  ADD COLUMN accrual_per_month numeric(4,1) CHECK (accrual_per_month > 0 AND accrual_per_month <= 31 AND accrual_per_month * 2 = trunc(accrual_per_month * 2)),
  ADD COLUMN carry_forward_cap numeric(5,1) CHECK (carry_forward_cap BETWEEN 0 AND 365 AND carry_forward_cap * 2 = trunc(carry_forward_cap * 2)),
  ADD COLUMN lapse_at_year_end boolean NOT NULL DEFAULT true,
  ADD COLUMN encash_on_exit boolean NOT NULL DEFAULT false;
UPDATE leave_types SET kind = 'unpaid' WHERE NOT paid;
UPDATE leave_types SET accrual = 'none' WHERE annual_days IS NULL;
ALTER TABLE leave_types DROP CONSTRAINT leave_types_check;
ALTER TABLE leave_types
  ADD CONSTRAINT leave_types_monthly_rate CHECK ((accrual = 'monthly') = (accrual_per_month IS NOT NULL)),
  ADD CONSTRAINT leave_types_special_per_event CHECK (kind IN ('regular', 'unpaid') OR (accrual = 'none' AND annual_days IS NULL)),
  ADD CONSTRAINT leave_types_paid_allowance CHECK (NOT paid OR kind <> 'regular' OR (accrual = 'monthly') OR (accrual = 'yearly_upfront' AND annual_days IS NOT NULL)),
  ADD CONSTRAINT leave_types_unpaid_kind CHECK (kind <> 'unpaid' OR NOT paid),
  ADD CONSTRAINT leave_types_no_allowance CHECK (accrual <> 'none' OR annual_days IS NULL);
COMMENT ON COLUMN leave_types.kind IS 'IMP-154: regular (a yearly allowance), unpaid, or a special leave whose quantity per event comes from the leave policy (maternity, paternity, bereavement, miscarriage, tubectomy, pregnancy_illness).';
COMMENT ON COLUMN leave_types.accrual IS 'IMP-154: monthly (accrual_per_month from each month''s first day, the joining month counted), yearly_upfront (annual_days from January; null annual_days is unlimited, unpaid only) or none (no yearly allowance).';
COMMENT ON COLUMN leave_types.carry_forward_cap IS 'IMP-154: the most days carried into the next year when the balance does not lapse; null takes the leave law''s cap (leave_policy_settings). Refused days carry beyond it (F2).';
COMMENT ON COLUMN leave_types.lapse_at_year_end IS 'IMP-154: true: the year''s remaining balance lapses (no carry-forward); false: it carries forward up to the cap.';
COMMENT ON COLUMN leave_types.encash_on_exit IS 'IMP-154: the balance is paid on exit (earned leave). The settlement still reads the type its earned-leave code names.';
GRANT INSERT (kind, accrual, accrual_per_month, carry_forward_cap, lapse_at_year_end, encash_on_exit) ON leave_types TO acube_app;
GRANT UPDATE (accrual, accrual_per_month, carry_forward_cap, lapse_at_year_end, encash_on_exit) ON leave_types TO acube_app;

-- 3.
ALTER TABLE leave_requests
  ADD COLUMN maternity_case text CHECK (maternity_case IN ('birth', 'adoption', 'commissioning')),
  ADD COLUMN surviving_children smallint CHECK (surviving_children BETWEEN 0 AND 20),
  ADD COLUMN expected_delivery_date date,
  ADD CONSTRAINT leave_requests_maternity_facts CHECK (maternity_case IS NOT NULL OR (surviving_children IS NULL AND expected_delivery_date IS NULL));
COMMENT ON COLUMN leave_requests.maternity_case IS 'IMP-154 (F3): a maternity request''s case: birth (26 weeks, 12 with two or more surviving children), adoption or commissioning (12 weeks); the weeks are the leave policy''s.';
COMMENT ON COLUMN leave_requests.expected_delivery_date IS 'IMP-154 (F3): for a birth, the expected delivery date: the days worked in the 12 months before it are checked against the eligibility days.';
GRANT INSERT (maternity_case, surviving_children, expected_delivery_date) ON leave_requests TO acube_app;

-- 4.
CREATE TABLE leave_refusals (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id        uuid NOT NULL REFERENCES tenants (id),
  employee_id      uuid NOT NULL,
  leave_type_id    uuid NOT NULL,
  leave_request_id uuid NOT NULL,
  year             integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  days             numeric(4,1) NOT NULL CHECK (days > 0 AND days * 2 = trunc(days * 2)),
  refused_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, leave_request_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types (tenant_id, id),
  FOREIGN KEY (tenant_id, leave_request_id) REFERENCES leave_requests (tenant_id, id)
);
COMMENT ON TABLE leave_refusals IS 'F2 (IMP-154): days of a carry-forward leave type applied for and refused; at the year''s close they carry over beyond the cap. Written by app.record_leave_refusal only.';
CREATE INDEX leave_refusals_employee_idx ON leave_refusals (tenant_id, employee_id, year);
SELECT app.apply_tenant_policy('leave_refusals');
REVOKE ALL ON leave_refusals FROM acube_app, acube_platform;
GRANT SELECT ON leave_refusals TO acube_app;
CREATE POLICY leave_refusals_select ON leave_refusals AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('leave.view', employee_id)
         OR app.bound_user_covers_employee('leave.manage', employee_id));
CREATE TRIGGER leave_refusals_append_only BEFORE UPDATE OR DELETE ON leave_refusals FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.record_leave_refusal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.status = 'pending' AND NEW.status = 'rejected' AND EXISTS (
       SELECT 1 FROM public.leave_types t WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.leave_type_id
          AND t.kind = 'regular' AND NOT t.lapse_at_year_end) THEN
    INSERT INTO public.leave_refusals (tenant_id, employee_id, leave_type_id, leave_request_id, year, days)
    VALUES (NEW.tenant_id, NEW.employee_id, NEW.leave_type_id, NEW.id, extract(year FROM NEW.start_date)::int, NEW.days)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.record_leave_refusal() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER leave_requests_refusal AFTER UPDATE OF status ON leave_requests FOR EACH ROW EXECUTE FUNCTION app.record_leave_refusal();

-- 5.
CREATE TABLE leave_year_closings (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  year       integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  leave_law  text NOT NULL CHECK (leave_law IN ('karnataka_shops_act', 'osh_code')),
  closed_by  uuid NOT NULL,
  closed_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, year),
  FOREIGN KEY (tenant_id, closed_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE leave_year_closings IS 'F2 (IMP-154): each closed leave year, the leave law it was closed under, who and when. Never changed; a closed year dates later leave policy changes forward.';
SELECT app.apply_tenant_policy('leave_year_closings');

CREATE TABLE leave_year_closing_lines (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  closing_id      uuid NOT NULL,
  employee_id     uuid NOT NULL,
  leave_type_id   uuid NOT NULL,
  balance         numeric(6,1) NOT NULL,
  carried         numeric(6,1) NOT NULL CHECK (carried >= 0),
  refused_carried numeric(6,1) NOT NULL CHECK (refused_carried >= 0),
  lapsed          numeric(6,1) NOT NULL CHECK (lapsed >= 0),
  encashed        numeric(6,1) NOT NULL CHECK (encashed >= 0),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, closing_id, employee_id, leave_type_id),
  FOREIGN KEY (tenant_id, closing_id) REFERENCES leave_year_closings (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types (tenant_id, id),
  -- A balance below zero is never closed (Codex, IMP-154): HR adjusts it first.
  CHECK (balance >= 0 AND balance = carried + refused_carried + lapsed + encashed)
);
COMMENT ON TABLE leave_year_closing_lines IS 'F2 (IMP-154): one balance at a year''s close: what was carried (up to the cap), carried beyond it as refused days, lapsed (Shops Act) or encashed (OSH Code). Never changed.';
CREATE INDEX leave_year_closing_lines_employee_idx ON leave_year_closing_lines (tenant_id, employee_id);
SELECT app.apply_tenant_policy('leave_year_closing_lines');
CREATE TRIGGER leave_year_closings_append_only BEFORE UPDATE OR DELETE ON leave_year_closings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER leave_year_closing_lines_append_only BEFORE UPDATE OR DELETE ON leave_year_closing_lines FOR EACH ROW EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON leave_year_closings, leave_year_closing_lines FROM acube_app, acube_platform;
GRANT SELECT ON leave_year_closings, leave_year_closing_lines TO acube_app;
GRANT INSERT (tenant_id, year, leave_law, closed_by) ON leave_year_closings TO acube_app;
GRANT INSERT (tenant_id, closing_id, employee_id, leave_type_id, balance, carried, refused_carried, lapsed, encashed) ON leave_year_closing_lines TO acube_app;
CREATE POLICY leave_year_closings_insert ON leave_year_closings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('leave.manage') AND closed_by = (SELECT app.current_user_id()));
CREATE POLICY leave_year_closing_lines_select ON leave_year_closing_lines AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('leave.view', employee_id)
         OR app.bound_user_covers_employee('leave.manage', employee_id));
CREATE POLICY leave_year_closing_lines_insert ON leave_year_closing_lines AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('leave.manage'));

-- 6.
CREATE TABLE work_from_home_requests (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  employee_id         uuid NOT NULL,
  start_date          date NOT NULL,
  end_date            date NOT NULL,
  days                smallint NOT NULL CHECK (days BETWEEN 1 AND 31),
  reason              text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  approval_request_id uuid,
  decision_comment    text CHECK (length(decision_comment) <= 2000),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests (tenant_id, id),
  CHECK (end_date >= start_date AND end_date < start_date + 31)
);
COMMENT ON TABLE work_from_home_requests IS 'Item 21 (IMP-154): work-from-home requests decided by the manager (approval request type wfh.request); an approved working day counts as present. Up to 31 days a request.';
CREATE INDEX work_from_home_requests_employee_idx ON work_from_home_requests (tenant_id, employee_id, start_date DESC);
SELECT app.apply_tenant_policy('work_from_home_requests');
CREATE TRIGGER work_from_home_requests_updated_at BEFORE UPDATE ON work_from_home_requests FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER work_from_home_requests_status BEFORE UPDATE ON work_from_home_requests FOR EACH ROW EXECUTE FUNCTION app.guard_leave_status();
REVOKE ALL ON work_from_home_requests FROM acube_app, acube_platform;
GRANT SELECT ON work_from_home_requests TO acube_app;
GRANT INSERT (id, tenant_id, employee_id, start_date, end_date, days, reason, approval_request_id) ON work_from_home_requests TO acube_app;
GRANT UPDATE (status, decision_comment) ON work_from_home_requests TO acube_app;
CREATE POLICY work_from_home_requests_select ON work_from_home_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id)
         OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id))
         OR app.bound_user_covers_employee('leave.view', employee_id) OR app.bound_user_covers_employee('leave.manage', employee_id));
CREATE POLICY work_from_home_requests_insert ON work_from_home_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id) AND status = 'pending');
CREATE POLICY work_from_home_requests_update ON work_from_home_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id)))
  WITH CHECK ((app.bound_user_is_employee(employee_id) AND status = 'cancelled')
              OR (approval_request_id IS NOT NULL AND app.bound_user_approves(approval_request_id) AND NOT app.bound_user_is_employee(employee_id)));

-- The approved work-from-home days of an employee between two dates, for attendance readers
-- without a leave code (the day counts as present).
-- +goose StatementBegin
CREATE FUNCTION app.attendance_wfh_days(p_employee uuid, p_from date, p_to date)
RETURNS TABLE (start_date date, end_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT w.start_date, w.end_date
    FROM public.work_from_home_requests w
   WHERE w.tenant_id = app.current_tenant_id() AND w.employee_id = p_employee AND w.status = 'approved'
     AND w.start_date <= p_to AND w.end_date >= p_from
     AND (app.bound_user_is_employee(p_employee) OR app.bound_user_manages_employee(p_employee)
          OR app.bound_user_covers_employee('attendance.view', p_employee) OR app.bound_user_covers_employee('attendance.manage', p_employee))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.attendance_wfh_days(uuid, date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.attendance_wfh_days(uuid, date, date) TO acube_app;
COMMENT ON FUNCTION app.attendance_wfh_days(uuid, date, date) IS 'An employee''s approved work-from-home ranges overlapping two dates (IMP-154, item 21), to the employee, their manager and attendance readers covering them.';

-- 7. The days a leave type gives an employee in a year, up to a day (owner only).
-- Monthly: the accrual per month of the type's values in force on each month's first day, for
-- each month from the joining month up to the day's month. Yearly up front: the annual days of
-- the values in force on 1 January (or the joining date). A type missing from an older version
-- (created later) takes its first recorded values. Plus the days carried in from the previous
-- year's close (carried and refused days carried). Null when the type has no yearly allowance.
-- +goose StatementBegin
CREATE FUNCTION app.leave_entitlement_of(p_tenant uuid, p_employee uuid, p_type uuid, p_year integer, p_as_of date) RETURNS numeric
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_joined date;
  v_first date := make_date(p_year, 1, 1);
  v_last date := least(make_date(p_year, 12, 31), p_as_of);
  v_month date;
  v_rule jsonb;
  v_total numeric := 0;
  v_carried numeric;
BEGIN
  SELECT e.joining_date INTO v_joined FROM public.employees e WHERE e.tenant_id = p_tenant AND e.id = p_employee;
  IF v_joined IS NULL OR NOT EXISTS (SELECT 1 FROM public.leave_types t WHERE t.tenant_id = p_tenant AND t.id = p_type) THEN
    RETURN NULL;
  END IF;
  -- The values in force on a day; a type absent then takes its first recorded values, else today's row.
  v_rule := (SELECT coalesce(
      (SELECT x FROM pg_catalog.jsonb_array_elements((
          SELECT v.value -> 'leave_types' FROM public.policy_setting_versions v
           WHERE v.tenant_id = p_tenant AND v.area = 'leave' AND (v.effective_from IS NULL OR v.effective_from <= greatest(v_first, v_joined))
           ORDER BY v.version DESC LIMIT 1)) x WHERE x ->> 'id' = p_type::text),
      (SELECT x FROM public.policy_setting_versions v, pg_catalog.jsonb_array_elements(v.value -> 'leave_types') x
        WHERE v.tenant_id = p_tenant AND v.area = 'leave' AND x ->> 'id' = p_type::text ORDER BY v.version LIMIT 1),
      (SELECT pg_catalog.to_jsonb(t) FROM public.leave_types t WHERE t.tenant_id = p_tenant AND t.id = p_type)));
  IF coalesce(v_rule ->> 'kind', CASE WHEN (v_rule ->> 'paid')::boolean THEN 'regular' ELSE 'unpaid' END) NOT IN ('regular', 'unpaid') THEN
    RETURN NULL;
  END IF;
  SELECT coalesce(sum(l.carried + l.refused_carried), 0) INTO v_carried
    FROM public.leave_year_closing_lines l JOIN public.leave_year_closings c ON c.tenant_id = l.tenant_id AND c.id = l.closing_id
   WHERE l.tenant_id = p_tenant AND c.year = p_year - 1 AND l.employee_id = p_employee AND l.leave_type_id = p_type;
  IF v_last < v_first OR v_joined > v_last THEN
    RETURN CASE WHEN coalesce(v_rule ->> 'accrual', CASE WHEN v_rule ->> 'annual_days' IS NULL THEN 'none' ELSE 'yearly_upfront' END) = 'none'
                 AND v_rule ->> 'annual_days' IS NULL THEN NULL ELSE v_carried END;
  END IF;
  CASE coalesce(v_rule ->> 'accrual', CASE WHEN v_rule ->> 'annual_days' IS NULL THEN 'none' ELSE 'yearly_upfront' END)
    WHEN 'monthly' THEN
      v_month := greatest(v_first, date_trunc('month', v_joined)::date);
      WHILE v_month <= v_last LOOP
        v_rule := (SELECT coalesce(
            (SELECT x FROM pg_catalog.jsonb_array_elements((
                SELECT v.value -> 'leave_types' FROM public.policy_setting_versions v
                 WHERE v.tenant_id = p_tenant AND v.area = 'leave' AND (v.effective_from IS NULL OR v.effective_from <= v_month)
                 ORDER BY v.version DESC LIMIT 1)) x WHERE x ->> 'id' = p_type::text),
            (SELECT x FROM public.policy_setting_versions v, pg_catalog.jsonb_array_elements(v.value -> 'leave_types') x
              WHERE v.tenant_id = p_tenant AND v.area = 'leave' AND x ->> 'id' = p_type::text ORDER BY v.version LIMIT 1),
            (SELECT pg_catalog.to_jsonb(t) FROM public.leave_types t WHERE t.tenant_id = p_tenant AND t.id = p_type)));
        IF v_rule ->> 'accrual' = 'monthly' THEN
          v_total := v_total + coalesce((v_rule ->> 'accrual_per_month')::numeric, 0);
        ELSIF coalesce(v_rule ->> 'accrual', 'yearly_upfront') = 'yearly_upfront' AND v_rule ->> 'annual_days' IS NOT NULL THEN
          -- A month under yearly values gives a twelfth of them, in half days down.
          v_total := v_total + trunc((v_rule ->> 'annual_days')::numeric / 12 * 2) / 2;
        END IF;
        v_month := (v_month + interval '1 month')::date;
      END LOOP;
      RETURN v_total + v_carried;
    WHEN 'yearly_upfront' THEN
      IF v_rule ->> 'annual_days' IS NULL THEN
        RETURN NULL;
      END IF;
      RETURN (v_rule ->> 'annual_days')::numeric + v_carried;
    ELSE
      RETURN NULL;
  END CASE;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_entitlement_of(uuid, uuid, uuid, integer, date) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.leave_entitlement_of(uuid, uuid, uuid, integer, date) IS 'Owner only (IMP-154): the days a leave type gives an employee in a year up to a day: monthly accrual by the values in force each month from the joining month, or the yearly days, plus the days carried in; null for no yearly allowance.';

-- +goose StatementBegin
CREATE FUNCTION app.leave_entitlement(p_employee uuid, p_type uuid, p_year integer, p_as_of date) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.leave_entitlement_of(app.current_tenant_id(), p_employee, p_type, p_year, p_as_of)
   WHERE app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
     AND (app.bound_user_is_employee(p_employee) OR app.bound_user_manages_employee(p_employee)
          OR app.bound_user_covers_employee('leave.view', p_employee) OR app.bound_user_covers_employee('leave.manage', p_employee))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_entitlement(uuid, uuid, integer, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.leave_entitlement(uuid, uuid, integer, date) TO acube_app;
COMMENT ON FUNCTION app.leave_entitlement(uuid, uuid, integer, date) IS 'The days a leave type gives an employee in a year up to a day (IMP-154), to the employee, their manager and leave readers covering them; null for no yearly allowance.';

-- The settlement's earned-leave balance (IMP-125) reads the same entitlement, up to the LWD.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.settlement_earned_leave(p_employee uuid, p_code text, p_year integer) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.leave_entitlement_of(t.tenant_id, p_employee, t.id, p_year,
           coalesce((SELECT max(c.final_lwd) FROM public.exit_cases c WHERE c.tenant_id = t.tenant_id AND c.employee_id = p_employee
                      AND extract(year FROM c.final_lwd) = p_year), make_date(p_year, 12, 31)))
         + coalesce((SELECT sum(a.days) FROM public.leave_adjustments a WHERE a.tenant_id = t.tenant_id AND a.employee_id = p_employee
                       AND a.leave_type_id = t.id AND a.year = p_year), 0)
         - coalesce((SELECT sum(r.days) FROM public.leave_requests r WHERE r.tenant_id = t.tenant_id AND r.employee_id = p_employee
                       AND r.leave_type_id = t.id AND extract(year FROM r.start_date) = p_year AND r.status = 'approved'), 0)
    FROM public.leave_types t
   WHERE app.current_user_id() IS NOT NULL AND t.tenant_id = app.current_tenant_id() AND t.code = p_code
     AND app.leave_entitlement_of(t.tenant_id, p_employee, t.id, p_year, make_date(p_year, 12, 31)) IS NOT NULL
     AND NOT app.bound_user_is_employee(p_employee)
     AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve') OR app.bound_user_covers_employee('exits.manage', p_employee))
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.settlement_earned_leave(uuid, text, integer) IS 'An employee''s balance of a leave type in a year, for the settlement''s leave encashment (IMP-125, IMP-154): the entitlement up to the LWD (monthly accrual and days carried in) plus adjustments less approved leave. To payroll and HR covering the employee.';

-- 8. The leave_year period: a closed leave year (and an approved payroll month) dates changes forward.
ALTER TABLE app.policy_setting_areas DROP CONSTRAINT policy_setting_areas_period_kind_check;
ALTER TABLE app.policy_setting_areas ADD CONSTRAINT policy_setting_areas_period_kind_check CHECK (period_kind IN ('payroll_month', 'leave_year', 'none'));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_closed_through_of(p_tenant uuid, p_area text) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE a.period_kind
           WHEN 'payroll_month' THEN
             (SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                FROM public.payroll_runs r
               WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed'))
           WHEN 'leave_year' THEN
             (SELECT max(x) FROM (
                SELECT max(make_date(c.year, 12, 31)) AS x FROM public.leave_year_closings c WHERE c.tenant_id = p_tenant
                UNION ALL
                SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                  FROM public.payroll_runs r
                 WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed')) y)
         END
    FROM app.policy_setting_areas a
   WHERE a.key = p_area
$$;
-- +goose StatementEnd

INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('leave_policy', 'Leave policy', 'leave_policy_settings', '{leave_policy_settings}', 'leave.manage', 'leave_year', true,
   'Owner decision 2026-12-16 (items 4, 5, 21, 30; F1 to F3); provisional, CA or legal adviser to confirm (BR-LVE-001, BR-LVE-002)', '/hr/leave?tab=policy', 10);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'leave_policy', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'leave_policy'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'leave_policy') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON leave_policy_settings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('leave_policy');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON leave_policy_settings
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('leave_policy');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00072 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER a_policy_setting_lock ON leave_policy_settings;
DROP TRIGGER zz_policy_setting_version ON leave_policy_settings;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'leave_policy';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'leave_policy';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'leave_policy';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_closed_through_of(p_tenant uuid, p_area text) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE a.period_kind
           WHEN 'payroll_month' THEN
             (SELECT max((r.period + interval '1 month' - interval '1 day')::date)
                FROM public.payroll_runs r
               WHERE r.tenant_id = p_tenant AND r.kind = 'regular' AND r.status IN ('approved', 'disbursed'))
         END
    FROM app.policy_setting_areas a
   WHERE a.key = p_area
$$;
-- +goose StatementEnd
ALTER TABLE app.policy_setting_areas DROP CONSTRAINT policy_setting_areas_period_kind_check;
ALTER TABLE app.policy_setting_areas ADD CONSTRAINT policy_setting_areas_period_kind_check CHECK (period_kind IN ('payroll_month', 'none'));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.settlement_earned_leave(p_employee uuid, p_code text, p_year integer) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT t.annual_days
         + coalesce((SELECT sum(a.days) FROM public.leave_adjustments a WHERE a.tenant_id = t.tenant_id AND a.employee_id = p_employee
                       AND a.leave_type_id = t.id AND a.year = p_year), 0)
         - coalesce((SELECT sum(r.days) FROM public.leave_requests r WHERE r.tenant_id = t.tenant_id AND r.employee_id = p_employee
                       AND r.leave_type_id = t.id AND extract(year FROM r.start_date) = p_year AND r.status = 'approved'), 0)
    FROM public.leave_types t
   WHERE app.current_user_id() IS NOT NULL AND t.tenant_id = app.current_tenant_id() AND t.code = p_code AND t.annual_days IS NOT NULL
     AND NOT app.bound_user_is_employee(p_employee)
     AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve') OR app.bound_user_covers_employee('exits.manage', p_employee))
$$;
-- +goose StatementEnd
DROP FUNCTION app.leave_entitlement(uuid, uuid, integer, date);
DROP FUNCTION app.leave_entitlement_of(uuid, uuid, uuid, integer, date);
DROP FUNCTION app.attendance_wfh_days(uuid, date, date);
DROP TABLE work_from_home_requests;
DROP TABLE leave_year_closing_lines;
DROP TABLE leave_year_closings;
DROP TRIGGER leave_requests_refusal ON leave_requests;
DROP FUNCTION app.record_leave_refusal();
DROP TABLE leave_refusals;
ALTER TABLE leave_requests DROP CONSTRAINT leave_requests_maternity_facts,
  DROP COLUMN maternity_case, DROP COLUMN surviving_children, DROP COLUMN expected_delivery_date;
ALTER TABLE leave_types DROP CONSTRAINT leave_types_monthly_rate, DROP CONSTRAINT leave_types_special_per_event,
  DROP CONSTRAINT leave_types_paid_allowance, DROP CONSTRAINT leave_types_unpaid_kind, DROP CONSTRAINT leave_types_no_allowance;
ALTER TABLE leave_types DROP COLUMN kind, DROP COLUMN accrual, DROP COLUMN accrual_per_month, DROP COLUMN carry_forward_cap,
  DROP COLUMN lapse_at_year_end, DROP COLUMN encash_on_exit;
ALTER TABLE leave_types ADD CONSTRAINT leave_types_check CHECK (NOT paid OR annual_days IS NOT NULL);
DROP TRIGGER tenants_leave_policy_settings ON tenants;
DROP FUNCTION app.add_leave_policy_settings();
DROP TABLE leave_policy_settings;
DELETE FROM app.application_audit_actions WHERE action IN ('leave.policy_updated', 'leave.year_closed', 'wfh.requested', 'wfh.cancelled');
