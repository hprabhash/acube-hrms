package demodata

import (
	"fmt"
	"maps"
	"strings"
	"time"
)

// settings changes a settings page: it reads it, keeps the named fields, applies the changes and
// writes it against the version read.
func (u *user) settings(path string, fields []string, changes obj) {
	now := u.get(path)
	body := obj{}
	for _, f := range fields {
		if v, ok := now[f]; ok {
			body[f] = v
		}
	}
	maps.Copy(body, changes)
	u.do("PUT", path, body, map[string]string{"If-Match": now.str("_etag")})
}

func branches(r *run) {
	hr := r.as("hema")
	r.set("branch BLR", hr.post("/branches", obj{"code": "BLR", "name": "Bengaluru", "city": "Bengaluru", "state": "Karnataka"}).id())
	r.set("branch MUM", hr.post("/branches", obj{"code": "MUM", "name": "Mumbai", "city": "Mumbai", "state": "Maharashtra"}).id())
	hr.changeRow("PUT", "/branches/"+r.get("branch BLR")+"/head-office", "/branches", r.get("branch BLR"), nil)
	for _, d := range hr.rows("/departments") {
		r.set("dept "+d.str("name"), d.id())
	}
	for _, d := range hr.rows("/designations") {
		r.set("title "+d.str("name"), d.id())
	}
	for _, g := range hr.rows("/grades") {
		r.set("grade "+g.str("code"), g.id())
	}
	hr.post("/master-lists/banks/values", obj{"label": "Sahyadri Demo Bank"})
	hr.post("/job-openings", obj{"title": "Senior Software Engineer", "departmentId": r.get("dept Engineering"), "branchId": r.get("branch BLR"),
		"designationId": r.get("title Senior Software Engineer"), "positions": 2, "targetDate": r.day(60)})
	hr.post("/job-openings", obj{"title": "Sales Executive", "departmentId": r.get("dept Sales"), "branchId": r.get("branch MUM"),
		"designationId": r.get("title Executive"), "positions": 1, "targetDate": r.day(45)})
}

// roles are the company's own roles: what the standard ones leave to it. A role with a sensitive
// permission is granted by one organization admin and approved by the other.
func roles(r *run) {
	arun, anita := r.as("arun"), r.as("anita")
	// approve approves the change request the last change of a role made, if it was not done at once.
	approve := func(name, role string) {
		kept := r.keep("request "+name, func() string {
			for _, q := range anita.rows("/role-change-requests") {
				if v, ok := q["baseVersion"].(float64); ok && q["mayDecide"] == true && q.obj("role").id() == role {
					return fmt.Sprintf("%s %d", q.id(), int64(v))
				}
			}
			return ""
		})
		if id, version, ok := strings.Cut(kept, " "); ok {
			anita.post("/role-change-requests/"+id+"/approve", obj{"roleVersion": jsonNumber(version)})
		}
	}
	add := func(name, description string, twoStep bool, codes ...string) {
		role := arun.post("/roles", obj{"name": name, "description": description, "requiresTwoStep": twoStep}).obj("role")
		perms := make([]obj, len(codes))
		for i, c := range codes {
			perms[i] = obj{"code": c, "kind": "use"}
		}
		arun.put("/roles/"+role.id()+"/permissions", obj{"version": role["version"], "permissions": perms})
		r.set("role "+name, role.id())
		approve("permissions of "+name, role.id())
	}
	// grant gives a role, asking the other administrator when it is sensitive. It goes by what the
	// person holds, not by kept answers: a load started again resets the demo users' sign-in, and a
	// grant still waiting then is invalidated (account_changed), so it is asked for anew.
	grant := func(by, other *user, role, to string, branches ...string) {
		id, person := r.get("role "+role), r.users[to].id
		body := obj{"roleId": id, "allBranches": len(branches) == 0, "branchIds": []string{}}
		if len(branches) > 0 {
			body["branchIds"] = branches
		}
		held := func() bool {
			for _, x := range by.rows("/users/" + person + "/roles") {
				if x.obj("role").id() == id {
					return true
				}
			}
			return false
		}
		approveOpen := func() (last string) {
			for _, q := range other.rows("/role-grant-requests") {
				if v, ok := q["roleVersion"].(float64); ok && q["mayDecide"] == true && q.obj("role").id() == id && q.obj("target").str("userId") == person {
					path := "/role-grant-requests/" + q.id() + "/approve"
					if a := other.try("POST", path, obj{"roleVersion": int64(v)}, nil); a.Status > 299 {
						last = other.refused("POST", path, a)
					}
				}
			}
			return last
		}
		if held() {
			return
		}
		last := approveOpen()
		if !held() {
			path := "/users/" + person + "/roles"
			if a := by.try("POST", path, body, nil); a.Status > 299 {
				last = by.refused("POST", path, a)
			}
			if refusal := approveOpen(); refusal != "" {
				last = refusal
			}
		}
		if !held() {
			stopf("the role %s was not given: %s", role, last)
		}
	}
	add("Approver", "Decides requests from direct reports", false, "approvals.decide", "employees.directory.view", "reports.view", "assets.view")
	add("Payroll records", "Bank accounts, PAN and statutory numbers", true, "employees.bank.manage", "employees.bank.view", "employees.records.view",
		"payroll.salary.view", "payroll.declarations.export", "payroll.loans.export")
	add("Payroll approver", "Approves payroll runs another person prepared", true, "payroll.runs.view", "payroll.runs.approve", "payroll.salary.view")
	add("HR extras", "Exports and the onboarding overview", true, "employees.export", "onboarding.view", "employees.directory.view", "appraisals.export", "attendance.own_export")
	add("Bengaluru attendance", "Sees the Bengaluru branch's attendance and leave", false, "attendance.view", "leave.view")
	grant(anita, arun, "Approver", "arun")
	grant(arun, anita, "Payroll records", "pradeep")
	grant(arun, anita, "Payroll records", "hema")
	grant(arun, anita, "Payroll approver", "hema")
	grant(arun, anita, "HR extras", "hema")
	grant(arun, anita, "Bengaluru attendance", "meera", r.get("branch BLR"))
	// A sensitive permission added to a role people hold is a change request.
	version := r.keep("payroll records version", func() string {
		v, _ := find(arun.rows("/roles"), "id", r.get("role Payroll records"))["version"].(float64)
		return fmt.Sprint(int64(v))
	})
	perms := []obj{}
	for _, c := range []string{"employees.bank.manage", "employees.bank.view", "employees.records.view", "payroll.salary.view", "payroll.declarations.export",
		"payroll.loans.export", "payroll.reimbursements.export"} {
		perms = append(perms, obj{"code": c, "kind": "use"})
	}
	arun.put("/roles/"+r.get("role Payroll records")+"/permissions", obj{"version": jsonNumber(version), "permissions": perms})
	approve("payroll records change", r.get("role Payroll records"))
}

