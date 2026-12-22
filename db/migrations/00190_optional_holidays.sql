-- +goose Up
-- Z-35b (owner decision D-25 (2); KL-71 part): optional holidays. HR marks holidays of a calendar
-- as optional; an employee picks up to a yearly limit of them (2 by default) through a short
-- request approved like leave, cancellable before the date. A chosen day is a holiday for that
-- person only; an unchosen optional day is a working day.
--   1. optional_holidays: a calendar's optional days, kept apart from holidays so that every
--      reader of holidays (leave counts, payroll, attendance, approvals, timesheets) goes on
--      treating them as working days without a change. Written like holidays: draft calendars
--      only, by holders of holidays.calendar.manage (row security, as 00017 for holidays).
--   2. A date is a holiday or an optional holiday of a calendar, never both (both tables check).
--   3. leave_policy_settings.optional_holiday_limit: the days a year an employee may choose, 2 by
--      default (D-25 (2)); 0 turns choosing off. Locked and versioned with the leave policy.
--   4. The leave kind optional_holiday, one such type a company, paid, without an allowance (as
--      comp_off, 00169). A chosen day is leave of this type; the API checks the date is an
--      optional holiday of the employee's calendars and the year's limit.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
CREATE TABLE optional_holidays (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  holiday_calendar_id uuid NOT NULL,
  holiday_date        date NOT NULL,
  name                text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  holiday_type        text NOT NULL DEFAULT 'festival' CHECK (holiday_type IN ('national', 'festival', 'regional', 'company')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (holiday_calendar_id, holiday_date),
  FOREIGN KEY (tenant_id, holiday_calendar_id) REFERENCES holiday_calendars (tenant_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE optional_holidays IS 'Z-35b (D-25 (2)): a holiday calendar''s optional days. A working day for everyone except an employee who chose it, as leave of the optional_holiday kind, within leave_policy_settings.optional_holiday_limit a year.';
CREATE INDEX optional_holidays_date_idx ON optional_holidays (tenant_id, holiday_date);
SELECT app.apply_tenant_policy('optional_holidays');
REVOKE ALL ON optional_holidays FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON optional_holidays TO acube_app;
GRANT INSERT (id, tenant_id, holiday_calendar_id, holiday_date, name, holiday_type), UPDATE (holiday_date, name, holiday_type) ON optional_holidays TO acube_app;
CREATE POLICY write_permission_insert ON optional_holidays AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.current_user_has_permission('holidays.calendar.manage')));
CREATE POLICY write_permission_update ON optional_holidays AS RESTRICTIVE FOR UPDATE TO acube_app
  USING ((SELECT app.current_user_has_permission('holidays.calendar.manage')))
  WITH CHECK ((SELECT app.current_user_has_permission('holidays.calendar.manage')));
CREATE POLICY write_permission_delete ON optional_holidays AS RESTRICTIVE FOR DELETE TO acube_app
  USING ((SELECT app.current_user_has_permission('holidays.calendar.manage')));
CREATE POLICY write_permission_draft_insert ON optional_holidays AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (EXISTS (SELECT 1 FROM holiday_calendars c WHERE c.id = optional_holidays.holiday_calendar_id AND c.status = 'draft'));
CREATE POLICY write_permission_draft_update ON optional_holidays AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (EXISTS (SELECT 1 FROM holiday_calendars c WHERE c.id = optional_holidays.holiday_calendar_id AND c.status = 'draft'))
  WITH CHECK (EXISTS (SELECT 1 FROM holiday_calendars c WHERE c.id = optional_holidays.holiday_calendar_id AND c.status = 'draft'));
CREATE POLICY write_permission_draft_delete ON optional_holidays AS RESTRICTIVE FOR DELETE TO acube_app
  USING (EXISTS (SELECT 1 FROM holiday_calendars c WHERE c.id = optional_holidays.holiday_calendar_id AND c.status = 'draft'));

-- 2. A definer trigger, so the check sees the other table whatever the caller may read; the
-- calendar row is locked first, so two adds of one date to the two tables cannot both pass.
-- +goose StatementBegin
CREATE FUNCTION app.holiday_date_once() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM public.holiday_calendars c WHERE c.id = NEW.holiday_calendar_id FOR NO KEY UPDATE;
  IF (TG_TABLE_NAME = 'holidays' AND EXISTS (SELECT 1 FROM public.optional_holidays o
        WHERE o.holiday_calendar_id = NEW.holiday_calendar_id AND o.holiday_date = NEW.holiday_date))
     OR (TG_TABLE_NAME = 'optional_holidays' AND EXISTS (SELECT 1 FROM public.holidays h
        WHERE h.holiday_calendar_id = NEW.holiday_calendar_id AND h.holiday_date = NEW.holiday_date)) THEN
    RAISE EXCEPTION 'this date already has a holiday' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.holiday_date_once() FROM PUBLIC;
CREATE TRIGGER holidays_date_once BEFORE INSERT OR UPDATE OF holiday_date, holiday_calendar_id ON holidays
  FOR EACH ROW EXECUTE FUNCTION app.holiday_date_once();
CREATE TRIGGER optional_holidays_date_once BEFORE INSERT OR UPDATE OF holiday_date, holiday_calendar_id ON optional_holidays
  FOR EACH ROW EXECUTE FUNCTION app.holiday_date_once();

-- 3.
ALTER TABLE leave_policy_settings
  ADD COLUMN optional_holiday_limit smallint NOT NULL DEFAULT 2 CHECK (optional_holiday_limit BETWEEN 0 AND 20);
COMMENT ON COLUMN leave_policy_settings.optional_holiday_limit IS 'Z-35b (D-25 (2)): optional holidays an employee may choose a calendar year; 2 by default, 0 for none.';
GRANT UPDATE (optional_holiday_limit) ON leave_policy_settings TO acube_app;

-- 4.
ALTER TABLE leave_types DROP CONSTRAINT leave_types_kind_check,
  ADD CONSTRAINT leave_types_kind_check
  CHECK (kind IN ('regular', 'unpaid', 'maternity', 'paternity', 'bereavement', 'miscarriage', 'tubectomy', 'pregnancy_illness', 'comp_off', 'optional_holiday'));
CREATE UNIQUE INDEX leave_types_one_optional_holiday ON leave_types (tenant_id) WHERE kind = 'optional_holiday';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00190 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP INDEX leave_types_one_optional_holiday;
ALTER TABLE leave_types DROP CONSTRAINT leave_types_kind_check,
  ADD CONSTRAINT leave_types_kind_check
  CHECK (kind IN ('regular', 'unpaid', 'maternity', 'paternity', 'bereavement', 'miscarriage', 'tubectomy', 'pregnancy_illness', 'comp_off'));
ALTER TABLE leave_policy_settings DROP COLUMN optional_holiday_limit;
DROP TRIGGER holidays_date_once ON holidays;
DROP TABLE optional_holidays;
DROP FUNCTION app.holiday_date_once();
