-- KL-127 (IMP-227): a correction approved for a day HR already confirmed as loss of pay sends the flag
-- back to HR. Before this, payroll kept counting the confirmed day although the corrected day may no
-- longer qualify; approved leave or work from home already stop a confirmed flag counting (00073).
--
-- Recommended default, recorded under the owner's autonomy directive (2026-12-13; IMP-227): the flag
-- returns to open (its decision cleared), so payroll stops counting it, exactly as for any open flag,
-- and HR's next list brings it up to date: removed if the corrected day no longer qualifies, kept
-- for a new decision if it still does. Never in an approved payroll month (the flag is frozen there;
-- the correction stands and payroll is unchanged). Audited as attendance_flag.reopened.

-- +goose Up
INSERT INTO app.database_audit_actions (action) VALUES ('attendance_flag.reopened');

-- +goose StatementBegin
CREATE FUNCTION app.reopen_flag_on_correction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_closed date := app.policy_closed_through_of(NEW.tenant_id, 'attendance');
  f record;
BEGIN
  IF v_closed IS NOT NULL AND NEW.work_date <= v_closed THEN
    RETURN NULL;
  END IF;
  FOR f IN UPDATE public.attendance_flags SET status = 'open', decided_by = NULL, decided_at = NULL, reason = NULL
            WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id AND work_date = NEW.work_date
              AND status = 'confirmed_lop'
            RETURNING id LOOP
    PERFORM app.write_audit(NEW.tenant_id, CASE WHEN app.current_user_id() IS NULL THEN 'system' ELSE 'user' END, app.current_user_id(),
      'attendance_flag.reopened', 'attendance_flag', f.id,
      pg_catalog.jsonb_build_object('correction', NEW.id, 'work_date', NEW.work_date));
  END LOOP;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.reopen_flag_on_correction() FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.reopen_flag_on_correction() IS 'When an attendance correction is approved, returns a confirmed loss-of-pay flag on its day to HR (open), outside approved payroll months, and audits it (IMP-227, KL-127).';
CREATE TRIGGER attendance_corrections_reopen_flag AFTER UPDATE OF status ON attendance_corrections
  FOR EACH ROW WHEN (NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved')
  EXECUTE FUNCTION app.reopen_flag_on_correction();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00104 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER attendance_corrections_reopen_flag ON attendance_corrections;
DROP FUNCTION app.reopen_flag_on_correction();
DELETE FROM app.database_audit_actions WHERE action = 'attendance_flag.reopened';
