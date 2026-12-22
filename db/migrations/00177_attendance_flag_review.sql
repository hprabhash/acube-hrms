-- +goose Up
-- Z-32e (owner decision D-22b (2); KL-126, KL-127 rest):
--   1. A dismissed flag whose day later qualifies as the other kind (say a dismissed "Absent?" that
--      an approved correction turns into a short day) is raised again, as the new kind, for HR to
--      decide: the app may now change a flag's kind and minutes, only while turning a dismissed flag
--      back to open (attendance_flag_kind_guard), audited by the database as attendance_flag.reraised.
--      Recommended default under the owner's autonomy directive (IMP-307): HR dismissed the question
--      asked, not the new one. Never in an approved payroll month (the existing freeze).
--   2. Flags are raised when they are read (KL-126; the worker never runs under a company's
--      policies, P09 D-4). So that HR reads them before payroll, the worker's job
--      app.attendance_flag_reviews_run reminds every active holder of attendance.manage once a month,
--      on the company's flag_review_day (1 by default, 0 turns it off; versioned and lockable with the
--      attendance area), to decide last month's flags: notification attendance.flags_review_due.
--      attendance_flag_reviews records each company's month once.
ALTER TABLE attendance_settings
  ADD COLUMN flag_review_day integer NOT NULL DEFAULT 1 CHECK (flag_review_day BETWEEN 0 AND 28);
COMMENT ON COLUMN attendance_settings.flag_review_day IS 'Z-32e (KL-126): the day of the month HR is reminded to decide last month''s attendance flags; 0 turns the reminder off.';
GRANT UPDATE (flag_review_day) ON attendance_settings TO acube_app;

GRANT UPDATE (kind, worked_minutes) ON attendance_flags TO acube_app;
INSERT INTO app.database_audit_actions (action) VALUES ('attendance_flag.reraised');

-- +goose StatementBegin
CREATE FUNCTION app.attendance_flag_kind_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.kind IS DISTINCT FROM OLD.kind OR NEW.worked_minutes IS DISTINCT FROM OLD.worked_minutes THEN
    IF NOT (OLD.status = 'dismissed' AND NEW.status = 'open' AND NEW.kind IS DISTINCT FROM OLD.kind
            AND NEW.decided_by IS NULL AND NEW.decided_at IS NULL AND NEW.reason IS NULL) THEN
      RAISE EXCEPTION 'a flag''s kind changes only when a dismissed flag is raised again as the other kind' USING ERRCODE = '23514';
    END IF;
    PERFORM app.write_audit(NEW.tenant_id, CASE WHEN app.current_user_id() IS NULL THEN 'system' ELSE 'user' END, app.current_user_id(),
      'attendance_flag.reraised', 'attendance_flag', NEW.id,
      pg_catalog.jsonb_build_object('work_date', NEW.work_date, 'from', OLD.kind, 'to', NEW.kind));
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.attendance_flag_kind_guard() FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.attendance_flag_kind_guard() IS 'A flag''s kind and minutes change only when a dismissed flag is raised again, open, as the other kind; audited as attendance_flag.reraised (Z-32e, KL-127).';
CREATE TRIGGER attendance_flags_kind_guard BEFORE UPDATE OF kind, worked_minutes ON attendance_flags
  FOR EACH ROW EXECUTE FUNCTION app.attendance_flag_kind_guard();

CREATE TABLE attendance_flag_reviews (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  month       date NOT NULL CHECK (extract(day FROM month) = 1),
  reminded_at timestamptz NOT NULL,
  recipients  integer NOT NULL CHECK (recipients >= 0),
  PRIMARY KEY (tenant_id, month)
);
COMMENT ON TABLE attendance_flag_reviews IS 'A month whose attendance flags HR was reminded to decide (Z-32e, KL-126): once per company and month. Written only by app.attendance_flag_reviews_run; no runtime grant.';
SELECT app.apply_tenant_policy('attendance_flag_reviews');

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'attendance.flags_review_due', 'approvals', 'Decide the attendance flags for {month}', '/hr/attendance/flags', true, false,
       'Leave & attendance', 'Attendance flags to decide', 'To HR on the company''s flag review day each month, for last month''s flags',
       'Attendance flags are waiting for your decision',
       'Hi {first_name}, the attendance flags for last month at {company} are waiting for your decision. Payroll counts only the flags decided when it runs.'
  FROM app.notification_types;

-- +goose StatementBegin
CREATE FUNCTION app.attendance_flag_reviews_run(p_now timestamptz) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  t record; v_local date; v_month date; v_users uuid[]; v_n integer; v_done integer := 0;
BEGIN
  IF p_now IS NULL THEN
    RAISE EXCEPTION 'give a time' USING ERRCODE = '22023';
  END IF;
  FOR t IN
    SELECT tn.id, tn.timezone, s.flag_review_day FROM public.tenants tn
      JOIN public.attendance_settings s ON s.tenant_id = tn.id
     WHERE tn.status = 'active' AND s.flag_review_day > 0
     ORDER BY tn.id
  LOOP
    v_local := (p_now AT TIME ZONE t.timezone)::date;
    v_month := (date_trunc('month', v_local) - interval '1 month')::date;
    CONTINUE WHEN extract(day FROM v_local) < t.flag_review_day
      OR EXISTS (SELECT 1 FROM public.attendance_flag_reviews r WHERE r.tenant_id = t.id AND r.month = v_month);
    v_users := ARRAY(
      SELECT DISTINCT ur.user_id FROM public.user_roles ur
        JOIN public.role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
         AND rp.grant_kind = 'use' AND rp.permission_code = 'attendance.manage'
        JOIN public.users u ON u.tenant_id = ur.tenant_id AND u.id = ur.user_id AND u.status = 'active'
       WHERE ur.tenant_id = t.id ORDER BY ur.user_id);
    v_n := app.notify_in(t.id, 'attendance.flags_review_due', v_users, NULL,
             pg_catalog.jsonb_build_object('month', to_char(v_month, 'FMMonth YYYY')), true);
    INSERT INTO public.attendance_flag_reviews (tenant_id, month, reminded_at, recipients) VALUES (t.id, v_month, p_now, v_n);
    v_done := v_done + 1;
  END LOOP;
  RETURN v_done;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.attendance_flag_reviews_run(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.attendance_flag_reviews_run(timestamptz) TO acube_worker;
COMMENT ON FUNCTION app.attendance_flag_reviews_run(timestamptz) IS 'The worker''s monthly reminder (Z-32e, KL-126): on each active company''s flag_review_day, tells every active holder of attendance.manage once to decide last month''s attendance flags.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00177 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.attendance_flag_reviews_run(timestamptz);
DELETE FROM app.notification_types WHERE notification_type = 'attendance.flags_review_due';
DROP TABLE attendance_flag_reviews;
DROP TRIGGER attendance_flags_kind_guard ON attendance_flags;
DROP FUNCTION app.attendance_flag_kind_guard();
DELETE FROM app.database_audit_actions WHERE action = 'attendance_flag.reraised';
REVOKE UPDATE (kind, worked_minutes) ON attendance_flags FROM acube_app;
REVOKE UPDATE (flag_review_day) ON attendance_settings FROM acube_app;
ALTER TABLE attendance_settings DROP COLUMN flag_review_day;
