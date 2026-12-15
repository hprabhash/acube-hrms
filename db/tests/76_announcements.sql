-- Migration 00051 (IMP-115, HR-013): announcements. Only an all-branch holder of
-- announcements.manage writes; a post is a draft, scheduled (published once its time passes),
-- published or archived (and restored to where it was); a published post's content never
-- changes; managers read every post, others the published ones addressed to everyone, their
-- branch or their department; a user records only their own read of such a post, once; the
-- audience size is for managers. Red first: before 00051 none of this exists. Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set eng '''00000000-0000-7000-8000-0000000000a3'''
\set cbe '''00000000-0000-7000-8000-0000000016b1'''
\set fin '''00000000-0000-7000-8000-0000000016b2'''
\set uHr '''00000000-0000-7000-8000-0000000016a1'''
\set uLim '''00000000-0000-7000-8000-0000000016a2'''
\set uNoEmp '''00000000-0000-7000-8000-0000000016a3'''
\set uCbe '''00000000-0000-7000-8000-0000000016a4'''

-- The permission (rule 1) and the audit names (rule 6).
SELECT pg_temp.assert_eq((SELECT scope || ' ' || delegation_policy || ' ' || sensitive FROM app.permission_codes WHERE code = 'announcements.manage'),
  'tenant admin_assignable false', 'announcements.manage: tenant, admin-assignable, not sensitive');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',' ORDER BY role_key) FROM app.default_role_permissions WHERE permission_code = 'announcements.manage'),
  'hr:use,org_admin:may_assign', 'hr uses it; org_admin may assign it');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'announcement.%'),
  'announcement.archived,announcement.created,announcement.pinned,announcement.published,announcement.read,announcement.restored,announcement.unpinned,announcement.updated',
  'every write is audited');

INSERT INTO branches (id, tenant_id, code, name) VALUES (:cbe, :A, 'CBE', 'Coimbatore');
INSERT INTO departments (id, tenant_id, name) VALUES (:fin, :A, 'Finance');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'ann-hr@tenant-a.example', 'HR', 'active'),
  (:uLim, :A, 'ann-lim@tenant-a.example', 'Branch HR', 'active'),
  (:uNoEmp, :A, 'ann-noemp@tenant-a.example', 'No employee', 'active'),
  (:uCbe, :A, 'ann-cbe@tenant-a.example', 'Coimbatore person', 'active');
