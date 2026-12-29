//go:build integration

package apitest

import (
	"net/http"
	"strings"

	"github.com/google/uuid"
)

// SeedDemo adds the demo's organization data to Tenant A (Acubetech-style fictional company):
// Asha A becomes the organization administrator. Synthetic data only; each module adds its
// records here as it is built (docs/development/DEMO_DATA.md).
func SeedDemo(e *Env) {
	e.T.Helper()
	// Asha administers with a non-privileged demo role (no two-step needed) and holds the
	// Employee role; the default roles are there to grant (Users & roles).
	e.DefaultRoles(TenantA)
	e.DefaultRoles(TenantB)
	e.accessAdmin(UserA1)
	e.GrantRoleKey(UserA1, "employee")
	e.owner(TenantA, "owner@tenant-a.example")
	e.Exec(`UPDATE tenants SET name = 'Acubetech Solutions Pvt Ltd' WHERE id = $1`, TenantA)
	e.googleDomains()
	// IMP-174 (owner decision 2026-12-16 item 28): fictional legal details, before payroll so the demo's
	// payslips print them; the labour welfare fund and shops registrations are left "Not set". None of
	// these identifiers is real.
	e.Exec(`UPDATE organization_legal_details SET legal_name = 'Acubetech Solutions Private Limited (demo)',
	  registered_address = E'No. 0, Demo Street, Guindy\nChennai 600032, Tamil Nadu', pan = 'ABCCD1234F', tan = 'CHEA99999Z',
	  gstin = '33ABCCD1234F1ZA', epf_establishment_code = 'TNMAS0099999000', esi_employer_code = '51000000000000000',
	  pt_registration = 'PTEC/DEMO/000001', signatory_name = 'Asha A', signatory_designation = 'Director (demo)' WHERE tenant_id = $1`, TenantA)
	e.Exec(`UPDATE branches SET name = 'Chennai head office', city = 'Chennai', state = 'Tamil Nadu' WHERE id = '00000000-0000-7000-8000-0000000000a2'`)
	e.Exec(`INSERT INTO branches (tenant_id, code, name, city, state) VALUES
	  ($1, 'CBE', 'Coimbatore', 'Coimbatore', 'Tamil Nadu'),
	  ($1, 'BLR', 'Bengaluru', 'Bengaluru', 'Karnataka'),
	  ($1, 'PUN', 'Pune', 'Pune', 'Maharashtra')`, TenantA)
	e.Exec(`INSERT INTO departments (tenant_id, name) VALUES ($1, 'Human Resources'), ($1, 'Finance'), ($1, 'Sales'), ($1, 'Delivery'), ($1, 'IT Support')`, TenantA)
	e.Exec(`INSERT INTO departments (tenant_id, name, parent_department_id)
	        SELECT $1, n, (SELECT id FROM departments WHERE tenant_id = $1 AND name = 'Engineering') FROM unnest(ARRAY['Platform', 'Quality Assurance']) n`, TenantA)
	// Asha works at the Chennai head office, so My holidays shows its branch calendar too.
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        VALUES ($1, '00000000-0000-7000-8000-0000000000a5', '2026-01-05', '00000000-0000-7000-8000-0000000000a2',
	                '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, TenantA)
	e.Exec(`INSERT INTO designations (tenant_id, name) VALUES ($1, 'Senior Engineer'), ($1, 'Lead Engineer'), ($1, 'Engineering Manager'),
	  ($1, 'HR Executive'), ($1, 'HR Manager'), ($1, 'Accountant'), ($1, 'Sales Executive'), ($1, 'QA Engineer'), ($1, 'Intern')`, TenantA)
	// IMP-144: the design's sample grades G1 to G8 (Organisation.dc.html), codes and names only: no CTC
	// band while BR-PAY-002 is open. A few designations are linked so the grades show people.
	e.Exec(`INSERT INTO grades (tenant_id, code, name, level) VALUES ($1, 'G1', 'Associate', 1), ($1, 'G2', 'Engineer I', 2),
	  ($1, 'G3', 'Engineer II', 3), ($1, 'G4', 'Senior', 4), ($1, 'G5', 'Lead', 5), ($1, 'G6', 'Manager', 6), ($1, 'G7', 'Senior manager', 7), ($1, 'G8', 'Head', 8)`, TenantA)
	e.Exec(`UPDATE designations d SET grade_id = g.id FROM (VALUES ('Intern', 'G1'), ('Engineer', 'G2'), ('QA Engineer', 'G2'), ('Senior Engineer', 'G4'),
	  ('Lead Engineer', 'G5'), ('Engineering Manager', 'G6'), ('HR Manager', 'G6')) x (desig, code) JOIN grades g ON g.tenant_id = $1 AND g.code = x.code
	  WHERE d.tenant_id = $1 AND d.name = x.desig`, TenantA)
	// A published 2026 calendar for the demo. Holidays are company policy; these dates are
	// illustrative demo data, not a copy of any government notification.
	e.Exec(`WITH c AS (INSERT INTO holiday_calendars (tenant_id, year, status, published_at) VALUES ($1, 2026, 'published', now()) RETURNING id)
	  INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name)
	  SELECT $1, c.id, d::date, n FROM c, (VALUES
	    ('2026-01-01', 'New Year''s Day'), ('2026-01-15', 'Pongal'), ('2026-01-16', 'Thiruvalluvar Day'),
	    ('2026-01-26', 'Republic Day'), ('2026-04-14', 'Tamil New Year'), ('2026-05-01', 'May Day'),
	    ('2026-08-15', 'Independence Day'), ('2026-10-02', 'Gandhi Jayanti'), ('2026-10-20', 'Ayudha Pooja'),
	    ('2026-11-08', 'Deepavali'), ('2026-12-25', 'Christmas')) h(d, n)`, TenantA)
	// 2027 is the company's own list, given by the owner on 2026-12-29 (IMP-419), for every branch.
	// The type is a label that changes no rules (D-25). 2028 stays a draft, to try the editor on.
	e.Exec(`WITH c AS (INSERT INTO holiday_calendars (tenant_id, year, status, published_at) VALUES ($1, 2027, 'published', now()) RETURNING id)
	  INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name, holiday_type)
	  SELECT $1, c.id, d::date, n, t FROM c, (VALUES
	    ('2027-01-15', 'Makara Sankranthi / Pongal', 'festival'), ('2027-01-26', 'Republic Day of India', 'national'),
	    ('2027-03-10', 'Ramzan', 'festival'), ('2027-03-26', 'Good Friday', 'festival'), ('2027-04-07', 'Ugadi', 'festival'),
	    ('2027-10-08', 'Ayudha Pooja / Dussehra', 'festival'), ('2027-10-28', 'Diwali', 'festival'),
	    ('2027-11-01', 'Kannada Rajyotsava', 'regional'), ('2027-12-24', 'Christmas Eve', 'festival')) h(d, n, t)`, TenantA)
	e.Exec(`INSERT INTO holiday_calendars (tenant_id, year) VALUES ($1, 2028)`, TenantA)
	seedDemoPeople(e)
	seedDemoProjects(e)
	seedDemoNotifications(e)
	seedDemoLeave(e)
	seedDemoAttendance(e)
	seedDemoTimesheets(e)
	seedDemoAssets(e)
	// Onboarding before payroll (IMP-121): the joiner who joined this month is in the computed
	// December run, so December is not stale.
	seedDemoOnboarding(e)
	// Exits before payroll too (IMP-124): confirming sets an exit date, which a computed run's
	// inputs include, so December is computed on them and not stale.
	seedDemoExits(e)
	// Work from home before payroll too (IMP-194): an approved request is a December input.
	seedDemoWorkFromHome(e)
	seedDemoPayroll(e)
	seedDemoAnnouncements(e)
	// After payroll, whose seed gives Lakshmi her sign-in (IMP-117).
	seedDemoHelpdesk(e)
	seedDemoDocuments(e)
	seedDemoTaxProofs(e)
	// The modules built since (IMP-194): settings, delegation, accessories, Aadhaar, policies, saved
	// reports, appraisals and an erasure request.
	seedDemoRecentModules(e)
	// IMP-200: a second organisation administrator and a pending security request (KL-75).
	seedDemoSecurityRequest(e)
	// Last, so every demo person with a sign-in exists (IMP-135).
	seedDemoNotificationSpread(e)
}

// seedDemoAssets adds an illustrative inventory (S13, IMP-069): devices held by Asha (acknowledged),
// Arjun (a laptop not yet acknowledged and a monitor), Meena and Farhan; some in stock, one in
// repair after Meena returned it damaged, one retired; and requests to IT at each stage.
// Models, values and vendors are illustrative. Synthetic data only.
func seedDemoAssets(e *Env) {
	e.T.Helper()
	e.Exec(`INSERT INTO assets (id, tenant_id, tag, category, name, serial_number, purchase_date, purchase_value, vendor, warranty_end, notes) VALUES
	    ('00000000-0000-7000-8000-0000000f0501', $1, 'LAP-0101', 'laptop', 'Lenovo ThinkPad T14 Gen 4', 'PF4A1B2C', '2025-06-10', 98500, 'Redington', '2028-06-09', NULL),
	    ('00000000-0000-7000-8000-0000000f0502', $1, 'LAP-0102', 'laptop', 'Dell Latitude 5440', 'DL5440X91', '2024-02-15', 84000, 'Dell India', '2027-02-14', NULL),
	    ('00000000-0000-7000-8000-0000000f0503', $1, 'LAP-0103', 'laptop', 'Apple MacBook Air 13 (M2)', 'C02MBA2207', '2024-09-01', 114900, 'Imagine Store', '2025-08-31', 'Design team device'),
	    ('00000000-0000-7000-8000-0000000f0504', $1, 'MON-0201', 'monitor', 'Dell P2422H 24-inch', 'CN0P24H33', '2025-01-20', 16500, 'Dell India', '2028-01-19', NULL),
	    ('00000000-0000-7000-8000-0000000f0505', $1, 'PHN-0301', 'phone', 'Samsung Galaxy A54', 'R58T90QWE', '2025-03-05', 38999, 'Samsung Store', '2026-03-04', 'Sales on-call phone'),
	    ('00000000-0000-7000-8000-0000000f0506', $1, 'LAP-0104', 'laptop', 'HP EliteBook 840 G10', '5CG3401ZX', '2025-11-03', 102000, 'HP World', '2028-11-02', NULL),
	    ('00000000-0000-7000-8000-0000000f0507', $1, 'LAP-0105', 'laptop', 'Lenovo ThinkPad E14', 'PF2Z9Y8X', '2023-07-12', 62000, 'Redington', '2026-07-11', NULL),
	    ('00000000-0000-7000-8000-0000000f0508', $1, 'ACC-0401', 'accessory', 'Logitech MX Keys keyboard', NULL, '2025-08-18', 10995, 'Amazon Business', NULL, NULL),
	    ('00000000-0000-7000-8000-0000000f0509', $1, 'LAP-0090', 'laptop', 'Dell Vostro 3500', 'DV3500K7', '2020-10-01', 52000, 'Dell India', '2023-09-30', 'Battery swollen; disposed through the e-waste vendor')`, TenantA)
	// Handovers: (asset, employee, assigned, condition, acknowledged, returned, condition back, note).
	e.Exec(`INSERT INTO asset_custody (tenant_id, asset_id, employee_id, assigned_on, condition_out) VALUES
	    ($1, '00000000-0000-7000-8000-0000000f0501', '00000000-0000-7000-8000-0000000000a5', '2026-01-05', 'new'),
	    ($1, '00000000-0000-7000-8000-0000000f0502', '00000000-0000-7000-8000-0000000d0103', '2026-12-01', 'good'),
	    ($1, '00000000-0000-7000-8000-0000000f0503', '00000000-0000-7000-8000-0000000d0104', '2026-03-02', 'good'),
	    ($1, '00000000-0000-7000-8000-0000000f0504', '00000000-0000-7000-8000-0000000d0103', '2026-04-15', 'new'),
	    ($1, '00000000-0000-7000-8000-0000000f0505', '00000000-0000-7000-8000-0000000d0109', '2026-05-04', 'good'),
	    ($1, '00000000-0000-7000-8000-0000000f0507', '00000000-0000-7000-8000-0000000d0104', '2025-09-01', 'fair')`, TenantA)
	// Past acknowledgements and a past return, written by the owner connection (no bound user),
	// which the custody guard lets record history.
	e.Exec(`UPDATE asset_custody SET acknowledged_at = assigned_on + time '10:00' WHERE tenant_id = $1 AND asset_id <> '00000000-0000-7000-8000-0000000f0502'`, TenantA)
	e.Exec(`UPDATE asset_custody SET returned_on = '2026-03-02', condition_in = 'damaged', return_note = 'Hinge cracked; sent for repair'
	         WHERE tenant_id = $1 AND asset_id = '00000000-0000-7000-8000-0000000f0507'`, TenantA)
	e.Exec(`UPDATE assets a SET status = CASE WHEN a.tag = 'LAP-0105' THEN 'in_repair' WHEN a.tag = 'LAP-0090' THEN 'retired'
	         WHEN EXISTS (SELECT 1 FROM asset_custody c WHERE c.asset_id = a.id AND c.returned_on IS NULL) THEN 'assigned' ELSE 'in_stock' END
	         WHERE a.tenant_id = $1`, TenantA)
	// Z-37a: the Chennai head office keeps every device but the spare keyboard, kept for all branches.
	e.Exec(`UPDATE assets SET branch_id = '00000000-0000-7000-8000-0000000000a2' WHERE tenant_id = $1 AND tag <> 'ACC-0401'`, TenantA)
	// Requests: (id, employee, kind, asset, details, urgency); stages applied below.
	e.Exec(`INSERT INTO asset_requests (id, tenant_id, employee_id, kind, asset_id, details, urgency, created_at) VALUES
	    ('00000000-0000-7000-8000-0000000f0601', $1, '00000000-0000-7000-8000-0000000d0103', 'repair', '00000000-0000-7000-8000-0000000f0502', 'The battery drains in about two hours, even on light work', 'high', now() - interval '1 day'),
	    ('00000000-0000-7000-8000-0000000f0602', $1, '00000000-0000-7000-8000-0000000d0104', 'new_item', NULL, 'A USB-C hub with HDMI for client demos', 'normal', now() - interval '4 days'),
	    ('00000000-0000-7000-8000-0000000f0603', $1, '00000000-0000-7000-8000-0000000d0109', 'replacement', '00000000-0000-7000-8000-0000000f0505', 'The screen cracked after a fall; touch works only on the left half', 'high', now() - interval '6 days'),
	    ('00000000-0000-7000-8000-0000000f0604', $1, '00000000-0000-7000-8000-0000000000a5', 'new_item', NULL, 'A second monitor for code reviews', 'low', now() - interval '20 days')`, TenantA)
	e.Exec(`UPDATE asset_requests SET status = 'approved', resolution_note = 'Ordered; arriving this week' WHERE id IN ('00000000-0000-7000-8000-0000000f0602', '00000000-0000-7000-8000-0000000f0603', '00000000-0000-7000-8000-0000000f0604')`)
	e.Exec(`UPDATE asset_requests SET status = 'with_vendor', resolution_note = 'With the Samsung service centre, Anna Nagar' WHERE id = '00000000-0000-7000-8000-0000000f0603'`)
	e.Exec(`UPDATE asset_requests SET status = 'ready', resolution_note = 'Collect from the IT desk' WHERE id = '00000000-0000-7000-8000-0000000f0604'`)
	e.Exec(`UPDATE asset_requests SET status = 'closed', resolution_note = 'Collected' WHERE id = '00000000-0000-7000-8000-0000000f0604'`)
}

// seedDemoTimesheets adds timesheet weeks (S12, IMP-068) relative to today: Asha's last week
// approved by Priya and this week's draft on the internal HR system; Arjun's week before last
// approved and last week waiting in Asha's inbox; Meena's last week rejected with a reason.
// Hours and titles are illustrative. Synthetic data only.
func seedDemoTimesheets(e *Env) {
	e.T.Helper()
	e.Exec(`WITH tz AS (SELECT (now() AT TIME ZONE timezone)::date AS today FROM tenants WHERE id = $1),
	  m AS (SELECT today - (extract(isodow FROM today)::int - 1) AS mon FROM tz)
	  INSERT INTO timesheet_weeks (id, tenant_id, employee_id, week_start)
	  SELECT w.id::uuid, $1, w.emp::uuid, m.mon + w.off FROM m, (VALUES
	    ('00000000-0000-7000-8000-0000000f0401', '00000000-0000-7000-8000-0000000000a5', -7),
	    ('00000000-0000-7000-8000-0000000f0402', '00000000-0000-7000-8000-0000000000a5', 0),
	    ('00000000-0000-7000-8000-0000000f0403', '00000000-0000-7000-8000-0000000d0103', -14),
	    ('00000000-0000-7000-8000-0000000f0404', '00000000-0000-7000-8000-0000000d0103', -7),
	    ('00000000-0000-7000-8000-0000000f0405', '00000000-0000-7000-8000-0000000d0104', -7)) w (id, emp, off)`, TenantA)
	// One entry each working day before today; Meena's Wednesday is 10 hours.
	e.Exec(`WITH tz AS (SELECT (now() AT TIME ZONE timezone)::date AS today FROM tenants WHERE id = $1),
	  p (emp, project, prefix, k) AS (VALUES
	    ('00000000-0000-7000-8000-0000000000a5'::uuid, '00000000-0000-7000-8000-0000000e0103'::uuid, 'HRMS', 7),
	    ('00000000-0000-7000-8000-0000000d0103'::uuid, '00000000-0000-7000-8000-0000000e0101'::uuid, 'NWP', 11),
	    ('00000000-0000-7000-8000-0000000d0104'::uuid, '00000000-0000-7000-8000-0000000e0101'::uuid, 'NWP', 5))
	  INSERT INTO timesheet_entries (tenant_id, week_id, employee_id, work_date, project_id, jira_ref, title, estimated_hours, actual_hours)
	  SELECT $1, w.id, w.employee_id, w.week_start + g, p.project, p.prefix || '-' || (1000 + (extract(doy FROM w.week_start + g)::int * p.k) % 900),
	         (ARRAY['Sprint planning and estimates', 'Build the search API', 'Code review and fixes', 'Testing and bug fixes', 'Release notes and demo'])[g + 1],
	         8, CASE WHEN w.id = '00000000-0000-7000-8000-0000000f0405' AND g = 2 THEN 10 ELSE 7.5 + ((extract(doy FROM w.week_start + g)::int * p.k) % 3) * 0.5 END
	    FROM timesheet_weeks w JOIN p ON p.emp = w.employee_id, tz, generate_series(0, 4) g
	   WHERE w.tenant_id = $1 AND w.week_start + g < tz.today
	     AND NOT EXISTS (SELECT 1 FROM holidays h JOIN holiday_calendars c ON c.id = h.holiday_calendar_id
	                      WHERE c.tenant_id = $1 AND c.status = 'published' AND c.branch_id IS NULL AND h.holiday_date = w.week_start + g)
	   ORDER BY w.id, g`, TenantA)
	// Requests: (week, approval request, approver, status, comment); status and comment are applied below.
	e.Exec(`WITH d (week, apr, approver, status, comment) AS (VALUES
	    ('00000000-0000-7000-8000-0000000f0401'::uuid, '00000000-0000-7000-8000-0000000f0111'::uuid, (SELECT user_id FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0107'), 'approved', NULL),
	    ('00000000-0000-7000-8000-0000000f0403'::uuid, '00000000-0000-7000-8000-0000000f0112'::uuid, $2::uuid, 'approved', NULL),
	    ('00000000-0000-7000-8000-0000000f0404'::uuid, '00000000-0000-7000-8000-0000000f0113'::uuid, $2::uuid, 'pending', NULL),
	    ('00000000-0000-7000-8000-0000000f0405'::uuid, '00000000-0000-7000-8000-0000000f0114'::uuid, $2::uuid, 'rejected', 'Split Wednesday''s 10 hours by task, please')),
	  ar AS (
	    INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id, status, submitted_at, decided_at)
	    SELECT d.apr, $1, 'timesheet.week', d.week, (SELECT e.user_id FROM timesheet_weeks w JOIN employees e ON e.id = w.employee_id WHERE w.id = d.week),
	           'pending', now() - interval '2 days', NULL
	      FROM d RETURNING id)
	  INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id)
	  SELECT $1, d.apr, 1, d.approver FROM d, (SELECT count(*) FROM ar) done`, TenantA, UserA1)
	// Submitted against their own pending requests (the week guard, CL-S12-1 #3), then decided.
	e.Exec(`UPDATE timesheet_weeks w SET status = 'submitted', approval_request_id = r.id, submitted_at = now() - interval '2 days'
	          FROM approval_requests r WHERE r.subject_id = w.id AND r.request_type = 'timesheet.week' AND w.tenant_id = $1`, TenantA)
	e.Exec(`WITH d (apr, status, comment) AS (VALUES
	    ('00000000-0000-7000-8000-0000000f0111'::uuid, 'approved', NULL),
	    ('00000000-0000-7000-8000-0000000f0112'::uuid, 'approved', NULL),
	    ('00000000-0000-7000-8000-0000000f0114'::uuid, 'rejected', 'Split Wednesday''s 10 hours by task, please')),
	  s AS (
	    UPDATE approval_steps s SET status = d.status, decided_by_user_id = s.approver_user_id, decided_at = now() - interval '1 day', comment = d.comment
	      FROM d WHERE s.approval_request_id = d.apr RETURNING s.approval_request_id),
	  r AS (
	    UPDATE approval_requests r SET status = d.status, decided_at = now() - interval '1 day'
	      FROM d WHERE r.id = d.apr RETURNING r.id)
	  UPDATE timesheet_weeks w SET status = d.status, decision_comment = d.comment
	    FROM d WHERE w.approval_request_id = d.apr AND w.tenant_id = $1 AND (SELECT count(*) FROM s) + (SELECT count(*) FROM r) > 0`, TenantA)
}

// seedDemoAttendance adds three weeks of web check-ins and check-outs (S9, IMP-067) for Asha,
// Arjun, Meena and Farhan on working days before today, skipping weekly offs, holidays and
// approved leave. Asha has one working day without punches and a pending correction for it,
// which Priya decides; Arjun's pending correction waits in Asha's approvals inbox. Times are
// illustrative. Synthetic data only.
func seedDemoAttendance(e *Env) {
	e.T.Helper()
	e.Exec(`WITH tz AS (SELECT timezone, (now() AT TIME ZONE timezone)::date AS today FROM tenants WHERE id = $1),
	  people (emp, k) AS (VALUES ('00000000-0000-7000-8000-0000000000a5'::uuid, 7), ('00000000-0000-7000-8000-0000000d0103'::uuid, 11),
	                             ('00000000-0000-7000-8000-0000000d0104'::uuid, 5), ('00000000-0000-7000-8000-0000000d0109'::uuid, 13)),
	  days AS (SELECT d::date AS d FROM tz, generate_series(tz.today - 21, tz.today - 1, interval '1 day') d
	            WHERE extract(isodow FROM d) < 6
	              AND NOT EXISTS (SELECT 1 FROM holidays h JOIN holiday_calendars c ON c.id = h.holiday_calendar_id
	                               WHERE c.tenant_id = $1 AND c.status = 'published' AND c.branch_id IS NULL AND h.holiday_date = d::date)),
	  recent AS (SELECT d, row_number() OVER (ORDER BY d DESC) AS n FROM days, tz WHERE d <= tz.today - 2),
	  missing AS (SELECT d FROM recent WHERE n = 1),
	  -- IMP-194: Farhan leaves at 1 pm one day (a half day for HR) and Meena has no punches one day (Absent?).
	  short AS (SELECT d FROM recent WHERE n = 2),
	  absent AS (SELECT d FROM recent WHERE n = 3)
	  INSERT INTO attendance_punches (tenant_id, employee_id, direction, punched_at)
	  SELECT $1, p.emp, x.dir, (days.d + CASE WHEN x.dir = 'out' AND p.emp = '00000000-0000-7000-8000-0000000d0109' AND days.d = (SELECT d FROM short)
	                                          THEN time '13:00' ELSE x.t END
	                            + make_interval(mins => (extract(doy FROM days.d)::int * p.k) % 35)) AT TIME ZONE tz.timezone
	    FROM tz, people p, days, (VALUES ('in', time '09:00'), ('out', time '18:00')) x (dir, t)
	   WHERE NOT EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = p.emp AND l.status = 'approved' AND days.d BETWEEN l.start_date AND l.end_date)
	     AND NOT (p.emp = '00000000-0000-7000-8000-0000000000a5' AND days.d = (SELECT d FROM missing))
	     AND NOT (p.emp = '00000000-0000-7000-8000-0000000d0104' AND days.d = (SELECT d FROM absent))
	   ORDER BY p.emp, days.d, x.dir`, TenantA)
	// IMP-194: a general shift, Monday to Friday, for Arjun, Meena and Farhan from the first punched day,
	// so their days have a shift and HR's flags (IMP-157) show Farhan's half day and Meena's "Absent?"
	// day; the others keep no shift (no late marks, no flags). Recorded as company history by the owner
	// (no bound user), as the browser seed's shifts are.
	e.Exec(`WITH tz AS (SELECT (now() AT TIME ZONE timezone)::date AS today FROM tenants WHERE id = $1),
	  s AS (INSERT INTO shifts (tenant_id, name, kind, start_time, end_time, break_minutes, weekdays)
	    VALUES ($1, 'General (9 to 6)', 'fixed', '09:00', '18:00', 60, '{1,2,3,4,5}') RETURNING id)
	  INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from)
	  SELECT $1, x.emp, s.id, tz.today - 21 FROM s, tz, (VALUES ('00000000-0000-7000-8000-0000000d0103'::uuid),
	    ('00000000-0000-7000-8000-0000000d0104'::uuid), ('00000000-0000-7000-8000-0000000d0109'::uuid)) x (emp)`, TenantA)
	// Corrections: Asha's missing day (to Priya) and a late evening for Arjun (to Asha).
	e.Exec(`WITH tz AS (SELECT (now() AT TIME ZONE timezone)::date AS today FROM tenants WHERE id = $1),
	  missing AS (SELECT max(d::date) AS d FROM tz, generate_series(tz.today - 21, tz.today - 2, interval '1 day') d
	               WHERE extract(isodow FROM d) < 6
	                 AND NOT EXISTS (SELECT 1 FROM holidays h JOIN holiday_calendars c ON c.id = h.holiday_calendar_id
	                                  WHERE c.tenant_id = $1 AND c.status = 'published' AND c.branch_id IS NULL AND h.holiday_date = d::date)),
	  arjun AS (SELECT max(work_date) AS d FROM attendance_punches WHERE employee_id = '00000000-0000-7000-8000-0000000d0103'),
	  c (n, emp, d, cin, cout, reason, requester, approver) AS (VALUES
	    (1, '00000000-0000-7000-8000-0000000000a5'::uuid, (SELECT d FROM missing), time '09:15', time '18:00', 'Forgot to check in and out: client visit all day', $3::uuid, (SELECT user_id FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0107')),
	    (2, '00000000-0000-7000-8000-0000000d0103'::uuid, (SELECT d FROM arjun), time '09:00', time '20:30', 'Stayed late for the release; checked out from home', (SELECT user_id FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0103'), $2::uuid)),
	  ar AS (
	    INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id, submitted_at)
	    SELECT ('00000000-0000-7000-8000-0000000f010' || (5 + n))::uuid, $1, 'attendance.correction', ('00000000-0000-7000-8000-0000000f030' || n)::uuid,
	           requester, now() - make_interval(hours => 3 * n) FROM c RETURNING id),
	  st AS (
	    INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id)
	    SELECT $1, ('00000000-0000-7000-8000-0000000f010' || (5 + n))::uuid, 1, approver FROM c, (SELECT count(*) FROM ar) done RETURNING 1)
	  INSERT INTO attendance_corrections (id, tenant_id, employee_id, work_date, check_in, check_out, reason, approval_request_id)
	  SELECT ('00000000-0000-7000-8000-0000000f030' || n)::uuid, $1, emp, d, cin, cout, reason, ('00000000-0000-7000-8000-0000000f010' || (5 + n))::uuid
	    FROM c, (SELECT count(*) FROM st) done`, TenantA, UserA1, UserA1)
}

// seedDemoLeave adds the demo's leave (S10): leave types with illustrative allowances (company
// policy, not statutory entitlements; BR-LVE-001/002 stay open), Priya Venkatesh (ATS-000107,
// HR Manager) as Asha's reporting manager with a demo sign-in (priya.venkatesh@acubetech.example,
// the test password) who approves her leave, a few requests in each state, and an adjustment.
// Colleagues' requests wait in Asha's approvals inbox. Synthetic data only.
func seedDemoLeave(e *Env) {
	e.T.Helper()
	e.Exec(`INSERT INTO leave_types (id, tenant_id, code, name, paid, annual_days) VALUES
	    ('00000000-0000-7000-8000-0000000f0001', $1, 'CL', 'Casual leave', true, 12),
	    ('00000000-0000-7000-8000-0000000f0002', $1, 'SL', 'Sick leave', true, 12),
	    ('00000000-0000-7000-8000-0000000f0003', $1, 'EL', 'Earned leave', true, 15),
	    ('00000000-0000-7000-8000-0000000f0004', $1, 'LOP', 'Loss of pay', false, NULL)`, TenantA)
	priya := e.User(TenantA, "priya.venkatesh@acubetech.example", "Priya Venkatesh")
	e.Grant(priya, "approvals.decide", "leave.view")
	// Priya decides bank account and PAN change requests (IMP-142): no default role holds the
	// bank permissions (decisions L158), so the demo grants them to one HR user.
	e.Grant(priya, "employees.bank.view", "employees.bank.manage")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = '00000000-0000-7000-8000-0000000d0107'`, priya)
	e.Exec(`UPDATE employee_positions SET reporting_manager_id = '00000000-0000-7000-8000-0000000d0107'
	         WHERE employee_id = '00000000-0000-7000-8000-0000000000a5'`)
	// Three colleagues sign in too (the test password), so their requests have a requester and
	// they can try leave themselves; they hold only the Employee role.
	for _, p := range []struct{ id, email, name string }{
		{"00000000-0000-7000-8000-0000000d0103", "arjun.subramanian@acubetech.example", "Arjun Subramanian"},
		{"00000000-0000-7000-8000-0000000d0104", "meena.krishnan@acubetech.example", "Meena Krishnan"},
		{"00000000-0000-7000-8000-0000000d0109", "farhan.ahmed@acubetech.example", "Farhan Ahmed"},
	} {
		u := e.User(TenantA, p.email, p.name)
		e.GrantRoleKey(u, "employee")
		e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, u, p.id)
	}
	// leave(id, employee, type, start, end, days, status, approver, reason, comment)
	e.Exec(`WITH l (n, emp, typ, s, f, days, status, approver, reason, comment) AS (VALUES
	    (1, '00000000-0000-7000-8000-0000000000a5'::uuid, 1, '2026-11-12'::date, '2026-11-13'::date, 2.0, 'approved', $2::uuid, 'Family function', 'Approved'),
	    (2, '00000000-0000-7000-8000-0000000000a5'::uuid, 2, '2026-12-28'::date, '2026-12-29'::date, 2.0, 'pending', $2::uuid, 'Medical appointment', NULL),
	    (3, '00000000-0000-7000-8000-0000000d0103'::uuid, 1, '2026-12-21'::date, '2026-12-23'::date, 3.0, 'pending', $3::uuid, 'Travelling home', NULL),
	    (4, '00000000-0000-7000-8000-0000000d0104'::uuid, 3, '2027-01-04'::date, '2027-01-08'::date, 5.0, 'pending', $3::uuid, NULL, NULL),
	    (5, '00000000-0000-7000-8000-0000000d0109'::uuid, 2, '2026-12-14'::date, '2026-12-14'::date, 0.5, 'rejected', $3::uuid, NULL, 'Release day; please move it')),
	  ar AS (
	    INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id, status, submitted_at, decided_at)
	    SELECT ('00000000-0000-7000-8000-0000000f01' || lpad(n::text, 2, '0'))::uuid, $1, 'leave.request',
	           ('00000000-0000-7000-8000-0000000f02' || lpad(n::text, 2, '0'))::uuid,
	           (SELECT user_id FROM employees WHERE id = emp), status, now() - make_interval(days => 10 - n),
	           CASE WHEN status = 'pending' THEN NULL ELSE now() - make_interval(days => 9 - n) END
	      FROM l RETURNING id),
	  st AS (
	    INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id, status, decided_by_user_id, decided_at, comment)
	    SELECT $1, ('00000000-0000-7000-8000-0000000f01' || lpad(n::text, 2, '0'))::uuid, 1, approver, status,
	           CASE WHEN status = 'pending' THEN NULL ELSE approver END,
	           CASE WHEN status = 'pending' THEN NULL ELSE now() - make_interval(days => 9 - n) END, comment
	      FROM l, (SELECT count(*) FROM ar) done RETURNING 1)
	  INSERT INTO leave_requests (id, tenant_id, employee_id, leave_type_id, start_date, end_date, end_half, days, reason, status, approval_request_id, decision_comment)
	  SELECT ('00000000-0000-7000-8000-0000000f02' || lpad(n::text, 2, '0'))::uuid, $1, emp,
	         ('00000000-0000-7000-8000-0000000f000' || typ)::uuid, s, f, CASE WHEN days = 0.5 THEN 'first_half' ELSE 'full' END, days, reason, status,
	         ('00000000-0000-7000-8000-0000000f01' || lpad(n::text, 2, '0'))::uuid, comment
	    FROM l, (SELECT count(*) FROM st) done`, TenantA, priya, UserA1)
	e.Exec(`INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id) VALUES
	    ($1, '00000000-0000-7000-8000-0000000d0102', '00000000-0000-7000-8000-0000000f0003', 2026, 2, 'Worked through the October release weekend', $2)`, TenantA, UserA1)
}

// seedDemoNotifications gives Asha a few in-app security notifications (S4), one already
// read, so the bell and the inbox have something to show. Types and titles are the
// catalogue's (migration 00009); the bodies are illustrative. Nothing is emailed.
func seedDemoNotifications(e *Env) {
	e.T.Helper()
	e.Exec(`INSERT INTO notifications (tenant_id, recipient_user_id, notification_type, title, body, link_path, created_at, read_at) VALUES
	  ($1, $2, 'security.approval_requested', 'A security change needs approval', 'A role change for Karthik Raman waits for a second administrator.', '/admin/users', now() - interval '20 minutes', NULL),
	  ($1, $2, 'security.action_refused', 'A restricted security action was refused', 'An attempt on a recovery-protected account.', '/me/profile/security', now() - interval '3 hours', NULL),
	  ($1, $2, 'security.approval_decided', 'A security request was decided', NULL, NULL, now() - interval '2 days', now() - interval '1 day')`,
		TenantA, UserA1)
}

// seedDemoNotificationSpread (IMP-135) gives every demo employee with a sign-in a fictional spread
// of the catalogue's notifications, one per category, over the last few days, the older ones read,
// so the bell, the inbox and its category filters have something to show beside the notifications
// the seed's own events wrote. Titles are the catalogue's with illustrative parameters; nothing is
// emailed (no delivery rows). Synthetic data only.
func seedDemoNotificationSpread(e *Env) {
	e.T.Helper()
	e.Exec(`INSERT INTO notifications (tenant_id, recipient_user_id, notification_type, category, title, link_path, created_at, read_at)
	  SELECT u.tenant_id, u.id, t.notification_type, t.category,
	         replace(replace(replace(replace(t.title, '{month}', 'November 2026'), '{date}', '23 Nov 2026'), '{year}', '2026'), '{ticket}', 'HD-2026-0007'),
	         t.link_path, now() - x.n * interval '9 hours', CASE WHEN x.n > 2 THEN now() - x.n * interval '8 hours' END
	    FROM users u
	    JOIN (VALUES (1, 'leave.approved'), (2, 'payroll.payslip_ready'), (3, 'asset.assigned'), (4, 'announcement.published'),
	                 (5, 'helpdesk.ticket_resolved')) x(n, notification_type) ON true
	    JOIN app.notification_types t ON t.notification_type = x.notification_type
	   WHERE u.tenant_id = $1 AND u.status = 'active'
	     AND EXISTS (SELECT 1 FROM employees m WHERE m.tenant_id = u.tenant_id AND m.user_id = u.id)`, TenantA)
}

// seedDemoProjects adds fictional clients, projects, assignments and billing rates (S11), so
// Projects, My projects and billing have something to show. Karthik Raman (ATS-000101)
// manages two projects; Asha A manages the internal one, so the demo's signed-in admin sees the
// project dashboard's "Request a person" (D-61 (d)). Rates are illustrative demo numbers, not real prices.
func seedDemoProjects(e *Env) {
	e.T.Helper()
	// IMP-133: each client's industry, city, fictional primary contact (example.com addresses and
	// numbers from the fictional range) and billing address; projects with external keys.
	e.Exec(`INSERT INTO clients (id, tenant_id, code, name, status, industry, city, contact_name, contact_role, contact_email, contact_phone, billing_address) VALUES
	    ('00000000-0000-7000-8000-0000000e0001', $1, 'NORTHWIND', 'Northwind Retail', 'active', 'Retail', 'Chennai', 'Sunita Rao', 'IT Director',
	     'sunita.rao@northwind.example.com', '+91 44 2811 4500', '14 Cathedral Road, Gopalapuram, Chennai 600086'),
	    ('00000000-0000-7000-8000-0000000e0002', $1, 'BLUEPEAK', 'Bluepeak Logistics', 'active', 'Logistics', 'Bengaluru', 'Rahul Shetty', 'Head of Operations',
	     'rahul.shetty@bluepeak.example.com', '+91 80 4719 2200', '88 Outer Ring Road, Bellandur, Bengaluru 560103'),
	    ('00000000-0000-7000-8000-0000000e0003', $1, 'INTERNAL', 'Acubetech internal', 'active', 'Internal', 'Chennai', NULL, NULL, NULL, NULL, NULL)`, TenantA)
	e.Exec(`INSERT INTO projects (id, tenant_id, client_id, code, name, description, manager_employee_id, billable, estimated_hours, start_date, end_date, status) VALUES
	    ('00000000-0000-7000-8000-0000000e0101', $1, '00000000-0000-7000-8000-0000000e0001', 'NW-PORTAL', 'Customer portal rebuild', 'Rebuild of the self-service portal.', '00000000-0000-7000-8000-0000000d0101', true, 2400, '2026-04-01', NULL, 'active'),
	    ('00000000-0000-7000-8000-0000000e0102', $1, '00000000-0000-7000-8000-0000000e0002', 'BP-TRACK', 'Fleet tracking app', NULL, '00000000-0000-7000-8000-0000000d0101', true, 1200, '2026-07-01', '2027-03-31', 'active'),
	    ('00000000-0000-7000-8000-0000000e0103', $1, '00000000-0000-7000-8000-0000000e0003', 'INT-HRMS', 'Internal HR system', NULL, '00000000-0000-7000-8000-0000000000a5', false, NULL, '2026-01-05', NULL, 'on_hold')`, TenantA)
	e.Exec(`UPDATE projects SET external_key = k.key FROM (VALUES ('NW-PORTAL', 'NWP'), ('BP-TRACK', 'BPT'), ('INT-HRMS', 'HRMS')) k (code, key)
	    WHERE projects.tenant_id = $1 AND projects.code = k.code`, TenantA)
	e.Exec(`INSERT INTO project_assignments (id, tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable, role_on_project) VALUES
	    ('00000000-0000-7000-8000-0000000e0201', $1, '00000000-0000-7000-8000-0000000e0101', '00000000-0000-7000-8000-0000000d0102', '2026-04-01', NULL, 60, true, 'Tech lead'),
	    ('00000000-0000-7000-8000-0000000e0202', $1, '00000000-0000-7000-8000-0000000e0101', '00000000-0000-7000-8000-0000000d0103', '2026-04-01', NULL, 100, true, 'Developer'),
	    ('00000000-0000-7000-8000-0000000e0203', $1, '00000000-0000-7000-8000-0000000e0101', '00000000-0000-7000-8000-0000000d0104', '2026-05-15', NULL, 50, true, 'QA'),
	    ('00000000-0000-7000-8000-0000000e0204', $1, '00000000-0000-7000-8000-0000000e0102', '00000000-0000-7000-8000-0000000d0105', '2026-07-01', NULL, 80, true, 'Developer'),
	    ('00000000-0000-7000-8000-0000000e0205', $1, '00000000-0000-7000-8000-0000000e0102', '00000000-0000-7000-8000-0000000d0102', '2026-07-01', NULL, 40, true, 'Reviewer'),
	    ('00000000-0000-7000-8000-0000000e0206', $1, '00000000-0000-7000-8000-0000000e0103', '00000000-0000-7000-8000-0000000d0112', '2026-01-05', NULL, 30, false, NULL),
	    ('00000000-0000-7000-8000-0000000e0207', $1, '00000000-0000-7000-8000-0000000e0103', '00000000-0000-7000-8000-0000000000a5', '2026-01-05', NULL, 20, false, 'Product owner'),
	    -- IMP-140: the resource planner shows Arjun over-allocated (120%) and Farhan on the bench (25%).
	    ('00000000-0000-7000-8000-0000000e0208', $1, '00000000-0000-7000-8000-0000000e0102', '00000000-0000-7000-8000-0000000d0103', '2026-07-01', NULL, 20, true, 'Reviewer'),
	    ('00000000-0000-7000-8000-0000000e0209', $1, '00000000-0000-7000-8000-0000000e0101', '00000000-0000-7000-8000-0000000d0109', '2026-09-02', NULL, 25, true, 'Developer')`, TenantA)
	e.Exec(`INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, effective_to, hourly_rate, currency) VALUES
	    ($1, '00000000-0000-7000-8000-0000000e0201', '2026-04-01', '2026-10-01', 2200, 'INR'),
	    ($1, '00000000-0000-7000-8000-0000000e0201', '2026-10-01', NULL, 2400, 'INR'),
	    ($1, '00000000-0000-7000-8000-0000000e0202', '2026-04-01', NULL, 1600, 'INR'),
	    ($1, '00000000-0000-7000-8000-0000000e0204', '2026-07-01', NULL, 1800, 'INR')`, TenantA)
}

// seedDemoPeople adds twelve fictional employees to the demo company, with positions across
// its branches and departments and a reporting line, so the directory and profiles have
// something to show. Synthetic names; not real people. IDs ATS-000101 onwards; the company's
// ID sequence continues after them.
func seedDemoPeople(e *Env) {
	e.T.Helper()
	e.Exec(`WITH people (n, first, last, status, joined, branch, dept, desig, mgr) AS (VALUES
	    (101, 'Karthik', 'Raman', 'active', '2017-06-19', 'Chennai head office', 'Engineering', 'Engineering Manager', NULL::int),
	    (102, 'Divya', 'Natarajan', 'active', '2021-07-12', 'Chennai head office', 'Platform', 'Senior Engineer', 101),
	    (103, 'Arjun', 'Subramanian', 'active', '2020-11-08', 'Chennai head office', 'Platform', 'Engineer', 101),
	    (104, 'Meena', 'Krishnan', 'active', '2019-08-01', 'Coimbatore', 'Quality Assurance', 'QA Engineer', 101),
	    (105, 'Vignesh', 'Murugan', 'active', '2022-04-04', 'Bengaluru', 'Engineering', 'Senior Engineer', 101),
	    (106, 'Sneha', 'Pillai', 'probation', '2026-10-15', 'Bengaluru', 'Engineering', 'Engineer', 105),
	    (107, 'Priya', 'Venkatesh', 'active', '2014-03-11', 'Chennai head office', 'Human Resources', 'HR Manager', NULL),
	    (108, 'Lakshmi', 'Sundaram', 'active', '2013-01-02', 'Chennai head office', 'Finance', 'Accountant', NULL),
	    (109, 'Farhan', 'Ahmed', 'probation', '2026-09-02', 'Chennai head office', 'Platform', 'Engineer', 102),
	    (110, 'Karan', 'Mehta', 'on_notice', '2022-01-10', 'Pune', 'Sales', 'Sales Executive', NULL),
	    (111, 'Nithya', 'Raman', 'probation', '2026-11-30', 'Coimbatore', 'IT Support', 'Intern', 104),
	    (112, 'Suresh', 'Babu', 'active', '2015-05-05', 'Chennai head office', 'IT Support', 'Lead Engineer', 107))
	  , ins AS (
	    INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status)
	    SELECT ('00000000-0000-7000-8000-0000000d' || lpad(n::text, 4, '0'))::uuid, $1, 'ATS-' || lpad(n::text, 6, '0'), first, last,
	           lower(first || '.' || last) || '@acubetech.example', joined::date, status
	      FROM people RETURNING id)
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
	  SELECT $1, ('00000000-0000-7000-8000-0000000d' || lpad(p.n::text, 4, '0'))::uuid, p.joined::date,
	         (SELECT id FROM branches WHERE tenant_id = $1 AND name = p.branch),
	         (SELECT id FROM departments WHERE tenant_id = $1 AND name = p.dept),
	         (SELECT id FROM designations WHERE tenant_id = $1 AND name = p.desig),
	         CASE WHEN p.mgr IS NULL THEN NULL ELSE ('00000000-0000-7000-8000-0000000d' || lpad(p.mgr::text, 4, '0'))::uuid END
	    FROM people p, (SELECT count(*) FROM ins) done`, TenantA)
	e.Exec(`UPDATE employee_id_sequences SET next_value = 113 WHERE tenant_id = $1`, TenantA)
}

// OrgAdminCodes are the permissions of the organisation administrator the demo and the
// browser journeys sign in as (structure, settings and holiday calendars), with the timesheet
// settings the Organization admin role holds by default since Z-34b (D-23 (4)).
var OrgAdminCodes = []string{"organization.structure.view", "organization.structure.manage", "organization.settings.view",
	"organization.settings.manage", "holidays.calendar.manage", "holidays.view", "timesheets.settings.manage"}

// AccessAdminCodes are the users and roles permissions of the browser journeys' administrator,
// with "Recover user accounts" (D-03), which the Organization admin role holds by default.
var AccessAdminCodes = []string{"users.view", "users.manage", "users.recovery.manage", "access.roles.view", "access.roles.assign"}

// EmployeeAdminCodes are the employee-record, invitation and bank permissions of the
// journeys' administrator and the demo's Asha (S6a, S6b). The bank codes are sensitive; the
// test role is not two-step protected, as for the other codes (KL-79).
var EmployeeAdminCodes = []string{"employees.directory.view", "employees.records.view", "employees.records.manage",
	"employees.invitations.create", "employees.bank.view", "employees.bank.manage"}

// ProjectAdminCodes are the client, project, assignment and billing permissions of the
// journeys' administrator and the demo's Asha (S11), for all branches (all scope).
var ProjectAdminCodes = []string{"projects.master.view", "projects.master.manage", "projects.assignments.view",
	"projects.assignments.manage", "projects.billing.view", "projects.billing.manage"}

// AuditCodes let the journeys' administrator and the demo's Asha read and export the audit log (S4,
// Z-09a), for all branches, as the Organization admin role does.
var AuditCodes = []string{"audit.view", "audit.export"}

// LeaveCodes let the journeys' administrator and the demo's Asha run leave and decide approvals
// (S10, S7), for all branches.
var LeaveCodes = []string{"leave.view", "leave.manage", "approvals.decide"}

// AttendanceCodes let the journeys' administrator and the demo's Asha read everyone's
// attendance and corrections (S9), for all branches.
var AttendanceCodes = []string{"attendance.view", "attendance.manage"}

// TimesheetCodes let the journeys' administrator and the demo's Asha read everyone's
// timesheets (S12), for all branches.
var TimesheetCodes = []string{"timesheets.view", "timesheets.export"} // the export since Z-34c (D-23 (5), D-08), as HR by default

// AssetCodes let the journeys' administrator and the demo's Asha keep the asset inventory
// (S13), for all branches.
var AssetCodes = []string{"assets.view", "assets.manage"}

// ReportCodes let the journeys' administrator and the demo's Asha open and export the reports (S14,
// Z-09b).
var ReportCodes = []string{"reports.view", "reports.export"}

// SeedBrowser adds, for each fixture company, the default roles and an organisation
// administrator (orgadmin@tenant-a.example and orgadmin@tenant-b.example, the test password)
// for the browser journeys, and a colleague with the Employee role (chitra@...) whose access
// the journeys change. The administrator's test role is not privileged, so no two-step sign-in
// is needed; it may assign the Employee and Project manager codes, which makes it dominate
// the colleague (v16 11.7). A company owner (owner@..., the real Organization admin role)
// keeps an active administrator in the company, without which every revoke and disable is
// refused (delegation_last_admin). Synthetic data only.
func SeedBrowser(e *Env) {
	e.T.Helper()
	e.googleDomains()
	for _, t := range []struct{ tenant, email, name, colleague, holder, code, ids string }{
		{TenantA, "orgadmin@tenant-a.example", "Org Admin A", "chitra@tenant-a.example", "devi@tenant-a.example", "ATS-000900", "a"},
		{TenantB, "orgadmin@tenant-b.example", "Org Admin B", "chitra@tenant-b.example", "devi@tenant-b.example", "TBX-000900", "b"},
	} {
		e.DefaultRoles(t.tenant)
		e.owner(t.tenant, strings.Replace(t.email, "orgadmin@", "owner@", 1))
		e.accessAdmin(e.User(t.tenant, t.email, t.name))
		e.GrantRoleKey(e.User(t.tenant, t.colleague, "Chitra C"), "employee")
		e.securityAdmins(t.tenant, strings.TrimPrefix(t.email, "orgadmin@"))
		// An IT administrator for the asset journey (S13): the it_admin role, and the directory
		// to choose whom to hand a device to. A separate account keeps each identifier under
		// the sign-in limit (10 in 15 minutes) across the journeys.
		it := e.User(t.tenant, strings.Replace(t.email, "orgadmin@", "it@", 1), "Ravi IT")
		e.GrantRoleKey(it, "it_admin")
		e.Grant(it, "employees.directory.view")
		// The asset journey's device holder: an employee of their own, so the journey adds no
		// sign-ins to the accounts the other journeys use.
		// The report journey's reader (S14): a test role with the report codes and each module's
		// read code, and reports.export (D-08, Z-09b). The HR system role would need two-step first
		// (it is privileged, v16 11.5).
		// announcements.manage for the announcements real-API journey.
		hr := e.User(t.tenant, strings.Replace(t.email, "orgadmin@", "hr@", 1), "Hema HR")
		e.Grant(hr, "reports.view", "reports.export", "employees.directory.view", "organization.structure.view", "leave.view",
			"attendance.view", "timesheets.view", "projects.master.view", "announcements.manage")
		devi := e.User(t.tenant, t.holder, "Devi D")
		e.GrantRoleKey(devi, "employee")
		f := "00000000-0000-7000-8000-0000000000" + t.ids
		var deviEmp string
		if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status)
		  VALUES ($1, $2, $3, 'Devi', 'D', $4, '2026-01-05', 'active') RETURNING id),
		  p AS (INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		  SELECT $1, x.id, '2026-01-05', $5::uuid, $6::uuid, $7::uuid FROM x)
		  SELECT id::text FROM x`, t.tenant, devi, t.code, t.holder, f+"2", f+"3", f+"4").Scan(&deviEmp); err != nil {
			e.T.Fatal(err)
		}
		seedBrowserPayroll(e, t.tenant, t.email, f, strings.Replace(t.code, "900", "901", 1))
		seedBrowserHelpdesk(e, t.tenant, t.email, f, strings.Replace(t.code, "900", "903", 1))
		seedBrowserExits(e, t.tenant, t.email, f, hr, devi, deviEmp, strings.Replace(t.code, "900", "904", 1))
		seedBrowserLeaver(e, t.tenant, t.email, f, hr, strings.Replace(t.code, "900", "905", 1))
		seedBrowserPlanner(e, t.tenant, t.email, f, hr, strings.Replace(t.code, "-000900", "-00090", 1))
		seedBrowserProfileChanges(e, t.tenant, t.email, f, strings.Replace(t.code, "900", "910", 1))
		// The master data journey (IMP-145): Lata manages the lists and grades for every branch, and
		// Pari, a payroll reader, sees them read-only. Accounts of their own keep the shared ones under
		// the sign-in limit (KL-115).
		e.Grant(e.User(t.tenant, strings.Replace(t.email, "orgadmin@", "lists@", 1), "Lata Lists"), "organization.structure.view", "organization.structure.manage")
		e.Grant(e.User(t.tenant, strings.Replace(t.email, "orgadmin@", "pari@", 1), "Pari Payroll"), "payroll.runs.view", "organization.structure.view")
		// The documents journey (IMP-120): Hema HR opens an employee's record and reviews and
		// uploads their documents.
		e.Grant(hr, "employees.records.view", "employees.documents.view", "employees.documents.manage")
		seedBrowserShifts(e, t.tenant, t.email, f, strings.Replace(t.code, "900", "911", 1))
		// The approval delegation journey (IMP-159): Arya decides approvals and delegates them to
		// Bina, who decides approvals too. Accounts of their own keep the shared ones under the
		// sign-in limit (KL-115).
		e.Grant(e.User(t.tenant, strings.Replace(t.email, "orgadmin@", "arya@", 1), "Arya Approver"), "approvals.decide")
		e.Grant(e.User(t.tenant, strings.Replace(t.email, "orgadmin@", "bina@", 1), "Bina Backup"), "approvals.decide")
		// The legal details journey (IMP-175): Lalit manages the organisation settings for every branch.
		// An account of his own keeps the shared ones under the sign-in limit (KL-115).
		e.Grant(e.User(t.tenant, strings.Replace(t.email, "orgadmin@", "legal@", 1), "Lalit Legal"), "organization.settings.view", "organization.settings.manage")
		// The policies journey (IMP-177): Polly manages policies for every branch; Devi acknowledges them.
		// An account of her own keeps the shared ones under the sign-in limit (KL-115).
		e.Grant(e.User(t.tenant, strings.Replace(t.email, "orgadmin@", "polly@", 1), "Polly Policies"), "policies.manage")
		// The appraisals journey (IMP-183): Apu manages appraisals for every branch; Esha, who reports to
		// Manu, writes her self-review and Manu rates her. Accounts of their own keep the shared ones
		// under the sign-in limit (KL-115).
		seedBrowserAppraisals(e, t.tenant, t.email, f, strings.Replace(t.code, "900", "920", 1))
		// The retention and erasure journey (IMP-186): Ria manages the organisation settings for every
		// branch; Era asks to erase Leena's personal data and Ezra approves it. Accounts of their own
		// keep the shared ones under the sign-in limit (KL-115).
		seedBrowserPrivacy(e, t.tenant, t.email, strings.Replace(t.code, "900", "922", 1))
		// The joiner is added through onboarding, which takes the next code from the company's counter.
		// Since Z-41a (D-32 (4)) the seed's own codes above move the counter past them, so she comes
		// after them and never takes one of their numbers.
		seedBrowserOnboarding(e, t.tenant, t.email, f, hr, deviEmp)
		// IMP-184 (KL-115): accounts of their own for the journeys that shared the administrator,
		// Hema HR and Asha, so that the whole real-API suite runs in one invocation.
		seedBrowserOwnAccounts(e, t.tenant, t.email)
	}
}

