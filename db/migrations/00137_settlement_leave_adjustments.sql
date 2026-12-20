-- Migration 00137 (Z-23f, KL-101 part; owner decisions D-16 (1), (3), 2026-12-20): a leaver's late
-- unpaid leave is settled in the full and final settlement, as a back-dated decrease is (IMP-256).
-- A settlement run may hold late unpaid leave adjustments (00134) for months before its own; an
-- off-cycle run still holds none. The approval check of 00134 already covers every run kind. The
-- statement shows them as lines below zero (LOP_ADJ and SAL_REC earnings), as a payslip does (00135).

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_leave_adjustment_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_kind text;
  v_period date;
BEGIN
  SELECT r.kind, r.period INTO v_kind, v_period FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id;
  IF v_kind IS NULL OR v_kind NOT IN ('regular', 'settlement') THEN
    RAISE EXCEPTION 'late unpaid leave is adjusted in the monthly run or the settlement' USING ERRCODE = '23514';
  END IF;
  IF NEW.for_period >= v_period THEN
    RAISE EXCEPTION 'late unpaid leave is for a month before the run''s' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
ALTER TABLE settlement_lines DROP CONSTRAINT settlement_lines_value_check;
ALTER TABLE settlement_lines ADD CONSTRAINT settlement_lines_value_check
  CHECK (value >= 0 OR (code IN ('LOP_ADJ', 'SAL_REC') AND kind = 'earning'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00137 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM settlement_lines WHERE value < 0;
ALTER TABLE settlement_lines DROP CONSTRAINT settlement_lines_value_check;
ALTER TABLE settlement_lines ADD CONSTRAINT settlement_lines_value_check CHECK (value >= 0);
DELETE FROM payroll_run_leave_adjustments a USING payroll_runs r WHERE r.tenant_id = a.tenant_id AND r.id = a.run_id AND r.kind = 'settlement';
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_leave_adjustment_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_kind text;
  v_period date;
BEGIN
  SELECT r.kind, r.period INTO v_kind, v_period FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.run_id;
  IF v_kind IS DISTINCT FROM 'regular' THEN
    RAISE EXCEPTION 'late unpaid leave is adjusted in the monthly run' USING ERRCODE = '23514';
  END IF;
  IF NEW.for_period >= v_period THEN
    RAISE EXCEPTION 'late unpaid leave is for a month before the run''s' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