func companySettings(r *run) {
	arun, hr := r.as("arun"), r.as("hema")
	name := "Demo company " + r.slug
	arun.settings("/organization/legal-details", nil, obj{
		"legalName": name + " Private Limited", "registeredAddress": "12 Sample Street, Indiranagar, Bengaluru 560038", "pan": "AAACD1234E", "tan": "BLRD01234E",
		"gstin": "29AAACD1234E1Z5", "epfEstablishmentCode": nil, "esiEmployerCode": nil, "ptRegistration": nil, "lwfRegistration": nil,
		"shopsActRegistration": nil, "signatoryName": "Hema Raghavan", "signatoryDesignation": "Senior Manager, Human Resources"})
	logo, sign := arun.upload("letterhead_image", "logo.png", "image/png", samplePNG(160, 48, false)), arun.upload("letterhead_image", "signature.png", "image/png", samplePNG(160, 48, true))
	arun.change("PUT", "/organization/legal-details/letterhead", "/organization/legal-details", obj{"logoFileId": logo, "signatureFileId": sign})
	arun.change("PATCH", "/organization/settings", "/organization/settings", obj{"idleTimeoutMinutes": 120})
	arun.put("/notification-settings", obj{"categories": []obj{{"category": "announcements", "enabled": true}}, "templates": []obj{{"notificationType": "leave.requested", "subject": "Leave to decide at {company}",
		"intro": "Hello {first_name}, a leave request waits for you: {link}", "enabled": true}}})
	arun.settings("/approval-settings", []string{"reminderWorkingDays", "escalationWorkingDays", "delegationEnabled", "hrStepWorkFromHome", "hrStepCorrections"},
		obj{"reminderWorkingDays": 2, "escalationWorkingDays": 4, "delegationEnabled": true})
	arun.settings("/helpdesk/settings", []string{"targets", "reopenDays", "dueSoonPercent"}, obj{"reopenDays": 10})
	hr.settings("/employee-record-settings", []string{"profileStrengthItems", "certificationReminderDays", "travelReminderDays"}, obj{"certificationReminderDays": 45})
	hr.settings("/policy-document-settings", []string{"acknowledgementDefault", "acknowledgementDays", "reminderFirstDays", "reminderLastDays"}, obj{"acknowledgementDays": 14})
	// The sign-in address list stays off: turning it on is asked for, and the other admin says no.
	anita := r.as("anita")
	arun.do("PUT", "/organization/ip-allowlist", obj{"enabled": true, "ranges": []string{"203.0.113.0/24"}, "acceptSelfLockout": true},
		map[string]string{"If-Match": arun.version("/organization/ip-allowlist")})
	if asked := r.keep("address list request", func() string { return anita.get("/organization/ip-allowlist").obj("request").id() }); asked != "" {
		anita.post("/organization/ip-allowlist/requests/"+asked+"/reject", obj{"reason": "Wait until the office addresses are confirmed"})
	}
	arun.post("/policy-settings/ip_allowlist/lock", obj{"reason": "Changed only after the network team confirms the office addresses"})
	arun.put("/retention-settings/terms/helpdesk", obj{"covers": "Help desk tickets, their messages and files", "legalBasis": "Company practice (demo); no statutory period", "countsFrom": "The day the ticket is closed", "recommendedMonths": 36})
	arun.put("/retention-settings/erasure-documents", obj{"documentTypes": []string{"passport", "address_proof"}})
}

