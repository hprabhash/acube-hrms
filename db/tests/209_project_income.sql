-- Migration 00191 (Z-36; owner decision D-26; KL-89, PRJ-008): project income and assignment rules
-- the database keeps.
--   1. app.project_income(from, to): approved and still-submitted timesheet hours on a project,
--      times the hourly rate in force on each day, by employee, project, month and currency (D-26
--      (5), (6)). Drafts and rejected weeks earn nothing; hours without a rate earn nothing. To
--      all-branch projects.billing.view holders only (D-26 (8)).
--   2. When an assignment or its project stops being billable, rates already in force end on the
--      company's today and later rates go, so earlier hours keep their income and later hours earn
--      none (D-26 (4)).
--   3. When an employee's last working day is set, their assignments end on it and assignments
--      starting after it go (D-26 (3)).
--   4. The income is not a saved report (its run would carry rate data under reports.view).
-- Red first: before 00191 the function does not exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set ashaUser '''00000000-0000-7000-8000-0000000000a1'''
\set uBill '''00000000-0000-7000-8000-0000000020a1'''
\set uBranch '''00000000-0000-7000-8000-0000000020a2'''
\set client '''00000000-0000-7000-8000-0000000020c0'''
\set p1 '''00000000-0000-7000-8000-0000000020b1'''
\set p2 '''00000000-0000-7000-8000-0000000020b2'''
\set p3 '''00000000-0000-7000-8000-0000000020b3'''
\set a1 '''00000000-0000-7000-8000-0000000020d1'''
\set a2 '''00000000-0000-7000-8000-0000000020d2'''
\set a3 '''00000000-0000-7000-8000-0000000020d3'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uBill, :A, 'pi-billing@tenant-a.example', 'Bina Billing', 'active'),
  (:uBranch, :A, 'pi-branch@tenant-a.example', 'Bala Branch', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000020e1', :A, 'pi_billing_test', 'Billing test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000020e1', 'projects.billing.view', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000020f1', :A, :uBill, '00000000-0000-7000-8000-0000000020e1', true, :uBill),
  ('00000000-0000-7000-8000-0000000020f2', :A, :uBranch, '00000000-0000-7000-8000-0000000020e1', false, :uBill);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id) VALUES (:A, '00000000-0000-7000-8000-0000000020f2', '00000000-0000-7000-8000-0000000000a2');
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uBill, sha256(convert_to(repeat('5', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBranch, sha256(convert_to(repeat('6', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set bill '''5555555555555555555555555555555555555555555555555555555555555555'''
\set branch '''6666666666666666666666666666666666666666666666666666666666666666'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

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
-- The company's today, as the triggers read it.
SELECT (now() AT TIME ZONE t.timezone)::date AS today FROM tenants t WHERE t.id = :A \gset
\set today '''':today''''

-- Asha on two billable projects: P1 in rupees (1000 to March, then 1200, then 1500 from next month),
-- P2 in dollars (40).
INSERT INTO clients (id, tenant_id, code, name) VALUES (:client, :A, 'PIC', 'Income client');
INSERT INTO projects (id, tenant_id, client_id, code, name, start_date, billable) VALUES
  (:p1, :A, :client, 'PI1', 'Income one', '2026-01-01', true),
  (:p2, :A, :client, 'PI2', 'Income two', '2026-01-01', true),
  (:p3, :A, :client, 'PI3', 'Income three', '2026-01-01', true);
INSERT INTO project_assignments (id, tenant_id, project_id, employee_id, start_date, allocation_percent, billable) VALUES
  (:a1, :A, :p1, :asha, '2026-01-01', 50, true),
  (:a2, :A, :p2, :asha, '2026-01-01', 50, true),
  (:a3, :A, :p3, :asha, (:today::date + 60), 50, true);
INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, effective_to, hourly_rate, currency) VALUES
  (:A, :a1, '2026-01-01', '2026-03-01', 1000, 'INR'),
  (:A, :a1, '2026-03-01', (:today::date + 30), 1200, 'INR'),
  (:A, :a1, (:today::date + 30), NULL, 1500, 'INR'),
  (:A, :a2, '2026-01-01', NULL, 40, 'USD');

