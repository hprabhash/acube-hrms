-- Migration 00162 (Z-28c2; owner decisions D-10 and D-15; KL-154, KL-162): EPFO's arrear return.
-- Research: .project/implementation/STATUTORY_RESEARCH_2026-12-21_ECR.md section 1 (EPFO Introduction ECR
-- 2.0 and the revamped-ECR FAQ, P): arrears are filed in a separate "Arrear" file of 8 fields, due in the
-- month they are paid.
-- 1. payroll_run_lines gains pf_arrears: the part of the line's PF its arrears charged, as the engine
--    found it (the PF with them less the PF without them): wages, EPS and EDLI wages, the employee's
--    share, the EPS contribution and the employer's EPF share. Null without arrears, and on lines
--    computed before 00162 (their arrear return cannot be written; the API says so).
-- 2. statutory_output_settings gains ecr_arrears: in_month (the default; the month's return carries
--    the arrears, as before) or separate (the month's return leaves out the PF pf_arrears holds, and
--    the run's arrear return carries it). Versioned with the area; a run keeps the version of its
--    approval.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION app.pf_arrears_ok(p jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.jsonb_typeof(p) = 'object'
     AND (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(p) k)
         = ARRAY['edli_wages', 'employee', 'employer_epf', 'eps', 'eps_wages', 'wages']
     AND NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_each_text(p) x WHERE x.value !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$')
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.pf_arrears_ok(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.pf_arrears_ok(jsonb) TO acube_app;
COMMENT ON FUNCTION app.pf_arrears_ok(jsonb) IS 'Whether a run line''s pf_arrears is well formed (Z-28c2): the six parts, each an amount of zero or more.';

ALTER TABLE payroll_run_lines
  ADD COLUMN pf_arrears jsonb CONSTRAINT payroll_run_lines_pf_arrears CHECK (app.pf_arrears_ok(pf_arrears));
COMMENT ON COLUMN payroll_run_lines.pf_arrears IS 'The part of the line''s PF its arrears charged (Z-28c2): {wages, eps_wages, edli_wages, employee, eps, employer_epf}, the PF with the arrears less without them. Null without arrears and on lines computed before 00162.';
GRANT INSERT (pf_arrears) ON payroll_run_lines TO acube_app;

ALTER TABLE statutory_output_settings
  ADD COLUMN ecr_arrears text NOT NULL DEFAULT 'in_month' CONSTRAINT statutory_output_ecr_arrears CHECK (ecr_arrears IN ('in_month', 'separate'));
COMMENT ON COLUMN statutory_output_settings.ecr_arrears IS 'Where the ECR carries the PF on arrears (Z-28c2): in_month, in the month''s return (the default, as before 00162), or separate, in the run''s arrear return (EPFO''s "Arrear" file), the month''s return leaving it out. Provisional.';
GRANT UPDATE (ecr_arrears) ON statutory_output_settings TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00162 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE UPDATE (ecr_arrears) ON statutory_output_settings FROM acube_app;
ALTER TABLE statutory_output_settings DROP COLUMN ecr_arrears;
REVOKE INSERT (pf_arrears) ON payroll_run_lines FROM acube_app;
ALTER TABLE payroll_run_lines DROP COLUMN pf_arrears;
DROP FUNCTION app.pf_arrears_ok(jsonb);
