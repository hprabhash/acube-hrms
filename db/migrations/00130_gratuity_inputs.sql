-- Migration 00130 (Z-22a, KL-103; owner decisions D-10 and D-14, the gratuity defaults of 2026-12-15
-- recorded in BUSINESS_RULE_DECISIONS.md): what final settlement needs to apply the gratuity defaults.
--
-- 1. employees.employment_type: full_time (the default), fixed_term or intern, the design's choices
--    (Employees.dc.html, "Employment type": Full-time, Contract, Intern); contract_ends only on a
--    fixed term. Fixed-term staff qualify for gratuity after one year and are paid pro rata (IR Code
--    s.2(o)(c); SS (Central) Rules 2026 r.33(1)(a)). Set only through app.app_set_employee_employment,
--    with app_update_employee's checks, audited by field name (the pattern of 00040).
-- 2. app.gratuity_days_worked(employee, LWD): the days actually worked in the 12 calendar months
--    before the exit, from joining (SS Code s.54(B)(a)), for the BR-GRT-001 Q4 fifth-year rule:
--    days with a punch or an approved attendance correction, approved paid leave (the Explanation's
--    "leave with full wages"), and the weekly offs and published holidays the employee was not on
--    unpaid leave for (paid weekly offs and holidays count, Mohan Lal v. Bharat Electronics, (1981)
--    3 SCC 225, as the research reads it). DEFAULT (D-10, for the adviser): lay-off, accident
--    disablement and the 26-week maternity cap are not separately recorded; paid maternity leave counts
--    as paid leave. Null when attendance shows nothing in the window: strict five years then apply and
--    the case goes to manual review. To payroll and HR covering the employee, never the employee.
-- 3. settlements: gratuity_days_entered (days payroll confirmed, resolving the review),
--    gratuity_days_counted (what attendance showed), a manual forfeiture under s.53(6) with its ground
--    (damage: to the extent of the loss; misconduct: riotous or disorderly conduct or violence;
--    moral_turpitude: an offence involving moral turpitude in the course of employment) and reason,
--    and the interest on gratuity paid late (s.56(4)). The forfeiture is audited.

-- +goose Up
ALTER TABLE employees
  ADD COLUMN employment_type text NOT NULL DEFAULT 'full_time',
  ADD COLUMN contract_ends date,
  ADD CONSTRAINT employees_employment_type_check CHECK (employment_type IN ('full_time', 'fixed_term', 'intern')),
  ADD CONSTRAINT employees_contract_ends_check CHECK ((employment_type = 'fixed_term' OR contract_ends IS NULL)
                                                     AND (contract_ends IS NULL OR contract_ends > joining_date));
COMMENT ON COLUMN employees.employment_type IS 'full_time (permanent, the default), fixed_term (a contract for a term) or intern (Z-22a). A fixed term qualifies for gratuity after one year, pro rata (IR Code s.2(o)(c); SS (Central) Rules r.33(1)(a)).';
COMMENT ON COLUMN employees.contract_ends IS 'The end of a fixed-term contract, after joining; only on a fixed term (Z-22a).';

