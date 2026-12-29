package demodata

import (
	"fmt"
)

func appraisals(r *run) {
	hr, meera, esha, karthik := r.as("hema"), r.as("meera"), r.as("esha"), r.as("karthik")
	year := r.today.Year() - 1
	cycle := hr.post("/hr/appraisal-cycles", obj{"year": year, "periodStart": fmt.Sprintf("%d-01-01", year), "periodEnd": fmt.Sprintf("%d-12-31", year),
		"selfReviewDue": r.day(14), "managerReviewDue": r.day(30)}).obj("cycle").id()
	own := func(u *user) string { return find1(u.rows("/me/appraisals")).id() }
	hers := own(esha)
	esha.put("/me/appraisals/"+hers+"/self-review-draft", obj{"selfReview": "The account summary API went live", "selfScore": 4})
	esha.post("/me/appraisals/"+hers+"/self-review", obj{"selfReview": "The account summary API went live on time, and I mentored two new joiners.", "selfScore": 4})
	karthik.put("/me/appraisals/"+own(karthik)+"/self-review-draft", obj{"selfReview": "Two projects delivered; more to add", "selfScore": nil})
	meera.put("/team/appraisals/"+hers+"/rating", obj{"rating": 4, "comments": "Strong delivery and helpful to the team."})
	hr.post("/hr/appraisals/"+hers+"/sign-off", nil)
	meera.post("/team/appraisals/reminders", obj{"employeeIds": []string{r.get("emp karthik")}})
	hr.post("/hr/appraisal-cycles/"+cycle+"/remind", obj{"kind": "self_review"})
	hr.post("/hr/appraisal-cycles/"+cycle+"/exports", obj{})
}

// find1 is the only or first record of a list that must have one.
func find1(l []obj) obj {
	if len(l) == 0 {
		stopf("a list that should have a record is empty")
	}
	return l[0]
}

func joiners(r *run) {
	hr := r.as("hema")
	add := func(first, last, title, dept, branch, manager, ctc string, days int) obj {
		return hr.post("/hr/onboarding", obj{"firstName": first, "lastName": last, "personalEmail": first + "." + last + "@home.example", "designationId": r.get("title " + title),
			"departmentId": r.get("dept " + dept), "branchId": r.get("branch " + branch), "reportingManagerId": r.get("emp " + manager), "buddyEmployeeId": r.get("emp rohit"),
			"joiningDate": r.day(days), "ctcOffered": ctc, "sendWelcomeEmail": false})
	}
	riya := add("Riya", "Kapoor", "Software Engineer", "Engineering", "BLR", "meera", "780000.00", 12)
	items := hr.get("/hr/onboarding/" + riya.id()).list("items")
	done := 0
	for _, i := range items {
		if i.str("owner") == "hr" && done < 2 {
			hr.post("/hr/onboarding/"+riya.id()+"/items/"+i.str("key"), obj{"action": "done"})
			done++
		}
	}
	hr.post("/hr/onboarding/"+riya.id()+"/advance", nil)
	hr.post("/hr/onboarding/"+riya.id()+"/remind", nil)
	add("Dev", "Malhotra", "Executive", "Sales", "MUM", "nikhil", "460000.00", 25)
	gone := add("Isha", "Bose", "Associate", "Operations", "BLR", "suresh", "300000.00", 18)
	hr.post("/hr/onboarding/"+gone.id()+"/withdraw", obj{"reason": "Accepted another offer"})
}

func exits(r *run) {
	hr, it, pay := r.as("hema"), r.as("imran"), r.as("pradeep")
	// One has left and is settled; one serves notice.
	left := hr.post("/hr/exits", obj{"employeeId": r.get("emp tarun"), "separationType": "resignation", "reason": "Moving to another city", "note": nil,
		"finalLastWorkingDay": r.day(-4), "waivedDays": 0, "waiverReason": nil})
	path := "/hr/exits/" + r.set("exit tarun", left.id())
	hr.post(path+"/asset-recoveries", obj{"custodyId": r.get("custody tarun"), "value": "12000.00", "note": "Laptop not returned by the last working day"})
	hr.post(path+"/interview", obj{"interviewOn": r.day(0), "notes": "Liked the team; wants to be near family.", "rehire": "yes"})
	it.post(path+"/clearance/it", obj{"state": "flagged", "note": "Laptop still to come back"})
	pay.post(path+"/clearance/finance", obj{"state": "cleared", "note": nil})
	leaving := hr.post("/hr/exits", obj{"employeeId": r.get("emp sameer"), "separationType": "resignation", "reason": "Higher studies", "note": nil,
		"finalLastWorkingDay": r.day(30), "waivedDays": 0, "waiverReason": nil})
	it.post("/hr/exits/"+leaving.id()+"/clearance/it", obj{"state": "cleared", "note": nil})
}

func settlement(r *run) {
	pay := r.as("pradeep")
	made := pay.post("/payroll/settlements", obj{"exitId": r.get("exit tarun"), "payDate": r.day(10)})
	id := made.str("runId")
	pay.post("/payroll/settlements/"+id+"/compute", obj{})
	r.as("hema").post("/payroll/settlements/"+id+"/approve", nil)
}

func reports(r *run) {
	hr := r.as("hema")
	saved := hr.post("/reports/saved", obj{"name": "Monthly headcount by branch", "reportKey": "headcount", "period": "last_month", "sharedRoleIds": []string{r.get("role Approver")}})
	hr.put("/reports/saved/"+saved.id()+"/schedule", obj{"cadence": "monthly", "dayOfMonth": 2, "sendTime": "09:00", "recipientIds": []string{r.users["hema"].id}})
	hr.post("/reports/saved", obj{"name": "Leave this quarter", "reportKey": "leave", "period": "this_quarter"})
	hr.put("/reports/favourites/headcount", nil)
	hr.put("/reports/favourites/attendance", nil)
	hr.post("/reports/exports", obj{"report": "leave", "from": r.day(-60), "to": r.day(0), "format": "xlsx"})
	hr.post("/employees/exports", obj{})
	hr.post("/attendance/exports", obj{"month": period(r.month(-1))})
}

func administration(r *run) {
	hr, arun, anita := r.as("hema"), r.as("arun"), r.as("anita")
	month := period(r.month(firstRun + 2))
	hr.post("/attendance/locks/"+month+"/unlock", obj{"reason": "A late correction agreed with payroll"})
	hr.post("/attendance/locks/"+month+"/relock", nil)
	hr.post("/hr/erasure-requests", obj{"employeeId": r.get("emp tarun"), "reason": "Asked by the former employee in writing (demo)"})
	r.keep(enableAgain, func() string { return "imran" })
	arun.post("/users/"+r.users["imran"].id+"/disable", obj{"reason": "suspected_compromise", "note": "Phone lost while travelling"})
	r.enable("imran")
	anita.post("/users/"+r.users["hema"].id+"/recovery", obj{"action": "reset_authenticator"})
}

// enableAgain is kept before a demo user is disabled for the example of it: a load stopped before
// the user is enabled again must do that first, as its earlier steps sign in as that user.
const enableAgain = "user to enable again"

func (r *run) enable(who string) {
	arun, path := r.as("arun"), "/users/"+r.users[who].id
	if arun.get(path).str("status") != "disabled" {
		return
	}
	if a := arun.try("POST", path+"/enable", obj{"reason": "issue_resolved", "note": "Phone found"}, nil); a.Status > 299 {
		stopf("%s", arun.refused("POST", path+"/enable", a))
	}
}
