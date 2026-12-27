-- Migration 00053 (IMP-117, HELP-001): the help desk. Any signed-in user raises a ticket to IT,
-- HR, Payroll or Facilities and reads their own; a queue's handlers (helpdesk.<queue>.handle,
-- covering the requester's branch) read and work its tickets, never their own; HR and Payroll
-- tickets stay between the requester and that queue's handlers. Numbers HD-{yyyy}-{nnnn} come
-- from a per-company yearly sequence. The guard (fired first) and the checks keep every
-- transition and who may make it (BR-HELP-001, provisional); a resolved ticket past the reopen
-- window reads as closed. Messages and the event log are append-only for the application.
-- Settings default to the provisional targets. Red first: before 00053 none of this exists.
-- Synthetic data.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set hq '''00000000-0000-7000-8000-0000000000a2'''
\set cbe '''00000000-0000-7000-8000-0000000020b1'''
\set uIt '''00000000-0000-7000-8000-0000000020a1'''
\set uIt2 '''00000000-0000-7000-8000-0000000020a2'''
\set uHr '''00000000-0000-7000-8000-0000000020a3'''
\set uPay '''00000000-0000-7000-8000-0000000020a4'''
\set uLim '''00000000-0000-7000-8000-0000000020a5'''
\set uNoEmp '''00000000-0000-7000-8000-0000000020a6'''
\set uSet '''00000000-0000-7000-8000-0000000020a7'''

-- The permissions (rule 1) and the audit names (rule 9).
SELECT pg_temp.assert_eq((SELECT string_agg(code || ' ' || scope || ' ' || delegation_policy || ' ' || sensitive, ',' ORDER BY code) FROM app.permission_codes WHERE code LIKE 'helpdesk.%'),
  'helpdesk.facilities.handle tenant admin_assignable false,helpdesk.hr.handle tenant admin_assignable true,helpdesk.it.handle tenant admin_assignable false,helpdesk.payroll.handle tenant admin_assignable true,helpdesk.reports.handle tenant admin_assignable false',
  -- 00263 (UX-E-414, D-81) adds the Reports queue's code.
  'one handling code per queue; HR and Payroll are sensitive');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || permission_code || ':' || grant_kind, ',' ORDER BY role_key, permission_code, grant_kind) FROM app.default_role_permissions WHERE permission_code LIKE 'helpdesk.%'), -- 00263: grant_kind orders a role's two rights on one code
  'hr:helpdesk.hr.handle:use,it_admin:helpdesk.facilities.handle:use,it_admin:helpdesk.it.handle:use,org_admin:helpdesk.facilities.handle:may_assign,org_admin:helpdesk.hr.handle:may_assign,org_admin:helpdesk.it.handle:may_assign,org_admin:helpdesk.payroll.handle:may_assign,org_admin:helpdesk.reports.handle:may_assign,org_admin:helpdesk.reports.handle:use,payroll:helpdesk.payroll.handle:use', -- 00263: the Reports queue
  'IT admins handle IT and Facilities, HR handles HR, payroll handles Payroll; org_admin may assign each');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action LIKE 'helpdesk.%'),
  -- 00222 (Z-44a): helpdesk.note_added and helpdesk.ticket_rated; 00223 (Z-44b): helpdesk.attachment_added.
  'helpdesk.attachment_added,helpdesk.note_added,helpdesk.question_asked,helpdesk.reply_added,helpdesk.settings_updated,helpdesk.ticket_assigned,helpdesk.ticket_closed,helpdesk.ticket_raised,helpdesk.ticket_rated,helpdesk.ticket_reopened,helpdesk.ticket_resolved,helpdesk.ticket_taken_over',
  'every write is audited');
-- The provisional defaults (BR-HELP-001), while the company has saved none.
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', urgent_hours, high_hours, normal_hours, low_hours, reopen_days, due_soon_percent, version) FROM app.helpdesk_policy(:A)),
  '4 8 24 72 7 85 0', 'the default targets, reopen window and due-soon threshold');

