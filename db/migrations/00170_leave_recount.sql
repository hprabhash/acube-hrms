-- +goose Up
-- Z-30c (owner decision D-20 (4); KL-91 part): a weekly-off or holiday change recounts the leave
-- it touches. When the company's weekly offs change, or a holiday calendar is published, every
-- pending request and every approved request not yet started is counted again by the calendar as
-- it now stands. Its days change in place, so balances follow; each change is audited; each
-- employee affected is told once. Approved leave already started keeps its count (HR adjusts).
-- Special leave counted in calendar days (maternity, miscarriage, tubectomy, pregnancy illness)
-- is not recounted. The database does it, in the change's own transaction, so no path that
-- changes the calendar can skip it and the application role gains no right over the count.
--   1. days may reach 0 by a recount (every day became an off day); a new request still needs
--      half a day.
--   2. app.leave_halves counts a range's working half days exactly as the API's countDays:
--      weekly offs from leave_settings, published holidays of the company and of the
--      employee's branch on each date, the start's second half and the end's first half.
--      Keep it in step with countDays (apps/api/internal/leave/requests.go); TestLeaveRecount
--      compares the two.
--   3. app.recount_leave and its two triggers (owner functions; nothing is granted).
--   4. The payroll lock also covers a recount of approved leave.
--   5. The notice leave.recounted; the audit name leave.recounted, written by the database.

-- 1.
ALTER TABLE leave_requests DROP CONSTRAINT leave_requests_days_check,
  ADD CONSTRAINT leave_requests_days_check CHECK (days >= 0 AND days * 2 = trunc(days * 2));
-- +goose StatementBegin
CREATE FUNCTION app.leave_request_needs_days() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.days <= 0 THEN
    RAISE EXCEPTION 'a leave request needs at least half a day' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_request_needs_days() FROM PUBLIC;
CREATE TRIGGER leave_requests_needs_days BEFORE INSERT ON leave_requests FOR EACH ROW EXECUTE FUNCTION app.leave_request_needs_days();

-- 2.
-- +goose StatementBegin
CREATE FUNCTION app.leave_halves(p_tenant uuid, p_employee uuid, p_start date, p_end date, p_start_half text, p_end_half text)
RETURNS integer
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(sum(2 - (x.d = p_start AND p_start_half = 'second_half')::int - (x.d = p_end AND p_end_half = 'first_half')::int), 0)::int
    FROM generate_series(p_start, p_end, interval '1 day') g (ts)
   CROSS JOIN LATERAL (SELECT g.ts::date AS d) x
   WHERE NOT extract(isodow FROM x.d)::smallint = ANY (coalesce((SELECT s.weekly_off_days FROM public.leave_settings s WHERE s.tenant_id = p_tenant), '{}'))
     AND NOT EXISTS (
       SELECT 1 FROM public.holidays h
         JOIN public.holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
        WHERE h.tenant_id = p_tenant AND c.status = 'published' AND h.holiday_date = x.d
          AND (c.branch_id IS NULL OR c.branch_id = (
               SELECT p.branch_id FROM public.employee_positions p
                WHERE p.tenant_id = p_tenant AND p.employee_id = p_employee
                  AND p.effective_from <= x.d AND (p.effective_to IS NULL OR p.effective_to > x.d)
                ORDER BY p.effective_from DESC LIMIT 1)))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.leave_halves(uuid, uuid, date, date, text, text) FROM PUBLIC;

-- 3. Requests overlapping [p_from, p_to] (null: unbounded) of one company; returns how many changed.
-- +goose StatementBegin
CREATE FUNCTION app.recount_leave(p_tenant uuid, p_from date, p_to date) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_today date; v_user uuid := app.current_user_id();
  r record; v_days numeric; v_n integer := 0; v_people uuid[] := '{}';
