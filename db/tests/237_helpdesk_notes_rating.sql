-- Migration 00222 (Z-44a, IMP-357; KL-109): internal notes are written and read by the ticket's
-- handlers only, never by the requester; the requester rates a resolved or closed ticket once,
-- from 1 to 5, through app.rate_ticket, and the requester and the handlers read the rating. Red
-- first: before 00222 a note is refused by the kind check and app.rate_ticket does not exist.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set uIt '''00000000-0000-7000-8000-000000023701'''
\set uOther '''00000000-0000-7000-8000-000000023702'''
\set open '''00000000-0000-7000-8000-000000023711'''
\set done '''00000000-0000-7000-8000-000000023712'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uIt, :A, 'n-it@tenant-a.example', 'IT', 'active'), (:uOther, :A, 'n-other@tenant-a.example', 'Other', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES ('00000000-0000-7000-8000-000000023720', :A, 'n_it', 'IT desk', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-000000023720', 'helpdesk.it.handle', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:A, :uIt, '00000000-0000-7000-8000-000000023720', true, :uIt);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :ashaUser, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uIt, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uOther, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
INSERT INTO helpdesk_tickets (id, tenant_id, category, priority, subject, details, requester_user_id, branch_id, status) VALUES
  (:open, :A, 'it', 'normal', 'Laptop', 'Slow', :ashaUser, :hq, 'open');
INSERT INTO helpdesk_tickets (id, tenant_id, category, priority, subject, details, requester_user_id, branch_id, status, resolved_at) VALUES
  (:done, :A, 'it', 'normal', 'Mouse', 'Broken', :ashaUser, :hq, 'resolved', now());

CREATE FUNCTION pg_temp.as_user(tok text, q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    SET LOCAL ROLE acube_app;
    PERFORM app.bind_session(tok);
    EXECUTE q INTO v;
  EXCEPTION WHEN OTHERS THEN v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.user_id', '', true);
  PERFORM set_config('app.session_id', '', true);
  RETURN v;
END
$$;
\set note '$q$INSERT INTO helpdesk_messages (tenant_id, ticket_id, kind, body) VALUES (app.current_tenant_id(), ''00000000-0000-7000-8000-000000023711'', ''note'', ''Ordered'') RETURNING kind$q$'
\set notes '$q$SELECT count(*)::text FROM helpdesk_messages WHERE kind = ''note''$q$'
\set ratings '$q$SELECT count(*)::text FROM helpdesk_ticket_ratings$q$'

BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('7', 64), :note), 'note', 'a handler adds an internal note');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('7', 64), :notes), '1', 'and reads it');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('6', 64), :notes), '0', 'the requester never reads a note');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('6', 64), :note), 'error 42501', 'nor writes one');
COMMIT;

\set rate '$q$SELECT app.rate_ticket(%L, %s, %L)$q$'
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('7', 64), format(:rate, :done, 4, 'Mine')), 'not_found', 'a handler does not rate');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('6', 64), format(:rate, :open, 4, NULL)), 'not_rateable', 'an open ticket is not rated');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('6', 64), format(:rate, :done, 6, NULL)), 'invalid', 'from 1 to 5');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('6', 64), format(:rate, :done, 4, '  Quick, thank you. ')), 'ok', 'the requester rates a resolved ticket');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('6', 64), format(:rate, :done, 2, NULL)), 'already_rated', 'once');
COMMIT;
SELECT pg_temp.assert_eq((SELECT score || ' ' || comment FROM helpdesk_ticket_ratings WHERE ticket_id = :done), '4 Quick, thank you.', 'the rating, its comment trimmed');
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('6', 64), :ratings), '1', 'the requester reads it');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('7', 64), :ratings), '1', 'the handlers read it');
COMMIT;
BEGIN;
SELECT pg_temp.assert_eq(pg_temp.as_user(repeat('8', 64), :ratings), '0', 'nobody else does');
COMMIT;

-- A rating is fixed, and the retention purge removes a rated ticket with its rating and notes.
SELECT pg_temp.assert_fails($$UPDATE helpdesk_ticket_ratings SET score = 1$$, 'P0001', 'a rating is never changed');
SELECT pg_temp.assert_fails($$DELETE FROM helpdesk_ticket_ratings$$, 'P0001', 'nor removed outside the purge');
SELECT pg_temp.assert_eq(app.delete_helpdesk_tickets(:A, ARRAY[:done, :open]::uuid[]), 2, 'the purge removes rated and noted tickets');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM helpdesk_ticket_ratings WHERE ticket_id = :done), 0, 'with the rating');
