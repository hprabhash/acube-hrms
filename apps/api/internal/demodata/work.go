package demodata

func projects(r *run) {
	pm, arun, it := r.as("karthik"), r.as("arun"), r.as("imran")
	add := func(key, client, code, name, manager, hours string, billable bool) {
		body := obj{"clientId": r.get("client " + client), "code": code, "name": name, "managerEmployeeId": r.get("emp " + manager), "billable": billable, "startDate": r.day(-150)}
		if hours != "" {
			body["estimatedHours"] = hours
		}
		r.set("project "+key, pm.post("/projects", body).id())
	}
	r.set("client bank", pm.post("/clients", obj{"code": "NBNK", "name": "Nilgiri Example Bank", "industry": "Banking", "city": "Chennai", "contactName": "P. Sample", "contactRole": "Head of IT",
		"contactEmail": "it.head@nilgiri.example", "contactPhone": "+91 90000 30001", "billingAddress": "1 Example Road, Chennai 600001"}).id())
	r.set("client shop", pm.post("/clients", obj{"code": "KSHOP", "name": "Kaveri Example Retail", "industry": "Retail", "city": "Mumbai"}).id())
	r.set("client own", pm.post("/clients", obj{"code": "INT", "name": "Internal work"}).id())
	add("portal", "bank", "NB-PORTAL", "Customer portal", "karthik", "1200.00", true)
	add("stock", "shop", "KS-STOCK", "Stock service", "karthik", "600.00", true)
	add("tools", "own", "INT-TOOLS", "Internal tools", "karthik", "", false)
	for _, a := range []struct {
		project, who, share, part string
		billable                  bool
		rate                      string
	}{{"portal", "esha", "60.00", "Backend", true, "2200.00"}, {"tools", "esha", "20.00", "Backend", false, ""}, {"portal", "rohit", "100.00", "Lead developer", true, "2600.00"},
		{"stock", "ananya", "80.00", "Developer", true, "1600.00"}, {"stock", "vikram", "100.00", "Developer", true, "1500.00"}, {"portal", "sneha", "50.00", "Tester", true, "1700.00"},
		{"portal", "karthik", "40.00", "Project manager", true, "3000.00"}, {"tools", "manoj", "30.00", "Support", false, ""}} {
		made := pm.post("/projects/"+r.get("project "+a.project)+"/assignments", obj{"employeeId": r.get("emp " + a.who), "startDate": r.day(-120), "allocationPercent": a.share,
			"billable": a.billable, "roleOnProject": a.part})
		if a.rate != "" {
			arun.post("/projects/"+r.get("project "+a.project)+"/assignments/"+made.id()+"/billing/rates", obj{"effectiveFrom": r.day(-120), "hourlyRate": obj{"amount": a.rate, "currency": "INR"}})
		}
	}
	next := r.today.AddDate(0, 1, 1-r.today.Day()).Format("2006-01")
	ask := pm.post("/pm/staffing-requests", obj{"projectId": r.get("project stock"), "profile": "Test engineer for the stock service", "percent": 50, "fromMonth": next, "note": "Until the first release"})
	pm.post("/pm/staffing-requests", obj{"projectId": r.get("project portal"), "profile": "Frontend developer", "percent": 100, "fromMonth": next})
	it.post("/staffing-requests/"+ask.id()+"/decision", obj{"outcome": "fulfilled", "note": "Sneha has half her time free"})
}

// timesheets fill the last four weeks for the two who have a sign-in and a project.
func timesheets(r *run) {
	monday := r.today.AddDate(0, 0, -(int(r.today.Weekday())+6)%7)
	titles := []string{"Account summary API", "Review and fixes", "Statement download", "Test data and clean-up", "Release notes"}
	for _, k := range []string{"esha", "karthik"} {
		u := r.as(k)
		for w := 4; w >= 1; w-- {
			week := monday.AddDate(0, 0, -7*w)
			first := ""
			for d := range 5 {
				day := week.AddDate(0, 0, d)
				if !r.working(day) || r.away(k, day) {
					continue
				}
				e := u.post("/me/timesheets/"+iso(week)+"/entries", obj{"workDate": iso(day), "projectId": r.get("project portal"), "jiraRef": "NBP-" + day.Format("102"),
					"title": titles[d], "estimatedHours": 7, "actualHours": 7 + d%2})
				if first == "" {
					first = e.id()
				}
			}
			if first == "" {
				continue
			}
			if w == 1 && k == "karthik" {
				continue // a draft
			}
			u.post("/me/timesheets/"+iso(week)+"/submit", nil)
			id := u.get("/me/timesheets/" + iso(week)).id()
			switch {
			case w == 1:
				r.as("karthik").post("/timesheets/entries/"+first+"/query", obj{"note": "Which part of the account summary was this?"})
			case w == 2 && k == "esha":
				r.decide(id, "reject", "Please split Tuesday between the two tasks")
			default:
				r.decide(id, "approve", "")
			}
		}
	}
}
