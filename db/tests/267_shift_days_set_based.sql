-- Migration 00256 (NFR-004, the 75 ms target): app.employee_shift_days reads an employee's rosters,
-- assignments and positions once for the call, not once for every day, and is written so that the
-- plan cache keeps one plan for it. No caller's result changes: this test keeps the body of 00182
-- under a temporary name and compares the two row by row, in order, for every fixture employee, for
-- six kinds of caller and for ranges that cover each rule of a day's shift. What a day's shift is
-- (the roster in force, else the assignment, else the branch's shift, with the state's daily cap)
-- is also written out below, so the rule is held by more than "the same as before".
-- Red first: before 00256 the work inside one call grows with the days and every call is planned
-- anew (the last section). Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set brHQ '''00000000-0000-7000-8000-0000000000a2'''
\set brMH '''00000000-0000-7000-8000-000000026708'''
\set brNone '''00000000-0000-7000-8000-000000026709'''
\set dep '''00000000-0000-7000-8000-0000000000a3'''
\set des '''00000000-0000-7000-8000-0000000000a4'''
\set uAll '''00000000-0000-7000-8000-000000026701'''
\set uLtd '''00000000-0000-7000-8000-000000026702'''
\set uMgr '''00000000-0000-7000-8000-000000026703'''
\set sNight '''00000000-0000-7000-8000-000000026720'''
\set sFlexi '''00000000-0000-7000-8000-000000026721'''
\set sEarly '''00000000-0000-7000-8000-000000026722'''
\set sB '''00000000-0000-7000-8000-000000026729'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set bala '''00000000-0000-7000-8000-0000000000b5'''
\set anbu '''00000000-0000-7000-8000-000000026741'''
\set roja '''00000000-0000-7000-8000-000000026742'''
\set mani '''00000000-0000-7000-8000-000000026743'''
\set latha '''00000000-0000-7000-8000-000000026744'''
\set nobody '''00000000-0000-7000-8000-000000026745'''
\set selvi '''00000000-0000-7000-8000-000000026746'''
\set ravi '''00000000-0000-7000-8000-000000026747'''
\set meena '''00000000-0000-7000-8000-000000026748'''
\set wasim '''00000000-0000-7000-8000-000000026749'''
\set oviya '''00000000-0000-7000-8000-00000002674a'''

-- ---- The callers ----
-- 5: holds attendance.view for all branches. 6: holds attendance.manage for the head office only.
-- 7: Meena, no permission, Ravi's manager. a: Asha, no permission, an employee. b: the other
-- company's reader. And the application without a bound session.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uAll, :A, 'shift-all@tenant-a.example', 'Attendance reader', 'active'),
  (:uLtd, :A, 'shift-ltd@tenant-a.example', 'Branch attendance', 'active'),
  (:uMgr, :A, 'shift-mgr@tenant-a.example', 'Meena M', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000026710', :A, 'att_reader', 'Attendance reader', false, false),
  ('00000000-0000-7000-8000-000000026711', :A, 'att_branch', 'Branch attendance', false, false),
  ('00000000-0000-7000-8000-000000026712', :B, 'att_reader', 'Attendance reader', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000026710', 'attendance.view', 'use'),
  (:A, '00000000-0000-7000-8000-000000026711', 'attendance.manage', 'use'),
  (:B, '00000000-0000-7000-8000-000000026712', 'attendance.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000026713', :A, :uAll, '00000000-0000-7000-8000-000000026710', true, :uAll),
  ('00000000-0000-7000-8000-000000026714', :A, :uLtd, '00000000-0000-7000-8000-000000026711', false, :uAll),
  ('00000000-0000-7000-8000-000000026715', :B, '00000000-0000-7000-8000-0000000000b1', '00000000-0000-7000-8000-000000026712', true, '00000000-0000-7000-8000-0000000000b1');
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-000000026714', :brHQ);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uAll, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uLtd, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uMgr, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

-- ---- Shifts and branches ----
-- The head office is in Karnataka (daily cap 540) and its shift is Flexi. Mumbai is in Maharashtra
-- (600) and has no shift of its own. The third branch is in a state without settings (the '*' row,
-- 480) and its shift is General. The other company's branch is in Telangana with its own shift.
INSERT INTO shifts (id, tenant_id, name, kind, start_time, end_time, break_minutes, weekdays, core_start, core_end, net_minutes) VALUES
  (:sNight, :A, 'Night', 'fixed', '22:00', '06:00', 45, '{1,2,3,4,5,6}', NULL, NULL, NULL),
  (:sFlexi, :A, 'Flexi', 'flexi', '08:00', '20:00', 0, '{1,2,3,4,5}', '11:00', '16:00', 480),
  (:sEarly, :A, 'Early', 'fixed', '06:00', '14:00', 30, '{6,7}', NULL, NULL, NULL),
  (:sB, :B, 'Theirs', 'fixed', '10:00', '19:00', 60, '{1,2,3,4,5}', NULL, NULL, NULL);
INSERT INTO branches (id, tenant_id, code, name, state) VALUES
  (:brMH, :A, 'MUM', 'Mumbai', 'Maharashtra'),
  (:brNone, :A, 'XX', 'Elsewhere', 'Goa');
UPDATE branches SET state = 'Karnataka', default_shift_id = :sFlexi WHERE id = :brHQ;
UPDATE branches SET default_shift_id = (SELECT id FROM shifts WHERE tenant_id = :A AND name = 'General') WHERE id = :brNone;
UPDATE branches SET state = 'Telangana', default_shift_id = :sB WHERE id = '00000000-0000-7000-8000-0000000000b2';

-- ---- People, positions, assignments and rosters (dates are fixed, in the past) ----
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status) VALUES
  (:anbu, :A, NULL, 'ATS-026741', 'Anbu', 'A', 'anbu@tenant-a.example', '2020-01-01', 'active'),
  (:roja, :A, NULL, 'ATS-026742', 'Roja', 'R', 'roja@tenant-a.example', '2020-01-01', 'active'),
  (:mani, :A, NULL, 'ATS-026743', 'Mani', 'M', 'mani@tenant-a.example', '2025-12-15', 'active'),
  (:latha, :A, NULL, 'ATS-026744', 'Latha', 'L', 'latha@tenant-a.example', '2020-01-01', 'active'),
  (:nobody, :A, NULL, 'ATS-026745', 'Nobody', 'N', 'nobody@tenant-a.example', '2020-01-01', 'active'),
  (:selvi, :A, NULL, 'ATS-026746', 'Selvi', 'S', 'selvi@tenant-a.example', '2020-01-01', 'active'),
  (:ravi, :A, NULL, 'ATS-026747', 'Ravi', 'R', 'ravi@tenant-a.example', '2020-01-01', 'active'),
  (:meena, :A, :uMgr, 'ATS-026748', 'Meena', 'M', 'meena@tenant-a.example', '2020-01-01', 'active'),
  (:wasim, :A, NULL, 'ATS-026749', 'Wasim', 'W', 'wasim@tenant-a.example', '2020-01-01', 'active'),
  (:oviya, :A, NULL, 'ATS-026750', 'Oviya', 'O', 'oviya@tenant-a.example', '2020-01-01', 'active');
-- Mani joins the head office on 15 December 2025 and moves to Mumbai on 5 January 2026. Latha's
-- last position ended on 16 January 2026: she has none today. Nobody never had one. Ravi reports
-- to Meena today; Wasim reported to her until June 2025.
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, effective_to, branch_id, department_id, designation_id, reporting_manager_id) VALUES
  (:A, :asha, '2020-01-01', NULL, :brHQ, :dep, :des, NULL),
  (:A, :anbu, '2020-01-01', NULL, :brHQ, :dep, :des, NULL),
  (:A, :roja, '2020-01-01', NULL, :brHQ, :dep, :des, NULL),
  (:A, :mani, '2025-12-15', '2026-01-05', :brHQ, :dep, :des, NULL),
  (:A, :mani, '2026-01-05', NULL, :brMH, :dep, :des, NULL),
  (:A, :latha, '2020-01-01', '2026-01-16', :brHQ, :dep, :des, NULL),
  (:A, :selvi, '2020-01-01', NULL, :brNone, :dep, :des, NULL),
  (:A, :ravi, '2020-01-01', NULL, :brMH, :dep, :des, :meena),
  (:A, :meena, '2020-01-01', NULL, :brHQ, :dep, :des, NULL),
  (:A, :wasim, '2020-01-01', '2025-06-01', :brMH, :dep, :des, :meena),
  (:A, :wasim, '2025-06-01', NULL, :brMH, :dep, :des, NULL),
  (:A, :oviya, '2020-01-01', NULL, :brHQ, :dep, :des, NULL);
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:B, :bala, '2020-01-01', '00000000-0000-7000-8000-0000000000b2', '00000000-0000-7000-8000-0000000000b3', '00000000-0000-7000-8000-0000000000b4');
-- Anbu's assignments start and end inside the range (the end is exclusive), one of them a single
-- day. Roja has one for the whole time, under her rosters. Nobody has one without a position.
-- Latha's outlives her position. Mani's starts before his first position.
INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from, effective_to) VALUES
  (:A, :anbu, :sNight, '2025-12-10', '2025-12-20'),
  (:A, :anbu, :sEarly, '2026-01-02', '2026-01-03'),
  (:A, :roja, :sEarly, '2025-01-01', NULL),
  (:A, :nobody, :sNight, '2025-12-20', NULL),
  (:A, :latha, :sNight, '2026-01-10', NULL),
  (:A, :mani, :sEarly, '2025-12-01', '2025-12-18');
-- Roja's first roster turns over two weeks from Monday 8 December 2025, with rest days, and ends on
-- Sunday 11 January 2026; her second, of one week, starts on 19 January. Before, between and after
-- them her assignment decides. Mani's roster of three weeks, the third all rest, starts on the day
-- he moves.
INSERT INTO employee_rosters (id, tenant_id, employee_id, starts_on, weeks) VALUES
  ('00000000-0000-7000-8000-000000026731', :A, :roja, '2025-12-08', jsonb_build_array(
     jsonb_build_array(:sNight, :sNight, :sFlexi, NULL, NULL, :sEarly, :sEarly),
     jsonb_build_array(NULL, :sFlexi, :sFlexi, :sNight, :sNight, NULL, NULL)));
UPDATE employee_rosters SET ends_on = '2026-01-11' WHERE id = '00000000-0000-7000-8000-000000026731';
INSERT INTO employee_rosters (id, tenant_id, employee_id, starts_on, weeks) VALUES
  ('00000000-0000-7000-8000-000000026732', :A, :roja, '2026-01-19', jsonb_build_array(
     jsonb_build_array(:sEarly, NULL, :sEarly, NULL, :sEarly, NULL, :sNight))),
  ('00000000-0000-7000-8000-000000026733', :A, :mani, '2026-01-05', jsonb_build_array(
     jsonb_build_array(:sNight, :sNight, NULL, NULL, :sFlexi, :sFlexi, NULL),
     jsonb_build_array(:sFlexi, NULL, NULL, :sNight, :sNight, NULL, NULL),
     jsonb_build_array(NULL, NULL, NULL, NULL, NULL, NULL, NULL)));
-- What the roster guard refuses, but the function must answer in the same way if it is ever there:
-- a roster naming another company's shift, and one naming a shift that does not exist. Both are
-- days from a roster, without a shift. Written past the guard.
SET session_replication_role = replica;
INSERT INTO employee_rosters (id, tenant_id, employee_id, starts_on, ends_on, weeks) VALUES
  ('00000000-0000-7000-8000-000000026734', :A, :oviya, '2025-12-22', '2026-01-04', jsonb_build_array(
     jsonb_build_array(:sB, '00000000-0000-7000-8000-00000002670f', :sNight, NULL, :sB, :sFlexi, NULL)));
SET session_replication_role = origin;
-- A shift made inactive later still shows on the days that name it.
UPDATE shifts SET active = false WHERE id = :sEarly;

-- ---- The function before 00256, word for word (the body of 00182), under a temporary name ----
-- Owned by acube_owner and SECURITY DEFINER with the same search path, as the real one is, so it
-- reads what the real one read.
SET ROLE acube_owner;
CREATE FUNCTION pg_temp.employee_shift_days_old(p_employee uuid, p_from date, p_to date)
 RETURNS TABLE(work_date date, shift_id uuid, name text, kind text, start_time time without time zone, end_time time without time zone, break_minutes integer, weekdays smallint[], core_start time without time zone, core_end time without time zone, net_minutes integer, from_assignment boolean, state_code text, daily_cap_minutes integer, cap_source text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT d.d, s.id, s.name, s.kind, s.start_time, s.end_time, s.break_minutes,
         CASE WHEN ro.id IS NOT NULL THEN ARRAY[extract(isodow FROM d.d)::smallint] ELSE s.weekdays END,
         s.core_start, s.core_end, s.net_minutes, ro.id IS NOT NULL OR a.shift_id IS NOT NULL, r.state_code, r.daily_cap_minutes, r.source
    FROM (SELECT g::date AS d FROM generate_series(p_from, p_to, interval '1 day') g) d
    LEFT JOIN LATERAL (SELECT x.id, (x.weeks -> (((d.d - x.starts_on) / 7) % jsonb_array_length(x.weeks)) -> (extract(isodow FROM d.d)::int - 1)) AS day
                         FROM public.employee_rosters x
                        WHERE x.tenant_id = app.current_tenant_id() AND x.employee_id = p_employee AND x.starts_on <= d.d
                          AND (x.ends_on IS NULL OR x.ends_on >= d.d) LIMIT 1) ro ON true
    LEFT JOIN LATERAL (SELECT x.shift_id FROM public.employee_shift_assignments x
                        WHERE x.tenant_id = app.current_tenant_id() AND x.employee_id = p_employee AND x.effective_from <= d.d
                          AND (x.effective_to IS NULL OR x.effective_to > d.d) LIMIT 1) a ON true
    LEFT JOIN LATERAL (SELECT b.default_shift_id FROM public.employee_positions p
                         JOIN public.branches b ON b.tenant_id = p.tenant_id AND b.id = p.branch_id
                        WHERE p.tenant_id = app.current_tenant_id() AND p.employee_id = p_employee AND p.effective_from <= d.d
                          AND (p.effective_to IS NULL OR p.effective_to > d.d)
                        ORDER BY p.effective_from DESC LIMIT 1) br ON true
    LEFT JOIN public.shifts s ON s.tenant_id = app.current_tenant_id()
     AND s.id = CASE WHEN ro.id IS NOT NULL THEN (ro.day #>> '{}')::uuid ELSE coalesce(a.shift_id, br.default_shift_id) END
    LEFT JOIN LATERAL app.employee_state_rules(app.current_tenant_id(), p_employee, d.d) r ON true
   WHERE p_to - p_from BETWEEN 0 AND 62
     AND app.current_tenant_id() IS NOT NULL AND app.current_user_id() IS NOT NULL
     AND (app.bound_user_is_employee(p_employee) OR app.bound_user_manages_employee(p_employee)
          OR app.bound_user_covers_employee('attendance.view', p_employee)
          OR app.bound_user_covers_employee('attendance.manage', p_employee))
   ORDER BY d.d
$function$;
GRANT EXECUTE ON FUNCTION pg_temp.employee_shift_days_old(uuid, date, date) TO acube_app;
RESET ROLE;
-- The copy is the body the database had at 00255 (its text's digest, line endings aside), owned and
-- run as the real one is.
SELECT pg_temp.assert_eq(
  (SELECT md5(replace(p.prosrc, E'\r', '')) || ' ' || pg_get_userbyid(p.proowner) || ' ' || p.prosecdef::text || ' ' || p.provolatile::text || ' ' || array_to_string(p.proconfig, ';')
     FROM pg_proc p WHERE p.oid = 'pg_temp.employee_shift_days_old(uuid, date, date)'::regprocedure),
  'a3f9b7cf609612e4dd8f672f7d3dcffc acube_owner true s search_path=pg_catalog, pg_temp',
  'the copy is the function of 00182, word for word, owned and run as it was');

-- ---- What stays as it was: the signature, the security properties, the grants, the comment ----
SELECT pg_temp.assert_eq(
  (SELECT pg_get_function_result(p.oid) || ' | ' || l.lanname || ' ' || p.provolatile::text || ' ' || p.prosecdef::text || ' ' || p.proleakproof::text || ' ' || p.proisstrict::text || ' ' || p.proparallel::text
          || ' ' || array_to_string(p.proconfig, ';') || ' | ' || pg_get_userbyid(p.proowner) || ' ' || array_to_string(p.proacl::text[], ';')
     FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = 'app.employee_shift_days(uuid, date, date)'::regprocedure),
  'TABLE(work_date date, shift_id uuid, name text, kind text, start_time time without time zone, end_time time without time zone, break_minutes integer, weekdays smallint[], core_start time without time zone, core_end time without time zone, net_minutes integer, from_assignment boolean, state_code text, daily_cap_minutes integer, cap_source text)'
  || ' | sql s true false false u search_path=pg_catalog, pg_temp | acube_owner acube_owner=X/acube_owner;acube_app=X/acube_owner',
  'the result columns, stable, definer, the search path, the owner and the grants (acube_app only) are those of 00182');
SELECT pg_temp.assert_eq((SELECT obj_description('app.employee_shift_days(uuid, date, date)'::regprocedure)),
  'Each day''s shift of an employee the caller may read (IMP-146): the roster in force (Z-32h; a rest day has none), else the assignment, else the branch default, with the state''s daily cap; at most 63 days.',
  'the comment is the one of 00182');
-- Who may read is the same text in the function as in the copy: everything from WHERE on.
SELECT pg_temp.assert_eq(
  (SELECT replace(substring(prosrc FROM '\n   WHERE p_to - p_from.*$'), E'\r', '') FROM pg_proc WHERE oid = 'app.employee_shift_days(uuid, date, date)'::regprocedure),
  (SELECT replace(substring(prosrc FROM '\n   WHERE p_to - p_from.*$'), E'\r', '') FROM pg_proc WHERE oid = 'pg_temp.employee_shift_days_old(uuid, date, date)'::regprocedure),
  'the 63-day bound, the bound session and "an employee the caller may read" are written as they were');

-- What the join relies on: one roster, one assignment and one position at most on any day, one
-- branch and one shift for an id, one row of settings for a state.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(c.conrelid::regclass || ' ' || pg_get_constraintdef(c.oid), ' | ' ORDER BY c.conrelid::regclass::text)
     FROM pg_constraint c WHERE c.contype = 'x' AND NOT c.condeferrable
      AND c.conrelid IN ('employee_rosters'::regclass, 'employee_shift_assignments'::regclass, 'employee_positions'::regclass)),
  'employee_positions EXCLUDE USING gist (tenant_id WITH =, employee_id WITH =, daterange(effective_from, effective_to, ''[)''::text) WITH &&)'
  || ' | employee_rosters EXCLUDE USING gist (tenant_id WITH =, employee_id WITH =, daterange(starts_on, ends_on, ''[]''::text) WITH &&)'
  || ' | employee_shift_assignments EXCLUDE USING gist (tenant_id WITH =, employee_id WITH =, daterange(effective_from, effective_to, ''[)''::text) WITH &&)',
  'no two rosters, assignments or positions of an employee share a day (the join reads "the one in force")');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(c.conrelid::regclass || ' ' || pg_get_constraintdef(c.oid), ' | ' ORDER BY c.conrelid::regclass::text)
     FROM pg_constraint c WHERE c.conname IN ('branches_tenant_id_id_key', 'shifts_pkey', 'attendance_state_rules_pkey')),
  'app.attendance_state_rules PRIMARY KEY (state_code) | branches UNIQUE (tenant_id, id) | shifts PRIMARY KEY (id)',
  'one branch and one shift for an id, one row of settings for a state');
-- The state settings of a day are app.employee_state_rules' rule, repeated in the function as a
-- join. Whoever changes that function changes app.employee_shift_days with it, then this digest.
-- (The copy above still calls it, so the comparison below also fails if only one of them changes.)
SELECT pg_temp.assert_eq((SELECT md5(replace(prosrc, E'\r', '')) FROM pg_proc WHERE oid = 'app.employee_state_rules(uuid, uuid, date)'::regprocedure),
  'a49488f98e4129f65a7a35d6111daeee', 'app.employee_state_rules is as it was when app.employee_shift_days repeated its rule');

-- ---- Acting as a caller ----
-- Runs one query as the application, bound to the session of the token (unbound without one), in
-- the session's time zone or the one given, and undoes it.
CREATE FUNCTION pg_temp.as_session(tok text, query text, tz text DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    IF tok IS NOT NULL THEN PERFORM app.bind_session(tok); END IF;
    IF tz IS NOT NULL THEN PERFORM set_config('TimeZone', tz, true); END IF;
    EXECUTE query INTO v;
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
            WHEN OTHERS THEN v := 'error ' || SQLSTATE || ' ' || SQLERRM;
  END;
  RESET ROLE;
  RETURN v;
END
$$;
-- A session is bound as the first statement of a transaction, so each statement below acts as one caller.
CREATE FUNCTION pg_temp.who_is(tok text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(pg_temp.as_session(tok, $q$SELECT right(app.current_user_id()::text, 5) || ' of company ' || right(app.current_tenant_id()::text, 1)$q$), 'nobody')
$$;
SELECT pg_temp.assert_eq(pg_temp.who_is(repeat('5', 64)), '26701 of company a', 'token 5: the reader for all branches');
SELECT pg_temp.assert_eq(pg_temp.who_is(repeat('6', 64)), '26702 of company a', 'token 6: the head office''s attendance manager');
SELECT pg_temp.assert_eq(pg_temp.who_is(repeat('7', 64)), '26703 of company a', 'token 7: Meena');
SELECT pg_temp.assert_eq(pg_temp.who_is(repeat('a', 64)), '000a1 of company a', 'token a: Asha');
SELECT pg_temp.assert_eq(pg_temp.who_is(repeat('b', 64)), '000b1 of company b', 'token b: the other company''s reader');
SELECT pg_temp.assert_eq(pg_temp.who_is(NULL), 'nobody', 'without a token: nobody');

-- ---- Every employee, every range, as each caller: the two answer the same rows in the same order ----
CREATE TEMP TABLE shift_people (e uuid, who text);
INSERT INTO shift_people VALUES (:asha, 'Asha'), (:anbu, 'Anbu'), (:roja, 'Roja'), (:mani, 'Mani'), (:latha, 'Latha'), (:nobody, 'Nobody'),
  (:selvi, 'Selvi'), (:ravi, 'Ravi'), (:meena, 'Meena'), (:wasim, 'Wasim'), (:oviya, 'Oviya'), (:bala, 'Bala'),
  ('00000000-0000-7000-8000-0000000267ff', 'no such employee'), (NULL, 'no employee');
CREATE TEMP TABLE shift_ranges (f date, t date, what text);
INSERT INTO shift_ranges VALUES
  ('2025-12-01', '2026-01-31', 'two months across the year, 62 days: every change in the fixtures'),
  ('2025-12-01', '2026-02-01', '63 days, the most the function answers'),
  ('2025-12-01', '2026-02-02', '64 days: nothing'),
  ('2025-12-01', '2025-12-31', 'a month, as the month view reads it'),
  ('2026-01-01', '2026-01-31', 'the next month'),
  ('2025-12-28', '2026-01-03', 'a week across the year'),
  ('2025-11-25', '2025-12-12', 'before Mani joined and before Roja''s roster, into both'),
  ('2026-01-10', '2026-02-28', 'past Latha''s last position and Roja''s second roster'),
  ('2019-12-15', '2020-01-15', 'before anybody''s first position, into it'),
  ('2024-02-25', '2024-03-05', 'a leap day'),
  ('2026-02-20', '2026-04-20', 'sixty days across a spring change of clocks (the time zone case below)'),
  ('2026-01-10', '2026-01-09', 'an empty range'),
  ('2026-01-31', '2025-12-01', 'a range the wrong way round'),
  (NULL, '2026-01-01', 'no start'),
  ('2026-01-01', NULL, 'no end'),
  -- A fixed "today" (the day the counts below were taken): a range moving with the real date changes
  -- how many of its days have a shift, and so the pinned counts, without any change to the function.
  ('2026-12-26'::date - 31, '2026-12-26'::date + 31, 'around today'),
  ('2026-12-26'::date, '2026-12-26'::date, 'today, as the day board reads it');
-- One day at a time, on each side of every change: the assignments' first and last days, the
-- rosters' first and last days and a rest day, the day Mani joins, the day he moves, the day after
-- Latha's last, the turn of the year.
INSERT INTO shift_ranges SELECT d::date, d::date, 'one day' FROM unnest(ARRAY['2025-12-07', '2025-12-08', '2025-12-09', '2025-12-10', '2025-12-11',
  '2025-12-14', '2025-12-15', '2025-12-17', '2025-12-18', '2025-12-19', '2025-12-20', '2025-12-22', '2025-12-23', '2025-12-31', '2026-01-01',
  '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05', '2026-01-07', '2026-01-11', '2026-01-12', '2026-01-15', '2026-01-16', '2026-01-18',
  '2026-01-19', '2026-01-20', '2026-01-25']) d;
CREATE TEMP TABLE shift_cases AS SELECT row_number() OVER (ORDER BY p.who, r.f, r.t) AS case_no, p.e, p.who, r.f, r.t FROM shift_people p CROSS JOIN shift_ranges r;
GRANT SELECT ON shift_cases TO acube_app;
SELECT pg_temp.assert_eq((SELECT count(*)::text || ' cases, ' || count(DISTINCT e) || ' employees, ' || count(DISTINCT (f, t)) || ' ranges' FROM shift_cases),
  '630 cases, 13 employees, 45 ranges', 'the cases');

-- Both functions are called once for each case. A row is the case, its place in the answer and the
-- fifteen columns; the rows of one that the other lacks are counted both ways.
CREATE FUNCTION pg_temp.compare_as(tok text, tz text DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_session(tok, $q$
    WITH o AS MATERIALIZED (SELECT c.case_no, c.who, s.* FROM pg_temp.shift_cases c
                             CROSS JOIN LATERAL pg_temp.employee_shift_days_old(c.e, c.f, c.t) WITH ORDINALITY s),
         n AS MATERIALIZED (SELECT c.case_no, c.who, s.* FROM pg_temp.shift_cases c
                             CROSS JOIN LATERAL app.employee_shift_days(c.e, c.f, c.t) WITH ORDINALITY s)
    SELECT format('before %s rows, after %s rows, only before %s, only after %s; with a shift %s, from a roster or an assignment %s; reads %s',
      (SELECT count(*) FROM o), (SELECT count(*) FROM n),
      (SELECT count(*) FROM (SELECT * FROM o EXCEPT SELECT * FROM n) x),
      (SELECT count(*) FROM (SELECT * FROM n EXCEPT SELECT * FROM o) x),
      (SELECT count(*) FROM n WHERE shift_id IS NOT NULL), (SELECT count(*) FROM n WHERE from_assignment),
      coalesce((SELECT string_agg(DISTINCT who, ',' ORDER BY who) FROM n), 'nobody'))$q$, tz)
$$;
SELECT pg_temp.assert_eq(pg_temp.compare_as(repeat('5', 64)),
  'before 5016 rows, after 5016 rows, only before 0, only after 0; with a shift 3465, from a roster or an assignment 1430; reads Anbu,Asha,Latha,Mani,Meena,Nobody,Oviya,Ravi,Roja,Selvi,Wasim',
  'a holder of attendance.view for all branches: the same rows, for everybody in the company and nobody outside it');
SELECT pg_temp.assert_eq(pg_temp.compare_as(repeat('6', 64)),
  'before 2280 rows, after 2280 rows, only before 0, only after 0; with a shift 2020, from a roster or an assignment 515; reads Anbu,Asha,Meena,Oviya,Roja',
  'a holder of attendance.manage for the head office: the same rows, for the people there today (not Mani, who moved, nor Latha, who has no position)');
SELECT pg_temp.assert_eq(pg_temp.compare_as(repeat('7', 64)),
  'before 912 rows, after 912 rows, only before 0, only after 0; with a shift 439, from a roster or an assignment 0; reads Meena,Ravi',
  'a manager without a permission: the same rows, for herself and for who reports to her today (not Wasim, who did)');
SELECT pg_temp.assert_eq(pg_temp.compare_as(repeat('a', 64)),
  'before 456 rows, after 456 rows, only before 0, only after 0; with a shift 439, from a roster or an assignment 0; reads Asha',
  'an employee without a permission: the same rows, her own only');
SELECT pg_temp.assert_eq(pg_temp.compare_as(repeat('b', 64)),
  'before 456 rows, after 456 rows, only before 0, only after 0; with a shift 439, from a roster or an assignment 0; reads Bala',
  'the other company''s reader: the same rows, of that company only');
SELECT pg_temp.assert_eq(pg_temp.compare_as(NULL),
  'before 0 rows, after 0 rows, only before 0, only after 0; with a shift 0, from a roster or an assignment 0; reads nobody',
  'without a bound session: nothing, from either');

-- The old days were a series of timestamps in the session's time zone. Where the clocks go forward
-- at midnight (Havana, 8 March 2026) that series ran an hour late from that day and stopped one day
-- short: 59 days of 60. Since 00257 (owner decision D-76, 2026-12-26) the days are dates added to the
-- start date, with no time zone in them, so the last day is kept: every row of the old body is still
-- there, and each employee read gains the one day the old series lost.
SELECT pg_temp.assert_true(pg_temp.compare_as(repeat('5', 64), 'America/Havana') ~ '^before ([1-9]\d*) rows, after ([1-9]\d*) rows, only before 0, only after [1-9]\d*; ',
  'in a time zone whose clocks change at midnight: every old row, and the days it lost');
SELECT pg_temp.assert_eq(
  pg_temp.as_session(repeat('5', 64), format($q$SELECT (SELECT count(*) || ' days to ' || max(work_date) FROM pg_temp.employee_shift_days_old(%1$L, '2026-02-20', '2026-04-20'))
    || ', ' || (SELECT count(*) || ' days to ' || max(work_date) FROM app.employee_shift_days(%1$L, '2026-02-20', '2026-04-20'))$q$, :roja), 'America/Havana'),
  '59 days to 2026-04-19, 60 days to 2026-04-20', 'the day the old series lost there is kept (D-76)');

-- ---- The rule, written out (true before 00256 and after it) ----
-- A day reads: date, shift, "own" from a roster or an assignment or "branch" from the branch's
-- shift or none, the shift's weekdays (a rostered day's own weekday), the state, the daily cap.
CREATE FUNCTION pg_temp.days_of(tok text, emp uuid, f date, t date) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_session(tok, format($q$SELECT string_agg(to_char(work_date, 'MMDD') || ' ' || coalesce(name, '-') || ' ' || CASE WHEN from_assignment THEN 'own' ELSE 'branch' END
      || ' ' || coalesce(array_to_string(weekdays, ''), '-') || ' ' || coalesce(state_code, '?') || ' ' || coalesce(daily_cap_minutes::text, '?'), ', ' ORDER BY work_date)
    FROM app.employee_shift_days(%L, %L, %L)$q$, emp, f, t))
$$;
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :anbu, '2025-12-09', '2025-12-11'),
  '1209 Flexi branch 12345 IN-KA 540, 1210 Night own 123456 IN-KA 540, 1211 Night own 123456 IN-KA 540',
  'an assignment decides from its first day; before it, the branch''s shift');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :anbu, '2025-12-19', '2025-12-20'),
  '1219 Night own 123456 IN-KA 540, 1220 Flexi branch 12345 IN-KA 540',
  'and to the day before its end; from that day, the branch''s shift again');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :anbu, '2026-01-01', '2026-01-03'),
  '0101 Flexi branch 12345 IN-KA 540, 0102 Early own 67 IN-KA 540, 0103 Flexi branch 12345 IN-KA 540',
  'an assignment of one day, of a shift made inactive since');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :roja, '2025-12-06', '2025-12-22'),
  '1206 Early own 67 IN-KA 540, 1207 Early own 67 IN-KA 540, 1208 Night own 1 IN-KA 540, 1209 Night own 2 IN-KA 540, 1210 Flexi own 3 IN-KA 540, 1211 - own 4 IN-KA 540, 1212 - own 5 IN-KA 540, '
  || '1213 Early own 6 IN-KA 540, 1214 Early own 7 IN-KA 540, 1215 - own 1 IN-KA 540, 1216 Flexi own 2 IN-KA 540, 1217 Flexi own 3 IN-KA 540, 1218 Night own 4 IN-KA 540, 1219 Night own 5 IN-KA 540, '
  || '1220 - own 6 IN-KA 540, 1221 - own 7 IN-KA 540, 1222 Night own 1 IN-KA 540',
  'a roster in force decides before the assignment: its weeks in turn, a rest day without a shift, each day on its own weekday');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :roja, '2026-01-10', '2026-01-20'),
  '0110 Early own 6 IN-KA 540, 0111 Early own 7 IN-KA 540, 0112 Early own 67 IN-KA 540, 0113 Early own 67 IN-KA 540, 0114 Early own 67 IN-KA 540, 0115 Early own 67 IN-KA 540, '
  || '0116 Early own 67 IN-KA 540, 0117 Early own 67 IN-KA 540, 0118 Early own 67 IN-KA 540, 0119 Early own 1 IN-KA 540, 0120 - own 2 IN-KA 540',
  'a roster decides to its last day; between two rosters, the assignment');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :mani, '2025-12-13', '2025-12-19'),
  '1213 Early own 67 * 480, 1214 Early own 67 * 480, 1215 Early own 67 IN-KA 540, 1216 Early own 67 IN-KA 540, 1217 Early own 67 IN-KA 540, 1218 Flexi branch 12345 IN-KA 540, 1219 Flexi branch 12345 IN-KA 540',
  'before the first position: no branch, the company''s cap; from it, the branch''s state and, without an assignment, its shift');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :mani, '2026-01-03', '2026-01-09'),
  '0103 Flexi branch 12345 IN-KA 540, 0104 Flexi branch 12345 IN-KA 540, 0105 Night own 1 IN-MH 600, 0106 Night own 2 IN-MH 600, 0107 - own 3 IN-MH 600, 0108 - own 4 IN-MH 600, 0109 Flexi own 5 IN-MH 600',
  'a move to another branch changes the state and its cap on that day');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :latha, '2026-01-08', '2026-01-10'),
  '0108 Flexi branch 12345 IN-KA 540, 0109 Flexi branch 12345 IN-KA 540, 0110 Night own 123456 IN-KA 540',
  'an assignment without an end');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :latha, '2026-01-15', '2026-01-17'),
  '0115 Night own 123456 IN-KA 540, 0116 Night own 123456 * 480, 0117 Night own 123456 * 480',
  'after the last position: no branch, the company''s cap; an assignment still open still decides');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :nobody, '2025-12-18', '2025-12-21'),
  '1218 - branch - * 480, 1219 - branch - * 480, 1220 Night own 123456 * 480, 1221 Night own 123456 * 480',
  'without any position: no shift until an assignment, the company''s cap');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :selvi, '2025-12-31', '2026-01-01'),
  '1231 General branch 12345 * 480, 0101 General branch 12345 * 480',
  'a branch in a state without settings: the company''s cap');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('7', 64), :ravi, '2025-12-31', '2026-01-01'),
  '1231 - branch - IN-MH 600, 0101 - branch - IN-MH 600',
  'a branch without a shift: none, with its state''s cap; read by the manager');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('6', 64), :oviya, '2025-12-21', '2025-12-28'),
  '1221 Flexi branch 12345 IN-KA 540, 1222 - own 1 IN-KA 540, 1223 - own 2 IN-KA 540, 1224 Night own 3 IN-KA 540, 1225 - own 4 IN-KA 540, 1226 - own 5 IN-KA 540, 1227 Flexi own 6 IN-KA 540, 1228 - own 7 IN-KA 540',
  'a rostered day naming another company''s shift, or none that exists, has no shift (and shows nothing of the other company)');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('a', 64), :asha, '2025-12-31', '2026-01-01'),
  '1231 Flexi branch 12345 IN-KA 540, 0101 Flexi branch 12345 IN-KA 540', 'an employee reads her own days');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('b', 64), :bala, '2025-12-31', '2026-01-01'),
  '1231 Theirs branch 12345 IN-TG 600, 0101 Theirs branch 12345 IN-TG 600', 'the other company reads its own shift and state');
-- Nobody else reads them (no row; the function never says why).
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('a', 64), :anbu, '2025-12-31', '2026-01-01'), NULL, 'not a colleague');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('7', 64), :wasim, '2025-12-31', '2026-01-01'), NULL, 'not a former manager');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('6', 64), :mani, '2025-12-31', '2026-01-01'), NULL, 'not the manager of the branch he left, even for the days he was there');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('6', 64), :latha, '2025-12-31', '2026-01-01'), NULL, 'not a branch manager, for somebody without a position today');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('5', 64), :bala, '2025-12-31', '2026-01-01'), NULL, 'not another company''s reader');
SELECT pg_temp.assert_eq(pg_temp.days_of(repeat('b', 64), :asha, '2025-12-31', '2026-01-01'), NULL, 'nor the other way round');
SELECT pg_temp.assert_eq(pg_temp.days_of(NULL, :asha, '2025-12-31', '2026-01-01'), NULL, 'not the application without a bound session');

-- ---- Red before 00256: the cost ----
-- 1. The work inside one call does not grow with the days. Counted as calls of functions in app
--    made while it runs (the bound company, the state settings, the caller checks): the same number
--    for one day as for 63. Before 00256, six more for every day (40 and 414 on these fixtures).
SET track_functions = 'all';
CREATE FUNCTION pg_temp.calls_inside(tok text, query text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE before bigint; after bigint;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE query;  -- once unmeasured: a first call also plans the functions it calls
    SELECT coalesce(sum(calls), 0) INTO before FROM pg_stat_xact_user_functions WHERE schemaname = 'app';
    EXECUTE query;
    SELECT coalesce(sum(calls), 0) INTO after FROM pg_stat_xact_user_functions WHERE schemaname = 'app';
    RAISE EXCEPTION 'rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
  END;
  RESET ROLE;
  RETURN after - before;
END
$$;
SELECT pg_temp.calls_inside(repeat('5', 64), format('SELECT count(*) FROM app.employee_shift_days(%L, %L, %L)', :roja, '2025-12-01', '2025-12-01')) AS calls_one_day \gset
SELECT pg_temp.calls_inside(repeat('5', 64), format('SELECT count(*) FROM app.employee_shift_days(%L, %L, %L)', :roja, '2025-12-01', '2026-02-01')) AS calls_63_days \gset
SELECT pg_temp.assert_true(:calls_one_day > 0, 'the count sees the calls made inside (the caller checks at least)');
SELECT pg_temp.assert_eq(:calls_63_days::bigint, :calls_one_day::bigint,
  'the work inside one call does not grow with the days: as many function calls for 63 days as for one');
RESET track_functions;
SELECT pg_temp.assert_eq(
  (SELECT (prosrc ~* '\mlateral\M')::text || ' ' || (prosrc ~ 'employee_state_rules')::text
          || ' ' || (length(prosrc) - length(replace(prosrc, '(SELECT app.current_tenant_id())', ''))) / length('(SELECT app.current_tenant_id())')
          || ' ' || (length(prosrc) - length(replace(prosrc, 'app.current_tenant_id()', ''))) / length('app.current_tenant_id()')
     FROM pg_proc WHERE oid = 'app.employee_shift_days(uuid, date, date)'::regprocedure),
  'false false 4 5',
  'no lookup of its own for each day, no function called for each day, and the bound company read once for each table (the fifth is the bound-session check)');

-- 2. The plan cache keeps one plan. The function's statement, prepared with the three arguments as
--    parameters, is planned for the first five calls and never again: the plan for any values costs
--    no more than one made for the call's own. Before 00256 it was planned on every call (the plan
--    for any values was estimated at 1,000 days of lookups). Months, single days and 63 days.
CREATE FUNCTION pg_temp.plans_made(p_from date, p_to date) RETURNS text LANGUAGE plpgsql AS $$
DECLARE body text; v text;
BEGIN
  SELECT regexp_replace(regexp_replace(regexp_replace(prosrc, '\mp_employee\M', '$1', 'g'), '\mp_from\M', '$2', 'g'), '\mp_to\M', '$3', 'g')
    INTO body FROM pg_proc WHERE oid = 'app.employee_shift_days(uuid, date, date)'::regprocedure;
  EXECUTE 'PREPARE shift_days_plan(uuid, date, date) AS ' || body;
  FOR i IN 0..11 LOOP
    EXECUTE format('EXECUTE shift_days_plan(%L, %L, %L)', '00000000-0000-7000-8000-000000026742', p_from + i, p_to + i);
  END LOOP;
  SELECT custom_plans || ' for the call, then ' || generic_plans || ' calls on the kept plan' INTO v FROM pg_prepared_statements WHERE name = 'shift_days_plan';
  EXECUTE 'DEALLOCATE shift_days_plan';
  RETURN v;
END
$$;
SELECT pg_temp.assert_eq(
  pg_temp.plans_made('2025-12-01', '2025-12-31') || ' | ' || pg_temp.plans_made('2025-12-01', '2025-12-01') || ' | ' || pg_temp.plans_made('2025-12-01', '2026-02-01'),
  '5 for the call, then 7 calls on the kept plan | 5 for the call, then 7 calls on the kept plan | 5 for the call, then 7 calls on the kept plan',
  'the statement is not planned again on every call: after the first five the plan cache keeps one plan');
