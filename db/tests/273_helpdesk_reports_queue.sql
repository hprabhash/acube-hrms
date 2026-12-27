-- Migration 00263 (UX-E-414; D-81, owner 2026-12-27): "Missing a report? Request" raises a help desk
-- ticket in a fifth queue, Reports. Its handling code helpdesk.reports.handle is the organisation
-- admin's by default (and theirs to assign); a Reports ticket is read by its requester and that
-- queue's handlers only, never by another queue's. Red first: before 00263 the queue does not exist.
-- Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set uRep '''00000000-0000-7000-8000-000000027301'''
\set uIt '''00000000-0000-7000-8000-000000027302'''
\set uAsk '''00000000-0000-7000-8000-000000027303'''

SELECT pg_temp.assert_eq((SELECT concat_ws(' ', scope, delegation_policy, sensitive::text) FROM app.permission_codes WHERE code = 'helpdesk.reports.handle'),
  'tenant admin_assignable false', 'a handling code for the Reports queue');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key, grant_kind) FROM app.default_role_permissions WHERE permission_code = 'helpdesk.reports.handle'),
  'org_admin:may_assign,org_admin:use', 'the organisation admin handles and assigns it');
-- A new company's organisation admin gets it with the default roles (db/tests/25_tenant_creation.sql).

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uRep, :A, 'hd-rep@tenant-a.example', 'Reports desk', 'active'),
  (:uIt, :A, 'hd-rit@tenant-a.example', 'IT desk', 'active'),
  (:uAsk, :A, 'hd-ask@tenant-a.example', 'Asker', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-000000027311', :A, 'hd_rep_test', 'Reports desk', false, false),
  ('00000000-0000-7000-8000-000000027312', :A, 'hd_rit_test', 'IT desk', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-000000027311', 'helpdesk.reports.handle', 'use'),
  (:A, '00000000-0000-7000-8000-000000027312', 'helpdesk.it.handle', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000027321', :A, :uRep, '00000000-0000-7000-8000-000000027311', true, :uRep),
  ('00000000-0000-7000-8000-000000027322', :A, :uIt, '00000000-0000-7000-8000-000000027312', true, :uRep);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uRep, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uIt, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uAsk, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set rep '''1111111111111111111111111111111111111111111111111111111111111111'''
\set it '''2222222222222222222222222222222222222222222222222222222222222222'''
\set ask '''3333333333333333333333333333333333333333333333333333333333333333'''

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

-- Anyone signed in raises a Reports ticket.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ask, $q$INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'reports', 'normal', 'Report request: overtime by month', 'Hours over the shift, by person and month') RETURNING category$q$),
  'reports', 'a ticket in the Reports queue');
-- Its handlers read it; another queue's do not; the requester does.
SELECT pg_temp.assert_eq(pg_temp.as_app(:rep, $q$SELECT count(*)::text FROM helpdesk_tickets WHERE category = 'reports'$q$), '1', 'the Reports queue''s handler reads it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$SELECT count(*)::text FROM helpdesk_tickets WHERE category = 'reports'$q$), '0', 'an IT handler does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ask, $q$SELECT count(*)::text FROM helpdesk_tickets WHERE category = 'reports'$q$), '1', 'the requester reads their own');
-- An unknown queue is still refused.
SELECT pg_temp.assert_eq(pg_temp.as_app(:ask, $q$INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'legal', 'normal', 'Contract question', 'A question about my contract') RETURNING 1$q$),
  'error 23514', 'only the five queues');
