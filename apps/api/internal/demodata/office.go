package demodata

import (
	"time"
)

func assets(r *run) {
	it := r.as("imran")
	add := func(tag, category, name, branch, value string, bought int) {
		r.set("asset "+tag, it.post("/assets", obj{"tag": tag, "branchId": r.get("branch " + branch), "category": category, "name": name, "serialNumber": "SN-" + tag,
			"purchaseDate": r.day(-bought), "purchaseValue": value, "vendor": "Example Computers", "warrantyEnd": r.day(1095 - bought)}).id())
	}
	assign := func(tag, who string, days int) string {
		a := it.post("/assets/"+r.get("asset "+tag)+"/assign", obj{"employeeId": r.get("emp " + who), "assignedOn": r.day(-days), "condition": "good"})
		return find(a.list("custody"), "returnedOn", "").id()
	}
	add("LAP-1001", "laptop", "ThinkPad T14", "BLR", "92000.00", 700)
	add("LAP-1002", "laptop", "ThinkPad T14", "BLR", "92000.00", 700)
	add("LAP-1003", "laptop", "Latitude 5440", "BLR", "78000.00", 400)
	add("LAP-1004", "laptop", "Latitude 5440", "MUM", "78000.00", 400)
	add("LAP-1005", "laptop", "MacBook Air", "BLR", "114000.00", 200)
	add("LAP-1006", "laptop", "Latitude 5440", "BLR", "78000.00", 390)
	add("MON-2001", "monitor", "27-inch monitor", "BLR", "18500.00", 600)
	add("PHN-3001", "phone", "Test phone", "BLR", "32000.00", 300)
	assign("LAP-1001", "esha", 380)
	assign("LAP-1002", "rohit", 380)
	assign("LAP-1005", "meera", 180)
	assign("MON-2001", "esha", 300)
	r.set("custody tarun", assign("LAP-1004", "tarun", 390))
	assign("LAP-1003", "vikram", 200)
	assign("PHN-3001", "ananya", 200)
	it.post("/assets/"+r.get("asset LAP-1003")+"/transfer", obj{"employeeId": r.get("emp ananya"), "transferredOn": r.day(-90), "condition": "good", "note": "Vikram moved to a desktop"})
	it.post("/assets/"+r.get("asset PHN-3001")+"/return", obj{"returnedOn": r.day(-40), "condition": "damaged", "note": "Cracked screen", "nextStatus": "in_repair"})
	it.post("/assets/"+r.get("asset PHN-3001")+"/maintenance", obj{"performedOn": r.day(-30), "kind": "repair", "description": "Screen replaced", "vendor": "Example Repairs", "cost": "4200.00"})
	mine := r.as("esha").rows("/me/assets")
	if len(mine) == 0 {
		stopf("the assigned laptop is not shown to its holder")
	}
	for _, a := range mine {
		if a.obj("asset").str("tag") == "LAP-1001" {
			r.as("esha").post("/me/asset-custody/"+a.str("custodyId")+"/acknowledge", nil)
		}
	}
	licence := it.post("/licences", obj{"name": "Design suite", "publisher": "Example Software", "seats": 5, "expiresOn": r.day(25), "notes": "Renewed each year"})
	seat := func(who string, days int) obj {
		return it.post("/licences/"+licence.id()+"/seats", obj{"employeeId": r.get("emp " + who), "assignedOn": r.day(-days)})
	}
	seat("divya", 200)
	seat("gaurav", 180)
	for _, s := range seat("zoya", 150).list("seatList") {
		if s.obj("employee").id() == r.get("emp zoya") {
			it.post("/licences/"+licence.id()+"/seats/"+s.id()+"/release", obj{"releasedOn": r.day(-20)})
		}
	}
	it.post("/licences", obj{"name": "Office tools", "publisher": "Example Software", "seats": 40, "expiresOn": r.day(300)})
}