func holidays(r *run) {
	hr := r.as("hema")
	for _, c := range hr.rows("/holiday-calendars") {
		year := int(c["year"].(float64))
		for _, h := range [][3]string{{"05-01", "Labour Day", "company"}, {"11-01", "Kannada Rajyotsava", "regional"}, {"12-25", "Christmas", "festival"}} {
			hr.post("/holiday-calendars/"+c.id()+"/holidays", obj{"date": fmt.Sprintf("%d-%s", year, h[0]), "name": h[1], "type": h[2]})
		}
		for _, h := range [][2]string{{"08-26", "Onam"}, {"12-24", "Christmas Eve"}} {
			hr.post("/holiday-calendars/"+c.id()+"/holidays", obj{"date": fmt.Sprintf("%d-%s", year, h[0]), "name": h[1], "type": "festival", "optional": true})
		}
		hr.post("/holiday-calendars/"+c.id()+"/publish", nil)
	}
	r.holidays = map[string]bool{"01-26": true, "05-01": true, "08-15": true, "10-02": true, "11-01": true, "12-25": true}
}

// work is the nth working day from the first day: Monday to Friday, but for the company's holidays.
func (r *run) work(n int) time.Time {
	d, step := r.today, 1
	if n < 0 {
		step, n = -1, -n
	}
	for !r.working(d) {
		d = d.AddDate(0, 0, step)
	}
	for ; n > 0; n-- {
		for d = d.AddDate(0, 0, step); !r.working(d); d = d.AddDate(0, 0, step) {
		}
	}
	return d
}

func (r *run) working(d time.Time) bool {
	return d.Weekday() != time.Saturday && d.Weekday() != time.Sunday && !r.holidays[d.Format("01-02")]
}

func iso(d time.Time) string { return d.Format(time.DateOnly) }

// The leave days are the demo company's own illustrative numbers, set as its HR would.
func leaveRules(r *run) {
	hr := r.as("hema")
	hr.settings("/leave/settings", []string{"crowdWarnPercent", "longLeaveDays", "weeklyOffDays"}, obj{"weeklyOffDays": []int{6, 7}})
	hr.settings("/leave/policy", []string{"leaveLaw", "carryForwardCapShopsAct", "carryForwardCapOsh", "encashmentRate", "sickLeaveCode",
		"sickPaidOnDischarge", "maternityWeeks", "maternityWeeksTwoOrMoreChildren", "maternityWeeksAdoption", "maternityEligibilityDays",
		"miscarriageWeeks", "tubectomyWeeks", "pregnancyIllnessMonths", "paternityDays", "bereavementDays", "medicalBonus", "wfhMonthlyCap",
		"encashRequestLimit", "compOffEnabled", "compOffFullDayMinutes", "compOffHalfDayMinutes", "compOffExpiryDays", "optionalHolidayLimit"},
		obj{"wfhMonthlyCap": 6, "advanceAccrual": true, "compOffEnabled": true, "optionalHolidayLimit": 2, "encashRequestLimit": "10"})
	days := map[string]obj{
		"CL":  {"annualDays": "8", "status": "active"},
		"SL":  {"annualDays": "12", "status": "active"},
		"EL":  {"annualDays": "18", "status": "active", "carryForwardCap": "30", "lapseAtYearEnd": false, "encashOnExit": true},
		"LOP": {"status": "active"}, "CO": {"status": "active"}, "ML": {"status": "active"}, "PL": {"status": "active"}, "BL": {"status": "active"},
	}
	for _, t := range hr.rows("/leave-types") {
		r.set("leave "+t.str("code"), t.id())
		if c, ok := days[t.str("code")]; ok {
			hr.do("PATCH", "/leave-types/"+t.id(), c, map[string]string{"If-Match": t.str("version")})
		}
	}
	r.set("leave OH", hr.post("/leave-types", obj{"code": "OH", "name": "Optional holiday", "paid": true, "kind": "optional_holiday", "accrual": "none"}).id())
}