-- Weeks: approved (Fri 27 Feb, 8 h on P1, 2 h on P2), submitted (Mon 2 Mar, 6 h on P1), a draft
-- (Mon 9 Mar, 4 h) and a rejected week (Mon 16 Mar, 5 h).
CREATE FUNCTION pg_temp.week(ws date, st text, VARIADIC e text[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE w uuid; r uuid; i int := 1;
BEGIN
  INSERT INTO timesheet_weeks (tenant_id, employee_id, week_start) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a5', ws) RETURNING id INTO w;
  WHILE i < array_length(e, 1) LOOP
    INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, title, estimated_hours, actual_hours)
    VALUES ('00000000-0000-7000-8000-00000000000a', w, '00000000-0000-7000-8000-0000000000a5', e[i]::date, e[i + 1]::uuid, 'Work', 1, e[i + 2]::numeric);
    i := i + 3;
  END LOOP;
  IF st <> 'draft' THEN
    INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
    VALUES ('00000000-0000-7000-8000-00000000000a', 'timesheet.week', w, '00000000-0000-7000-8000-0000000000a1') RETURNING id INTO r;
    UPDATE timesheet_weeks SET status = 'submitted', approval_request_id = r, submitted_at = now() WHERE id = w;
    IF st <> 'submitted' THEN UPDATE timesheet_weeks SET status = st WHERE id = w; END IF;
  END IF;
END
$$;
SELECT pg_temp.week('2026-02-23', 'approved', '2026-02-27', '00000000-0000-7000-8000-0000000020b1', '8', '2026-02-27', '00000000-0000-7000-8000-0000000020b2', '2');
SELECT pg_temp.week('2026-03-02', 'submitted', '2026-03-02', '00000000-0000-7000-8000-0000000020b1', '6');
SELECT pg_temp.week('2026-03-09', 'draft', '2026-03-09', '00000000-0000-7000-8000-0000000020b1', '4');
SELECT pg_temp.week('2026-03-16', 'rejected', '2026-03-16', '00000000-0000-7000-8000-0000000020b1', '5');

\set q '$q$SELECT string_agg(concat_ws('' '', month, currency, CASE WHEN approved THEN ''approved'' ELSE ''pending'' END, hours, amount), '','' ORDER BY month, currency) FROM app.project_income(''2026-02-01'', ''2026-03-31'') WHERE employee_id = ''00000000-0000-7000-8000-0000000000a5''$q$'
\set income '''2026-02-01 INR approved 8.00 8000.00,2026-02-01 USD approved 2.00 80.00,2026-03-01 INR pending 6.00 7200.00'''
SELECT pg_temp.assert_eq(pg_temp.as_app(:bill, :q), :income,
  'approved hours times the rate in force each day, by month and currency; submitted hours apart as pending; drafts and rejected weeks earn nothing');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bill, $q$SELECT count(*)::text FROM app.project_income('2026-03-01', '2026-03-01')$q$), '0', 'only days in the period');
SELECT pg_temp.assert_eq(pg_temp.as_app(:branch, :q), 'null', 'a billing viewer of one branch reads none');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, :q), 'null', 'nor the employee');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, :q), 'null', 'nor another company');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.project_income('2026-02-01', '2026-03-31')), 0, 'nor the owner, bound to no one');
SELECT pg_temp.assert_eq(has_function_privilege('acube_platform', 'app.project_income(date, date)', 'EXECUTE')::text, 'false', 'nor the platform role');
SELECT pg_temp.assert_eq((SELECT prosecdef::text FROM pg_proc WHERE oid = 'app.project_income(date, date)'::regprocedure), 'true', 'a definer function');

-- D-26 (4): P1's assignment stops being billable. Earlier rates stay; the rate in force ends today;
-- next month's rate goes. February's and March's income is unchanged.
UPDATE project_assignments SET billable = false WHERE id = :a1;
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', effective_from = :today::date + 30, effective_to = :today::date, hourly_rate), ',' ORDER BY effective_from)
                            FROM project_assignment_rates WHERE project_assignment_id = :a1),
  'f f 1000.00,f t 1200.00', 'earlier rates stay in the history, the current one ends today and the later one goes');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bill, :q), :income, 'income already earned stays');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM audit_events WHERE tenant_id = :A AND action = 'project.billing_rates_closed' AND entity_id = :a1), '1', 'and is audited');
UPDATE project_assignments SET billable = true WHERE id = :a1;
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM project_assignment_rates WHERE project_assignment_id = :a1), '2', 'becoming billable again sets no rate by itself');
-- The project itself stops being billable: P2's dollar rate ends today too.
UPDATE projects SET billable = false WHERE id = :p2;
SELECT pg_temp.assert_eq((SELECT (effective_to = :today::date)::text FROM project_assignment_rates WHERE project_assignment_id = :a2), 'true', 'a project that stops being billable ends its assignments'' rates');
UPDATE projects SET name = 'Income two renamed' WHERE id = :p2;
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM audit_events WHERE tenant_id = :A AND action = 'project.billing_rates_closed' AND entity_id = :a2), '1', 'once');

-- D-26 (3): Asha's last working day is set: her open assignments end on it, and the one starting
-- after it goes.
UPDATE employees SET status = 'on_notice', exit_date = :today::date + 10 WHERE id = :asha;
SELECT pg_temp.assert_eq((SELECT string_agg(concat_ws(' ', project_id = :p1, end_date = :today::date + 10), ',' ORDER BY project_id) FROM project_assignments WHERE employee_id = :asha AND project_id IN (:p1, :p2, :p3)),
  't t,f t', 'open assignments end on the last working day and the later one is gone');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM audit_events WHERE tenant_id = :A AND action = 'project.assignment_ended_on_exit'), '3', 'each audited');
UPDATE employees SET exit_date = :today::date + 5 WHERE id = :asha;
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM project_assignments WHERE employee_id = :asha AND project_id IN (:p1, :p2) AND end_date = :today::date + 5), '2', 'an earlier last day ends them earlier');

-- The income is not a saved report.
SELECT pg_temp.assert_fails($q$INSERT INTO saved_reports (tenant_id, owner_user_id, report_key, name, period) VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000020a1', 'project_income', 'Income', 'this_month')$q$,
  '23514', 'the income is never a saved report');
SELECT pg_temp.assert_eq((SELECT count(*)::text FROM app.database_audit_actions WHERE action IN ('project.billing_rates_closed', 'project.assignment_ended_on_exit')), '2', 'the audit names are the database''s');
