//go:build integration

package apitest

import (
	"net/http"
	"time"
)

// The demo data of the modules built after the demo seed was last extended (IMP-194), so a manual
// tester signing in as any demo person finds something in each. Everything goes through the API as
// people would, except what can only be history; every name, number and file is fictional, and
// nothing turns email sending on (it stays off, IMP-172) or sets a retention period (off, IMP-185).

// demoToday is the demo company's today, in its time zone.
func demoToday(e *Env) time.Time {
	e.T.Helper()
	var d time.Time
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT (now() AT TIME ZONE timezone)::date FROM tenants WHERE id = $1`, TenantA).Scan(&d); err != nil {
		e.T.Fatal(err)
	}
	return d
}

// demoDay is the date days after t.
func demoDay(t time.Time, days int) string { return t.AddDate(0, 0, days).Format(time.DateOnly) }

// demoDecideInbox decides, as whichever of approvers has it pending, the step of the request about
// subject in their approvals inbox.
func demoDecideInbox(e *Env, approvers []Session, subject string, body map[string]any) {
	e.T.Helper()
	for _, a := range approvers {
		inbox := JSON[struct {
			Data []struct {
				ID, SubjectID string
				Steps         []struct{ ID, Status string }
			}
		}](e.T, e.Do(http.MethodGet, "/api/v1/approvals/inbox", a, nil), 200).Data
		for _, r := range inbox {
			if r.SubjectID != subject {
				continue
			}
			for _, s := range r.Steps {
				if s.Status == "pending" {
					Status(e.T, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+r.ID+"/steps/"+s.ID+"/decision", a, body), 200, "demo: decide "+subject)
					return
				}
			}
		}
	}
	e.T.Fatalf("demo: %s waits in no approver's inbox", subject)
}

// putSettings reads a settings resource, keeps the writable keys, applies the changes and writes it
// back with its version (If-Match), as the settings screens do.
func putSettings(e *Env, s Session, path string, keys []string, changes map[string]any) {
	e.T.Helper()
	got := JSON[map[string]any](e.T, e.Do(http.MethodGet, "/api/v1"+path, s, nil), 200)
	body := map[string]any{}
	for _, k := range keys {
		body[k] = got[k]
	}
	for k, v := range changes {
		body[k] = v
	}
	version, _ := got["version"].(string)
	Status(e.T, e.Do(http.MethodPut, "/api/v1"+path, s, body, "If-Match", version), 200, "demo settings: "+path)
}

// seedDemoWorkFromHome (IMP-154) sets a work-from-home cap of four days a month in the leave policy
// and adds requests: Farhan's two days next week or the week after, approved by his approver (Asha,
// as his manager has no sign-in), and Meena's two days about three weeks ahead, pending in Asha's
// inbox. Seeded before payroll, so the December run is computed on them.
func seedDemoWorkFromHome(e *Env) {
	e.T.Helper()
	asha := e.SignIn("asha@tenant-a.example")
	putSettings(e, asha, "/leave/policy", []string{"leaveLaw", "carryForwardCapShopsAct", "carryForwardCapOsh", "encashmentRate", "sickLeaveCode",
		"sickPaidOnDischarge", "maternityWeeks", "maternityWeeksTwoOrMoreChildren", "maternityWeeksAdoption", "maternityEligibilityDays",
		"miscarriageWeeks", "tubectomyWeeks", "pregnancyIllnessMonths", "paternityDays", "bereavementDays", "medicalBonus", "wfhMonthlyCap"},
		map[string]any{"wfhMonthlyCap": 4})
	ask := func(who Session, from, to, reason string) string {
		e.T.Helper()
		return JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/me/work-from-home", who, map[string]any{"startDate": from, "endDate": to, "reason": reason},
			"Idempotency-Key", "demo-wfh-"+from), 201).ID
	}
	// A Wednesday and Thursday in one month, from the day given on, relative to the demo's today (so
	// a later start keeps them ahead); Meena's skips the week of her pending earned leave.
	today := demoToday(e)
	wedThu := func(from int) (string, string) {
		d := today.AddDate(0, 0, from)
		for d.Weekday() != time.Wednesday || d.AddDate(0, 0, 1).Month() != d.Month() ||
			(d.Format(time.DateOnly) >= "2027-01-04" && d.Format(time.DateOnly) <= "2027-01-08") {
			d = d.AddDate(0, 0, 1)
		}
		return d.Format(time.DateOnly), d.AddDate(0, 0, 1).Format(time.DateOnly)
	}
	from, to := wedThu(7)
	farhan := ask(e.SignIn("farhan.ahmed@acubetech.example"), from, to, "Waiting in for a broadband installation at home")
	demoDecideInbox(e, []Session{asha}, farhan, map[string]any{"decision": "approve"})
	from, to = wedThu(21)
	ask(e.SignIn("meena.krishnan@acubetech.example"), from, to, "Travelling home for the festival; I can test from home")
}

// seedDemoRecentModules (IMP-194) adds the rest: timesheet rules from next week, Priya's approval
// delegation to Asha over the year end, accessories in stock and issued, Aadhaar last four digits
// with consent, three policies with acknowledgements, saved reports with a schedule (it waits:
// email sending is off), the 2026 appraisal cycle at every stage and a pending erasure request for a
// former employee. People: Asha (admin, HR and appraisals), Priya (HR manager, policies), Arjun,
// Meena, Farhan and Suresh (employees).
func seedDemoRecentModules(e *Env) {
	e.T.Helper()
	today := demoToday(e)
	var priyaUser string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT user_id::text FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0107'`).Scan(&priyaUser); err != nil {
		e.T.Fatal(err)
	}
	e.Grant(UserA1, "appraisals.manage", "employees.erasure.manage")
	e.Grant(priyaUser, "policies.manage", "employees.erasure.manage")
	asha := e.SignIn("asha@tenant-a.example")
	priya := e.SignIn("priya.venkatesh@acubetech.example")
	arjun := e.SignIn("arjun.subramanian@acubetech.example")
	meena := e.SignIn("meena.krishnan@acubetech.example")
	suresh := e.SignIn("suresh.babu@acubetech.example")

	// Timesheet rules (IMP-160): a note asked above 10 hours a day; the change applies from next week.
	putSettings(e, asha, "/timesheet-settings", []string{"deadlineWeekday", "deadlineTime", "weekReminderEnabled", "weekReminderWeekday",
		"weekReminderTime", "dueReminderEnabled", "dueReminderWeekday", "dueReminderTime", "noteAboveHours", "reopenEnabled", "donePercentEnabled"},
		map[string]any{"noteAboveHours": 10})

	// Approval delegation (IMP-158): Priya hands her approvals to Asha for seven days from a week ahead.
	Status(e.T, e.Do(http.MethodPost, "/api/v1/me/approval-delegations", priya, map[string]any{"toUserId": UserA1, "startDate": demoDay(today, 7),
		"endDate": demoDay(today, 13), "reason": "Annual leave over the year end"}, "Idempotency-Key", "demo-delegation"), 201, "demo delegation")

	seedDemoAccessories(e, asha, today)

	// Aadhaar last four digits with consent (IMP-170): Asha and Arjun record their own; Asha records
	// Meena's from her signed form. Only four digits are ever kept; these are made up.
	for _, a := range []struct {
		who  Session
		path string
		last string
	}{{asha, "/api/v1/me/aadhaar", "1357"}, {arjun, "/api/v1/me/aadhaar", "2468"}, {asha, "/api/v1/employees/00000000-0000-7000-8000-0000000d0104/aadhaar", "5678"}} {
		Status(e.T, e.Do(http.MethodPut, a.path, a.who, map[string]any{"last4": a.last, "consent": true, "noticeVersion": 1}), 200, "demo Aadhaar "+a.path)
	}

	seedDemoPolicies(e, priya, asha, arjun, meena, today)
	seedDemoSavedReports(e, asha, priyaUser)
	seedDemoAppraisals(e, asha, priya, suresh, today)

	// An erasure request (IMP-185): Lalitha Srinivasan, retired in June, asked in writing to erase her
	// personal contact details; Asha asked, and Priya, the second holder, decides (approving erases
	// at once). Her fictional contact details are history, recorded by the owner.
	e.Exec(`UPDATE employees SET personal_email = 'lalitha.home@example.com', mobile_phone = '9000000096', current_address = '7 Imaginary Street, Mylapore, Chennai 600004'
	         WHERE id = '00000000-0000-7000-8000-0000000d0096'`)
	Status(e.T, e.Do(http.MethodPost, "/api/v1/hr/erasure-requests", asha, map[string]any{"employeeId": "00000000-0000-7000-8000-0000000d0096",
		"reason": "Asked by the former employee in writing to erase her personal contact details."}), 201, "demo erasure request")
}