-- +goose StatementBegin
CREATE FUNCTION app.app_set_employee_employment(p_employee_id uuid, p_expected_updated_at timestamptz, p_type text, p_contract_ends date)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; e public.employees; br uuid; d date; changed jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NULL OR NOT app.current_user_has_permission('employees.records.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  SELECT * INTO e FROM public.employees x WHERE x.tenant_id = b.tenant_id AND x.id = p_employee_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  d := app.company_today(b.tenant_id);
  SELECT p.branch_id INTO br FROM public.employee_positions p
   WHERE p.tenant_id = b.tenant_id AND p.employee_id = e.id
     AND p.effective_from <= d AND (p.effective_to IS NULL OR p.effective_to > d);
  IF NOT app.records_manage_covers(br) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF e.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'employee record is stale' USING ERRCODE = 'ACB06';
  END IF;
  IF e.employment_type IS DISTINCT FROM p_type THEN
    changed := changed || '"employment_type"';
  END IF;
  IF e.contract_ends IS DISTINCT FROM p_contract_ends THEN
    changed := changed || '"contract_ends"';
  END IF;
  IF jsonb_array_length(changed) = 0 THEN
    RETURN e.updated_at;
  END IF;
  UPDATE public.employees x SET employment_type = p_type, contract_ends = p_contract_ends
   WHERE x.tenant_id = b.tenant_id AND x.id = e.id RETURNING x.* INTO e;
  PERFORM app.write_audit(b.tenant_id, 'user', b.user_id, 'employee.updated', 'employee', e.id, jsonb_build_object('fields', changed));
  RETURN e.updated_at;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.app_set_employee_employment(uuid, timestamptz, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.app_set_employee_employment(uuid, timestamptz, text, date) TO acube_app;
COMMENT ON FUNCTION app.app_set_employee_employment(uuid, timestamptz, text, date) IS 'Sets an employee''s employment type and contract end with the record-edit checks (employees.records.manage covering the current branch, the record''s version); audits employee.updated with the field names (Z-22a).';

-- +goose StatementBegin
CREATE FUNCTION app.gratuity_days_worked(p_employee uuid, p_lwd date) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH e AS (
    SELECT x.tenant_id, x.id, greatest(x.joining_date, (p_lwd - interval '12 months')::date + 1) AS from_day,
           coalesce((SELECT s.weekly_off_days FROM public.leave_settings s WHERE s.tenant_id = x.tenant_id), '{6,7}'::smallint[]) AS offs,
           (SELECT p.branch_id FROM public.employee_positions p WHERE p.tenant_id = x.tenant_id AND p.employee_id = x.id
              AND p.effective_from <= p_lwd ORDER BY p.effective_from DESC LIMIT 1) AS branch
      FROM public.employees x
     WHERE app.current_user_id() IS NOT NULL AND x.tenant_id = app.current_tenant_id() AND x.id = p_employee
       AND NOT app.bound_user_is_employee(p_employee)
       AND (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
            OR app.bound_user_all_scope('payroll.runs.approve') OR app.bound_user_covers_employee('exits.manage', p_employee))
  ), shown AS (
    SELECT pu.work_date AS day FROM e JOIN public.attendance_punches pu ON pu.tenant_id = e.tenant_id AND pu.employee_id = e.id
     WHERE pu.work_date BETWEEN e.from_day AND p_lwd
    UNION
    SELECT c.work_date FROM e JOIN public.attendance_corrections c ON c.tenant_id = e.tenant_id AND c.employee_id = e.id
     WHERE c.status = 'approved' AND c.work_date BETWEEN e.from_day AND p_lwd
  ), leave AS (
    SELECT r.start_date, r.end_date, t.paid FROM e
      JOIN public.leave_requests r ON r.tenant_id = e.tenant_id AND r.employee_id = e.id
      JOIN public.leave_types t ON t.tenant_id = r.tenant_id AND t.id = r.leave_type_id
     WHERE r.status = 'approved' AND r.end_date >= e.from_day AND r.start_date <= p_lwd
  ), published AS (
    SELECT h.holiday_date AS day FROM e
      JOIN public.holidays h ON h.tenant_id = e.tenant_id
      JOIN public.holiday_calendars k ON k.tenant_id = h.tenant_id AND k.id = h.holiday_calendar_id
     WHERE k.status = 'published' AND h.holiday_date BETWEEN e.from_day AND p_lwd
       AND (k.branch_id IS NULL OR k.branch_id = e.branch)
  )
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM shown) THEN NULL ELSE (
    SELECT count(*)::integer FROM e, generate_series(e.from_day, p_lwd, interval '1 day') AS g(t)
     WHERE g.t::date IN (SELECT day FROM shown)
        OR EXISTS (SELECT 1 FROM leave l WHERE l.paid AND g.t::date BETWEEN l.start_date AND l.end_date)
        OR ((extract(isodow FROM g.t)::smallint = ANY (e.offs) OR g.t::date IN (SELECT day FROM published))
            AND NOT EXISTS (SELECT 1 FROM leave l WHERE NOT l.paid AND g.t::date BETWEEN l.start_date AND l.end_date)))
  END
   WHERE EXISTS (SELECT 1 FROM e)
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.gratuity_days_worked(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.gratuity_days_worked(uuid, date) TO acube_app;
COMMENT ON FUNCTION app.gratuity_days_worked(uuid, date) IS 'The days actually worked in the 12 calendar months before the exit, from joining (SS Code s.54(B)(a), BR-GRT-001 Q4; Z-22a): punched or corrected days, approved paid leave, and weekly offs and published holidays outside unpaid leave. Null when attendance shows no day in the window. To payroll and HR covering the employee, never the employee.';

ALTER TABLE settlements
  ADD COLUMN gratuity_days_entered integer,
  ADD COLUMN gratuity_days_counted integer,
  ADD COLUMN gratuity_forfeited numeric(12, 2),
  ADD COLUMN gratuity_forfeit_ground text,
  ADD COLUMN gratuity_forfeit_reason text,
  ADD COLUMN gratuity_interest numeric(12, 2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT settlements_gratuity_days_check CHECK (gratuity_days_entered BETWEEN 0 AND 366 AND gratuity_days_counted BETWEEN 0 AND 366),
  ADD CONSTRAINT settlements_gratuity_forfeit_check CHECK (
    (gratuity_forfeited IS NULL AND gratuity_forfeit_ground IS NULL AND gratuity_forfeit_reason IS NULL)
    OR (gratuity_forfeited >= 0 AND gratuity_forfeit_ground IN ('damage', 'misconduct', 'moral_turpitude')
        AND length(btrim(gratuity_forfeit_reason)) BETWEEN 3 AND 500)),
  ADD CONSTRAINT settlements_gratuity_interest_check CHECK (gratuity_interest >= 0);
COMMENT ON COLUMN settlements.gratuity_days_entered IS 'The days actually worked in the 12 months before exit as payroll confirmed them, for the fifth-year rule (BR-GRT-001 Q4); null uses attendance (Z-22a).';
COMMENT ON COLUMN settlements.gratuity_days_counted IS 'The days attendance showed (app.gratuity_days_worked); null when it showed none (Z-22a).';
COMMENT ON COLUMN settlements.gratuity_forfeited IS 'Gratuity forfeited under SS Code s.53(6), a manual and audited decision on a termination; null for none (Z-22a).';
COMMENT ON COLUMN settlements.gratuity_forfeit_ground IS 's.53(6) ground: damage (to the extent of the loss), misconduct (riotous or disorderly conduct or violence) or moral_turpitude (an offence in the course of employment).';
COMMENT ON COLUMN settlements.gratuity_interest IS 'Simple interest on gratuity paid after its due date, SS Code s.56(4), at the company''s rate (Z-22a).';
GRANT INSERT (gratuity_days_entered, gratuity_days_counted, gratuity_forfeited, gratuity_forfeit_ground, gratuity_forfeit_reason, gratuity_interest)
  ON settlements TO acube_app;

INSERT INTO app.application_audit_actions (action) VALUES ('settlement.gratuity_forfeited');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00130 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'settlement.gratuity_forfeited';
ALTER TABLE settlements DROP COLUMN gratuity_days_entered, DROP COLUMN gratuity_days_counted, DROP COLUMN gratuity_forfeited,
  DROP COLUMN gratuity_forfeit_ground, DROP COLUMN gratuity_forfeit_reason, DROP COLUMN gratuity_interest;
DROP FUNCTION app.gratuity_days_worked(uuid, date);
DROP FUNCTION app.app_set_employee_employment(uuid, timestamptz, text, date);
ALTER TABLE employees DROP COLUMN contract_ends, DROP COLUMN employment_type;
