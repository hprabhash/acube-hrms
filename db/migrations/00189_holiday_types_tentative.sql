-- +goose Up
-- Z-35a (owner decision D-25 (1), (3), (4), (5); KL-71 part): holiday types, tentative dates,
-- copying last year and choosing branches per holiday.
--   1. holidays.holiday_type: national, festival, regional or company, a label shown in the
--      calendar that changes no rules (D-25 (1)). Holidays made before this are labelled company
--      until HR changes them.
--   2. holidays.tentative: a holiday may be tentative until HR confirms or moves it (D-25 (3)).
--      A tentative holiday is a holiday like any other for every reader (leave counts, payroll,
--      attendance) until it is moved. In a draft both columns are edited like the name.
--   3. app.settle_tentative_holiday(holiday, date) confirms (date NULL or unchanged) or moves a
--      tentative holiday of a published calendar, which row security keeps read-only for the
--      application. A move needs both dates after the company's today, in the calendar's year and
--      free in the calendar; the holiday is no longer tentative after either. A move recounts the
--      leave touching either date (app.recount_leave, D-20 (4)), which tells each person whose
--      leave changed. Refused without holidays.calendar.manage.
--   4. The notice holiday.moved, to the calendar's branch (or everyone), and the audit names
--      holiday.confirmed, holiday.moved and holiday_calendar.copied. Copying last year (D-25 (4))
--      and adding one holiday to several draft calendars (D-25 (5)) are ordinary inserts into
--      draft calendars, under the policies that already apply.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1. and 2.
ALTER TABLE holidays
  ADD COLUMN holiday_type text NOT NULL DEFAULT 'company' CHECK (holiday_type IN ('national', 'festival', 'regional', 'company')),
  ADD COLUMN tentative boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN holidays.holiday_type IS 'Z-35a (D-25 (1)): national, festival, regional or company; a label only, it changes no rules.';
COMMENT ON COLUMN holidays.tentative IS 'Z-35a (D-25 (3)): the date is tentative until HR confirms or moves it (app.settle_tentative_holiday); a holiday all the same until moved.';
GRANT INSERT (holiday_type, tentative), UPDATE (holiday_type, tentative) ON holidays TO acube_app;

-- 3.
-- +goose StatementBegin
CREATE FUNCTION app.settle_tentative_holiday(p_holiday uuid, p_date date)
RETURNS TABLE (outcome text, calendar_id uuid, old_date date, new_date date)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id(); v_user uuid := app.current_user_id();
  h record; v_today date;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR NOT app.current_user_has_permission('holidays.calendar.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  SELECT x.id, x.holiday_calendar_id, x.holiday_date, x.tentative, c.status, c.year
    INTO h
    FROM public.holidays x JOIN public.holiday_calendars c ON c.tenant_id = x.tenant_id AND c.id = x.holiday_calendar_id
   WHERE x.tenant_id = v_tenant AND x.id = p_holiday
     FOR NO KEY UPDATE OF x, c;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'not_found'::text, NULL::uuid, NULL::date, NULL::date; RETURN;
  END IF;
  IF h.status <> 'published' OR NOT h.tentative THEN
    RETURN QUERY SELECT 'not_tentative'::text, h.holiday_calendar_id, h.holiday_date, h.holiday_date; RETURN;
  END IF;
  IF p_date IS NULL OR p_date = h.holiday_date THEN
    UPDATE public.holidays SET tentative = false WHERE id = h.id;
    PERFORM app.write_audit(v_tenant, 'user', v_user, 'holiday.confirmed', 'holiday', h.id, '{}'::jsonb);
    RETURN QUERY SELECT 'confirmed'::text, h.holiday_calendar_id, h.holiday_date, h.holiday_date; RETURN;
  END IF;
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = v_tenant;
  IF h.holiday_date <= v_today OR p_date <= v_today THEN
    RETURN QUERY SELECT 'past'::text, h.holiday_calendar_id, h.holiday_date, p_date; RETURN;
  END IF;
  IF extract(year FROM p_date)::integer <> h.year THEN
    RETURN QUERY SELECT 'wrong_year'::text, h.holiday_calendar_id, h.holiday_date, p_date; RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.holidays o WHERE o.tenant_id = v_tenant AND o.holiday_calendar_id = h.holiday_calendar_id AND o.holiday_date = p_date) THEN
    RETURN QUERY SELECT 'date_taken'::text, h.holiday_calendar_id, h.holiday_date, p_date; RETURN;
  END IF;
  UPDATE public.holidays SET holiday_date = p_date, tentative = false WHERE id = h.id;
  PERFORM app.write_audit(v_tenant, 'user', v_user, 'holiday.moved', 'holiday', h.id,
                          jsonb_build_object('from_date', h.holiday_date::text, 'to_date', p_date::text));
  PERFORM app.recount_leave(v_tenant, h.holiday_date, h.holiday_date);
  PERFORM app.recount_leave(v_tenant, p_date, p_date);
  RETURN QUERY SELECT 'moved'::text, h.holiday_calendar_id, h.holiday_date, p_date;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.settle_tentative_holiday(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.settle_tentative_holiday(uuid, date) TO acube_app;

-- 4.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (86, 'holiday.moved', 'system', 'A holiday moved to {date}', '/holidays', true, false, 'Company', 'Holiday moved',
     'To the calendar''s branch (or everyone) when HR moves a tentative holiday to its confirmed date', 'A holiday has moved', 'Hi {first_name}, a tentative holiday at {company} has moved to its confirmed date.');
-- holiday.confirmed and holiday.moved are written by app.settle_tentative_holiday; the copy by the API.
INSERT INTO app.database_audit_actions (action) VALUES ('holiday.confirmed'), ('holiday.moved');
INSERT INTO app.application_audit_actions (action) VALUES ('holiday_calendar.copied');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00189 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'holiday_calendar.copied';
DELETE FROM app.database_audit_actions WHERE action IN ('holiday.confirmed', 'holiday.moved');
DELETE FROM app.notification_types WHERE notification_type = 'holiday.moved';
DROP FUNCTION app.settle_tentative_holiday(uuid, date);
ALTER TABLE holidays DROP COLUMN tentative, DROP COLUMN holiday_type;