INSERT INTO users (id, tenant_id, email, display_name, status, disabled_at) VALUES
  ('00000000-0000-7000-8000-0000000016a5', :A, 'ann-off@tenant-a.example', 'Disabled', 'disabled', now());
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  ('00000000-0000-7000-8000-0000000016c1', :A, :uCbe, 'ATS-000160', 'Cee', 'Bee', '2025-01-06', 'active'),
  ('00000000-0000-7000-8000-0000000016c2', :A, '00000000-0000-7000-8000-0000000016a5', 'ATS-000161', 'Off', 'Line', '2025-01-06', 'active');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :asha, '2026-01-05', :hq, :eng, '00000000-0000-7000-8000-0000000000a4'),
  (:A, '00000000-0000-7000-8000-0000000016c1', '2025-01-06', :cbe, :fin, '00000000-0000-7000-8000-0000000000a4'),
  (:A, '00000000-0000-7000-8000-0000000016c2', '2025-01-06', :hq, :eng, '00000000-0000-7000-8000-0000000000a4');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000016d1', :A, 'ann_test', 'Announcements test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000016d1', 'announcements.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000016e1', :A, :uHr, '00000000-0000-7000-8000-0000000016d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000016e2', :A, :uLim, '00000000-0000-7000-8000-0000000016d1', false, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000016e2', :hq);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uLim, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uNoEmp, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uCbe, sha256(convert_to(repeat('8', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

CREATE FUNCTION pg_temp.as_app(tok text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set asha_tok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set hr '''5555555555555555555555555555555555555555555555555555555555555555'''
\set lim '''6666666666666666666666666666666666666666666666666666666666666666'''
\set noemp '''7777777777777777777777777777777777777777777777777777777777777777'''
\set cbeTok '''8888888888888888888888888888888888888888888888888888888888888888'''
\set other '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

-- Writing (rule 2). (id, title, kind, branch, department, status, publish_at)
\set post '$q$INSERT INTO announcements (id, tenant_id, title, body, audience_kind, branch_id, department_id, status, publish_at) VALUES (%L, ''00000000-0000-7000-8000-00000000000a'', %L, ''Body text'', %L, %s, %s, %L, %s) RETURNING status || '' '' || (published_at IS NOT NULL) || '' '' || version$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f1', 'Holiday calendar', 'all', 'NULL', 'NULL', 'published', 'NULL')),
  'published true 1', 'HR publishes to everyone, stamped now');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f2', 'Power maintenance', 'all', 'NULL', 'NULL', 'scheduled', quote_literal(now() + interval '1 day'))),
  'scheduled false 1', 'HR schedules a post');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f3', 'Coimbatore draft', 'branch', quote_literal(:cbe), 'NULL', 'draft', 'NULL')),
  'draft false 1', 'HR keeps a draft for a branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f4', 'Engineering news', 'department', 'NULL', quote_literal(:eng), 'published', 'NULL')),
  'published true 1', 'to a department');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f5', 'Head office news', 'branch', quote_literal(:hq), 'NULL', 'published', 'NULL')),
  'published true 1', 'to a branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f6', 'Coimbatore news', 'branch', quote_literal(:cbe), 'NULL', 'published', 'NULL')),
  'published true 1', 'to another branch');
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT created_by::text || ' ' || updated_by::text, ',') FROM announcements),
  '00000000-0000-7000-8000-0000000016a1 00000000-0000-7000-8000-0000000016a1', 'who wrote it is stamped');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f9', 'Late', 'all', 'NULL', 'NULL', 'scheduled', quote_literal(now() - interval '1 minute'))),
  'error 23514', 'a schedule in the past');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f9', 'No time', 'all', 'NULL', 'NULL', 'scheduled', 'NULL')),
  'error 23514', 'a schedule without a time');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f9', 'Archived', 'all', 'NULL', 'NULL', 'archived', 'NULL')),
  'error 23514', 'a post does not start archived');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f9', 'No branch', 'branch', 'NULL', 'NULL', 'draft', 'NULL')),
  'error 23514', 'a branch audience names the branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f9', 'Both', 'all', quote_literal(:hq), 'NULL', 'draft', 'NULL')),
  'error 23514', 'everyone names no branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f9', 'Foreign', 'branch', quote_literal('00000000-0000-7000-8000-0000000000b2'), 'NULL', 'draft', 'NULL')),
  'error 23503', 'not another company''s branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f9', '', 'all', 'NULL', 'NULL', 'draft', 'NULL')),
  'error 23514', 'a title');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:post, '00000000-0000-7000-8000-0000000016f9', repeat('t', 121), 'all', 'NULL', 'NULL', 'draft', 'NULL')),
  'error 23514', 'at most 120 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$INSERT INTO announcements (tenant_id, title, body, audience_kind, status) VALUES ('00000000-0000-7000-8000-00000000000a', 'Long', repeat('b', 5001), 'all', 'draft') RETURNING 'x'$q$),
  'error 23514', 'a body of at most 5000 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:post, '00000000-0000-7000-8000-0000000016f9', 'Branch HR', 'branch', quote_literal(:hq), 'NULL', 'draft', 'NULL')),
  'error 42501', 'a branch-limited grant does not write');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:post, '00000000-0000-7000-8000-0000000016f9', 'Mine', 'all', 'NULL', 'NULL', 'draft', 'NULL')),
  'error 42501', 'an employee does not write');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$INSERT INTO announcements (tenant_id, title, body, audience_kind, status, created_by) VALUES ('00000000-0000-7000-8000-00000000000a', 'T', 'B', 'all', 'draft', '00000000-0000-7000-8000-0000000000a1') RETURNING 'x'$q$),
  'error 42501', 'the author is not typed in');

-- Reading (rule 4).
\set titles '$q$SELECT coalesce(string_agg(title, '','' ORDER BY title), ''none'') FROM announcements$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :titles),
  'Coimbatore draft,Coimbatore news,Engineering news,Head office news,Holiday calendar,Power maintenance', 'managers read every post');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, :titles), 'Engineering news,Head office news,Holiday calendar', 'Asha: everyone, her branch and her department, published');