func accessories(r *run) {
	it := r.as("imran")
	categories := it.get("/accessory-settings").list("categories")
	if len(categories) == 0 {
		stopf("no accessory category")
	}
	add := func(name string, stock int) string {
		return it.post("/accessories", obj{"name": name, "categoryId": r.keep("category of "+name, func() string { return categories[0].id() }), "inStock": stock}).id()
	}
	mice, docks := add("Wireless mouse", 20), add("USB-C dock", 4)
	issue := func(item, who string, n, days int) string {
		all := it.post("/accessories/"+item+"/issue", obj{"employeeId": r.get("emp " + who), "quantity": n, "issuedOn": r.day(-days)}).list("assignments")
		for _, a := range all {
			if a.obj("employee").id() == r.get("emp "+who) {
				return a.id()
			}
		}
		stopf("an accessory issued is not listed")
		return ""
	}
	issue(docks, "esha", 1, 300)
	issue(docks, "meera", 1, 150)
	batch := issue(mice, "suresh", 5, 100)
	it.post("/accessory-assignments/"+batch+"/return", obj{"returnedOn": r.day(-10), "outcome": "returned", "quantity": 2, "note": "Two spare"})
}

func assetRequests(r *run) {
	it, esha, karthik := r.as("imran"), r.as("esha"), r.as("karthik")
	repair := esha.post("/me/asset-requests", obj{"kind": "repair", "assetId": r.get("asset LAP-1001"), "details": "The space bar sticks", "urgency": "normal", "loanerWanted": true})
	it.post("/asset-requests/"+repair.id()+"/advance", obj{"status": "approved"})
	it.post("/asset-requests/"+repair.id()+"/loaner", obj{"assetId": r.get("asset LAP-1006"), "returnBy": r.day(10), "condition": "good"})
	it.post("/asset-requests/"+repair.id()+"/advance", obj{"status": "with_vendor", "note": "Collected by the service centre"})
	karthik.post("/me/asset-requests", obj{"kind": "new_item", "details": "A second monitor for reviews", "urgency": "low"})
	headset := karthik.post("/me/asset-requests", obj{"kind": "new_item", "details": "Noise-cancelling headset", "urgency": "low"})
	it.post("/asset-requests/"+headset.id()+"/advance", obj{"status": "rejected", "note": "Please use the ones in the meeting rooms"})
}

func tickets(r *run) {
	esha, karthik, it, hr, pay := r.as("esha"), r.as("karthik"), r.as("imran"), r.as("hema"), r.as("pradeep")
	open := func(u *user, category, priority, subject, details string) string {
		return u.post("/me/tickets", obj{"category": category, "priority": priority, "subject": subject, "details": details}).obj("ticket").id()
	}
	vpn := open(esha, "it", "high", "VPN drops every few minutes", "Since this morning, on the home network. The office network is fine.")
	esha.post("/tickets/"+vpn+"/attachments", obj{"fileId": esha.upload("ticket_attachment", "vpn-error.png", "image/png", samplePNG(320, 120, false))})
	it.post("/tickets/"+vpn+"/assign", nil)
	it.post("/tickets/"+vpn+"/notes", obj{"body": "Same as last month's certificate problem"})
	it.post("/tickets/"+vpn+"/ask", obj{"message": "Which version does the VPN app show?"})
	esha.post("/tickets/"+vpn+"/messages", obj{"body": "5.2.1"})
	it.post("/tickets/"+vpn+"/resolve", obj{"note": "Updated to 5.3; the old certificate had expired"})
	esha.post("/tickets/"+vpn+"/close", nil)
	esha.post("/tickets/"+vpn+"/rating", obj{"score": 5, "comment": "Quick, thank you"})
	letter := open(karthik, "hr", "normal", "Address letter for a bank", "I need a letter with my current address.")
	hr.post("/tickets/"+letter+"/assign", nil)
	hr.post("/tickets/"+letter+"/messages", obj{"body": "You will have it by tomorrow."})
	slip := open(esha, "payroll", "normal", "Question on last month's payslip", "What is the change in professional tax?")
	pay.post("/tickets/"+slip+"/resolve", obj{"note": "It follows the state's monthly slab; explained on the payslip's last line"})
	esha.post("/tickets/"+slip+"/reopen", nil)
	open(karthik, "facilities", "low", "Meeting room 2 is too cold", "The air conditioning does not go above 19 degrees.")
}