// seedBrowserOwnAccounts gives the older real-API journeys accounts of their own (IMP-184, KL-115):
// run in one invocation, the journeys that shared the administrator (orgadmin@...) and Hema HR
// (hr@...) took them past the sign-in limit (10 in 15 minutes per identifier), and the security
// journey counted the sessions other journeys left for Asha and Bala. Each account holds only its
// journeys' codes:
//   - structure@ "Omar Structure": the organisation journey (structure, the security setting, holidays);
//   - settings@ "Sita Settings": email sending, integrations, policy settings and the approval settings;
//   - projects@ "Pranav Projects": the projects and audit log journeys (clients, projects, the audit log);
//   - records@ "Rekha Records": the employee records journey (records, bank, invitation);
//   - docs@ "Dina Documents": the documents and Aadhaar journeys (an employee's documents and IDs);
//   - news@ "Nisha News": the announcements journey;
//   - sec@ "Sami Security": the security journey's own person (sessions, password, two-step), with the
//     Employee role and no employee record, whose sessions no other journey makes.
//
// None of them holds approvals.decide or leave.manage, and each is added after the administrator, so
// every "first holder by user ID" approver rule still picks the administrator. Fictional data only.
func seedBrowserOwnAccounts(e *Env, tenant, adminEmail string) {
	e.T.Helper()
	at := func(local string) string { return strings.Replace(adminEmail, "orgadmin@", local+"@", 1) }
	e.Grant(e.User(tenant, at("structure"), "Omar Structure"), OrgAdminCodes...)
	e.Grant(e.User(tenant, at("settings"), "Sita Settings"), OrgAdminCodes...)
	e.Grant(e.User(tenant, at("projects"), "Pranav Projects"), append(append(append([]string{}, ProjectAdminCodes...), AuditCodes...), "employees.directory.view")...)
	e.Grant(e.User(tenant, at("records"), "Rekha Records"), append(append([]string{}, EmployeeAdminCodes...), "organization.structure.view")...)
	e.Grant(e.User(tenant, at("docs"), "Dina Documents"), "employees.directory.view", "employees.records.view", "employees.documents.view", "employees.documents.manage")
	e.Grant(e.User(tenant, at("news"), "Nisha News"), "announcements.manage", "employees.directory.view", "organization.structure.view")
	e.GrantRoleKey(e.User(tenant, at("sec"), "Sami Security"), "employee")
}

