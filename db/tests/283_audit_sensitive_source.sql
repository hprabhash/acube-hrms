-- Migration 00273 (owner decisions D-79, D-80 (4)): the audit log's sensitive mark, kept to the read
-- actions that may carry each kind; the session's client beside its address; settings changes with
-- before and after values; the result from the action; the day's sensitive views. Red first: before
-- 00273 none of it exists. Which reads are marked is tested through the API. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT string_agg(action || ':' || kind, ',' ORDER BY action) FROM app.sensitive_read_actions),
  'employee.aadhaar_viewed:aadhaar,employee.bank_accounts_viewed:bank,employee.pan_revealed:pan,employee_salary.ctc_review_viewed:salary,employee_salary.viewed:salary,file.download_link_issued:document,payroll_run.viewed:payslip',
  'the six kinds of D-80 (4), each on its read actions');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action = 'employee.aadhaar_viewed'), 1, 'Aadhaar reads are audited');
SELECT pg_temp.assert_eq(concat_ws(' ', has_column_privilege('acube_app', 'public.audit_events', 'sensitive', 'INSERT'), has_column_privilege('acube_app', 'public.audit_events', 'changes', 'INSERT'),
  has_column_privilege('acube_app', 'public.audit_events', 'client', 'INSERT')), 't t f', 'the app marks reads and gives changes; the client comes from the session only');
SELECT pg_temp.assert_eq((SELECT polpermissive FROM pg_policy WHERE polname = 'audit_sensitive_reads'), false, 'a restrictive policy keeps the mark to its read actions');
SELECT pg_temp.assert_eq(concat_ws(' ', app.audit_result('auth.sign_in_failed'), app.audit_result('auth.oidc_sign_in_failed'), app.audit_result('auth.sign_in_refused_exited'),
  app.audit_result('auth.sign_in_network_refused'), app.audit_result('auth.reauth_locked'), app.audit_result('loan.rejected'), app.audit_result('employee.updated'), app.audit_result('policy_setting.locked')),
  'failure failure failure failure failure success success success', 'a failed or refused attempt fails; a decision to reject or a lock is a success');
SELECT pg_temp.assert_eq((SELECT string_agg(a, ',') FROM pg_proc p, unnest(p.proargnames) a WHERE p.proname = 'audit_summary_today' AND a = 'sensitive_views'), 'sensitive_views', 'the day''s sensitive views');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, action, entity_type, sensitive) VALUES ('00000000-0000-7000-8000-00000000000a', 'system', 'employee.updated', 'employee', 'nothing')$$, '23514', 'only the six kinds');
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, action, entity_type, changes) VALUES ('00000000-0000-7000-8000-00000000000a', 'system', 'employee.updated', 'employee', '{}')$$, '23514', 'changes are a list');

-- A settings change: the settings row notes its changed fields in the transaction; the settings
-- event that follows takes them (bookkeeping left out) and the transaction forgets them, so a later
-- settings event carries none. Another event never takes them.
\set tenant '00000000-0000-7000-8000-00000000000a'
INSERT INTO helpdesk_settings (tenant_id, urgent_hours, high_hours, normal_hours, low_hours, reopen_days, due_soon_percent, updated_by)
  VALUES (:'tenant', 4, 8, 24, 72, 7, 80, '00000000-0000-7000-8000-0000000000a1') ON CONFLICT (tenant_id) DO UPDATE SET urgent_hours = 4, reopen_days = 7;
BEGIN;
UPDATE helpdesk_settings SET urgent_hours = 6, reopen_days = 10, version = version + 1, updated_at = now(), updated_by = '00000000-0000-7000-8000-0000000000a1' WHERE tenant_id = :'tenant';
INSERT INTO audit_events (tenant_id, actor_type, action, entity_type, details) VALUES (:'tenant', 'system', 'employee.updated', 'employee', '{"t":"283a"}');
INSERT INTO audit_events (tenant_id, actor_type, action, entity_type, details) VALUES (:'tenant', 'system', 'helpdesk.settings_updated', 'helpdesk_settings', '{"t":"283b"}');
INSERT INTO audit_events (tenant_id, actor_type, action, entity_type, details) VALUES (:'tenant', 'system', 'helpdesk.settings_updated', 'helpdesk_settings', '{"t":"283c"}');
SELECT pg_temp.assert_eq((SELECT coalesce(changes::text, 'none') FROM audit_events WHERE details->>'t' = '283a'), 'none', 'another event takes no changes');
SELECT pg_temp.assert_eq((SELECT changes::text FROM audit_events WHERE details->>'t' = '283b'),
  '[{"after": 10, "field": "reopen_days", "before": 7}, {"after": 6, "field": "urgent_hours", "before": 4}]', 'the settings event has each changed field, before and after');
SELECT pg_temp.assert_eq((SELECT coalesce(changes::text, 'none') FROM audit_events WHERE details->>'t' = '283c'), 'none', 'the changes are taken once');
ROLLBACK;

-- Two areas in one transaction: each settings event takes its own table's changes only (a module's
-- settings table, or its record type), and a long text is shortened.
INSERT INTO aadhaar_settings (tenant_id) VALUES (:'tenant') ON CONFLICT (tenant_id) DO NOTHING;
BEGIN;
UPDATE helpdesk_settings SET reopen_days = 11, updated_by = '00000000-0000-7000-8000-0000000000a1' WHERE tenant_id = :'tenant';
UPDATE aadhaar_settings SET notice_text = repeat('x', 250) WHERE tenant_id = :'tenant';
INSERT INTO audit_events (tenant_id, actor_type, action, entity_type, details) VALUES (:'tenant', 'system', 'aadhaar.settings_updated', 'aadhaar_settings', '{"t":"283d"}');
INSERT INTO audit_events (tenant_id, actor_type, action, entity_type, details) VALUES (:'tenant', 'system', 'helpdesk.settings_updated', 'organization', '{"t":"283e"}');
SELECT pg_temp.assert_eq((SELECT jsonb_array_length(changes) || ' ' || (changes->0->>'field') || ' ' || length(changes->0->>'after') || ' ' || (changes->0 ? 'table')::text FROM audit_events WHERE details->>'t' = '283d'),
  '1 notice_text 201 false', 'the Aadhaar event has its own change, shortened to 200 characters and an ellipsis');
SELECT pg_temp.assert_eq((SELECT changes::text FROM audit_events WHERE details->>'t' = '283e'), '[{"after": 11, "field": "reopen_days", "before": 7}]',
  'the helpdesk event (by its module) keeps the helpdesk change');
ROLLBACK;