SELECT pg_temp.assert_eq(pg_temp.as_app(:cbeTok, :titles), 'Coimbatore news,Holiday calendar', 'Coimbatore: everyone and the branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:noemp, :titles), 'Holiday calendar', 'no employee record: everyone only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, :titles), 'Holiday calendar', 'a branch-limited grant reads as an employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :titles), 'none', 'another company reads none');
-- A scheduled post is published once its time has passed (the owner moves the clock).
SELECT pg_temp.assert_eq(app.announcement_state('scheduled', now() + interval '1 minute'), 'scheduled', 'scheduled until its time');
SELECT pg_temp.assert_eq(app.announcement_state('scheduled', now() - interval '1 minute'), 'published', 'published after it');
SELECT pg_temp.assert_eq(app.announcement_state('draft', NULL), 'draft', 'a draft stays a draft');
UPDATE announcements SET publish_at = now() - interval '1 hour' WHERE id = '00000000-0000-7000-8000-0000000016f2';
SELECT pg_temp.assert_eq(pg_temp.as_app(:noemp, :titles), 'Holiday calendar,Power maintenance', 'the scheduled post shows once its time passes');

-- Changing (rule 2).
\set upd '$q$UPDATE announcements SET %s WHERE id = %L RETURNING status || '' '' || version$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$title = 'Coimbatore plan', body = 'Draft body'$s$, '00000000-0000-7000-8000-0000000016f3')), 'draft 2', 'a draft is edited; its version counts');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$title = 'Changed'$s$, '00000000-0000-7000-8000-0000000016f1')), 'error 23514', 'a published post''s title is frozen');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$body = 'Changed'$s$, '00000000-0000-7000-8000-0000000016f2')), 'error 23514', 'so is one whose schedule has passed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$status = 'draft'$s$, '00000000-0000-7000-8000-0000000016f2')), 'error 23514', 'which is not unpublished');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$status = 'scheduled', publish_at = now() - interval '1 day'$s$, '00000000-0000-7000-8000-0000000016f3')),
  'error 23514', 'a schedule in the past');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$status = 'scheduled', publish_at = now() + interval '2 days'$s$, '00000000-0000-7000-8000-0000000016f3')),
  'scheduled 3', 'a draft is scheduled');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$status = 'draft'$s$, '00000000-0000-7000-8000-0000000016f3')), 'draft 4', 'and back to a draft');
SELECT pg_temp.assert_eq((SELECT publish_at IS NULL FROM announcements WHERE id = '00000000-0000-7000-8000-0000000016f3'), true, 'without its time');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$pinned = true$s$, '00000000-0000-7000-8000-0000000016f1')), 'published 2', 'a published post is pinned');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:upd, $s$pinned = false$s$, '00000000-0000-7000-8000-0000000016f1')), 'ok', 'an employee changes nothing');
SELECT pg_temp.assert_eq((SELECT pinned FROM announcements WHERE id = '00000000-0000-7000-8000-0000000016f1'), true, 'still pinned');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format(:upd, $s$pinned = false$s$, '00000000-0000-7000-8000-0000000016f1')), 'ok', 'nor does a branch-limited grant');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE announcements SET version = 9 RETURNING 'x'$q$), 'error 42501', 'the version is not typed in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE announcements SET published_at = now() RETURNING 'x'$q$), 'error 42501', 'nor the publication time');
-- Archive and restore.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$status = 'archived'$s$, '00000000-0000-7000-8000-0000000016f1')), 'archived 3', 'HR archives a post');
SELECT pg_temp.assert_eq((SELECT archived_from || ' ' || (archived_at IS NOT NULL) FROM announcements WHERE id = '00000000-0000-7000-8000-0000000016f1'), 'published true', 'remembering where it was');
SELECT pg_temp.assert_eq(pg_temp.as_app(:noemp, :titles), 'Power maintenance', 'an archived post is not read');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$pinned = false$s$, '00000000-0000-7000-8000-0000000016f1')), 'error 23514', 'an archived post is not unpinned');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$status = 'draft'$s$, '00000000-0000-7000-8000-0000000016f1')), 'error 23514', 'it goes back only where it was');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$status = 'published'$s$, '00000000-0000-7000-8000-0000000016f1')), 'published 4', 'restored');
SELECT pg_temp.assert_eq(pg_temp.as_app(:noemp, :titles), 'Holiday calendar,Power maintenance', 'and read again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$status = 'archived'$s$, '00000000-0000-7000-8000-0000000016f2')), 'archived 3', 'a passed schedule is archived as published');
SELECT pg_temp.assert_eq((SELECT archived_from || ' ' || (published_at = publish_at) FROM announcements WHERE id = '00000000-0000-7000-8000-0000000016f2'), 'published true', 'published at its time');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$status = 'published'$s$, '00000000-0000-7000-8000-0000000016f3')), 'published 5', 'a draft is published');
SELECT pg_temp.assert_eq((SELECT published_at > now() - interval '1 minute' FROM announcements WHERE id = '00000000-0000-7000-8000-0000000016f3'), true, 'stamped now');
SELECT pg_temp.assert_fails($q$DELETE FROM announcements$q$, 'P0001', 'posts are never deleted');