func announcements(r *run) {
	hr := r.as("hema")
	post := func(title, body, icon string, audience obj, pinned bool, when string, at any) obj {
		return hr.post("/hr/announcements", obj{"title": title, "body": body, "audience": audience, "pinned": pinned, "emailRequested": false, "icon": icon, "when": when, "publishAt": at})
	}
	all := obj{"kind": "all"}
	first := post("Welcome to the new HR system", "Your leave, attendance, payslips and requests are all here. This is a demo company: the people and figures are fictional.", "party", all, true, "now", nil)
	post("Holiday calendar published", "The holiday calendar is published. See Holidays for your branch.", "calendar", all, false, "now", nil)
	post("Bengaluru office: lift maintenance", "The lift is being serviced on Saturday. Please use the stairs.", "alert", obj{"kind": "branch", "id": r.get("branch BLR")}, false, "now", nil)
	later := r.keep("announcement time", func() string { return time.Now().Add(72 * time.Hour).UTC().Format(time.RFC3339) })
	post("Town hall next week", "The leadership team answers your questions. The link follows.", "megaphone", all, false, "schedule", later)
	post("Engineering offsite", "Dates to be decided.", "palm", obj{"kind": "department", "id": r.get("dept Engineering")}, false, "draft", nil)
	hr.post("/employees/bulk/announce", obj{"employeeIds": []string{r.get("emp esha"), r.get("emp rohit"), r.get("emp ananya")}, "title": "Fire drill volunteers",
		"body": "You are the volunteers for your floor. Please meet at reception at 4 pm on Friday.", "emailRequested": false})
	r.as("esha").post("/announcements/"+first.id()+"/read", nil)
	r.as("karthik").post("/announcements/"+first.id()+"/read", nil)
}

func policies(r *run) {
	hr, esha := r.as("hema"), r.as("esha")
	book := hr.post("/hr/policies", obj{"title": "Employee handbook", "category": "handbook", "description": "How we work", "acknowledgementRequired": true}).id()
	chapters := []obj{{"title": "Welcome", "body": "This handbook is a sample of a demo company."},
		{"title": "Working hours", "body": "Office hours are 9:30 am to 6:30 pm. Engineering works flexible hours around a shared core."},
		{"title": "Leave", "body": "Ask for leave in the app; your manager decides."}}
	hr.post("/hr/policies/"+book+"/versions", obj{"versionLabel": "1.0", "chapters": chapters, "effectiveFrom": r.day(0), "changeSummary": "First version", "notify": true, "dueOn": r.day(14)})
	mine := find(esha.rows("/policies"), "id", book)
	version := mine.obj("current").id()
	text := esha.get("/policies/" + book + "/versions/" + version)
	for _, c := range text.list("chapters") {
		esha.post("/policies/"+book+"/versions/"+version+"/chapters/"+c.id()+"/read", nil)
	}
	esha.post("/policies/"+book+"/acknowledge", obj{"versionId": version})
	hr.post("/hr/policies/"+book+"/remind", nil)
	chapters = append(chapters, obj{"title": "Working from home", "body": "Up to six days a month, agreed with your manager.", "changed": true, "changeNote": "New chapter"})
	hr.put("/hr/policies/"+book+"/draft", obj{"versionLabel": "1.1", "changeSummary": "Adds working from home", "chapters": chapters})
	travel := hr.post("/hr/policies", obj{"title": "Travel guideline", "category": "guideline", "description": "Booking and claiming business travel", "acknowledgementRequired": false}).id()
	hr.post("/hr/policies/"+travel+"/versions", obj{"fileId": hr.upload("policy_document", "travel-guideline.pdf", "application/pdf", r.samplePDF("Travel guideline")), "versionLabel": "1.0",
		"effectiveFrom": r.day(0), "audience": obj{"kind": "departments", "ids": []string{r.get("dept Sales"), r.get("dept Engineering")}}})
}
