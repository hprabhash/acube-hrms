-- Migration 00224 (Z-50a; D-33; IMP-359): a company's trial and seat limit. Only a verified platform
-- session sets them, with a reason, in the platform log; the plan reads 'none', 'trial', 'grace' (14
-- days) and 'read_only'; seats are employees on probation, active or on notice; at the limit no
-- employee is added, while other changes go on. Red first: before 00224 none of it exists.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''
SET ROLE acube_owner;
SELECT app.create_platform_admin('limits@platform.example', 'Limits Platform', :hash1) AS enrol \gset
RESET ROLE;
UPDATE platform_users SET status = 'active' WHERE email = 'limits@platform.example';
SELECT id AS p1 FROM platform_users WHERE email = 'limits@platform.example' \gset
SELECT token AS tok FROM app.platform_new_session(:'p1', now(), NULL, 'test') \gset
SELECT token AS unverified FROM app.platform_new_session(:'p1', NULL, NULL, 'test') \gset
SELECT (now() AT TIME ZONE timezone)::date AS today FROM tenants WHERE id = :A \gset

SELECT pg_temp.assert_eq((SELECT state || ' ' || seats_used FROM app.tenant_plan(:A)), 'none ' || (SELECT count(*) FROM employees WHERE tenant_id = :A AND status IN ('probation', 'active', 'on_notice')), 'no trial; the seats counted');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.tenant_plan(uuid)', 'EXECUTE'), false, 'the app reads only its own company''s plan');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.current_tenant_plan()', 'EXECUTE'), true, 'its own');
SELECT pg_temp.assert_eq(has_function_privilege('acube_app', 'app.platform_set_tenant_limits(text, uuid, date, integer, text)', 'EXECUTE'), false, 'only the platform sets limits');

SET ROLE acube_platform;
SELECT pg_temp.assert_fails(format('SELECT app.platform_set_tenant_limits(%L, %L, %L, 5, ''Trial'')', :'unverified', :A, :'today'), 'ACB04', 'a session past two-step only');
SELECT pg_temp.assert_fails(format('SELECT app.platform_set_tenant_limits(%L, %L, %L, 5, ''  '')', :'tok', :A, :'today'), '22023', 'with a reason');
SELECT pg_temp.assert_fails(format('SELECT app.platform_set_tenant_limits(%L, %L, %L, 0, ''Trial'')', :'tok', :A, :'today'), '22023', 'a seat limit of at least one');
SELECT pg_temp.assert_fails(format('SELECT app.platform_set_tenant_limits(%L, %L, %L::date + 3651, 5, ''Trial'')', :'tok', :A, :'today'), '22023', 'a trial at most ten years ahead');
SELECT app.platform_set_tenant_limits(:'tok', :A, (:'today'::date + 30), NULL, 'Thirty-day trial');
SELECT pg_temp.assert_eq((SELECT state || ' ' || (trial_ends_on - :'today'::date) || ' ' || (grace_ends_on - trial_ends_on) || ' ' || (seat_limit IS NULL) FROM app.platform_tenant_limits(:'tok', :A)), 'trial 30 14 true', 'a trial, 14 days of grace after, no seat limit');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT details ->> 'reason' || ' ' || (details ->> 'trialEndsOn') FROM platform_audit_events WHERE action = 'platform.tenant_limits_set' AND target_tenant_id = :A ORDER BY occurred_at DESC, id DESC LIMIT 1), 'Thirty-day trial ' || (:'today'::date + 30), 'in the platform log');

-- The states by date.
UPDATE tenants SET trial_ends_on = :'today'::date WHERE id = :A;
SELECT pg_temp.assert_eq((SELECT state FROM app.tenant_plan(:A)), 'trial', 'its last day is still the trial');
UPDATE tenants SET trial_ends_on = :'today'::date - 14 WHERE id = :A;
SELECT pg_temp.assert_eq((SELECT state FROM app.tenant_plan(:A)), 'grace', 'the fourteenth day after is still grace');
UPDATE tenants SET trial_ends_on = :'today'::date - 15 WHERE id = :A;
SELECT pg_temp.assert_eq((SELECT state FROM app.tenant_plan(:A)), 'read_only', 'then read-only');
SELECT pg_temp.assert_eq((SELECT state FROM app.tenant_plan(:B)), 'none', 'another company is untouched');

-- Seats: at the limit no employee is added.
SELECT seats_used AS used FROM app.tenant_plan(:A) \gset
UPDATE tenants SET trial_ends_on = NULL, seat_limit = :used WHERE id = :A;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, '00000000-0000-7000-8000-0000000000a1', sha256(convert_to(repeat('9', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
CREATE FUNCTION pg_temp.as_user(q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    PERFORM app.bind_session(repeat('9', 64));
    EXECUTE q;
    v := 'ok';
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;
\set add '$q$INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES (app.current_tenant_id(), ''ATS-090001'', ''Seat'', ''Test'', CURRENT_DATE, ''active'')$q$'
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(:add), 'error ACB14', 'at the limit no employee is added');
COMMIT;
UPDATE tenants SET seat_limit = :used + 1 WHERE id = :A;
BEGIN;
-- Below it the seat guard lets the insert through; the identity guard (app.guard_employee_identity) then refuses a direct
-- insert, as always. The API path (app_create_employee) is in Z-50b's integration test.
SELECT pg_temp.assert_true(pg_temp.as_user(:add) <> 'error ACB14', 'below the limit the seat guard does not refuse');
ROLLBACK;
SELECT pg_temp.assert_eq((SELECT current_tenant_plan FROM (SELECT (app.current_tenant_plan()).state) x(current_tenant_plan)) IS NULL, true, 'unbound, no plan');
