-- Migration 00226 (Z-52a; KL-121; IMP-361): a policy settings change dated ahead. An owner of a
-- schedulable area, for all branches, schedules a change of the settings row for a day after today
-- and after the closed period, at most a year ahead, while the area is unlocked; only the columns
-- that differ are kept, the values must fit the table, one pending change per day. The owner
-- cancels a pending change. The worker applies what is due, records the version from that day as
-- 'Scheduled change', and blocks a change to a locked area. Every step is audited.
-- Red first: before 00226 none of it exists.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set own '''00000000-0000-7000-8000-000000024101'''
\set other '''00000000-0000-7000-8000-000000024102'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:own, :A, 'sched-own@tenant-a.example', 'Settings owner', 'active'),
  (:other, :A, 'sched-other@tenant-a.example', 'Other', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000024110', :A, 'sched_own', 'Payroll settings', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000024110', 'payroll.settings.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :own, '00000000-0000-7000-8000-000000024110', true, :own);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :own, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :other, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
SELECT app.company_today(:A) AS today \gset
SELECT bill_threshold AS was FROM claim_settings WHERE tenant_id = :A \gset

-- As the API does: capture, run the screen's save, capture, undo the save, schedule.
CREATE FUNCTION pg_temp.sched(tok text, days int, threshold numeric) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text; b jsonb; a jsonb; v_on date := app.company_today('00000000-0000-7000-8000-00000000000a') + days;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    b := app.policy_setting_capture('claims');
    BEGIN
      UPDATE claim_settings SET bill_threshold = threshold;
      a := app.policy_setting_capture('claims');
      RAISE EXCEPTION 'undo' USING ERRCODE = 'ACBT0';
    EXCEPTION WHEN SQLSTATE 'ACBT0' THEN NULL;
    END;
    v := app.schedule_policy_setting_change('claims', v_on, b, a)::text;
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;
-- A direct call with values of one's own.
CREATE FUNCTION pg_temp.raw(tok text, days int, extra jsonb) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text; b jsonb; v_on date := app.company_today('00000000-0000-7000-8000-00000000000a') + days;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    b := app.policy_setting_capture('claims');
    v := app.schedule_policy_setting_change('claims', v_on, b, b || extra)::text;
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;
CREATE FUNCTION pg_temp.cancel(tok text, id uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text := 'ok';
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    PERFORM app.cancel_policy_setting_change(id);
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;

SELECT pg_temp.assert_eq((SELECT string_agg(key, ',' ORDER BY key) FROM app.policy_setting_areas WHERE schedulable),
  'attendance,claims,leave,leave_policy,payroll,statutory_outputs,timesheets', 'the areas tied to a period');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.apply_policy_setting_changes(date)', 'EXECUTE'), false, 'only the worker applies');

-- Refusals.
SELECT pg_temp.assert_eq(pg_temp.sched(repeat('7', 64), 3, 5000), 'error ACB04', 'not an owner of the area');
SELECT pg_temp.assert_eq(pg_temp.sched(repeat('6', 64), 0, 5000), 'error 22023', 'not today');
SELECT pg_temp.assert_eq(pg_temp.sched(repeat('6', 64), 367, 5000), 'error 22023', 'at most a year ahead');
SELECT pg_temp.assert_eq(pg_temp.sched(repeat('6', 64), 3, :was), 'error 22023', 'nothing changes');
SELECT pg_temp.assert_eq(pg_temp.raw(repeat('6', 64), 3, '{"claim_types": [{"code": "X"}]}'), 'error 22023', 'the settings row only, not its lists');
SELECT pg_temp.assert_eq(pg_temp.raw(repeat('6', 64), 3, '{"bill_threshold": 2000000}'), 'error 23514', 'values that fit the table');
SELECT pg_temp.assert_eq(pg_temp.raw(repeat('6', 64), 3, '{"tenant_id": "00000000-0000-7000-8000-00000000000b"}'), 'error 22023', 'never the company');

-- A change for three days ahead: kept, the live value untouched, audited.
SELECT pg_temp.sched(repeat('6', 64), 3, 5000) AS s1 \gset
SELECT pg_temp.assert_eq((SELECT bill_threshold FROM claim_settings WHERE tenant_id = :A), :'was'::numeric, 'nothing changes now');
SELECT pg_temp.assert_eq((SELECT changes::text || ' ' || state || ' ' || (apply_on - :'today'::date) FROM policy_setting_schedules WHERE id = :'s1'),
  '{"bill_threshold": 5000.00} pending 3', 'only the column that differs (as the table stores it, two decimals)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'policy_setting.change_scheduled' AND entity_id = :'s1' AND actor_user_id = :own), 1::bigint, 'audited');
SELECT pg_temp.assert_eq(pg_temp.sched(repeat('6', 64), 3, 6000), 'error 23505', 'one pending change a day');

-- Cancelling: the owner only, once.
SELECT pg_temp.assert_eq(pg_temp.cancel(repeat('7', 64), :'s1'), 'error ACB04', 'another person');
SELECT pg_temp.assert_eq(pg_temp.cancel(repeat('6', 64), :'s1'), 'ok', 'the owner');
SELECT pg_temp.assert_eq(pg_temp.cancel(repeat('6', 64), :'s1'), 'error 22023', 'once');
SELECT pg_temp.assert_eq((SELECT state || ' ' || (decided_by = :own) FROM policy_setting_schedules WHERE id = :'s1'), 'cancelled true', 'cancelled by the owner');

-- Applying: what is due by the day, with its version from that day.
SELECT pg_temp.sched(repeat('6', 64), 2, 7000) AS s2 \gset
SELECT pg_temp.sched(repeat('6', 64), 5, 8000) AS s3 \gset
SELECT pg_temp.assert_eq(app.apply_policy_setting_changes(:'today'::date + 1), 0, 'nothing due yet');
SELECT pg_temp.assert_eq(app.apply_policy_setting_changes(:'today'::date + 2), 1, 'the change due');
SELECT pg_temp.assert_eq((SELECT bill_threshold FROM claim_settings WHERE tenant_id = :A), 7000::numeric, 'applied');
SELECT pg_temp.assert_eq((SELECT source || ' ' || (effective_from - :'today'::date) || ' ' || (changed_by = :own) || ' ' || (value ->> 'bill_threshold')
  FROM policy_setting_versions WHERE tenant_id = :A AND area = 'claims' ORDER BY version DESC LIMIT 1), 'Scheduled change 2 true 7000.00', 'its version from the day');
SELECT pg_temp.assert_eq((SELECT state FROM policy_setting_schedules WHERE id = :'s2'), 'applied', 'marked applied');
SELECT pg_temp.assert_eq((SELECT state FROM policy_setting_schedules WHERE id = :'s3'), 'pending', 'a later one waits');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'policy_setting.change_applied' AND entity_id = :'s2' AND actor_type = 'system'), 1::bigint, 'audited');

-- A company with no settings row yet (built-in defaults): nothing can be dated ahead, and a row
-- write that finds no row fails (so the worker blocks the change, never marks it applied).
-- The row is kept aside and put back after (bind_session needs a fresh transaction, so this cannot
-- be one rolled-back transaction); the triggers are skipped for the delete and the restore only.
CREATE TEMP TABLE kept_claim_settings AS SELECT * FROM claim_settings WHERE tenant_id = :A;
BEGIN;
SET LOCAL session_replication_role = replica;
DELETE FROM claim_settings WHERE tenant_id = :A;
COMMIT;
DO $$
DECLARE c text; v_on date := app.company_today('00000000-0000-7000-8000-00000000000a') + 3;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(repeat('6', 64));
  BEGIN
    PERFORM app.schedule_policy_setting_change('claims', v_on, '{}'::jsonb, '{"bill_threshold": 100}'::jsonb);
  EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS c = CONSTRAINT_NAME;
  END;
  RESET ROLE;
  PERFORM pg_temp.assert_eq(c, 'policy_schedule_first_save', 'no settings row: save once first');
  c := NULL;
  BEGIN
    PERFORM app.policy_setting_write_row('00000000-0000-7000-8000-00000000000a', 'claims', '{"bill_threshold": 100}'::jsonb);
  EXCEPTION WHEN OTHERS THEN c := SQLSTATE;
  END;
  PERFORM pg_temp.assert_eq(c, '22023', 'a row write that finds no row fails');
END
$$;
BEGIN;
SET LOCAL session_replication_role = replica;
INSERT INTO claim_settings SELECT * FROM kept_claim_settings;
COMMIT;
SELECT pg_temp.assert_eq((SELECT bill_threshold FROM claim_settings WHERE tenant_id = :A), 7000::numeric, 'the row is back');

-- A locked area on the day: blocked, not applied.
INSERT INTO policy_setting_locks (tenant_id, area, reason, locked_by) VALUES (:A, 'claims', 'Year-end review', :own);
SELECT pg_temp.assert_eq(pg_temp.sched(repeat('6', 64), 4, 9000), 'error ACB11', 'no scheduling while locked');
SELECT pg_temp.assert_eq(app.apply_policy_setting_changes(:'today'::date + 5), 0, 'nothing applied while locked');
SELECT pg_temp.assert_eq((SELECT state || ' ' || (outcome LIKE 'The settings were locked%') FROM policy_setting_schedules WHERE id = :'s3'), 'blocked true', 'blocked, with the reason');
SELECT pg_temp.assert_eq((SELECT bill_threshold FROM claim_settings WHERE tenant_id = :A), 7000::numeric, 'untouched');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'policy_setting.change_blocked' AND entity_id = :'s3'), 1::bigint, 'audited');