func payRules(r *run) {
	pay := r.as("pradeep")
	pay.put("/payroll/settings", obj{"payDay": 30, "payableDaysBasis": "calendar", "pfEnabled": true, "esiEnabled": true, "ptCode": "KA", "lwfState": "KA", "defaultRegime": "new"})
	for _, c := range pay.rows("/payroll/components") {
		r.set("pay "+c.str("code"), c.id())
		pay.put("/payroll/components/"+c.id(), obj{"name": c.str("name"), "taxable": c["taxable"], "active": true})
	}
	r.set("pay BONUS", pay.post("/payroll/components", obj{"code": "PERF_BONUS", "name": "Performance bonus", "kind": "earning", "wageClass": "excluded", "taxable": true}).id())
	for i, b := range [][2]string{{"200000.00", "900000.00"}, {"450000.00", "1500000.00"}, {"900000.00", "2400000.00"}, {"1500000.00", "3200000.00"}, {"2200000.00", "4000000.00"}, {"3500000.00", "6000000.00"}} {
		pay.put("/payroll/grade-bands/"+r.get(fmt.Sprintf("grade G%d", i+1)), obj{"ctcMin": b[0], "ctcMax": b[1]})
	}
	pay.settings("/loan-settings", []string{"advancesEnabled", "advanceNetPercent", "advanceMonths", "personalLoansEnabled", "loanLimit", "loanMinServiceYears",
		"loanMonths", "interestFreeUpTo", "annualRateBp", "shareGuidelinePct"}, obj{"advancesEnabled": true, "personalLoansEnabled": true})
	// A change dated ahead: a higher bill threshold from the next tax year.
	claims := pay.get("/claim-settings")
	pay.do("PUT", "/claim-settings", obj{"billThreshold": "1000.00", "managerFirst": claims["managerFirst"], "benefitTypesEnabled": claims["benefitTypesEnabled"]},
		map[string]string{"If-Match": claims.str("_etag"), "Effective-From": iso(april(taxYear(r.today) + 1))})
	pay.settings("/payroll/settings/payslip-template", []string{"showPan", "showBank", "showUan", "showDays", "showLeave", "showYtd", "showProjectedTax", "showSignatory"}, obj{"showSignatory": true})
	// The company's own later version of a rule keeps the provisional values as they are.
	for _, f := range pay.rows("/payroll/statutory-rules") {
		if f.str("family") != "bonus" {
			continue
		}
		v := f.list("versions")
		last := v[len(v)-1]
		pay.post("/payroll/statutory-rules/bonus/versions", obj{"effectiveFrom": fmt.Sprintf("%d-04-01", r.today.Year()+1), "rule": last["rule"],
			"source": last["source"], "reason": "Demo: the same provisional values, kept for next year until they are checked"})
	}
}

func otherRules(r *run) {
	hr, it, pm := r.as("hema"), r.as("imran"), r.as("karthik")
	hr.settings("/timesheet-settings", []string{"deadlineWeekday", "deadlineTime", "weekReminderEnabled", "weekReminderWeekday",
		"weekReminderTime", "dueReminderEnabled", "dueReminderWeekday", "dueReminderTime", "noteAboveHours", "reopenEnabled", "donePercentEnabled"},
		obj{"noteAboveHours": 10, "donePercentEnabled": true})
	pm.settings("/project-settings", []string{"weeklyHours", "leaveDayHours", "underUtilisationPercent", "overUtilisationPercent", "approvalWaitDays"}, obj{"approvalWaitDays": 3})
	categories := []obj{}
	for _, c := range it.get("/accessory-settings").list("categories") {
		categories = append(categories, obj{"id": c.id(), "name": c.str("name"), "active": c["active"]})
	}
	it.settings("/accessory-settings", []string{"lowStockLevel", "repairSlaDays", "replacementSlaDays", "licenceWarningDays"}, obj{"lowStockLevel": 3, "categories": categories})
	hr.settings("/hr/onboarding/settings", []string{"template", "agenda", "thresholds", "joinedStatus"}, obj{})
	hr.settings("/hr/exits/settings", []string{"noticeDaysProbation", "noticeDaysConfirmed", "noticeRecoveryTypes"}, obj{})
}
