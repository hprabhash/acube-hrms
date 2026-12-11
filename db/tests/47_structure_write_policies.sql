-- S5/S8 migration 00017 (IMP-059): writes to departments, designations, organization settings,
-- holiday calendars and holidays need the operation's permission in the database, not only in
-- the API. Restrictive policies call app.current_user_has_permission, so the 11.5 two-step rule
-- applies too. Reads stay tenant-wide. Settings rows can be updated only (never inserted or
-- deleted by acube_app). Red first: before 00017 a user with no role can write. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set o1 '''00000000-0000-7000-8000-000000000a61'''
\set e1 '''00000000-0000-7000-8000-000000000a62'''
\set h1 '''00000000-0000-7000-8000-000000000a63'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:o1, :A, 'orgadmin@tenant-a.example', 'Org admin A', 'active'),
  (:e1, :A, 'employee@tenant-a.example', 'Employee A', 'active'),
  (:h1, :A, 'holidays@tenant-a.example', 'Holidays A', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000000a65', :A, 'structure', 'Structure', false, false),
  ('00000000-0000-7000-8000-000000000a66', :A, 'cal', 'Calendar', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000000a65', 'organization.structure.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000a65', 'organization.settings.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000000a66', 'holidays.calendar.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :o1, '00000000-0000-7000-8000-000000000a65', true, :o1),
  (:A, :h1, '00000000-0000-7000-8000-000000000a66', true, :h1);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :o1, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :e1, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :h1, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- Runs a statement as acube_app bound to a session; returns the SQLSTATE, or 'ok'.
CREATE FUNCTION pg_temp.as_session(tok text, stmt text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE st text := 'ok';
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE stmt;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN st := 'ok';
            WHEN OTHERS THEN st := SQLSTATE;
  END;
  RESET ROLE;
  RETURN st;
END
$$;

-- An employee with no role can read the structure but change nothing.
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('1', 64), $$SELECT count(*) FROM departments$$), 'ok', 'employee reads departments');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('1', 64), $$INSERT INTO departments (tenant_id, name) VALUES ('00000000-0000-7000-8000-00000000000a', 'Sales')$$), '42501', 'employee creates a department');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('1', 64), $$DO 'BEGIN UPDATE departments SET name = ''X'' WHERE id = ''00000000-0000-7000-8000-0000000000a3''; IF NOT FOUND THEN RAISE EXCEPTION ''no row'' USING ERRCODE = ''P0002''; END IF; END'$$), 'P0002', 'employee renames a department');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('1', 64), $$INSERT INTO designations (tenant_id, name) VALUES ('00000000-0000-7000-8000-00000000000a', 'Lead')$$), '42501', 'employee creates a designation');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('1', 64), $$DO 'BEGIN UPDATE organization_settings SET idle_timeout_minutes = 60; IF NOT FOUND THEN RAISE EXCEPTION ''no row'' USING ERRCODE = ''P0002''; END IF; END'$$), 'P0002', 'employee changes settings');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('1', 64), $$INSERT INTO holiday_calendars (tenant_id, year) VALUES ('00000000-0000-7000-8000-00000000000a', 2027)$$), '42501', 'employee creates a calendar');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('1', 64), $$DELETE FROM departments$$), '42501', 'employee deletes departments');

-- The structure manager writes departments, designations and settings, not calendars.
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('6', 64), $$INSERT INTO departments (tenant_id, name) VALUES ('00000000-0000-7000-8000-00000000000a', 'Sales')$$), 'ok', 'manager creates a department');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('6', 64), $$DO 'BEGIN UPDATE departments SET name = ''Platform'' WHERE id = ''00000000-0000-7000-8000-0000000000a3''; IF NOT FOUND THEN RAISE EXCEPTION ''no row'' USING ERRCODE = ''P0002''; END IF; END'$$), 'ok', 'manager renames a department');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('6', 64), $$INSERT INTO designations (tenant_id, name) VALUES ('00000000-0000-7000-8000-00000000000a', 'Lead')$$), 'ok', 'manager creates a designation');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('6', 64), $$DO 'BEGIN UPDATE organization_settings SET idle_timeout_minutes = 60; IF NOT FOUND THEN RAISE EXCEPTION ''no row'' USING ERRCODE = ''P0002''; END IF; END'$$), 'ok', 'manager changes settings');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('6', 64), $$DELETE FROM organization_settings$$), '42501', 'nobody deletes settings');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('6', 64), $$DELETE FROM departments$$), '42501', 'nobody deletes departments (inactive instead)');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('6', 64), $$INSERT INTO holiday_calendars (tenant_id, year) VALUES ('00000000-0000-7000-8000-00000000000a', 2027)$$), '42501', 'manager creates a calendar');

-- The calendar manager writes calendars and holidays only.
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('7', 64), $$DO 'DECLARE c uuid; BEGIN
  INSERT INTO holiday_calendars (tenant_id, year) VALUES (''00000000-0000-7000-8000-00000000000a'', 2027) RETURNING id INTO c;
  INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES (''00000000-0000-7000-8000-00000000000a'', c, ''2027-01-26'', ''Republic Day''); END'$$), 'ok', 'calendar manager adds a holiday');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('7', 64), $$INSERT INTO departments (tenant_id, name) VALUES ('00000000-0000-7000-8000-00000000000a', 'Ops')$$), '42501', 'calendar manager creates a department');

-- A published calendar is read-only in the database too: its holidays cannot be added,
-- changed or removed, even by the calendar manager (IMP-059; review CL-S5-1).
WITH c AS (INSERT INTO holiday_calendars (tenant_id, year, status, published_at)
           VALUES ('00000000-0000-7000-8000-00000000000a', 2031, 'published', now()) RETURNING id)
INSERT INTO holidays (id, tenant_id, holiday_calendar_id, holiday_date, name)
SELECT '00000000-0000-7000-8000-000000000f31', '00000000-0000-7000-8000-00000000000a', id, '2031-01-26', 'Republic Day' FROM c;
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('7', 64), $$INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name)
  SELECT tenant_id, holiday_calendar_id, '2031-08-15', 'Independence Day' FROM holidays WHERE id = '00000000-0000-7000-8000-000000000f31'$$), '42501', 'holiday added to a published calendar');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('7', 64), $$DO 'BEGIN UPDATE holidays SET name = ''Changed'' WHERE id = ''00000000-0000-7000-8000-000000000f31''; IF NOT FOUND THEN RAISE EXCEPTION ''no row'' USING ERRCODE = ''P0002''; END IF; END'$$), 'P0002', 'holiday of a published calendar renamed');
SELECT pg_temp.assert_eq(pg_temp.as_session(repeat('7', 64), $$DO 'BEGIN DELETE FROM holidays WHERE id = ''00000000-0000-7000-8000-000000000f31''; IF NOT FOUND THEN RAISE EXCEPTION ''no row'' USING ERRCODE = ''P0002''; END IF; END'$$), 'P0002', 'holiday of a published calendar removed');