// seedBrowserPrivacy gives the retention and erasure journey (IMP-186) an org admin for the settings
// (ria@..., "Ria Retention"), two HR people holding employees.erasure.manage for every branch
// (era@..., "Era Erasure"; ezra@..., "Ezra Approver") and a former employee with contact details and
// no sign-in (Leena L, left 60 days ago). Fictional data only.
func seedBrowserPrivacy(e *Env, tenant, adminEmail, code string) {
	e.T.Helper()
	at := func(local string) string { return strings.Replace(adminEmail, "orgadmin@", local+"@", 1) }
	e.Grant(e.User(tenant, at("ria"), "Ria Retention"), "organization.settings.view", "organization.settings.manage")
	e.Grant(e.User(tenant, at("era"), "Era Erasure"), "employees.erasure.manage")
	e.Grant(e.User(tenant, at("ezra"), "Ezra Approver"), "employees.erasure.manage")
	e.Exec(`INSERT INTO employees (tenant_id, employee_code, first_name, last_name, work_email, joining_date, status, exit_date,
	    personal_email, mobile_phone, current_address)
	  VALUES ($1, $2, 'Leena', 'L', $3, '2025-01-06', 'exited', current_date - 60, 'leena.home@example.test', '9000000922', '12 Imaginary Lane')`,
		tenant, code, at("leena"))
}

