-- Migration 00262 (UX-E-415; D-79): report favourites. Each reports.view holder stars reports for
-- themselves only: the row is theirs (the database sets the user), nobody else in the company reads
-- or changes it, another company sees nothing, and only the known report keys are accepted. Red
-- first: before 00262 the table does not exist. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set uOwn '''00000000-0000-7000-8000-000000027201'''
\set uPeer '''00000000-0000-7000-8000-000000027202'''
\set uPlain '''00000000-0000-7000-8000-000000027203'''
\set rRep '''00000000-0000-7000-8000-000000027211'''
\set rB '''00000000-0000-7000-8000-000000027212'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uOwn, :A, 'fav-owner@tenant-a.example', 'Farah Owner', 'active'),
  (:uPeer, :A, 'fav-peer@tenant-a.example', 'Pavan Peer', 'active'),
  (:uPlain, :A, 'fav-plain@tenant-a.example', 'Pia Plain', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  (:rRep, :A, 'fav_reports_test', 'Favourite reports test', false, false),
  (:rB, :B, 'fav_reports_b_test', 'Tenant B reports test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, :rRep, 'reports.view', 'use'), (:B, :rB, 'reports.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-000000027221', :A, :uOwn, :rRep, true, :uOwn),
  ('00000000-0000-7000-8000-000000027222', :A, :uPeer, :rRep, true, :uOwn),
  ('00000000-0000-7000-8000-000000027223', :B, '00000000-0000-7000-8000-0000000000b1', :rB, true, '00000000-0000-7000-8000-0000000000b1');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uOwn, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPeer, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPlain, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:B, '00000000-0000-7000-8000-0000000000b1', sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set own '''1111111111111111111111111111111111111111111111111111111111111111'''
\set peer '''2222222222222222222222222222222222222222222222222222222222222222'''
\set plain '''3333333333333333333333333333333333333333333333333333333333333333'''
\set bT '''4444444444444444444444444444444444444444444444444444444444444444'''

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

-- 1. The owner stars two reports; the database sets the user.
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$INSERT INTO report_favourites (tenant_id, report_key) VALUES ('00000000-0000-7000-8000-00000000000a', 'headcount') RETURNING user_id::text$q$),
  '00000000-0000-7000-8000-000000027201', 'a favourite is the caller''s own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$INSERT INTO report_favourites (tenant_id, report_key) VALUES ('00000000-0000-7000-8000-00000000000a', 'leave') RETURNING 1$q$),
  '1', 'a second report');
-- 2. Nobody names another user: the column is not granted.
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, $q$INSERT INTO report_favourites (tenant_id, user_id, report_key) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-000000027201', 'assets') RETURNING 1$q$),
  'error 42501', 'nobody stars a report for someone else');
-- 3. A peer with reports.view sees none of them and removes none of them.
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, $q$SELECT count(*)::text FROM report_favourites$q$), '0', 'a peer reads none of another''s favourites');
SELECT pg_temp.assert_eq(pg_temp.as_app(:peer, $q$WITH d AS (DELETE FROM report_favourites RETURNING 1) SELECT count(*)::text FROM d$q$), '0', 'and deletes none');
-- 4. The owner reads and removes their own.
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$SELECT string_agg(report_key, ',' ORDER BY report_key) FROM report_favourites$q$), 'headcount,leave', 'the owner reads their own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$WITH d AS (DELETE FROM report_favourites WHERE report_key = 'leave' RETURNING 1) SELECT count(*)::text FROM d$q$), '1', 'and removes one');
-- 5. Starring twice is refused by the key (the API answers it as no change).
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$INSERT INTO report_favourites (tenant_id, report_key) VALUES ('00000000-0000-7000-8000-00000000000a', 'headcount') RETURNING 1$q$),
  'error 23505', 'one star a report');
-- 6. Only the known reports.
SELECT pg_temp.assert_eq(pg_temp.as_app(:own, $q$INSERT INTO report_favourites (tenant_id, report_key) VALUES ('00000000-0000-7000-8000-00000000000a', 'salaries') RETURNING 1$q$),
  'error 23514', 'an unknown report is refused');
-- 7. Without reports.view: no star and nothing read.
SELECT pg_temp.assert_eq(pg_temp.as_app(:plain, $q$INSERT INTO report_favourites (tenant_id, report_key) VALUES ('00000000-0000-7000-8000-00000000000a', 'headcount') RETURNING 1$q$),
  'error 42501', 'no star without reports.view');
-- 8. Another company sees nothing and cannot write into company A.
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM report_favourites$q$), '0', 'another company reads nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$INSERT INTO report_favourites (tenant_id, report_key) VALUES ('00000000-0000-7000-8000-00000000000a', 'headcount') RETURNING 1$q$),
  'error 42501', 'nor writes into another company');
-- 9. The table is reachable only through acube_app's grants.
SELECT pg_temp.assert_eq(concat_ws(' ', has_table_privilege('acube_app', 'report_favourites', 'SELECT'), has_table_privilege('acube_app', 'report_favourites', 'UPDATE'),
                                        has_table_privilege('acube_platform', 'report_favourites', 'SELECT')),
  't f f', 'read, insert and delete only; never updated; not the platform''s');