// seedDemoAccessories (IMP-168) stocks three items under the default categories and issues some:
// a mouse and a charger to Arjun (the charger came back damaged), headsets to Meena and Farhan, which
// leaves one headset, under the low-stock level of two.
func seedDemoAccessories(e *Env, asha Session, today time.Time) {
	e.T.Helper()
	settings := JSON[struct{ Categories []struct{ ID, Name string } }](e.T, e.Do(http.MethodGet, "/api/v1/accessory-settings", asha, nil), 200)
	category := map[string]string{}
	for _, c := range settings.Categories {
		category[c.Name] = c.ID
	}
	type item struct {
		ID          string
		Assignments []struct {
			ID         string
			ReturnedOn *string
		}
	}
	add := func(name, cat string, stock int) string {
		e.T.Helper()
		return JSON[item](e.T, e.Do(http.MethodPost, "/api/v1/accessories", asha, map[string]any{"name": name, "categoryId": category[cat], "inStock": stock}), 201).ID
	}
	issue := func(id, employee string, on int) item {
		e.T.Helper()
		return JSON[item](e.T, e.Do(http.MethodPost, "/api/v1/accessories/"+id+"/issue", asha, map[string]any{"employeeId": employee, "quantity": 1, "issuedOn": demoDay(today, on)}), 200)
	}
	const arjun, meena, farhan = "00000000-0000-7000-8000-0000000d0103", "00000000-0000-7000-8000-0000000d0104", "00000000-0000-7000-8000-0000000d0109"
	mouse := add("Logitech M185 wireless mouse", "Mouse", 8)
	headset := add("Jabra Evolve2 30 headset", "Headset", 3)
	charger := add("65 W USB-C laptop charger", "Charger", 4)
	issue(mouse, arjun, -10)
	issue(headset, meena, -9)
	issue(headset, farhan, -6)
	given := issue(charger, arjun, -12)
	Status(e.T, e.Do(http.MethodPost, "/api/v1/accessory-assignments/"+given.Assignments[0].ID+"/return", asha, map[string]any{"returnedOn": demoDay(today, -3),
		"outcome": "damaged", "note": "Cable frayed near the plug; sent for disposal"}), 200, "demo accessory return")
}