INSERT INTO branches (id, tenant_id, code, name) VALUES (:cbe, :A, 'CBE', 'Coimbatore');
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id) VALUES
  (:A, :asha, '2026-01-05', :hq, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4');
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uIt, :A, 'hd-it@tenant-a.example', 'IT one', 'active'),
  (:uIt2, :A, 'hd-it2@tenant-a.example', 'IT two', 'active'),
  (:uHr, :A, 'hd-hr@tenant-a.example', 'HR', 'active'),
  (:uPay, :A, 'hd-pay@tenant-a.example', 'Payroll', 'active'),
  (:uLim, :A, 'hd-lim@tenant-a.example', 'Coimbatore IT', 'active'),
  (:uNoEmp, :A, 'hd-noemp@tenant-a.example', 'No employee', 'active'),
  (:uSet, :A, 'hd-set@tenant-a.example', 'Settings', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000020d1', :A, 'hd_it', 'IT desk', false, false),
  ('00000000-0000-7000-8000-0000000020d2', :A, 'hd_hr', 'HR desk', false, false),
  ('00000000-0000-7000-8000-0000000020d3', :A, 'hd_pay', 'Payroll desk', false, false),
  ('00000000-0000-7000-8000-0000000020d4', :A, 'hd_set', 'Settings', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000020d1', 'helpdesk.it.handle', 'use'),
  (:A, '00000000-0000-7000-8000-0000000020d1', 'helpdesk.facilities.handle', 'use'),
  (:A, '00000000-0000-7000-8000-0000000020d2', 'helpdesk.hr.handle', 'use'),
  (:A, '00000000-0000-7000-8000-0000000020d3', 'helpdesk.payroll.handle', 'use'),
  (:A, '00000000-0000-7000-8000-0000000020d4', 'organization.settings.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000020e1', :A, :uIt, '00000000-0000-7000-8000-0000000020d1', true, :uIt),
  ('00000000-0000-7000-8000-0000000020e2', :A, :uIt2, '00000000-0000-7000-8000-0000000020d1', true, :uIt),
  ('00000000-0000-7000-8000-0000000020e3', :A, :uHr, '00000000-0000-7000-8000-0000000020d2', true, :uIt),
  ('00000000-0000-7000-8000-0000000020e4', :A, :uPay, '00000000-0000-7000-8000-0000000020d3', true, :uIt),
  ('00000000-0000-7000-8000-0000000020e5', :A, :uLim, '00000000-0000-7000-8000-0000000020d1', false, :uIt),
  ('00000000-0000-7000-8000-0000000020e6', :A, :uSet, '00000000-0000-7000-8000-0000000020d4', true, :uIt);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000020e5', :cbe);
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uIt, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uIt2, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uHr, sha256(convert_to(repeat('3', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uPay, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uLim, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uNoEmp, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uSet, sha256(convert_to(repeat('7', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');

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
-- Two statements in one transaction: a message, then the ticket change it goes with.
CREATE FUNCTION pg_temp.as_app2(tok text, first text, query text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  EXECUTE first;
  EXECUTE query INTO v;
  RESET ROLE;
  RETURN coalesce(v, 'ok');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;
\set ashaTok '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set it '''1111111111111111111111111111111111111111111111111111111111111111'''
\set it2 '''2222222222222222222222222222222222222222222222222222222222222222'''
\set hr '''3333333333333333333333333333333333333333333333333333333333333333'''
\set pay '''4444444444444444444444444444444444444444444444444444444444444444'''
\set lim '''5555555555555555555555555555555555555555555555555555555555555555'''
\set noemp '''6666666666666666666666666666666666666666666666666666666666666666'''
\set setTok '''7777777777777777777777777777777777777777777777777777777777777777'''
\set other '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''
\set yr '(SELECT extract(year FROM now() AT TIME ZONE timezone)::int FROM tenants WHERE id = ''00000000-0000-7000-8000-00000000000a'')'

-- Raising (rules 2 and 3).
\set raise '$q$INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, %L, ''What happened and since when.'') RETURNING id$q$'
SELECT pg_temp.as_app(:ashaTok, format(:raise, 'it', 'high', 'VPN disconnects every 20 minutes')) AS t1 \gset
SELECT pg_temp.as_app(:ashaTok, format(:raise, 'it', 'normal', 'Monitor flickering')) AS t2 \gset
SELECT pg_temp.as_app(:ashaTok, format(:raise, 'hr', 'low', 'Update permanent address')) AS t3 \gset
SELECT pg_temp.as_app(:noemp, format(:raise, 'facilities', 'urgent', 'Access card not working')) AS t4 \gset
SELECT pg_temp.as_app(:it, format(:raise, 'it', 'normal', 'My own laptop is slow')) AS t5 \gset
SELECT pg_temp.assert_eq((SELECT string_agg(ticket_number, ',' ORDER BY ticket_number) FROM helpdesk_tickets),
  (SELECT string_agg('HD-' || y || '-' || n, ',') FROM (SELECT :yr AS y) x, unnest(ARRAY['0001', '0002', '0003', '0004', '0005']) n),
  'numbered HD-{yyyy}-{nnnn} in order, per company and year');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', status, requester_user_id = :ashaUser, requester_employee_id = :asha, branch_id = :hq, assignee_user_id IS NULL, version, reopened_count)
  FROM helpdesk_tickets WHERE id = :'t1'), 'open t t t t 1 0', 'it starts open, unassigned, with the requester and their employee and branch stamped');
SELECT pg_temp.assert_eq((SELECT (requester_employee_id IS NULL AND branch_id IS NULL)::text FROM helpdesk_tickets WHERE id = :'t4'), 'true', 'a user with no employee record raises a ticket too');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:raise, 'it', 'normal', 'Hi')), 'error 23514', 'a subject of at least 3 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:raise, 'it', 'normal', repeat('s', 151))), 'error 23514', 'and at most 150');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:raise, 'legal', 'normal', 'Contract question')), 'error 23514', 'a known category');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:raise, 'it', 'critical', 'Server down now')), 'error 23514', 'a known priority');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details) VALUES ('00000000-0000-7000-8000-00000000000a', 'it', 'low', 'Long details', repeat('d', 5001)) RETURNING id$q$),
  'error 23514', 'details of at most 5000 characters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details, status) VALUES ('00000000-0000-7000-8000-00000000000a', 'it', 'low', 'Starts waiting', 'x', 'waiting') RETURNING id$q$),
  'error 42501', 'the status is not typed in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details, requester_user_id) VALUES ('00000000-0000-7000-8000-00000000000a', 'it', 'low', 'For someone', 'x', '00000000-0000-7000-8000-0000000020a6') RETURNING id$q$),
  'error 42501', 'nor the requester');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details, ticket_number) VALUES ('00000000-0000-7000-8000-00000000000a', 'it', 'low', 'Numbered', 'x', 'HD-2026-9999') RETURNING id$q$),
  'error 42501', 'nor the number');
-- The owner may record history: the number follows the year the ticket was raised in.
INSERT INTO helpdesk_tickets (tenant_id, category, priority, subject, details, requester_user_id, created_at, updated_at)
  VALUES (:A, 'it', 'low', 'Last year''s ticket', 'x', :uNoEmp, '2025-06-01 10:00+05:30', '2025-06-01 10:00+05:30');
SELECT pg_temp.assert_eq((SELECT ticket_number FROM helpdesk_tickets WHERE subject = 'Last year''s ticket'), 'HD-2025-0001', 'each year starts at 0001');

-- Reading (rule 7): the requester and the queue's handlers covering the requester's branch.
\set subjects '$q$SELECT coalesce(string_agg(subject, '','' ORDER BY subject), ''none'') FROM helpdesk_tickets$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, :subjects), 'Monitor flickering,Update permanent address,VPN disconnects every 20 minutes', 'Asha reads her own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, :subjects), 'Access card not working,Last year''s ticket,Monitor flickering,My own laptop is slow,VPN disconnects every 20 minutes',
  'IT reads the IT and Facilities queues (and its own ticket), not HR''s');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :subjects), 'Update permanent address', 'HR reads only the HR queue');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, :subjects), 'none', 'payroll reads nothing of other queues');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, :subjects), 'none', 'a Coimbatore-only grant reads no head office ticket, nor one with no branch');
SELECT pg_temp.assert_eq(pg_temp.as_app(:noemp, :subjects), 'Access card not working,Last year''s ticket', 'a requester with no employee record reads their own');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :subjects), 'none', 'another company reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format('SELECT app.bound_user_handles_ticket(%L, %L)::text', 'it', :hq)), 'false', 'Asha handles nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:lim, format('SELECT app.bound_user_handles_ticket(%L, %L)::text', 'it', :cbe)), 'true', 'the Coimbatore grant handles Coimbatore''s IT tickets');

-- The lifecycle (rule 3).
\set upd '$q$UPDATE helpdesk_tickets SET %s WHERE id = %L RETURNING status || '' '' || version$q$'
\set msg '$q$INSERT INTO helpdesk_messages (tenant_id, ticket_id, kind, body) VALUES (''00000000-0000-7000-8000-00000000000a'', %L, %L, %L)$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, format('assignee_user_id = %L, status = ''in_progress''', :ashaUser), :'t1')), 'error 42501', 'the requester does not take their ticket');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, $s$status = 'in_progress'$s$, :'t1')), 'error 23514', 'in progress needs an assignee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, format('assignee_user_id = %L, status = ''in_progress''', :uIt), :'t1')), 'in_progress 2', 'IT assigns it to itself');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, format('assignee_user_id = %L', :uIt2), :'t1')), 'error 42501', 'not to someone else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it2, format(:upd, format('assignee_user_id = %L', :uIt2), :'t1')), 'in_progress 3', 'another handler takes it over');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it2, format(:upd, $s$status = 'waiting'$s$, :'t1')), 'error 23514', 'asking needs a question');
SELECT pg_temp.assert_eq(pg_temp.as_app2(:it2, format(:msg, :'t1', 'reply', 'Looking into it.'), format(:upd, $s$status = 'waiting'$s$, :'t1')), 'error 23514', 'a question, not a reply');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM helpdesk_messages), '0', 'nothing of the refused change was kept');
SELECT pg_temp.assert_eq(pg_temp.as_app2(:it2, format(:msg, :'t1', 'question', 'Which VPN client version?'), format(:upd, $s$status = 'waiting'$s$, :'t1')), 'waiting 4', 'IT asks the requester');
SELECT pg_temp.assert_eq((SELECT (first_response_at IS NOT NULL)::text FROM helpdesk_tickets WHERE id = :'t1'), 'true', 'the question is the first response');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, $s$status = 'in_progress'$s$, :'t1')), 'error 23514', 'the requester answers with a reply');
SELECT pg_temp.assert_eq(pg_temp.as_app2(:ashaTok, format(:msg, :'t1', 'reply', 'Version 5.2.'), format(:upd, $s$status = 'in_progress'$s$, :'t1')), 'in_progress 5', 'the reply moves it back to in progress');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:msg, :'t1', 'question', 'Is it fixed?')), 'error 42501', 'a requester does not ask questions');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:msg, :'t1', 'resolution', 'Fixed it myself')), 'error 42501', 'nor resolves');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:msg, :'t1', 'reply', 'Hello')), 'error 42501', 'another queue does not write');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, format(:msg, :'t1', 'reply', 'Hello')), 'error 42501', 'nor another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$INSERT INTO helpdesk_messages (tenant_id, ticket_id, kind, body, author_user_id) VALUES ('00000000-0000-7000-8000-00000000000a', (SELECT id FROM helpdesk_tickets LIMIT 1), 'reply', 'x', '00000000-0000-7000-8000-0000000020a1')$q$),
  'error 42501', 'the author is not typed in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:msg, :'t1', 'reply', '')), 'error 23514', 'a message says something');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, $s$status = 'resolved'$s$, :'t1')), 'error 23514', 'the requester does not resolve');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, $s$priority = 'urgent'$s$, :'t1')), 'error 42501', 'the priority is not changed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, $s$status = 'resolved'$s$, :'t1')), 'resolved 6', 'any handler of the queue resolves');
SELECT pg_temp.assert_eq((SELECT (resolved_at IS NOT NULL)::text FROM helpdesk_tickets WHERE id = :'t1'), 'true', 'resolved now');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:msg, :'t1', 'reply', 'Thanks')), 'error 23514', 'no messages on a resolved ticket');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, $s$status = 'open'$s$, :'t1')), 'open 7', 'the requester reopens within the window');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', resolved_at IS NULL, reopened_count, assignee_user_id = :uIt2) FROM helpdesk_tickets WHERE id = :'t1'), 't 1 t', 'counted; the assignee stays');
SELECT pg_temp.assert_eq(pg_temp.as_app2(:it2, format(:msg, :'t1', 'reply', 'Reinstalled the client.'), format(:upd, $s$status = 'in_progress'$s$, :'t1')), 'in_progress 8', 'a handler''s reply moves an open ticket on');
SELECT pg_temp.assert_eq(pg_temp.as_app2(:it2, format(:msg, :'t1', 'resolution', 'Client updated.'), format(:upd, $s$status = 'resolved'$s$, :'t1')), 'resolved 9', 'resolved with a note');
-- Past the window a resolved ticket reads as closed and no longer reopens (the owner moves the clock).
UPDATE helpdesk_tickets SET resolved_at = now() - interval '8 days' WHERE id = :'t1';
SELECT pg_temp.assert_eq((SELECT app.helpdesk_ticket_state(tenant_id, status, resolved_at) FROM helpdesk_tickets WHERE id = :'t1'), 'closed', 'auto-closed when read');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, $s$status = 'open'$s$, :'t1')), 'error 23514', 'not reopened after the window');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, $s$status = 'closed'$s$, :'t1')), 'error 23514', 'nor closed again');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, format('assignee_user_id = %L', :uIt), :'t1')), 'error 23514', 'nor taken');
-- A longer window in the settings brings it back.
INSERT INTO helpdesk_settings (tenant_id, urgent_hours, high_hours, normal_hours, low_hours, reopen_days, due_soon_percent, updated_by)
  VALUES (:A, 4, 8, 24, 72, 10, 85, :uSet);
SELECT pg_temp.assert_eq((SELECT app.helpdesk_ticket_state(tenant_id, status, resolved_at) FROM helpdesk_tickets WHERE id = :'t1'), 'resolved', 'the company''s reopen window applies');
UPDATE helpdesk_settings SET reopen_days = 7;

-- The requester closes; reopening a ticket closed while open.
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, $s$status = 'closed'$s$, :'t2')), 'error 23514', 'a handler does not close');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, $s$status = 'closed'$s$, :'t2')), 'closed 2', 'the requester closes an open ticket');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', closed_from, closed_at IS NOT NULL) FROM helpdesk_tickets WHERE id = :'t2'), 'open t', 'remembering it was open');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, $s$status = 'in_progress'$s$, :'t2')), 'error 23514', 'a handler reopening takes it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, format('status = ''in_progress'', assignee_user_id = %L', :uIt), :'t2')), 'in_progress 3', 'a handler reopens it to in progress');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, $s$status = 'closed'$s$, :'t2')), 'closed 4', 'closed again');
UPDATE helpdesk_tickets SET closed_at = now() - interval '8 days' WHERE id = :'t2';
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, $s$status = 'open'$s$, :'t2')), 'error 23514', 'not after the window');
-- HR's ticket: resolved by HR, closed by the requester, which does not reopen.
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, $s$status = 'resolved'$s$, :'t3')), 'ok', 'IT changes no HR ticket');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, $s$status = 'resolved'$s$, :'t3')), 'resolved 2', 'HR resolves an open ticket');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, $s$status = 'closed'$s$, :'t3')), 'closed 3', 'the requester closes a resolved ticket');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format(:upd, $s$status = 'open'$s$, :'t3')), 'error 23514', 'which stays closed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format(:upd, format('status = ''in_progress'', assignee_user_id = %L', :uHr), :'t3')), 'error 23514', 'for HR too');
-- A handler never handles their own ticket.
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, format('assignee_user_id = %L, status = ''in_progress''', :uIt), :'t5')), 'error 42501', 'IT does not take its own ticket');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:upd, $s$status = 'resolved'$s$, :'t5')), 'error 23514', 'nor resolve it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:msg, :'t5', 'question', 'Is it slow?')), 'error 42501', 'nor ask itself');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it2, format(:upd, format('assignee_user_id = %L, status = ''in_progress''', :uIt2), :'t5')), 'in_progress 2', 'a colleague takes it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$UPDATE helpdesk_tickets SET version = 9 RETURNING 'x'$q$), 'error 42501', 'the version is not typed in');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$UPDATE helpdesk_tickets SET resolved_at = now() RETURNING 'x'$q$), 'error 42501', 'nor the times');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$DELETE FROM helpdesk_tickets RETURNING 'x'$q$), 'error 42501', 'the application deletes no ticket');
SELECT pg_temp.assert_fails($q$DELETE FROM helpdesk_tickets$q$, 'P0001', 'tickets are never deleted');

-- Messages and the event log (rules 4 and 5).
\set bodies '$q$SELECT coalesce(string_agg(kind, '','' ORDER BY created_at, kind), ''none'') FROM helpdesk_messages$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, :bodies), 'question,reply,reply,resolution', 'the requester reads the thread');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, :bodies), 'none', 'another queue does not');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, :bodies), 'none', 'nor another company');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$UPDATE helpdesk_messages SET body = 'changed' RETURNING 'x'$q$), 'error 42501', 'a message is not changed');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, $q$DELETE FROM helpdesk_messages RETURNING 'x'$q$), 'error 42501', 'nor removed');
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(':', kind, from_status, to_status), ',' ORDER BY created_at, id) FROM helpdesk_ticket_events WHERE ticket_id = :'t1'),
  'raised:open,assigned,status:open:in_progress,taken_over,status:in_progress:waiting,status:waiting:in_progress,status:in_progress:resolved,status:resolved:open,status:open:in_progress,status:in_progress:resolved',
  'every change is logged');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM helpdesk_ticket_events WHERE ticket_id = :'t1' AND kind = 'taken_over' AND actor_user_id = :uIt2 AND assignee_user_id = :uIt2), '1', 'with who did it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, format('SELECT count(*)::text FROM helpdesk_ticket_events WHERE ticket_id = %L', :'t1')), '10', 'the requester reads the log');
SELECT pg_temp.assert_eq(pg_temp.as_app(:pay, 'SELECT count(*)::text FROM helpdesk_ticket_events'), '0', 'payroll reads none of it');
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, $q$INSERT INTO helpdesk_ticket_events (tenant_id, ticket_id, kind) SELECT tenant_id, id, 'raised' FROM helpdesk_tickets LIMIT 1 RETURNING 'x'$q$), 'error 42501', 'the log is written by the database only');

-- Settings (rule 6).
\set setq '$q$UPDATE helpdesk_settings SET %s RETURNING concat_ws('' '', urgent_hours, reopen_days, version, updated_by = ''00000000-0000-7000-8000-0000000020a7'')$q$'
SELECT pg_temp.assert_eq(pg_temp.as_app(:it, format(:setq, 'urgent_hours = 2')), 'ok', 'a handler does not change the settings');
SELECT pg_temp.assert_eq(pg_temp.as_app(:setTok, format(:setq, 'urgent_hours = 2')), '2 7 2 t', 'a settings manager does, stamped and versioned');
SELECT pg_temp.assert_eq(pg_temp.as_app(:setTok, format(:setq, 'reopen_days = 0')), 'error 23514', 'a reopen window of a day or more');
SELECT pg_temp.assert_eq(pg_temp.as_app(:setTok, format(:setq, 'low_hours = 721')), 'error 23514', 'targets of at most 720 hours');
SELECT pg_temp.assert_eq(pg_temp.as_app(:setTok, format(:setq, 'due_soon_percent = 101')), 'error 23514', 'a due-soon threshold up to 100%');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaTok, 'SELECT concat_ws('' '', urgent_hours, version) FROM app.helpdesk_policy(''00000000-0000-7000-8000-00000000000a'')'), '2 2', 'everyone reads the policy');
SELECT pg_temp.assert_eq(pg_temp.as_app(:other, 'SELECT concat_ws('' '', urgent_hours, version) FROM app.helpdesk_policy(''00000000-0000-7000-8000-00000000000a'')'), '4 0', 'not another company''s');
SELECT pg_temp.assert_fails($q$DELETE FROM helpdesk_settings$q$, 'P0001', 'settings are not deleted');
