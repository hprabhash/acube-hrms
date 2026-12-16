-- +goose Up
-- IMP-162 (owner decisions 2026-12-16 items 7 and 8, F3; BR-PAY-002, BR-PAY-003): the pay cycle
-- and the salary structure template. Every value is a company setting on payroll_settings, so the
-- existing payroll area of the IMP-152 framework versions, audits and locks it (an org admin's lock;
-- an approved run dates a change from the next month). Statutory and tax values stay provisional
-- until the CA confirms them; nothing here claims compliance.
-- 1. payroll_settings gains:
--    - pay_date_rule: last_working_day (owner, item 8) or fixed_day (the existing pay_day of the
--      month paid, the month's last day in a shorter month);
--    - input_cutoff_day (25, item 8): inputs recorded after the end of this day of the month paid
--      (company time) are flagged on the run;
--    - rounding: nearest_rupee, each component half up (item 8); the only rule the engine has;
--    - the salary structure template (item 7): Basic 50% of monthly gross, HRA 40% of Basic or 50%
--      where the company marks its city a metro, Special allowance the balance (never negative);
--      hra_metro defaults on: rule 279 of the Income-tax Rules 2026 lists Bengaluru among the 50%
--      cities (research 2026-12-16 section 4, read), tagged verify for the CA;
--    - employer PF and gratuity inside CTC (item 7), the gratuity provision as a percentage of Basic
--      (15/26 of a month's Basic a year of service, item 10, over 12 months: 4.81%);
--    - the maternity medical bonus (F3: Rs 3,500 or the notified amount).
-- 2. app.payroll_pay_date(period): the pay date the rule gives for a month: the last working day of
--    the company's working week (leave_settings) that is not a company-wide published holiday, or
--    the fixed day.
-- 3. app.payroll_input_cutoff_day_of(tenant, period): the last day a month's inputs are taken, by the
--    payroll values in force on its last day; app.payroll_run_cutoff(run) for run readers.
-- 4. app.payroll_run_after_cutoff(run): the inputs of a regular run's month recorded after its
--    cutoff (salary revisions, approved unpaid leave and HR-confirmed loss-of-pay flags, verified
--    claims the run pays, loans whose recovery starts in the month), for run readers.

-- 1.
ALTER TABLE payroll_settings
  ADD COLUMN pay_date_rule text NOT NULL DEFAULT 'last_working_day' CHECK (pay_date_rule IN ('last_working_day', 'fixed_day')),
  ADD COLUMN input_cutoff_day smallint NOT NULL DEFAULT 25 CHECK (input_cutoff_day BETWEEN 1 AND 31),
  ADD COLUMN rounding text NOT NULL DEFAULT 'nearest_rupee' CHECK (rounding IN ('nearest_rupee')),
  ADD COLUMN template_basic_percent numeric(5, 2) NOT NULL DEFAULT 50.00 CHECK (template_basic_percent > 0 AND template_basic_percent <= 100),
  ADD COLUMN template_hra_percent numeric(5, 2) NOT NULL DEFAULT 40.00 CHECK (template_hra_percent BETWEEN 0 AND 100),
  ADD COLUMN template_hra_metro_percent numeric(5, 2) NOT NULL DEFAULT 50.00 CHECK (template_hra_metro_percent BETWEEN 0 AND 100),
  ADD COLUMN hra_metro boolean NOT NULL DEFAULT true,
  ADD COLUMN ctc_includes_employer_costs boolean NOT NULL DEFAULT true,
  ADD COLUMN gratuity_percent numeric(5, 2) NOT NULL DEFAULT 4.81 CHECK (gratuity_percent BETWEEN 0 AND 100),
  ADD COLUMN maternity_medical_bonus numeric(12, 2) NOT NULL DEFAULT 3500.00 CHECK (maternity_medical_bonus BETWEEN 0 AND 1000000),
  -- Basic plus HRA never come to more than the gross: the Special allowance is never negative.
  ADD CONSTRAINT payroll_settings_template_balance
    CHECK (template_basic_percent * (100 + greatest(template_hra_percent, template_hra_metro_percent)) <= 10000);
COMMENT ON COLUMN payroll_settings.pay_date_rule IS 'How a run''s pay date is set when payroll gives none (IMP-162, owner decision 2026-12-16 item 8): last_working_day (the company''s working week and company-wide published holidays) or fixed_day (pay_day of the month paid, its last day in a shorter month).';
COMMENT ON COLUMN payroll_settings.input_cutoff_day IS 'Inputs recorded after the end of this day of the month paid (company time) are flagged on the run (IMP-162, item 8: the 25th). A day past the month''s end is its last day.';
COMMENT ON COLUMN payroll_settings.rounding IS 'How each component is rounded (IMP-162, item 8): nearest_rupee, half up. The only rule the engine has.';
COMMENT ON COLUMN payroll_settings.template_basic_percent IS 'Salary structure template (IMP-162, item 7): Basic as a percentage of monthly gross (50).';
COMMENT ON COLUMN payroll_settings.template_hra_percent IS 'Salary structure template: HRA as a percentage of Basic where the city is not marked a metro (40).';
COMMENT ON COLUMN payroll_settings.template_hra_metro_percent IS 'Salary structure template: HRA as a percentage of Basic where the company marks its city a metro (50).';
COMMENT ON COLUMN payroll_settings.hra_metro IS 'Whether the company''s city counts as a metro for the template''s HRA (item 7). On by default: rule 279 of the Income-tax Rules 2026 lists Bengaluru (research 2026-12-16 section 4); verify with the CA under the new tax rules.';
COMMENT ON COLUMN payroll_settings.ctc_includes_employer_costs IS 'Whether CTC includes the employer''s PF and the gratuity provision on top of gross (item 7: yes).';
COMMENT ON COLUMN payroll_settings.gratuity_percent IS 'The gratuity provision in CTC as a percentage of Basic (4.81: 15/26 of a month''s Basic a year of service, item 10, over 12 months). Provisional; CA to confirm.';
COMMENT ON COLUMN payroll_settings.maternity_medical_bonus IS 'The maternity medical bonus paid as an earning (F3: Rs 3,500 or the amount notified). Provisional; CA to confirm.';

GRANT INSERT (pay_date_rule, input_cutoff_day, rounding, template_basic_percent, template_hra_percent, template_hra_metro_percent, hra_metro,
              ctc_includes_employer_costs, gratuity_percent, maternity_medical_bonus) ON payroll_settings TO acube_app;
GRANT UPDATE (pay_date_rule, input_cutoff_day, rounding, template_basic_percent, template_hra_percent, template_hra_metro_percent, hra_metro,
              ctc_includes_employer_costs, gratuity_percent, maternity_medical_bonus) ON payroll_settings TO acube_app;

-- 2. The pay date of a month in a company (owner only), and for the bound company.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_pay_date_of(p_tenant uuid, p_period date) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH m AS (SELECT date_trunc('month', p_period)::date AS first,
                    (date_trunc('month', p_period) + interval '1 month' - interval '1 day')::date AS last),
       s AS (SELECT coalesce((SELECT x.pay_date_rule FROM public.payroll_settings x WHERE x.tenant_id = p_tenant), 'last_working_day') AS rule,
                    coalesce((SELECT x.pay_day FROM public.payroll_settings x WHERE x.tenant_id = p_tenant), 1) AS day)
  SELECT CASE
           WHEN s.rule = 'fixed_day' THEN least(m.first + (s.day - 1), m.last)
           -- A month with no working day at all (not possible with a working week) pays on its last day.
           ELSE coalesce((
             SELECT max(g.d)::date
               FROM pg_catalog.generate_series(m.first, m.last, interval '1 day') g(d)
              WHERE NOT (extract(isodow FROM g.d)::smallint = ANY (coalesce((SELECT l.weekly_off_days FROM public.leave_settings l WHERE l.tenant_id = p_tenant), '{6,7}'::smallint[])))
                AND NOT EXISTS (SELECT 1 FROM public.holidays h
                                  JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
                                 WHERE h.tenant_id = p_tenant AND c.branch_id IS NULL AND c.status = 'published' AND h.holiday_date = g.d::date)), m.last)
         END
    FROM m, s
   WHERE p_tenant IS NOT NULL AND p_period IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_pay_date_of(uuid, date) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.payroll_pay_date_of(uuid, date) IS 'The pay date the company''s rule gives for the month of a date (IMP-162): the last working day (company working week, company-wide published holidays) or the fixed day. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.payroll_pay_date(p_period date) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.payroll_pay_date_of(app.current_tenant_id(), p_period)
   WHERE app.current_tenant_id() IS NOT NULL
     AND (app.bound_user_all_scope('payroll.runs.manage') OR app.bound_user_all_scope('payroll.settings.manage'))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_pay_date(date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.payroll_pay_date(date) TO acube_app;
COMMENT ON FUNCTION app.payroll_pay_date(date) IS 'The pay date the bound company''s rule gives for a month (IMP-162), for all-branch payroll run managers and payroll settings holders; null otherwise.';

-- 3. A month's input cutoff in a company (owner only): the last day inputs are taken, by the cutoff
--    day of the payroll values in force on the month's last day (a change after an approved run
--    applies from the next month), the month's last day when the cutoff day is past it; and when it
--    ends, the start of the next day, company time.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_input_cutoff_day_of(p_tenant uuid, p_period date) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH m AS (SELECT date_trunc('month', p_period)::date AS first,
                    (date_trunc('month', p_period) + interval '1 month' - interval '1 day')::date AS last)
  -- The values in force on the month's last day; for a month before the first version, the first
  -- (the values the company started with); 25 in a version from before this migration.
  SELECT m.first + least(coalesce(
           (SELECT (v.value ->> 'input_cutoff_day')::integer FROM public.policy_setting_versions v
             WHERE v.tenant_id = p_tenant AND v.area = 'payroll'
             ORDER BY (v.effective_from IS NULL OR v.effective_from <= m.last) DESC,
                      CASE WHEN v.effective_from IS NULL OR v.effective_from <= m.last THEN -v.version ELSE v.version END
             LIMIT 1),
           CASE WHEN EXISTS (SELECT 1 FROM public.policy_setting_versions v WHERE v.tenant_id = p_tenant AND v.area = 'payroll') THEN 25 END,
           (SELECT x.input_cutoff_day::integer FROM public.payroll_settings x WHERE x.tenant_id = p_tenant),
           25), extract(day FROM m.last)::integer) - 1
    FROM m
   WHERE p_tenant IS NOT NULL AND p_period IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_input_cutoff_day_of(uuid, date) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.payroll_input_cutoff_day_of(uuid, date) IS 'The last day a month''s payroll inputs are taken in a company (IMP-162): its cutoff day by the payroll values in force on the month''s last day, at most the month''s last day. Owner only.';

-- +goose StatementBegin
CREATE FUNCTION app.payroll_input_cutoff_of(p_tenant uuid, p_period date) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT ((app.payroll_input_cutoff_day_of(p_tenant, p_period) + 1)::timestamp AT TIME ZONE t.timezone)
    FROM public.tenants t
   WHERE t.id = p_tenant AND p_period IS NOT NULL
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_input_cutoff_of(uuid, date) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.payroll_input_cutoff_of(uuid, date) IS 'When a month''s input cutoff ends in a company (IMP-162): the start of the day after the cutoff day, company time. Owner only.';

-- 4. For run readers: a regular run's cutoff day, and its inputs recorded after the cutoff.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_run_cutoff(p_run uuid) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.payroll_input_cutoff_day_of(x.tenant_id, x.period)
    FROM public.payroll_runs x
   WHERE x.id = p_run AND x.tenant_id = app.current_tenant_id() AND x.kind = 'regular'
     AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
          OR app.bound_user_all_scope('payroll.runs.approve'))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_run_cutoff(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.payroll_run_cutoff(uuid) TO acube_app;
COMMENT ON FUNCTION app.payroll_run_cutoff(uuid) IS 'The last day a regular run''s inputs were taken (IMP-162), for all-branch payroll run readers; null otherwise.';

-- +goose StatementBegin
CREATE FUNCTION app.payroll_run_after_cutoff(p_run uuid)
RETURNS TABLE (kind text, employee_id uuid, recorded_at timestamptz, reference text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH r AS (
    SELECT x.tenant_id, x.id, x.period, (x.period + interval '1 month' - interval '1 day')::date AS last,
           app.payroll_input_cutoff_of(x.tenant_id, x.period) AS cutoff
      FROM public.payroll_runs x
     WHERE x.id = p_run AND x.tenant_id = app.current_tenant_id() AND x.kind = 'regular'
       AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
            OR app.bound_user_all_scope('payroll.runs.approve'))),
  p AS (SELECT l.employee_id FROM public.payroll_run_lines l JOIN r ON l.tenant_id = r.tenant_id AND l.run_id = r.id)
  -- A salary revision in force by the month's end, recorded after the cutoff.
  SELECT 'salary_revision', s.employee_id, s.created_at, s.effective_from::text
    FROM public.employee_salaries s JOIN r ON s.tenant_id = r.tenant_id
   WHERE s.employee_id IN (SELECT employee_id FROM p) AND s.effective_from <= r.last AND s.created_at >= r.cutoff
  UNION ALL
  -- Unpaid leave in the month, approved after the cutoff.
  SELECT 'unpaid_leave', q.employee_id, coalesce(a.decided_at, q.updated_at), q.start_date::text || '/' || q.end_date::text
    FROM public.leave_requests q JOIN r ON q.tenant_id = r.tenant_id
    JOIN public.leave_types t ON t.tenant_id = q.tenant_id AND t.id = q.leave_type_id AND NOT t.paid
    LEFT JOIN public.approval_requests a ON a.tenant_id = q.tenant_id AND a.id = q.approval_request_id
   WHERE q.employee_id IN (SELECT employee_id FROM p) AND q.status = 'approved'
     AND q.start_date <= r.last AND q.end_date >= r.period AND coalesce(a.decided_at, q.updated_at) >= r.cutoff
  UNION ALL
  -- An attendance flag HR confirmed as loss of pay after the cutoff.
  SELECT 'unpaid_leave', f.employee_id, f.decided_at, f.work_date::text
    FROM public.attendance_flags f JOIN r ON f.tenant_id = r.tenant_id
   WHERE f.employee_id IN (SELECT employee_id FROM p) AND f.status = 'confirmed_lop'
     AND f.work_date BETWEEN r.period AND r.last AND f.decided_at >= r.cutoff
  UNION ALL
  -- A claim this run pays, verified after the cutoff.
  SELECT 'claim', c.employee_id, c.verified_at, c.number
    FROM public.payroll_run_claim_payments x JOIN r ON x.tenant_id = r.tenant_id AND x.run_id = r.id
    JOIN public.reimbursement_claims c ON c.tenant_id = x.tenant_id AND c.id = x.claim_id
   WHERE c.verified_at >= r.cutoff
  UNION ALL
  -- A loan or advance whose recovery starts in the month, approved after the cutoff.
  SELECT 'loan', n.employee_id, n.decided_at, n.number
    FROM public.employee_loans n JOIN r ON n.tenant_id = r.tenant_id
   WHERE n.employee_id IN (SELECT employee_id FROM p) AND n.status = 'approved' AND n.start_period = r.period AND n.decided_at >= r.cutoff
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_run_after_cutoff(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.payroll_run_after_cutoff(uuid) TO acube_app;
COMMENT ON FUNCTION app.payroll_run_after_cutoff(uuid) IS 'The inputs of a regular run''s month recorded after its input cutoff (IMP-162, item 8): salary revisions, unpaid leave and confirmed loss-of-pay flags, verified claims it pays, loans starting in the month. For all-branch payroll run readers; flagged on the run, not moved.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00076 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.payroll_run_after_cutoff(uuid);
DROP FUNCTION app.payroll_run_cutoff(uuid);
DROP FUNCTION app.payroll_input_cutoff_of(uuid, date);
DROP FUNCTION app.payroll_input_cutoff_day_of(uuid, date);
DROP FUNCTION app.payroll_pay_date(date);
DROP FUNCTION app.payroll_pay_date_of(uuid, date);
REVOKE INSERT (pay_date_rule, input_cutoff_day, rounding, template_basic_percent, template_hra_percent, template_hra_metro_percent, hra_metro,
               ctc_includes_employer_costs, gratuity_percent, maternity_medical_bonus) ON payroll_settings FROM acube_app;
REVOKE UPDATE (pay_date_rule, input_cutoff_day, rounding, template_basic_percent, template_hra_percent, template_hra_metro_percent, hra_metro,
               ctc_includes_employer_costs, gratuity_percent, maternity_medical_bonus) ON payroll_settings FROM acube_app;
ALTER TABLE payroll_settings
  DROP CONSTRAINT payroll_settings_template_balance,
  DROP COLUMN pay_date_rule, DROP COLUMN input_cutoff_day, DROP COLUMN rounding, DROP COLUMN template_basic_percent,
  DROP COLUMN template_hra_percent, DROP COLUMN template_hra_metro_percent, DROP COLUMN hra_metro,
  DROP COLUMN ctc_includes_employer_costs, DROP COLUMN gratuity_percent, DROP COLUMN maternity_medical_bonus;
