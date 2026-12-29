-- Migration 00292 (D-85 correction; IMP-416): a leave type loaded by name only, inactive at 0 days,
-- gives its days from the year HR turns it on, not from the next January.
-- Red first: before 00292 the entitlement below is 0. Fictional data only.
\i db/tests/_assertions.sql
\i db/tests/_mailer_key.sql

INSERT INTO app.security_parameters (key, value, approved_on, approval) VALUES ('invitation_max_seconds', 604800, current_date, 'synthetic test value');
INSERT INTO platform_users (id, email, display_name, status) VALUES ('00000000-0000-7000-8000-000000300b01', 'ops@acube.example', 'Ops', 'active');
INSERT INTO platform_sessions (platform_user_id, token_hash, idle_expires_at, absolute_expires_at, mfa_verified_at) VALUES
  ('00000000-0000-7000-8000-000000300b01', sha256(convert_to(repeat('9b', 32), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', now());
SET ROLE acube_platform;
SELECT app.platform_create_tenant(repeat('9b', 32), 'Leave Co', NULL, 'leave-co', 'LVC', 'Asia/Kolkata', 'a@leave.example', 'A Admin') AS t \gset
RESET ROLE;
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
VALUES ('00000000-0000-7000-8000-000000300e01', :'t', 'LVC-000901', 'Lata', 'Sample', '2020-01-06', 'active');
SELECT id AS cl FROM leave_types WHERE tenant_id = :'t' AND code = 'CL' \gset
SELECT id AS el FROM leave_types WHERE tenant_id = :'t' AND code = 'EL' \gset
SELECT extract(year FROM app.company_today(:'t'))::int AS y \gset

CREATE FUNCTION pg_temp.days(p_type uuid, p_year int) RETURNS text LANGUAGE sql AS
$$ SELECT app.leave_entitlement_of(e.tenant_id, e.id, p_type, p_year, make_date(p_year, 12, 31))::numeric(5,1)::text FROM public.employees e WHERE e.id = '00000000-0000-7000-8000-000000300e01' $$;
CREATE FUNCTION pg_temp.accrued(p_type uuid, p_year int) RETURNS text LANGUAGE sql AS
$$ SELECT app.leave_accrued_to(e.tenant_id, e.id, p_type, p_year, make_date(p_year, 12, 31))::numeric(5,1)::text FROM public.employees e WHERE e.id = '00000000-0000-7000-8000-000000300e01' $$;

SELECT pg_temp.assert_eq(pg_temp.days(:'cl', :y), '0.0', 'a name only gives no days');
UPDATE leave_types SET annual_days = 12, status = 'active' WHERE id = :'cl';
SELECT pg_temp.assert_eq(pg_temp.days(:'cl', :y), '12.0', 'turned on this year, it gives this year''s days');
SELECT pg_temp.assert_eq(pg_temp.accrued(:'cl', :y), '12.0', 'and accrues them, a twelfth a month');
SELECT pg_temp.assert_eq(pg_temp.days(:'el', :y), '0.0', 'a type still off gives none');
-- After its first use, a change applies as before: from the next year.
UPDATE leave_types SET annual_days = 18 WHERE id = :'cl';
SELECT pg_temp.assert_eq(pg_temp.days(:'cl', :y), '12.0', 'a later change does not reach back into this year');
SELECT pg_temp.assert_eq(pg_temp.days(:'cl', :y + 1), '18.0', 'it applies from next year');
UPDATE leave_types SET status = 'inactive' WHERE id = :'cl';
UPDATE leave_types SET status = 'active' WHERE id = :'cl';
SELECT pg_temp.assert_eq(pg_temp.days(:'cl', :y), '12.0', 'off and on again keeps the year''s days');
-- A year before it was turned on stays as it was: closing last year carries nothing from this year's days.
SELECT pg_temp.assert_eq(pg_temp.days(:'cl', :y - 1), '0.0', 'last year, when it was off, gives none');
SELECT pg_temp.assert_eq(pg_temp.accrued(:'cl', :y - 1), '0.0', 'nor accrues any');
-- A type that has days but was off when the history began is not a name only: its year keeps those days.
SET session_replication_role = replica;
UPDATE policy_setting_versions v SET value = jsonb_set(v.value, '{leave_types}', (SELECT jsonb_agg(CASE WHEN x ->> 'id' = :'el' THEN x || '{"annual_days": 10}' ELSE x END)
  FROM jsonb_array_elements(v.value -> 'leave_types') x)) WHERE v.tenant_id = :'t' AND v.area = 'leave';
SET session_replication_role = origin;
UPDATE leave_types SET annual_days = 14, status = 'active' WHERE id = :'el';
SELECT pg_temp.assert_eq(pg_temp.days(:'el', :y), '10.0', 'the days in force on 1 January');
