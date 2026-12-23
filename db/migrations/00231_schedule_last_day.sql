-- +goose Up
-- Migration 00231 (Z-92a; owner decision D-42, 2026-12-23; KL-161; IMP-374): a monthly or quarterly
-- report schedule may run on the last day.
-- Days 29 to 31 are accepted. A monthly day past the month's end runs on the month's last day, so 31
-- means "the last day of the month". A quarterly schedule on day 31 runs on the last day of each
-- quarter (31 March, 30 June, 30 September, 31 December). Quarterly days 1 to 30 keep the first
-- month of each quarter (January, April, July, October), unchanged since 00086.
-- The function keeps its signature and grants.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
ALTER TABLE report_schedules DROP CONSTRAINT report_schedules_day_of_month_check,
  ADD CONSTRAINT report_schedules_day_of_month_check CHECK (day_of_month BETWEEN 1 AND 31);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.report_schedule_next(p_cadence text, p_weekday integer, p_day integer, p_on date) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_month date; v_d date;
BEGIN
  IF p_on IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_cadence = 'weekly' THEN
    RETURN p_on + ((p_weekday - extract(isodow FROM p_on)::integer + 7) % 7);
  END IF;
  v_month := date_trunc('month', p_on)::date;
  LOOP
    IF p_cadence = 'monthly'
       OR (p_day < 31 AND extract(month FROM v_month)::integer IN (1, 4, 7, 10))
       OR (p_day = 31 AND extract(month FROM v_month)::integer IN (3, 6, 9, 12)) THEN
      -- A day past the month's end is its last day.
      v_d := least(v_month + (p_day - 1), (v_month + interval '1 month')::date - 1);
      IF v_d >= p_on THEN
        RETURN v_d;
      END IF;
    END IF;
    v_month := (v_month + interval '1 month')::date;
  END LOOP;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.report_schedule_next(text, integer, integer, date) IS 'The first day on or after a date that a report schedule is due (IMP-180, IMP-374): weekly on a weekday (ISO); monthly on a day 1 to 31, a day past the month''s end being its last day; quarterly on that day of January, April, July and October, or on day 31 the last day of each quarter.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00231 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM report_schedules WHERE day_of_month > 28;
ALTER TABLE report_schedules DROP CONSTRAINT report_schedules_day_of_month_check,
  ADD CONSTRAINT report_schedules_day_of_month_check CHECK (day_of_month BETWEEN 1 AND 28);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.report_schedule_next(p_cadence text, p_weekday integer, p_day integer, p_on date) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_month date; v_d date;
BEGIN
  IF p_on IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_cadence = 'weekly' THEN
    RETURN p_on + ((p_weekday - extract(isodow FROM p_on)::integer + 7) % 7);
  END IF;
  v_month := date_trunc('month', p_on)::date;
  LOOP
    IF p_cadence = 'monthly' OR extract(month FROM v_month)::integer IN (1, 4, 7, 10) THEN
      v_d := v_month + (p_day - 1);
      IF v_d >= p_on THEN
        RETURN v_d;
      END IF;
    END IF;
    v_month := (v_month + interval '1 month')::date;
  END LOOP;
END
$$;
-- +goose StatementEnd
COMMENT ON FUNCTION app.report_schedule_next(text, integer, integer, date) IS 'The first day on or after a date that a report schedule is due (IMP-180): weekly on a weekday (ISO), monthly on a day 1 to 28, quarterly on that day of January, April, July and October.';
