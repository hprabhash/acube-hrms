-- Migration 00035 (IMP-092, PAY-005): off-cycle payroll runs for one-time pay (a bonus, a
-- correction) outside the monthly run. Provisional defaults under the owner's 2026-12-13
-- decision to go with recommended defaults (BUSINESS_RULE_DECISIONS.md, "Off-cycle runs").
--
-- 1. payroll_runs gains kind ('regular' or 'off_cycle') and label (an off-cycle run's name,
--    3 to 80 characters; a regular run has none). The application inserts both and can never
--    update them (its UPDATE grant stays status and pay date). One regular run a month: the
--    company-and-month key becomes a unique index over regular runs only.
-- 2. An off-cycle run takes no loss of pay (a trigger on payroll_run_lop).
-- 3. Lines: a line paid without a salary was refused by a check (no salary means the
--    no_salary problem). Off-cycle lines pay one-time amounts and carry no salary, so the
--    check now only says that a no_salary line has none, and a trigger refuses a regular
--    line paid without a salary.

-- +goose Up
ALTER TABLE payroll_runs
  ADD COLUMN kind text NOT NULL DEFAULT 'regular' CHECK (kind IN ('regular', 'off_cycle')),
  ADD COLUMN label text;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_label_check
  CHECK ((kind = 'regular' AND label IS NULL) OR (kind = 'off_cycle' AND label IS NOT NULL AND length(btrim(label)) BETWEEN 3 AND 80));
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_tenant_id_period_key;
CREATE UNIQUE INDEX payroll_runs_one_regular_a_month ON payroll_runs (tenant_id, period) WHERE kind = 'regular';
CREATE INDEX payroll_runs_period ON payroll_runs (tenant_id, period);
GRANT INSERT (kind, label) ON payroll_runs TO acube_app;
COMMENT ON COLUMN payroll_runs.kind IS 'regular: the month''s run; off_cycle: one-time pay outside it (IMP-092).';

-- +goose StatementBegin
CREATE FUNCTION app.payroll_off_cycle_inputs() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_kind text;
BEGIN
  SELECT r.kind INTO v_kind FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id;
  IF TG_TABLE_NAME = 'payroll_run_lop' AND v_kind = 'off_cycle' THEN
    RAISE EXCEPTION 'loss of pay belongs to the monthly run' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'payroll_run_lines' AND v_kind = 'regular' THEN
    -- A separate IF: PL/pgSQL may evaluate both sides of AND, and only lines have these fields.
    IF NEW.salary_id IS NULL AND NEW.error IS DISTINCT FROM 'no_salary' THEN
      RAISE EXCEPTION 'a monthly line is paid from a salary' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER payroll_run_lop_kind BEFORE INSERT ON payroll_run_lop FOR EACH ROW EXECUTE FUNCTION app.payroll_off_cycle_inputs();
CREATE TRIGGER payroll_run_lines_kind BEFORE INSERT ON payroll_run_lines FOR EACH ROW EXECUTE FUNCTION app.payroll_off_cycle_inputs();
REVOKE ALL ON FUNCTION app.payroll_off_cycle_inputs() FROM PUBLIC;

ALTER TABLE payroll_run_lines DROP CONSTRAINT payroll_run_lines_check2;
ALTER TABLE payroll_run_lines ADD CONSTRAINT payroll_run_lines_no_salary_check
  CHECK (error IS DISTINCT FROM 'no_salary' OR salary_id IS NULL);

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00035 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM payroll_runs WHERE kind = 'off_cycle';
ALTER TABLE payroll_run_lines DROP CONSTRAINT payroll_run_lines_no_salary_check;
ALTER TABLE payroll_run_lines ADD CONSTRAINT payroll_run_lines_check2 CHECK ((error IS NOT DISTINCT FROM 'no_salary') = (salary_id IS NULL));
DROP TRIGGER payroll_run_lines_kind ON payroll_run_lines;
DROP TRIGGER payroll_run_lop_kind ON payroll_run_lop;
DROP FUNCTION app.payroll_off_cycle_inputs();
DROP INDEX payroll_runs_period;
DROP INDEX payroll_runs_one_regular_a_month;
ALTER TABLE payroll_runs ADD CONSTRAINT payroll_runs_tenant_id_period_key UNIQUE (tenant_id, period);
ALTER TABLE payroll_runs DROP CONSTRAINT payroll_runs_label_check;
ALTER TABLE payroll_runs DROP COLUMN label, DROP COLUMN kind;
