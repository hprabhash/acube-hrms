-- Payroll run references and the attendance lock (UX-D-023; owner decision D-80 (11), 2026-12-27).
--
-- 1. Every payroll run has a reference, PR-<year>-<month>-<nn>: the period and the run's number
--    within it, in the order the runs were opened (PR-2026-12-01 for the first December run). Set
--    by the database on insert, never changed (the app has no UPDATE on it), unique in the company.
-- 2. Approving a month's regular payroll run locks that month's attendance: the month is closed
--    through its last day (app.policy_closed_through_of(.., 'attendance'), 00126) and, until HR
--    unlocks it, no attendance correction for a day in it may be asked for or approved (SQLSTATE
--    ACB17). Live check-ins are not affected. The flags of an approved month stay frozen (00073,
--    00178: they decide unpaid days already paid), unlocked or not.
-- 3. HR with attendance.manage for all branches unlocks a locked month with a reason, and may lock
--    it again; one open unlock a month. Both are audited by the database (attendance.unlocked,
--    attendance.relocked). The unlocks are read by attendance and payroll-run viewers.

-- +goose Up
ALTER TABLE payroll_runs ADD COLUMN reference text;
UPDATE payroll_runs r SET reference = 'PR-' || to_char(r.period, 'YYYY-MM') || '-' || lpad(x.n::text, 2, '0')
  FROM (SELECT id, row_number() OVER (PARTITION BY tenant_id, period ORDER BY created_at, id) AS n FROM payroll_runs) x
 WHERE x.id = r.id;
ALTER TABLE payroll_runs ALTER COLUMN reference SET NOT NULL,
  ADD CONSTRAINT payroll_runs_reference_format CHECK (reference ~ '^PR-[0-9]{4}-[0-9]{2}-[0-9]{2,}$'),
  ADD CONSTRAINT payroll_runs_reference_unique UNIQUE (tenant_id, reference);
COMMENT ON COLUMN payroll_runs.reference IS 'PR-<period>-<nn>: the run''s number within its month, in the order opened (UX-D-023; D-80 (11)). Set on insert by the database; never changed.';

-- +goose StatementBegin
CREATE FUNCTION app.number_payroll_run() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE n integer;
BEGIN
  -- One numbering at a time a company and month.
  PERFORM pg_advisory_xact_lock(hashtextextended('payroll-run-reference:' || NEW.tenant_id::text || ':' || NEW.period::text, 0));
  SELECT coalesce(max(substring(r.reference FROM '-([0-9]+)$')::integer), 0) + 1 INTO n
    FROM public.payroll_runs r WHERE r.tenant_id = NEW.tenant_id AND r.period = NEW.period;
  NEW.reference := 'PR-' || to_char(NEW.period, 'YYYY-MM') || '-' || lpad(n::text, 2, '0');
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.number_payroll_run() FROM PUBLIC;
CREATE TRIGGER payroll_runs_number BEFORE INSERT ON payroll_runs FOR EACH ROW EXECUTE FUNCTION app.number_payroll_run();

CREATE TABLE attendance_unlocks (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  period        date NOT NULL CHECK (extract(day FROM period) = 1),
  reason        text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 300),
  unlocked_by   uuid NOT NULL,
  unlocked_at   timestamptz NOT NULL DEFAULT now(),
  relocked_by   uuid,
  relocked_at   timestamptz,
  CHECK ((relocked_at IS NULL) = (relocked_by IS NULL)),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, unlocked_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, relocked_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE attendance_unlocks IS 'HR reopening an approved payroll month''s attendance for corrections (UX-D-023; D-80 (11)), with the reason, until locked again. Written only by app.unlock_attendance and app.relock_attendance.';
CREATE UNIQUE INDEX attendance_unlocks_open ON attendance_unlocks (tenant_id, period) WHERE relocked_at IS NULL;
SELECT app.apply_tenant_policy('attendance_unlocks');
CREATE POLICY attendance_unlocks_select ON attendance_unlocks AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('attendance.manage') OR app.bound_user_all_scope('attendance.view') OR app.bound_user_all_scope('payroll.runs.view'));
GRANT SELECT ON attendance_unlocks TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.attendance_locked(p_tenant uuid, p_day date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_day <= coalesce(app.policy_closed_through_of(p_tenant, 'attendance'), '-infinity'::date)
     AND NOT EXISTS (SELECT 1 FROM public.attendance_unlocks u
                      WHERE u.tenant_id = p_tenant AND u.period = date_trunc('month', p_day)::date AND u.relocked_at IS NULL)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.attendance_locked(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.attendance_locked(uuid, date) TO acube_app;

-- +goose StatementBegin
CREATE FUNCTION app.guard_locked_attendance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (TG_OP = 'INSERT' OR (NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved'))
     AND app.attendance_locked(NEW.tenant_id, NEW.work_date) THEN
    RAISE EXCEPTION 'the payroll month of this day is approved: its attendance is locked' USING ERRCODE = 'ACB17';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.guard_locked_attendance() FROM PUBLIC;
CREATE TRIGGER attendance_corrections_locked BEFORE INSERT OR UPDATE OF status ON attendance_corrections
  FOR EACH ROW EXECUTE FUNCTION app.guard_locked_attendance();

INSERT INTO app.database_audit_actions (action) VALUES ('attendance.unlocked'), ('attendance.relocked');

-- +goose StatementBegin
CREATE FUNCTION app.unlock_attendance(p_period date, p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; v_id uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.bound_user_all_scope('attendance.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF p_period IS NULL OR extract(day FROM p_period) <> 1 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 300 THEN
    RAISE EXCEPTION 'a month and a reason of 1 to 300 characters' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('attendance-unlock:' || b.tenant_id::text, 0));
  IF NOT app.attendance_locked(b.tenant_id, p_period) THEN
    RAISE EXCEPTION 'this month''s attendance is not locked' USING ERRCODE = 'ACB18';
  END IF;
  INSERT INTO public.attendance_unlocks (tenant_id, period, reason, unlocked_by)
  VALUES (b.tenant_id, p_period, btrim(p_reason), b.user_id) RETURNING id INTO v_id;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'attendance.unlocked', 'attendance_month', v_id,
    pg_catalog.jsonb_build_object('period', to_char(p_period, 'YYYY-MM')));
  RETURN v_id;
END
$$;
CREATE FUNCTION app.relock_attendance(p_period date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; v_id uuid;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.bound_user_all_scope('attendance.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  UPDATE public.attendance_unlocks SET relocked_at = now(), relocked_by = b.user_id
   WHERE tenant_id = b.tenant_id AND period = p_period AND relocked_at IS NULL RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'this month''s attendance is not unlocked' USING ERRCODE = 'ACB18';
  END IF;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'attendance.relocked', 'attendance_month', v_id,
    pg_catalog.jsonb_build_object('period', to_char(p_period, 'YYYY-MM')));
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.unlock_attendance(date, text), app.relock_attendance(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.unlock_attendance(date, text), app.relock_attendance(date) TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00277 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.relock_attendance(date);
DROP FUNCTION app.unlock_attendance(date, text);
DELETE FROM app.database_audit_actions WHERE action IN ('attendance.unlocked', 'attendance.relocked');
DROP TRIGGER attendance_corrections_locked ON attendance_corrections;
DROP FUNCTION app.guard_locked_attendance();
DROP FUNCTION app.attendance_locked(uuid, date);
DROP TABLE attendance_unlocks;
DROP TRIGGER payroll_runs_number ON payroll_runs;
DROP FUNCTION app.number_payroll_run();
ALTER TABLE payroll_runs DROP COLUMN reference;