// seedDemoPolicies (IMP-176) has Priya publish three policies, each a small generated PDF labelled as
// a sample: the employee handbook in two editions (Arjun acknowledged the first, so the second waits
// for him again; Asha acknowledged the second), the work-from-home policy (Meena acknowledged it) and
// an IT guideline that needs no acknowledgement. Published notices are in-app only.
func seedDemoPolicies(e *Env, priya, asha, arjun, meena Session, today time.Time) {
	e.T.Helper()
	create := func(title, category, description string, ack bool) string {
		e.T.Helper()
		return JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/hr/policies", priya, map[string]any{"title": title, "category": category,
			"description": description, "acknowledgementRequired": ack}), 201).ID
	}
	publish := func(id, file, effective, summary string) {
		e.T.Helper()
		f := e.UploadFor(priya, "policy_document", file+".pdf", "application/pdf", SamplePDF(file+" (fictional sample)"))
		Status(e.T, e.Do(http.MethodPost, "/api/v1/hr/policies/"+id+"/versions", priya, map[string]any{"fileId": f, "effectiveFrom": effective,
			"changeSummary": summary}), 201, "demo policy: publish "+file)
	}
	acknowledge := func(who Session, id string) {
		e.T.Helper()
		mine := JSON[struct {
			Data []struct {
				ID      string
				Current struct{ ID string }
			}
		}](e.T, e.Do(http.MethodGet, "/api/v1/policies", who, nil), 200).Data
		for _, p := range mine {
			if p.ID == id {
				Status(e.T, e.Do(http.MethodPost, "/api/v1/policies/"+id+"/acknowledge", who, map[string]any{"versionId": p.Current.ID}), 200, "demo policy: acknowledge")
				return
			}
		}
		e.T.Fatalf("demo policy %s is not listed", id)
	}
	handbook := create("Employee handbook", "handbook", "How we work at Acubetech: hours, leave, conduct and benefits (demo).", true)
	publish(handbook, "Employee-handbook-2026", demoDay(today, -30), "First edition.")
	acknowledge(arjun, handbook)
	publish(handbook, "Employee-handbook-2026-rev1", demoDay(today, 0), "Leave and work-from-home sections updated.")
	acknowledge(asha, handbook)
	wfh := create("Work from home policy", "policy", "Who may work from home, how to ask and the monthly cap (demo).", true)
	publish(wfh, "Work-from-home-policy", demoDay(today, -14), "First edition.")
	acknowledge(meena, wfh)
	it := create("IT acceptable use guideline", "guideline", "Using company laptops, accounts and networks safely (demo).", false)
	publish(it, "IT-acceptable-use", demoDay(today, -60), "First edition.")
}

