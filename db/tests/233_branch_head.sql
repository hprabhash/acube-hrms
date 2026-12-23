-- Migration 00216 (Z-51b, IMP-347; KL-72): a branch's head, set through app.app_set_branch_head by
-- an organization administrator (organization.structure.manage for all branches) at the branch's
-- version; an active employee of the same company only; audited as branch.updated with the field
-- name only; the column cannot be written directly. Red first: before 00216 none of this exists.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set o1 '''00000000-0000-7000-8000-000000023301'''
\set h1 '''00000000-0000-7000-8000-000000023302'''
\set gone '''00000000-0000-7000-8000-000000023303'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:o1, :A, 'bh-admin@tenant-a.example', 'Org admin', 'active'),
  (:h1, :A, 'bh-hr@tenant-a.example', 'HR only', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000023310', :A, 'bh_structure', 'Structure', false, false),
  ('00000000-0000-7000-8000-000000023311', :A, 'bh_hr', 'HR', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000023310', 'organization.structure.manage', 'use'),
  (:A, '00000000-0000-7000-8000-000000023311', 'employees.records.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  (:A, :o1, '00000000-0000-7000-8000-000000023310', true, :o1),
  (:A, :h1, '00000000-0000-7000-8000-000000023311', true, :o1);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :o1, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :h1, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status, exit_date) VALUES
  (:gone, :A, 'ATS-000933', 'Gita', 'G', '2024-01-01', 'exited', current_date - 30);

CREATE FUNCTION pg_temp.set_head(tok text, emp text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    SELECT coalesce(h.head_employee_id::text, 'none') INTO v
      FROM app.app_set_branch_head('00000000-0000-7000-8000-0000000000a2',
             (SELECT updated_at FROM branches WHERE id = '00000000-0000-7000-8000-0000000000a2'), emp::uuid) h;
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;

SELECT pg_temp.assert_eq(pg_temp.set_head(repeat('4', 64), :asha), 'error ACB04', 'HR without the structure permission cannot set it');
SELECT pg_temp.assert_eq(pg_temp.set_head(repeat('5', 64), :gone), 'error 23503', 'not someone who has left');
SELECT pg_temp.assert_eq(pg_temp.set_head(repeat('5', 64), '00000000-0000-7000-8000-0000000000b5'), 'error 23503', 'not another company''s employee');
SELECT pg_temp.assert_eq(pg_temp.set_head(repeat('5', 64), :asha), :asha, 'the organization administrator sets Asha as head');
SELECT pg_temp.assert_eq((SELECT details::text FROM audit_events WHERE action = 'branch.updated' AND entity_id = :hq ORDER BY occurred_at DESC LIMIT 1),
  '{"fields": ["head"]}', 'audited with the field name only');
SELECT pg_temp.assert_eq(pg_temp.set_head(repeat('5', 64), NULL), 'none', 'and clears it');
SELECT pg_temp.assert_eq((SELECT count(*) FROM information_schema.column_privileges WHERE table_name = 'branches' AND column_name = 'head_employee_id'
  AND grantee = 'acube_app' AND privilege_type IN ('INSERT', 'UPDATE')), 0::bigint, 'never written directly');

-- The card figures (app.branch_card_summary): Asha placed at the head office, the exited Gita
-- not counted; this year's published company-wide calendar of two holidays; a 150 m geofence;
-- the head office's PT number recorded.
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
  SELECT :A, e, '2024-01-05', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4' FROM unnest(ARRAY[:asha, :gone]::uuid[]) e
   WHERE NOT EXISTS (SELECT 1 FROM employee_positions p WHERE p.employee_id = e);
INSERT INTO holiday_calendars (id, tenant_id, branch_id, year, status, published_at) VALUES
  ('00000000-0000-7000-8000-000000023320', :A, NULL, extract(year FROM app.company_today(:A))::int, 'published', now());
INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name) VALUES
  (:A, '00000000-0000-7000-8000-000000023320', make_date(extract(year FROM app.company_today(:A))::int, 1, 26), 'Republic Day'),
  (:A, '00000000-0000-7000-8000-000000023320', make_date(extract(year FROM app.company_today(:A))::int, 8, 15), 'Independence Day');
INSERT INTO branch_geofences (tenant_id, branch_id, enabled, latitude, longitude, radius_metres) VALUES (:A, :hq, true, 13.0827, 80.2707, 150);
INSERT INTO organization_legal_details (tenant_id, legal_name, branch_registrations)
  VALUES (:A, 'Tenant A Pvt Ltd', jsonb_build_object(:hq::text, jsonb_build_object('pt_registration', 'PT12345')))
  ON CONFLICT (tenant_id) DO UPDATE SET branch_registrations = excluded.branch_registrations;
SELECT pg_temp.assert_eq(pg_temp.set_head(repeat('5', 64), :asha), :asha, 'Asha heads the head office again');

CREATE FUNCTION pg_temp.summary(tok text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  SELECT string_agg(concat_ws(' ', s.active_people, coalesce(s.holidays_this_year::text, '-'), coalesce(s.geofence_radius_m::text, '-'),
                              s.pt_registered, coalesce(s.head_code, '-'), coalesce(s.head_name, '-')), ' | ' ORDER BY s.branch_id) INTO v
    FROM app.branch_card_summary() s;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN coalesce(v, 'none');
END
$$;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.summary(repeat('5', 64)), '1 2 150 t ATS-000001 Asha A', 'the head office''s card figures, in its own company only');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.summary(repeat('4', 64)), 'none', 'nothing without the structure permissions');
COMMIT;
