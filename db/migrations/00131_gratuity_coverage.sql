-- Migration 00131 (Z-22b, KL-103; owner decision D-10 and the gratuity defaults of 2026-12-15, Q5;
-- STATUTORY_RESEARCH_2026-12-14_GRATUITY_2.md sections 8 and 9): the company's gratuity settings, on
-- payroll_settings so they are versioned and lockable with the payroll area (IMP-152).
--
-- 1. gratuity_covered: Chapter V applies (on by default). It is never switched off automatically when
--    headcount falls below ten (SS Code s.1(8)); switching it off needs a reason (3-500 characters),
--    and the API audits each change of coverage (payroll.gratuity_coverage_changed). When off, the
--    settlement shows gratuity as a note, not a payment, and the liability report says so.
-- 2. gratuity_rules: whose rules apply: the Central rules (the Central Government is the appropriate
--    Government for a central-sphere establishment or one with branches in more than one state,
--    s.2(3)) or a state's: Maharashtra (final, 1 Dec 2026), Karnataka and Telangana (draft; the old
--    state rules continue under s.164(2)(a)), Tamil Nadu (1973 rules continue) or another state.
--    It names the rules and forms; the formula is the Code's in all of them.
-- 3. gratuity_fifth_year_rule: BR-GRT-001 Q4 at settlement (on by default).
-- 4. gratuity_interest_percent: simple interest a year on gratuity paid late (s.56(4)); 10% by
--    default (the 1987 notification courts apply; DEFAULT, D-10, for the adviser).
-- 5. app.gratuity_peak_headcount(day): the most people employed on any day of the 12 months up to the
--    day (First Schedule, Chapter V: "ten or more employees are employed, or were employed, on any day
--    of the preceding twelve months"), for the suggestion to turn coverage on. To payroll settings.

-- +goose Up
ALTER TABLE payroll_settings
  ADD COLUMN gratuity_covered boolean NOT NULL DEFAULT true,
  ADD COLUMN gratuity_coverage_reason text,
  ADD COLUMN gratuity_rules text NOT NULL DEFAULT 'central',
  ADD COLUMN gratuity_fifth_year_rule boolean NOT NULL DEFAULT true,
  ADD COLUMN gratuity_interest_percent numeric(5, 2) NOT NULL DEFAULT 10,
  ADD CONSTRAINT payroll_settings_gratuity_coverage_check CHECK (
    (gratuity_coverage_reason IS NULL OR length(btrim(gratuity_coverage_reason)) BETWEEN 3 AND 500)
    AND (gratuity_covered OR gratuity_coverage_reason IS NOT NULL)),
  ADD CONSTRAINT payroll_settings_gratuity_rules_check CHECK (gratuity_rules IN ('central', 'maharashtra', 'karnataka', 'tamil_nadu', 'telangana', 'other_state')),
  ADD CONSTRAINT payroll_settings_gratuity_interest_check CHECK (gratuity_interest_percent BETWEEN 0 AND 30);
COMMENT ON COLUMN payroll_settings.gratuity_covered IS 'Chapter V (gratuity) applies to the company (Z-22b). Never switched off automatically (SS Code s.1(8)); off needs gratuity_coverage_reason.';
COMMENT ON COLUMN payroll_settings.gratuity_coverage_reason IS 'Why coverage is off (3-500 characters); required while it is off (Z-22b).';
COMMENT ON COLUMN payroll_settings.gratuity_rules IS 'Whose gratuity rules apply: central, maharashtra, karnataka, tamil_nadu, telangana or other_state (Z-22b).';
COMMENT ON COLUMN payroll_settings.gratuity_fifth_year_rule IS 'BR-GRT-001 Q4 at settlement: 240 days (190 below a six-day week) worked in the 12 months before exit complete the fifth year (Z-22b).';
COMMENT ON COLUMN payroll_settings.gratuity_interest_percent IS 'Simple interest a year on gratuity paid after its due date, SS Code s.56(4); 10 by default (Z-22b).';
GRANT INSERT (gratuity_covered, gratuity_coverage_reason, gratuity_rules, gratuity_fifth_year_rule, gratuity_interest_percent),
      UPDATE (gratuity_covered, gratuity_coverage_reason, gratuity_rules, gratuity_fifth_year_rule, gratuity_interest_percent)
  ON payroll_settings TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.gratuity_peak_headcount(p_on date) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH w AS (
    SELECT app.current_tenant_id() AS tenant_id, (p_on - interval '12 months')::date + 1 AS from_day
     WHERE app.current_user_id() IS NOT NULL AND app.bound_user_all_scope('payroll.settings.manage')
  ), days AS (
    -- The count only rises on a joining day, so the peak is on one of them or on the window's first day.
    SELECT w.from_day AS d FROM w
    UNION
    SELECT e.joining_date FROM w JOIN public.employees e ON e.tenant_id = w.tenant_id
     WHERE e.joining_date BETWEEN w.from_day AND p_on
  )
  SELECT coalesce(max((SELECT count(*) FROM public.employees e
                        WHERE e.tenant_id = w.tenant_id AND e.joining_date <= days.d
                          AND (e.exit_date IS NULL OR e.exit_date >= days.d))), 0)::integer
    FROM w, days
   HAVING EXISTS (SELECT 1 FROM w)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.gratuity_peak_headcount(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.gratuity_peak_headcount(date) TO acube_app;
COMMENT ON FUNCTION app.gratuity_peak_headcount(date) IS 'The most people employed on any day of the 12 months up to the day (First Schedule, Chapter V), for the suggestion to turn gratuity coverage on (Z-22b). To payroll settings (all branches); null otherwise.';

INSERT INTO app.application_audit_actions (action) VALUES ('payroll.gratuity_coverage_changed');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00131 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'payroll.gratuity_coverage_changed';
DROP FUNCTION app.gratuity_peak_headcount(date);
ALTER TABLE payroll_settings DROP COLUMN gratuity_covered, DROP COLUMN gratuity_coverage_reason, DROP COLUMN gratuity_rules,
  DROP COLUMN gratuity_fifth_year_rule, DROP COLUMN gratuity_interest_percent;