// seedDemoSavedReports (IMP-180) gives Asha three saved reports: this month's headcount, shared with
// a reports role Priya holds and scheduled to her monthly (the schedule waits while email sending is
// off), leave this financial year and last month's attendance.
func seedDemoSavedReports(e *Env, asha Session, priyaUser string) {
	e.T.Helper()
	e.Grant(priyaUser, "reports.view", "employees.directory.view")
	var role string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT ur.role_id::text FROM user_roles ur
		JOIN role_permissions rp ON rp.role_id = ur.role_id AND rp.permission_code = 'reports.view' WHERE ur.user_id = $1 LIMIT 1`, priyaUser).Scan(&role); err != nil {
		e.T.Fatal(err)
	}
	save := func(body map[string]any) string {
		e.T.Helper()
		return JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/reports/saved", asha, body), 201).ID
	}
	headcount := save(map[string]any{"name": "Headcount this month", "reportKey": "headcount", "period": "this_month", "sharedRoleIds": []string{role}})
	save(map[string]any{"name": "Leave this financial year", "reportKey": "leave", "period": "this_financial_year"})
	save(map[string]any{"name": "Attendance last month", "reportKey": "attendance", "period": "last_month"})
	Status(e.T, e.Do(http.MethodPut, "/api/v1/reports/saved/"+headcount+"/schedule", asha, map[string]any{"cadence": "monthly", "dayOfMonth": 1,
		"sendTime": "08:30", "recipientIds": []string{priyaUser}}), 200, "demo saved report schedule")
}

// seedDemoAppraisals (IMP-182) has Asha open the 2026 cycle (everyone in post, rated by their
// manager): Asha and Suresh write their self-reviews; Priya, their manager, rates both; Asha signs
// off Suresh's (she can never sign off her own, which waits for another HR person). Everyone else is
// at the self-review; the managers of most have no sign-in in the demo.
func seedDemoAppraisals(e *Env, asha, priya, suresh Session, today time.Time) {
	e.T.Helper()
	Status(e.T, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles", asha, map[string]any{"year": 2026, "periodStart": "2026-01-01", "periodEnd": "2026-12-31",
		"selfReviewDue": demoDay(today, 14), "managerReviewDue": demoDay(today, 30)}, "Idempotency-Key", "demo-appraisals-2026"), 201, "demo appraisal cycle")
	type appraisal struct {
		ID       string
		Employee struct{ EmployeeId string }
	}
	mine := func(s Session) string {
		e.T.Helper()
		got := JSON[struct{ Data []appraisal }](e.T, e.Do(http.MethodGet, "/api/v1/me/appraisals", s, nil), 200).Data
		if len(got) == 0 {
			e.T.Fatal("demo appraisals: none of my own")
		}
		return got[0].ID
	}
	ashas, sureshs := mine(asha), mine(suresh)
	Status(e.T, e.Do(http.MethodPost, "/api/v1/me/appraisals/"+ashas+"/self-review", asha, map[string]any{
		"selfReview": "Ran the HR system rollout: leave, attendance and payroll live for all four branches; onboarding is next."}), 200, "demo self-review: Asha")
	Status(e.T, e.Do(http.MethodPost, "/api/v1/me/appraisals/"+sureshs+"/self-review", suresh, map[string]any{
		"selfReview": "Moved IT support to the help desk queue and closed most tickets inside the SLA."}), 200, "demo self-review: Suresh")
	for id, r := range map[string]map[string]any{
		ashas:   {"rating": 4, "comments": "Strong year: the rollout landed on time. Next: more delegation to the team."},
		sureshs: {"rating": 3, "comments": "Reliable support; the laptop refresh slipped by a month."},
	} {
		Status(e.T, e.Do(http.MethodPut, "/api/v1/team/appraisals/"+id+"/rating", priya, r), 200, "demo rating")
	}
	Status(e.T, e.Do(http.MethodPost, "/api/v1/hr/appraisals/"+sureshs+"/sign-off", asha, nil), 200, "demo sign-off: Suresh")
}