BEGIN
  SELECT (now() AT TIME ZONE t.timezone)::date INTO v_today FROM public.tenants t WHERE t.id = p_tenant;
  IF v_today IS NULL THEN
    RAISE EXCEPTION 'no company' USING ERRCODE = '22023';
  END IF;
  FOR r IN
    SELECT q.id, q.employee_id, q.start_date, q.end_date, q.start_half, q.end_half, q.days
      FROM public.leave_requests q
      JOIN public.leave_types lt ON lt.tenant_id = q.tenant_id AND lt.id = q.leave_type_id
     WHERE q.tenant_id = p_tenant
       AND (q.status = 'pending' OR (q.status = 'approved' AND q.start_date > v_today))
       AND lt.kind NOT IN ('maternity', 'miscarriage', 'tubectomy', 'pregnancy_illness')
       AND (p_to IS NULL OR q.start_date <= p_to) AND (p_from IS NULL OR q.end_date >= p_from)
     ORDER BY q.id
       FOR NO KEY UPDATE OF q
  LOOP
    v_days := app.leave_halves(p_tenant, r.employee_id, r.start_date, r.end_date, r.start_half, r.end_half) / 2.0;
    CONTINUE WHEN v_days = r.days;
    UPDATE public.leave_requests SET days = v_days WHERE id = r.id;
    PERFORM app.write_audit(p_tenant, CASE WHEN v_user IS NULL THEN 'system' ELSE 'user' END, v_user, 'leave.recounted', 'leave_request', r.id,
                            jsonb_build_object('from_days', r.days::text, 'to_days', v_days::text));
    v_n := v_n + 1;
    IF NOT r.employee_id = ANY (v_people) THEN
      v_people := v_people || r.employee_id;
    END IF;
  END LOOP;
  IF cardinality(v_people) > 0 THEN
    PERFORM app.notify_in(p_tenant, 'leave.recounted', NULL, v_people, '{}'::jsonb, true);
  END IF;
  RETURN v_n;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.recount_leave(uuid, date, date) FROM PUBLIC;
-- +goose StatementBegin
CREATE FUNCTION app.recount_leave_on_weekly_offs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.recount_leave(NEW.tenant_id, NULL, NULL);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.recount_leave_on_weekly_offs() FROM PUBLIC;
CREATE TRIGGER leave_settings_recount AFTER UPDATE OF weekly_off_days ON leave_settings
  FOR EACH ROW WHEN (OLD.weekly_off_days IS DISTINCT FROM NEW.weekly_off_days) EXECUTE FUNCTION app.recount_leave_on_weekly_offs();
-- +goose StatementBegin
CREATE FUNCTION app.recount_leave_on_publish() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM app.recount_leave(NEW.tenant_id, make_date(NEW.year, 1, 1), make_date(NEW.year, 12, 31));
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.recount_leave_on_publish() FROM PUBLIC;
CREATE TRIGGER holiday_calendars_recount AFTER UPDATE OF status ON holiday_calendars
  FOR EACH ROW WHEN (NEW.status = 'published' AND OLD.status IS DISTINCT FROM 'published') EXECUTE FUNCTION app.recount_leave_on_publish();

-- 4.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.leave_payroll_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'approved'
     OR TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND 'approved' IN (NEW.status, OLD.status)
     OR TG_OP = 'UPDATE' AND NEW.days IS DISTINCT FROM OLD.days AND NEW.status = 'approved' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-leave:' || NEW.tenant_id::text, 0));
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
DROP TRIGGER leave_requests_payroll_lock ON leave_requests;
CREATE TRIGGER leave_requests_payroll_lock AFTER INSERT OR UPDATE OF status, days ON leave_requests
  FOR EACH ROW EXECUTE FUNCTION app.leave_payroll_lock();

-- 5.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'leave.recounted', 'approvals', 'Your leave was counted again', '/leave', true, false, 'Leave & attendance', 'Leave counted again',
       'When a weekly-off or holiday change alters the days counted for leave', 'Your leave was counted again',
       'Hi {first_name}, a change to the weekly offs or holidays changed the days counted for your leave. Sign in to see the new count and your balance.'
  FROM app.notification_types;
INSERT INTO app.database_audit_actions (action) VALUES ('leave.recounted');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00170 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.database_audit_actions WHERE action = 'leave.recounted';
DELETE FROM app.notification_types WHERE notification_type = 'leave.recounted';
DROP TRIGGER leave_requests_payroll_lock ON leave_requests;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.leave_payroll_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'approved'
     OR TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND 'approved' IN (NEW.status, OLD.status) THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-leave:' || NEW.tenant_id::text, 0));
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER leave_requests_payroll_lock AFTER INSERT OR UPDATE OF status ON leave_requests
  FOR EACH ROW EXECUTE FUNCTION app.leave_payroll_lock();
DROP TRIGGER holiday_calendars_recount ON holiday_calendars;
DROP FUNCTION app.recount_leave_on_publish();
DROP TRIGGER leave_settings_recount ON leave_settings;
DROP FUNCTION app.recount_leave_on_weekly_offs();
DROP FUNCTION app.recount_leave(uuid, date, date);
DROP FUNCTION app.leave_halves(uuid, uuid, date, date, text, text);
DROP TRIGGER leave_requests_needs_days ON leave_requests;
DROP FUNCTION app.leave_request_needs_days();
ALTER TABLE leave_requests DROP CONSTRAINT leave_requests_days_check,
  ADD CONSTRAINT leave_requests_days_check CHECK (days > 0 AND days * 2 = trunc(days * 2));
