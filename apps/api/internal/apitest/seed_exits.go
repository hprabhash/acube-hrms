//go:build integration

package apitest

import (
	"context"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// seedDemoExits (IMP-124) gives the demo company fictional exits in every state, recorded as
// history by the owner (no sign-ins, so the demo's accounts stay under the sign-in limit):
// Meena Krishnan's resignation waits in Asha's approvals inbox (submitted); Farhan Ahmed's was
// accepted by Asha; Karan Mehta's was confirmed by Priya Venkatesh, the HR manager, who holds
// exits.manage; Nithya Raman's internship ends (end of contract) and Suresh Babu, who holds
// exits.clear.it, has cleared IT's item (clearing); Arjun Subramanian withdrew his. Three former
// employees show the later states through their full-and-final settlement runs (IMP-125): Swathi
// Ramesh's is computed (settling), Lalitha Srinivasan's (retired) approved (settled) and Kavya
// Iyer's paid (closed, with her exit interview). The last working
// days of those still serving notice fall after December 2026, so the demo's payroll runs (seeded
// next) pay them in full and the leavers already gone are in no run. Names and dates are synthetic.
func seedDemoExits(e *Env) {
	e.T.Helper()
	var priya, suresh string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT (SELECT user_id::text FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0107'),
		(SELECT user_id::text FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0112')`).Scan(&priya, &suresh); err != nil {
		e.T.Fatal(err)
	}
	e.Grant(priya, "exits.manage")
	e.Grant(suresh, "exits.clear.it")
	// Three former employees, with their positions.
	e.Exec(`WITH people (n, first, last, joined, exited, branch, dept, desig) AS (VALUES
	    (95, 'Swathi', 'Ramesh', '2021-02-01', '2026-09-30', 'Bengaluru', 'Sales', 'Sales Executive'),
	    (96, 'Lalitha', 'Srinivasan', '2016-07-04', '2026-06-30', 'Chennai head office', 'Finance', 'Accountant'),
	    (97, 'Kavya', 'Iyer', '2019-01-07', '2023-03-03', 'Chennai head office', 'Platform', 'Engineer'))
	  , ins AS (
	    INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, work_email, joining_date, status, exit_date)
	    SELECT ('00000000-0000-7000-8000-0000000d' || lpad(n::text, 4, '0'))::uuid, $1, 'ATS-' || lpad(n::text, 6, '0'), first, last,
	           lower(first || '.' || last) || '@acubetech.example', joined::date, 'exited', exited::date
	      FROM people RETURNING id)
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $1, ('00000000-0000-7000-8000-0000000d' || lpad(p.n::text, 4, '0'))::uuid, p.joined::date,
	         (SELECT id FROM branches WHERE tenant_id = $1 AND name = p.branch),
	         (SELECT id FROM departments WHERE tenant_id = $1 AND name = p.dept),
	         (SELECT id FROM designations WHERE tenant_id = $1 AND name = p.desig)
	    FROM people p, (SELECT count(*) FROM ins) done`, TenantA)

	// The cases. d is the company's today; times are relative to it, except the last working
	// days of those serving notice, which stay after December 2026.
	e.Exec(`WITH d AS (SELECT (now() AT TIME ZONE timezone)::date AS d FROM tenants WHERE id = $1),
	  c (n, emp, sep, reason, note, submitted, requested, notice, final, status, consent, accepted, confirmed, withdrawn) AS (
	    SELECT 1, 104, 'resignation', 'Higher studies', 'I have a place for a master''s programme from August.', d - 2, d + 40, 60, NULL::date, 'submitted', true, false, false, false FROM d
	    UNION ALL SELECT 2, 109, 'resignation', 'Relocation', NULL, d - 5, d + 25, 30, NULL, 'accepted', true, true, false, false FROM d
	    UNION ALL SELECT 3, 110, 'resignation', 'Career growth', 'Thank you for the four years in Pune.', d - 20, greatest(date '2027-01-15', d + 31), 60,
	                     greatest(date '2027-01-15', d + 31), 'confirmed', false, false, true, false FROM d
	    UNION ALL SELECT 4, 111, 'end_of_contract', 'Internship ends', NULL, d - 1, greatest(date '2027-01-31', d + 30), 30,
	                     greatest(date '2027-01-31', d + 30), 'clearing', false, false, true, false FROM d
	    UNION ALL SELECT 5, 103, 'resignation', 'Personal', NULL, d - 10, d + 50, 60, NULL, 'withdrawn', false, false, false, true FROM d
	    UNION ALL SELECT 6, 95, 'resignation', 'Career growth', NULL, date '2026-08-01', date '2026-09-30', 60, date '2026-09-30', 'clearing', true, false, true, false
	    UNION ALL SELECT 7, 96, 'retirement', 'Retirement', NULL, date '2026-03-02', date '2026-06-30', 60, date '2026-06-30', 'clearing', false, false, true, false
	    UNION ALL SELECT 8, 97, 'resignation', 'Career growth', NULL, date '2023-01-02', date '2023-03-03', 60, date '2023-03-03', 'clearing', true, false, true, false)
	  INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, note, submitted_on, requested_lwd, notice_days, policy_lwd,
	    final_lwd, shortfall_days, recovery_consent, status, created_by, updated_by, accepted_by, accepted_at, confirmed_by, confirmed_at, withdrawn_at, created_at)
	  SELECT ('00000000-0000-7000-8000-0000000ec' || lpad(n::text, 3, '0'))::uuid, $1, ('00000000-0000-7000-8000-0000000d' || lpad(emp::text, 4, '0'))::uuid,
	         sep, reason, note, submitted, requested, notice, submitted + notice, final,
	         CASE WHEN final IS NULL THEN NULL WHEN sep = 'resignation' THEN greatest(0, (submitted + notice) - final) ELSE 0 END,
	         consent, status, $2, $2,
	         CASE WHEN accepted THEN $3::uuid END, CASE WHEN accepted THEN submitted + time '10:00' END,
	         CASE WHEN confirmed THEN $2::uuid END, CASE WHEN confirmed THEN submitted + 1 + time '10:00' END,
	         CASE WHEN withdrawn THEN submitted + 1 + time '09:00' END, submitted + time '09:00'
	    FROM c`, TenantA, priya, UserA1)
	// Meena's and Farhan's manager steps, for Asha (their managers have no sign-in, so the company's
	// leave approver decides): Meena's waits, Farhan's Asha approved.
	for _, s := range []struct{ n, status string }{{"001", "pending"}, {"002", "approved"}} {
		e.Exec(`WITH r AS (INSERT INTO approval_requests (id, tenant_id, request_type, subject_id, requested_by_user_id, status, submitted_at, decided_at)
		    SELECT ('00000000-0000-7000-8000-0000000ed' || $2::text)::uuid, $1, 'exit.resignation', c.id, e.user_id, $3, c.created_at,
		           CASE WHEN $3::text = 'approved' THEN c.accepted_at END
		      FROM exit_cases c JOIN employees e ON e.id = c.employee_id WHERE c.id = ('00000000-0000-7000-8000-0000000ec' || $2::text)::uuid RETURNING id),
		  s AS (INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id, status, decided_by_user_id, decided_at)
		    SELECT $1, r.id, 1, $4::uuid, $3, CASE WHEN $3::text = 'approved' THEN $4::uuid END,
		           CASE WHEN $3::text = 'approved' THEN (SELECT accepted_at FROM exit_cases WHERE id = ('00000000-0000-7000-8000-0000000ec' || $2::text)::uuid) END FROM r)
		  UPDATE exit_cases SET approval_request_id = (SELECT id FROM r) WHERE id = ('00000000-0000-7000-8000-0000000ec' || $2::text)::uuid`,
			TenantA, s.n, s.status, UserA1)
	}
	// Clearance for the confirmed and later exits: Nithya's IT item cleared by Suresh; everything
	// cleared for those who have left (their last working day has passed; settled below).
	e.Exec(`INSERT INTO exit_clearance_items (tenant_id, case_id, team, state, updated_by, updated_at)
	  SELECT $1, c.id, t, CASE WHEN c.gone OR (c.status = 'clearing' AND t = 'it') THEN 'cleared' ELSE 'pending' END,
	         CASE WHEN c.gone THEN $2::uuid WHEN c.status = 'clearing' AND t = 'it' THEN $3::uuid END,
	         CASE WHEN c.gone THEN c.final_lwd + time '17:00' ELSE now() END
	    FROM (SELECT x.*, x.final_lwd < date '2026-12-01' AS gone FROM exit_cases x) c, unnest(ARRAY['it', 'finance', 'manager', 'hr']) t
	   WHERE c.tenant_id = $1 AND c.status IN ('confirmed', 'clearing')`, TenantA, priya, suresh)
	e.Exec(`INSERT INTO exit_interviews (tenant_id, case_id, interview_on, notes, rehire, updated_by)
	  VALUES ($1, '00000000-0000-7000-8000-0000000ec008', '2023-03-01', 'Leaving for a product role abroad; would return.', 'yes', $2)`, TenantA, priya)
	seedDemoSettlements(e, priya)
}

// seedBrowserExits gives the exits journey (IMP-126) its people: Hema HR (hr@...) manages exits
// for all branches; Ravi IT (it@..., the it_admin role) clears IT's item by that role's default
// grant; Pooja Payroll (pay@...) clears finance's; Devi, who manages the leaver, decides approvals
// so the resignation's step is hers and clears the manager's item; and Leela L (leaver@..., the
// Employee role, the test password), active at the head office since 2024 and reporting to Devi,
// who resigns through the API in the journey.
func seedBrowserExits(e *Env, tenant, adminEmail, fixture, hrUser, deviUser, deviEmp, code string) {
	e.T.Helper()
	at := func(local string) string { return strings.Replace(adminEmail, "orgadmin@", local+"@", 1) }
	e.Grant(hrUser, "exits.manage")
	var pay string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT id::text FROM users WHERE tenant_id = $1 AND email = $2`, tenant, at("pay")).Scan(&pay); err != nil {
		e.T.Fatal(err)
	}
	e.Grant(pay, "exits.clear.finance")
	e.Grant(deviUser, "approvals.decide")
	leela := e.User(tenant, at("leaver"), "Leela L")
	e.GrantRoleKey(leela, "employee")
	e.Exec(`WITH x AS (INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, work_email, joining_date, status)
	  VALUES ($1, $2, $3, 'Leela', 'L', $4, '2024-01-08', 'active') RETURNING id)
	  INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
	  SELECT $1, x.id, '2024-01-08', $5::uuid, $6::uuid, $7::uuid, $8::uuid FROM x`, tenant, leela, code, at("leaver"), fixture+"2", fixture+"3", fixture+"4", deviEmp)
}

// seedBrowserLeaver gives the settlement journey (IMP-126b) a leaver ready to settle: Sana S, with
// no sign-in, at the head office since 2 June 2025, with a primary bank account, a PAN and a salary
// of ₹4,80,000 a year that Pooja Payroll records through the API on a structure of its own ("Base
// pay" half the CTC, a "Fixed allowance" the balance), so the payroll journey's Basic and Special
// allowance stay its own to add. Her resignation, confirmed by Hema HR and cleared by every team,
// is recorded as history. Her last working day is three days before the company's today, or the
// previous month's last day if that is earlier, so this month's run, which the payroll journey
// checks to the rupee, leaves her out. No payroll settings are saved: the payroll journey checks
// that none are, then saves them, and runs first (name order, one worker). Fictional data.
func seedBrowserLeaver(e *Env, tenant, adminEmail, fixture, hrUser, code string) {
	e.T.Helper()
	at := func(local string) string { return strings.Replace(adminEmail, "orgadmin@", local+"@", 1) }
	sana := uuid.Must(uuid.NewV7()).String()
	account, sealed := e.sealAccount(tenant, "50100055556789")
	e.Exec(`WITH x AS (INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status)
	  VALUES ($1::uuid, $2, $3, 'Sana', 'S', '2025-06-02', 'active') RETURNING id),
	  p AS (INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  SELECT $2, x.id, '2025-06-02', $4::uuid, $5::uuid, $6::uuid FROM x)
	  INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
	  SELECT $7::uuid, $2, x.id, 'Sana S', $8, '6789', 'HDFC0001234', true FROM x`,
		sana, tenant, code, fixture+"2", fixture+"3", fixture+"4", account, sealed)
	e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5) VALUES ($1, $2, $3, '6789S')`,
		tenant, sana, e.sealPAN(tenant, sana, "AAAPS6789S"))
	pay := e.SignIn(at("pay"))
	structure := payStructure(e, pay, "Consolidated", "Base pay half of the CTC, a fixed allowance the balance", []payPart{
		{"BASE", "Base pay", "wages", "percent_ctc", "50.00"},
		{"FIXED", "Fixed allowance", "excluded", "balance", nil},
	})
	Status(e.T, e.Do(http.MethodPost, "/api/v1/employees/"+sana+"/salaries", pay, map[string]any{"effectiveFrom": "2025-06-02", "annualCtc": "480000.00",
		"structureId": structure, "reason": "Joining salary"}), 201, "browser seed: Sana's salary")
	// The resignation: 60 days' notice (the confirmed tier's default), served in full.
	e.Exec(`WITH d AS (SELECT (now() AT TIME ZONE timezone)::date AS today FROM tenants WHERE id = $1),
	  l AS (SELECT least(today - 3, date_trunc('month', today)::date - 1) AS lwd FROM d),
	  c AS (INSERT INTO exit_cases (tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
	    final_lwd, shortfall_days, status, created_by, updated_by, confirmed_by, confirmed_at, created_at)
	    SELECT $1, $2, 'resignation', 'Relocation', lwd - 60, lwd, 60, lwd, lwd, 0, 'clearing', $3, $3, $3, lwd - 59 + time '10:00', lwd - 60 + time '09:00'
	      FROM l RETURNING id, final_lwd)
	  INSERT INTO exit_clearance_items (tenant_id, case_id, team, state, updated_by, updated_at)
	  SELECT $1, c.id, t, 'cleared', $3, c.final_lwd + time '17:00' FROM c, unnest(ARRAY['it', 'finance', 'manager', 'hr']) t`, tenant, sana, hrUser)
}