-- Reads (rule 3).
\set rd '$q$INSERT INTO announcement_reads (tenant_id, announcement_id, user_id) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L) RETURNING ''read''$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:rd, '00000000-0000-7000-8000-0000000016f4', :ashaUser)), 'read', 'Asha reads her department''s post');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:rd, '00000000-0000-7000-8000-0000000016f4', :ashaUser)), 'error 23505', 'once');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:rd, '00000000-0000-7000-8000-0000000016f6', :ashaUser)), 'error 42501', 'not another branch''s post');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:rd, '00000000-0000-7000-8000-0000000016f2', :ashaUser)), 'error 42501', 'not an archived one');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:rd, '00000000-0000-7000-8000-0000000016f1', :uNoEmp)), 'error 42501', 'not for someone else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:noemp, format(:rd, '00000000-0000-7000-8000-0000000016f1', :uNoEmp)), 'read', 'everyone''s post is read by anyone');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:rd, '00000000-0000-7000-8000-0000000016f6', :uHr)), 'error 42501', 'a manager reads only what is addressed to them');
UPDATE announcements SET status = 'draft', published_at = NULL WHERE id = '00000000-0000-7000-8000-0000000016f5';
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:rd, '00000000-0000-7000-8000-0000000016f5', :ashaUser)), 'error 42501', 'not a draft');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$INSERT INTO announcement_reads (tenant_id, announcement_id, user_id, read_at) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000016f1', '00000000-0000-7000-8000-0000000000a1', now() - interval '1 day') RETURNING 'x'$q$),
  'error 42501', 'the time is not typed in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$SELECT count(*)::text FROM announcement_reads$q$), '1', 'Asha reads her own reads');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT count(*)::text FROM announcement_reads$q$), '2', 'managers read every read');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, $q$SELECT count(*)::text FROM announcement_reads$q$), '0', 'another company none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, $q$DELETE FROM announcement_reads RETURNING 'x'$q$), 'error 42501', 'a read is not removed');
SELECT pg_temp.assert_fails($q$UPDATE announcement_reads SET read_at = now()$q$, 'P0001', 'nor changed');

-- The audience size (rule 5): active users addressed now.
\set size '$q$SELECT coalesce(app.announcement_audience_size(%L)::text, ''null'')$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:size, '00000000-0000-7000-8000-0000000016f1')),
  (SELECT count(*)::text FROM users WHERE tenant_id = :A AND status = 'active'), 'everyone: every active user');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:size, '00000000-0000-7000-8000-0000000016f4')), '1', 'a department: Asha (the disabled user is not counted)');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:size, '00000000-0000-7000-8000-0000000016f6')), '1', 'a branch: the Coimbatore person');
SELECT pg_temp.assert_eq(pg_temp.as_app(:asha_tok, format(:size, '00000000-0000-7000-8000-0000000016f4')), 'null', 'for managers only');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format(:size, '00000000-0000-7000-8000-0000000016f4')), 'null', 'not across companies');
