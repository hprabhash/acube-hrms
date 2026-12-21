-- +goose Up
-- Z-30d (owner decisions D-20 (5) and (6); KL-125): two leave policy settings, on by default.
--   1. advance_accrual: leave dated ahead may use what will have accrued by its start date, within
--      the leave year (the API checks a request against the entitlement as of its start).
--   2. prorate_joiners: someone who joins during the year gets a yearly up-front type's days in
--      proportion to the months left, the joining month included, rounded to the nearest half
--      day. app.leave_entitlement_of gives it, so balances, the year's close and encashment agree.
--      The setting is read as it stands now, not by version (recorded in IMP-299).

-- 1, 2.
ALTER TABLE leave_policy_settings
  ADD COLUMN advance_accrual boolean NOT NULL DEFAULT true,
  ADD COLUMN prorate_joiners boolean NOT NULL DEFAULT true;
GRANT UPDATE (advance_accrual, prorate_joiners) ON leave_policy_settings TO acube_app;

-- 2.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.leave_entitlement_of(p_tenant uuid, p_employee uuid, p_type uuid, p_year integer, p_as_of date) RETURNS numeric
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
      -- Z-30d (D-20 (6)): a joiner during the year gets the months left, the joining month
      -- included, rounded to the nearest half day, unless the company turns proration off.
      IF v_joined > v_first AND coalesce((SELECT s.prorate_joiners FROM public.leave_policy_settings s WHERE s.tenant_id = p_tenant), true) THEN
        RETURN round((v_rule ->> 'annual_days')::numeric * (13 - extract(month FROM v_joined)) / 12 * 2) / 2 + v_carried;
      END IF;
      RETURN (v_rule ->> 'annual_days')::numeric + v_carried;
    ELSE
      RETURN NULL;
  END CASE;
END
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00171 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.leave_entitlement_of(p_tenant uuid, p_employee uuid, p_type uuid, p_year integer, p_as_of date) RETURNS numeric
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
REVOKE UPDATE (advance_accrual, prorate_joiners) ON leave_policy_settings FROM acube_app;
ALTER TABLE leave_policy_settings DROP COLUMN advance_accrual, DROP COLUMN prorate_joiners;