// seedBrowserAppraisals gives the appraisals journey (IMP-183) an HR person who manages appraisals
// for every branch (apu@..., "Apu Appraisals"), a manager (manu@..., "Manu M") and an employee who
// reports to him (esha@..., "Esha E"), both at the head office with employee records and the
// Employee role. Fictional data only.
func seedBrowserAppraisals(e *Env, tenant, adminEmail, fixture, code string) {
	e.T.Helper()
	at := func(local string) string { return strings.Replace(adminEmail, "orgadmin@", local+"@", 1) }
	e.Grant(e.User(tenant, at("apu"), "Apu Appraisals"), "appraisals.manage")
	manu := e.User(tenant, at("manu"), "Manu M")
	e.GrantRoleKey(manu, "employee")
	esha := e.User(tenant, at("esha"), "Esha E")
	e.GrantRoleKey(esha, "employee")
	var manuEmp string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status)
	  VALUES ($1, $2, $3, 'Manu', 'M', $4, '2026-01-05', 'active') RETURNING id),
	  p AS (INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $1, x.id, '2026-01-05', $5::uuid, $6::uuid, $7::uuid FROM x)
	  SELECT id::text FROM x`, tenant, manu, code, at("manu"), fixture+"2", fixture+"3", fixture+"4").Scan(&manuEmp); err != nil {
		e.T.Fatal(err)
	}
	e.Exec(`WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status)
	  VALUES ($1, $2, $3, 'Esha', 'E', $4, '2026-01-05', 'active') RETURNING id)
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
	  SELECT $1, x.id, '2026-01-05', $5::uuid, $6::uuid, $7::uuid, $8::uuid FROM x`,
		tenant, esha, strings.Replace(code, "920", "921", 1), at("esha"), fixture+"2", fixture+"3", fixture+"4", manuEmp)
}

// seedBrowserShifts gives the shifts journey (IMP-147) an attendance manager for every branch
// (shifts@..., "Sana Shifts"), who adds a shift and assigns it from the employee's record, and an
// employee of their own at the head office with no punches and no gender recorded (ishaan@...,
// "Ishaan I"), who checks in. Accounts of their own keep the shared ones under the sign-in limit (KL-115).
func seedBrowserShifts(e *Env, tenant, adminEmail, fixture, code string) {
	e.T.Helper()
	at := func(name string) string { return strings.Replace(adminEmail, "orgadmin@", name+"@", 1) }
	e.Grant(e.User(tenant, at("shifts"), "Sana Shifts"), "attendance.view", "attendance.manage", "employees.directory.view", "employees.records.view")
	ishaan := e.User(tenant, at("ishaan"), "Ishaan I")
	e.GrantRoleKey(ishaan, "employee")
	e.Exec(`WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status)
	  VALUES ($1, $2, $3, 'Ishaan', 'I', $4, '2026-01-05', 'active') RETURNING id)
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $1, x.id, '2026-01-05', $5::uuid, $6::uuid, $7::uuid FROM x`, tenant, ishaan, code, at("ishaan"), fixture+"2", fixture+"3", fixture+"4")
	// IMP-157: Farah F works a seven-day shift and never checks in, so each past day of hers is an
	// "Absent?" flag for Sana to decide (no sign-in of her own).
	e.Exec(`WITH s AS (INSERT INTO shifts (tenant_id, name, kind, start_time, end_time, break_minutes, weekdays)
	    VALUES ($1, 'Seven days', 'fixed', '09:00', '18:00', 60, '{1,2,3,4,5,6,7}') RETURNING id),
	  x AS (INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status)
	    VALUES ($1, $2, 'Farah', 'F', '2026-01-05', 'active') RETURNING id),
	  p AS (INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	    SELECT $1, x.id, '2026-01-05', $3::uuid, $4::uuid, $5::uuid FROM x)
	  INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from)
	  SELECT $1, x.id, s.id, '2026-01-05' FROM x, s`, tenant, strings.Replace(code, "911", "912", 1), fixture+"2", fixture+"3", fixture+"4")
}

// seedBrowserProfileChanges gives the profile changes journey (IMP-143) an employee of their own
// at the head office with the Employee role and no bank account yet (uma@..., "Uma U"), so the
// journey adds no sign-ins to the other journeys' accounts. Her bank change goes to the company's
// only holder of both employees.bank.manage and approvals.decide, the journeys' administrator
// (orgadmin@..., EmployeeAdminCodes and LeaveCodes), who approves it in the inbox.
func seedBrowserProfileChanges(e *Env, tenant, adminEmail, fixture, code string) {
	e.T.Helper()
	at := func(local string) string { return strings.Replace(adminEmail, "orgadmin@", local+"@", 1) }
	uma := e.User(tenant, at("uma"), "Uma U")
	e.GrantRoleKey(uma, "employee")
	e.Exec(`WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status)
	  VALUES ($1, $2, $3, 'Uma', 'U', $4, '2026-01-05', 'active') RETURNING id)
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $1, x.id, '2026-01-05', $5::uuid, $6::uuid, $7::uuid FROM x`, tenant, uma, code, at("uma"), fixture+"2", fixture+"3", fixture+"4")
}

// seedBrowserPlanner gives the resource planner journey (IMP-141) a project manager (pm@...,
// "Karthik P", project codes for the head office only, so project scope) who manages POS
// Modernisation, where Arjun is at 80% and Kavya at 30%; Arjun is also at 40% on Warehouse App,
// which has no manager, so he is over-allocated (120%) and Kavya is on the bench. Hema HR reads
// every employee (assignments.view for all branches). Fictional people and projects.
func seedBrowserPlanner(e *Env, tenant, adminEmail, fixture, hrUser, codePrefix string) {
	e.T.Helper()
	at := func(local string) string { return strings.Replace(adminEmail, "orgadmin@", local+"@", 1) }
	pm := e.User(tenant, at("pm"), "Karthik P")
	e.GrantIn(pm, []string{fixture + "2"}, "projects.master.view", "projects.assignments.view", "projects.assignments.manage")
	e.Grant(hrUser, "projects.assignments.view")
	e.Exec(`WITH people (n, first, last, usr) AS (VALUES ('6', 'Karthik', 'P', $2::uuid), ('7', 'Arjun', 'P', NULL), ('8', 'Kavya', 'P', NULL)),
	  x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
	    SELECT $1, usr, $3 || n, first, last, '2026-01-05', 'active' FROM people RETURNING id, employee_code),
	  p AS (INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	    SELECT $1, x.id, '2026-01-05', $4::uuid, $5::uuid, $6::uuid FROM x),
	  c AS (INSERT INTO clients (tenant_id, code, name) VALUES ($1, 'PLAN-KAVERI', 'Kaveri Retail') RETURNING id),
	  pr AS (INSERT INTO projects (tenant_id, client_id, code, name, manager_employee_id, billable, start_date)
	    SELECT $1, c.id, v.code, v.name, CASE WHEN v.managed THEN (SELECT id FROM x WHERE employee_code = $3 || '6') END, v.billable, '2026-01-05'
	      FROM c, (VALUES ('PLN-POS', 'POS Modernisation', true, true), ('PLN-WH', 'Warehouse App', false, false)) v (code, name, managed, billable)
	    RETURNING id, code)
	  INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, allocation_percent, billable)
	  SELECT $1, pr.id, x.id, '2026-01-05', a.pct, pr.code = 'PLN-POS'
	    FROM (VALUES ('PLN-POS', '7', 80), ('PLN-WH', '7', 40), ('PLN-POS', '8', 30)) a (code, n, pct)
	    JOIN pr ON pr.code = a.code JOIN x ON x.employee_code = $3 || a.n`,
		tenant, pm, codePrefix, fixture+"2", fixture+"3", fixture+"4")
}

// seedBrowserHelpdesk adds the help desk journey's people (IMP-117): an IT handler with the IT
// queue's code only (itdesk@..., "Irfan IT"; a test role, so no two-step sign-in) and an
// employee requester at the head office (tara@..., "Tara T", the Employee role), each with their
// own account so the journey adds no sign-ins to the other journeys' accounts.
func seedBrowserHelpdesk(e *Env, tenant, adminEmail, fixture, code string) {
	e.T.Helper()
	at := func(local string) string { return strings.Replace(adminEmail, "orgadmin@", local+"@", 1) }
	e.Grant(e.User(tenant, at("itdesk"), "Irfan IT"), "helpdesk.it.handle")
	tara := e.User(tenant, at("tara"), "Tara T")
	e.GrantRoleKey(tara, "employee")
	e.Exec(`WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status)
	  VALUES ($1, $2, $3, 'Tara', 'T', $4, '2026-01-05', 'active') RETURNING id)
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $1, x.id, '2026-01-05', $5::uuid, $6::uuid, $7::uuid FROM x`, tenant, tara, code, at("tara"), fixture+"2", fixture+"3", fixture+"4")
}

// seedBrowserOnboarding gives the onboarding journey (IMP-122) an HR person who manages
// onboarding for all branches (hr@..., Hema HR) and a joiner who can sign in (joiner@..., "Jaya
// Joshi", the test password): added through POST /hr/onboarding as HR would, joining today in
// the company's time zone at the head office, Engineering, with Devi as her manager, then linked
// to her account, so her status is onboarding and /me/onboarding answers for her.
func seedBrowserOnboarding(e *Env, tenant, adminEmail, fixture, hrUser, manager string) {
	e.T.Helper()
	at := func(local string) string { return strings.Replace(adminEmail, "orgadmin@", local+"@", 1) }
	e.Grant(hrUser, "onboarding.manage")
	var today string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT (now() AT TIME ZONE timezone)::date::text FROM tenants WHERE id = $1`, tenant).Scan(&today); err != nil {
		e.T.Fatal(err)
	}
	hr := e.SignIn(at("hr"))
	o := JSON[struct {
		ID       string
		Employee struct{ ID string }
	}](e.T, e.Do(http.MethodPost, "/api/v1/hr/onboarding", hr, map[string]any{
		"firstName": "Jaya", "lastName": "Joshi", "personalEmail": at("joiner"), "designationId": fixture + "4",
		"departmentId": fixture + "3", "branchId": fixture + "2", "reportingManagerId": manager, "buddyEmployeeId": nil,
		"joiningDate": today, "ctcOffered": "600000.00", "sendWelcomeEmail": false}, "Idempotency-Key", "browser-joiner-"+tenant), 201)
	jaya := e.User(tenant, at("joiner"), "Jaya Joshi")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, jaya, o.Employee.ID)
}

