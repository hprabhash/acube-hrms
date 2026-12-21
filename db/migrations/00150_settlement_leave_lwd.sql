-- Migration 00150 (Z-27b; owner decision D-14 (1), 2026-12-20): the earned leave a settlement encashes
-- is the balance on the last working day: the allowance accrued to that day plus the days carried from
-- the year before, less leave taken. A yearly allowance given up front accrued in full for a leaver;
-- it now accrues a twelfth a month to the LWD's month, in half days down, as the monthly path already
-- counts a month under yearly values. The line says what was carried, or that the year before is
-- not closed (then none is counted).

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.leave_accrued_to(p_tenant uuid, p_employee uuid, p_type uuid, p_year integer, p_as_of date) RETURNS numeric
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
  -- Z-27b: a yearly allowance accrues a twelfth a month to the as-of day, as the monthly path
  -- counts a month under yearly values (owner decision D-14 (1): accrual to the LWD).
  CASE replace(coalesce(v_rule ->> 'accrual', CASE WHEN v_rule ->> 'annual_days' IS NULL THEN 'none' ELSE 'yearly_upfront' END), 'yearly_upfront', 'monthly')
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
      RETURN round(v_total + v_carried, 1);  -- in tenths, as the leave columns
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
REVOKE ALL ON FUNCTION app.leave_accrued_to(uuid, uuid, uuid, integer, date) FROM PUBLIC;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.settlement_earned_leave(p_employee uuid, p_code text, p_year integer) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.leave_accrued_to(t.tenant_id, p_employee, t.id, p_year,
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

-- +goose StatementBegin
CREATE FUNCTION app.settlement_leave_carried(p_employee uuid, p_code text, p_year integer) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  -- The days of the type carried into the year from the closing of the year before; 0 when the
  -- employee joined in the year (nothing to carry); NULL when the year before is not closed.
  SELECT CASE
           WHEN e.joining_date >= make_date(p_year, 1, 1) THEN 0::numeric
           WHEN NOT EXISTS (SELECT 1 FROM public.leave_year_closings c WHERE c.tenant_id = t.tenant_id AND c.year = p_year - 1) THEN NULL
           ELSE coalesce((SELECT sum(l.carried + l.refused_carried) FROM public.leave_year_closing_lines l
                            JOIN public.leave_year_closings c ON c.tenant_id = l.tenant_id AND c.id = l.closing_id
                           WHERE l.tenant_id = t.tenant_id AND c.year = p_year - 1 AND l.employee_id = p_employee AND l.leave_type_id = t.id), 0)
         END
    FROM public.leave_types t
    JOIN public.employees e ON e.tenant_id = t.tenant_id AND e.id = p_employee
   WHERE app.current_user_id() IS NOT NULL AND t.tenant_id = app.current_tenant_id() AND t.code = p_code
     AND NOT app.bound_user_is_employee(p_employee)
     AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve') OR app.bound_user_covers_employee('exits.manage', p_employee))
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.settlement_leave_carried(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.settlement_leave_carried(uuid, text, integer) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00150 Down is for local test databases only';
  END IF;
END
$$;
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
DROP FUNCTION app.settlement_leave_carried(uuid, text, integer);
DROP FUNCTION app.leave_accrued_to(uuid, uuid, uuid, integer, date);
-- +goose StatementEnd