// seedDemoSettlements (IMP-125) gives the three leavers their full-and-final settlement runs, as
// history recorded by the owner: opening each moves its exit to settling, approving to settled
// and paying to closed (migration 00058). Swathi's is computed, Lalitha's approved and Kavya's
// (run ...f350, the contract's example) paid. The amounts are fictional, worked out by the
// provisional rules (BR-EXT-001): pay to the LWD, leave encashment on fixed gross ÷ 26, gratuity on
// Basic × 15 ÷ 26 per year of service from five years.
func seedDemoSettlements(e *Env, priya string) {
	e.T.Helper()
	type line struct {
		code, label, kind, value string
		wage                     bool
		basis                    string
	}
	type run struct {
		id, exit, period, pay, status                   string
		fixed, gross, deductions, net, el, capBase, cap string
		due, gratuityDue, lettersDue                    string
		lines                                           []line
	}
	runs := []run{
		{"00000000-0000-7000-8000-00000000f348", "00000000-0000-7000-8000-0000000ec006", "2026-09-01", "2026-10-05", "computed",
			"45000.00", "121154.00", "7360.00", "113794.00", "8", "18000.00", "9000.00", "2026-10-02", "2026-10-30", "2026-10-10", []line{
				{"BASIC", "Basic", "earning", "18000.00", true, "30 of 30 days of 18,000.00"},
				{"HRA", "House rent allowance", "earning", "9000.00", false, "30 of 30 days of 9,000.00"},
				{"SPECIAL", "Special allowance", "earning", "18000.00", false, "30 of 30 days of 18,000.00"},
				{"LEAVE_ENCASHMENT", "Leave encashment", "earning", "13846.00", false, "Fixed gross 45,000.00 ÷ 26 × 8 days of earned leave"},
				{"GRATUITY", "Gratuity", "earning", "62308.00", false, "Basic 18,000.00 × 15 ÷ 26 × 6 years (5 years 8 months, rounded up past six months)"},
				{"EPF", "Provident Fund (employee)", "deduction", "2160.00", false, "12% of PF wages 18,000.00"},
				{"PT", "Professional tax", "deduction", "200.00", false, "Karnataka slab for the month"},
				{"TDS", "Income tax (TDS)", "deduction", "5000.00", false, "Tax at the margin of the year's approved pay"},
			}},
		{"00000000-0000-7000-8000-00000000f349", "00000000-0000-7000-8000-0000000ec007", "2026-06-01", "2026-07-06", "approved",
			"60000.00", "244616.00", "14000.00", "230616.00", "20", "24000.00", "12000.00", "2026-07-02", "2026-07-30", "2026-07-10", []line{
				{"BASIC", "Basic", "earning", "24000.00", true, "30 of 30 days of 24,000.00"},
				{"HRA", "House rent allowance", "earning", "12000.00", false, "30 of 30 days of 12,000.00"},
				{"SPECIAL", "Special allowance", "earning", "24000.00", false, "30 of 30 days of 24,000.00"},
				{"LEAVE_ENCASHMENT", "Leave encashment", "earning", "46154.00", false, "Fixed gross 60,000.00 ÷ 26 × 20 days of earned leave"},
				{"GRATUITY", "Gratuity", "earning", "138462.00", false, "Basic 24,000.00 × 15 ÷ 26 × 10 years (9 years 11 months, rounded up past six months)"},
				{"EPF", "Provident Fund (employee)", "deduction", "1800.00", false, "12% of PF wages 15,000.00 (the wage ceiling)"},
				{"PT", "Professional tax", "deduction", "200.00", false, "Tamil Nadu half-yearly slab, the month's share"},
				{"TDS", "Income tax (TDS)", "deduction", "12000.00", false, "Tax at the margin of the year's approved pay"},
			}},
		{"00000000-0000-7000-8000-00000000f350", "00000000-0000-7000-8000-0000000ec008", "2023-03-01", "2023-03-07", "disbursed",
			"80000.00", "44665.00", "3372.00", "41293.00", "12", "3097.00", "1548.00", "2023-03-07", "2023-04-02", "2023-03-13", []line{
				{"BASIC", "Basic", "earning", "3097.00", true, "3 of 31 days of 32,000.00"},
				{"HRA", "House rent allowance", "earning", "1548.00", false, "3 of 31 days of 16,000.00"},
				{"SPECIAL", "Special allowance", "earning", "3097.00", false, "3 of 31 days of 32,000.00"},
				{"LEAVE_ENCASHMENT", "Leave encashment", "earning", "36923.00", false, "Fixed gross 80,000.00 ÷ 26 × 12 days of earned leave"},
				{"GRATUITY", "Gratuity", "info", "0.00", false, "Not due: 4 years 1 month of service, under five years"},
				{"EPF", "Provident Fund (employee)", "deduction", "372.00", false, "12% of PF wages 3,097.00"},
				{"TDS", "Income tax (TDS)", "deduction", "3000.00", false, "Tax at the margin of the year's approved pay"},
			}},
	}
	for _, r := range runs {
		e.Exec(`INSERT INTO payroll_runs (id, tenant_id, period, pay_date, kind, label, exit_case_id)
		  SELECT $2, $1, $3, $4, 'settlement', 'Settlement ' || x.employee_code, $5
		    FROM exit_cases c JOIN employees x ON x.id = c.employee_id WHERE c.id = $5`, TenantA, r.id, r.period, r.pay, r.exit)
		e.Exec(`INSERT INTO settlements (tenant_id, run_id, exit_case_id, last_working_day, fixed_gross, gross, deductions, net, receivable,
		    shortfall_days, shortfall_value, notice_pay_days, earned_leave_days, cap_base, cap, settlement_due, gratuity_due, letters_due, gratuity_review)
		  SELECT $1, $2, $3, c.final_lwd, $4, $5, $6, $7, 0, 0, 0, 0, $8, $9, $10, $11, $12, $13, false FROM exit_cases c WHERE c.id = $3`,
			TenantA, r.id, r.exit, r.fixed, r.gross, r.deductions, r.net, r.el, r.capBase, r.cap, r.due, r.gratuityDue, r.lettersDue)
		for i, l := range r.lines {
			e.Exec(`INSERT INTO settlement_lines (tenant_id, run_id, position, code, label, kind, value, wage, basis) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
				TenantA, r.id, i+1, l.code, l.label, l.kind, l.value, l.wage, l.basis)
		}
		e.Exec(`INSERT INTO payroll_run_lines (tenant_id, run_id, employee_id, period_days, paid_days, gross, taxable, deductions, net, flags)
		  SELECT $1, $2, c.employee_id, 30, 30, $3, $3, $4, $5, '{leaver}' FROM exit_cases c WHERE c.id = $6`,
			TenantA, r.id, r.gross, r.deductions, r.net, r.exit)
		// Asha computes and marks paid; Priya, the HR manager, approves (the maker-checker rule).
		// The run's transition stamps who acted from the bound user.
		for _, s := range []struct{ status, by string }{{"computed", UserA1}, {"approved", priya}, {"disbursed", UserA1}} {
			ownerAs(e, s.by, `UPDATE payroll_runs SET status = $2 WHERE id = $1`, r.id, s.status)
			if s.status == r.status {
				break
			}
		}
	}
}

// ownerAs runs one statement on the owner's pool with a user's session bound, as history that records who acted,
// through a session made for it and ended at once (no sign-in, so no sign-in limit is used).
func ownerAs(e *Env, user, sql string, args ...any) {
	e.T.Helper()
	ctx, pool := e.T.Context(), e.D.Owner(e.T)
	token := strings.ReplaceAll(uuid.NewString()+uuid.NewString(), "-", "")
	var session string
	if err := pool.QueryRow(ctx, `INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
	  SELECT tenant_id, id, app.token_hash($2), now() + interval '5 minutes', now() + interval '5 minutes' FROM users WHERE id = $1 RETURNING id::text`,
		user, token).Scan(&session); err != nil {
		e.T.Fatal(err)
	}
	// The data layer binds the session (on the owner's pool, so history skips row security).
	if err := db.NewTenant(pool).Do(ctx, token, db.Write, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		_, err := tx.Exec(ctx, sql, args...)
		return err
	}); err != nil {
		e.T.Fatalf("%s: %v", sql, err)
	}
	e.Exec(`UPDATE sessions SET revoked_at = now() WHERE id = $1`, session)
}