// seedBrowserPayroll adds the payroll journey's people (IMP-086): a payroll person who sets
// up payroll, records salaries and runs the month (no employee record, so nobody's own
// salary is involved); a checker who approves, as maker-checker needs (X-35); and Kavin, an
// employee with the Employee role and a primary bank account, whose payslip the journey
// reads. Each has their own account, so the journey adds no sign-ins to the other journeys'
// accounts. Kavin's account number is fictional and not encrypted (a placeholder ciphertext):
// payroll reads only that a primary account exists, and pages show the last four digits.
func seedBrowserPayroll(e *Env, tenant, adminEmail, fixture, code string) {
	e.T.Helper()
	at := func(local string) string { return strings.Replace(adminEmail, "orgadmin@", local+"@", 1) }
	// Pooja exports the bank advice, the statutory files and the payroll tables (D-08: their own
	// export codes).
	e.Grant(e.User(tenant, at("pay"), "Pooja Payroll"), "payroll.settings.manage", "payroll.salary.manage",
		"payroll.runs.view", "payroll.runs.manage", "employees.bank.view", "payroll.bank_advice.export", "payroll.filings.export",
		"payroll.reports.export")
	e.Grant(e.User(tenant, at("chk"), "Charan Checker"), "payroll.runs.view", "payroll.runs.approve")
	// Z-20 (D-10): the company's payroll adviser, who confirms and locks the statutory rules
	// (e2e/real-api/statutory-rules.spec.ts).
	e.Grant(e.User(tenant, at("adviser"), "Arun Adviser"), "payroll.statutory.confirm")
	kavin := e.User(tenant, at("kavin"), "Kavin K")
	e.GrantRoleKey(kavin, "employee")
	// A fictional account number, sealed as the API seals one, so the bank advice can open it.
	account, sealed := e.sealAccount(tenant, "50100012344321")
	// A fictional PAN for Kavin, sealed as the API seals one (IMP-096); Nila has none, so the run
	// shows the no-PAN exception.
	kavinEmp := uuid.Must(uuid.NewV7()).String()
	pan := e.sealPAN(tenant, kavinEmp, "AAAPK1234K")
	e.Exec(`WITH x AS (INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status)
	  VALUES ($10::uuid, $1, $2, $3, 'Kavin', 'K', $4, '2026-01-05', 'active') RETURNING id),
	  p AS (INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $1, x.id, '2026-01-05', $5::uuid, $6::uuid, $7::uuid FROM x)
	  INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
	  SELECT $8::uuid, $1, x.id, 'Kavin K', $9, '4321', 'HDFC0001234', true FROM x`,
		tenant, kavin, code, at("kavin"), fixture+"2", fixture+"3", fixture+"4", account, sealed, kavinEmp)
	e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5) VALUES ($1, $2, $3, '1234K')`, tenant, kavinEmp, pan)
	// Nila, with no sign-in: her salary is held in the run, then released after approval and
	// paid in the bank advice's second batch (IMP-090).
	nilaAccount, nilaSealed := e.sealAccount(tenant, "50100098761234")
	e.Exec(`WITH x AS (INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status)
	  VALUES ($1, $2, 'Nila', 'K', '2026-01-05', 'active') RETURNING id),
	  p AS (INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $1, x.id, '2026-01-05', $3::uuid, $4::uuid, $5::uuid FROM x)
	  INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
	  SELECT $6::uuid, $1, x.id, 'Nila K', $7, '1234', 'HDFC0001234', true FROM x`,
		tenant, strings.Replace(code, "901", "902", 1), fixture+"2", fixture+"3", fixture+"4", nilaAccount, nilaSealed)
}

// accessAdmin gives a user a test role with the organisation administrator's and the users
// and roles codes, and may assign for the Employee and Project manager codes.
func (e *Env) accessAdmin(userID string) {
	e.T.Helper()
	codes := append(append(append(append(append(append(append(append(append(append([]string{}, OrgAdminCodes...), AccessAdminCodes...), EmployeeAdminCodes...), ProjectAdminCodes...), AuditCodes...), LeaveCodes...), AttendanceCodes...), TimesheetCodes...), AssetCodes...), ReportCodes...)
	e.Grant(userID, codes...)
	e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
	        SELECT DISTINCT ur.tenant_id, ur.role_id, d.permission_code, 'may_assign'
	          FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND NOT r.is_system
	          JOIN app.default_role_permissions d ON d.role_key IN ('employee', 'project_manager') AND d.grant_kind = 'use'
	         WHERE ur.user_id = $1`, userID)
}

// owner adds, once, a company owner holding the default Employee and Organization admin
// roles: the company's active administrator (v16 11.17). Signing in as them needs two-step.
func (e *Env) owner(tenantID, email string) {
	e.T.Helper()
	if e.Count(`SELECT count(*) FROM users WHERE email = $1`, email) > 0 {
		return
	}
	id := e.User(tenantID, email, "Company Owner")
	e.GrantRoleKey(id, "employee")
	e.GrantRoleKey(id, "org_admin")
}

// googleDomains lists each fictional company's own domain for Google sign-in (D-36b), as an
// administrator would; without it Google is unavailable.
func (e *Env) googleDomains() {
	e.Exec(`UPDATE organization_settings SET google_sign_in_domains = '{tenant-a.example}' WHERE tenant_id = $1`, TenantA)
	e.Exec(`UPDATE organization_settings SET google_sign_in_domains = '{tenant-b.example}' WHERE tenant_id = $1`, TenantB)
}
