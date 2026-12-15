//go:build integration

package apitest

import (
	"net/http"
	"time"
)

// seedDemoOnboarding (IMP-121) has Priya Venkatesh, the HR manager, add fictional new joiners at
// every stage through the API: Karan Shah and Ananya Rao with an accepted offer, Rahul Menon (joining
// in 6 days, at risk, with a blocker) and Mohit Verma at documents, Aditi Kulkarni at IT setup
// (her laptop not yet imaged), Deepa Nair joined two days ago, and Vikram Iyer withdrawn. Suresh
// Babu (IT Support) signs in to tick IT's items. Names, dates and offers are synthetic.
func seedDemoOnboarding(e *Env) {
	e.T.Helper()
	ids := map[string]string{}
	var priyaUser, today string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT (SELECT user_id::text FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0107'),
		(SELECT (now() AT TIME ZONE timezone)::date::text FROM tenants WHERE id = $1)`, TenantA).Scan(&priyaUser, &today); err != nil {
		e.T.Fatal(err)
	}
	rows, err := e.D.Owner(e.T).Query(e.T.Context(), `SELECT 'branch:' || name, id::text FROM branches WHERE tenant_id = $1
		UNION ALL SELECT 'dept:' || name, id::text FROM departments WHERE tenant_id = $1
		UNION ALL SELECT 'desig:' || name, id::text FROM designations WHERE tenant_id = $1`, TenantA)
	if err != nil {
		e.T.Fatal(err)
	}
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			e.T.Fatal(err)
		}
		ids[k] = v
	}
	rows.Close()
	day, err := time.Parse("2006-01-02", today)
	if err != nil {
		e.T.Fatal(err)
	}
	on := func(n int) string { return day.AddDate(0, 0, n).Format("2006-01-02") }
	emp := func(n string) string { return "00000000-0000-7000-8000-0000000d0" + n }

	e.Grant(priyaUser, "onboarding.manage")
	priya := e.SignIn("priya.venkatesh@acubetech.example")
	suresh := e.User(TenantA, "suresh.babu@acubetech.example", "Suresh Babu")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = $2`, suresh, emp("112"))
	e.Grant(suresh, "onboarding.it")
	it := e.SignIn("suresh.babu@acubetech.example")

	add := func(key, first, last, email, desig, dept, branch, manager string, buddy any, joining int, ctc string) string {
		e.T.Helper()
		return JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/hr/onboarding", priya, map[string]any{
			"firstName": first, "lastName": last, "personalEmail": email, "designationId": ids["desig:"+desig],
			"departmentId": ids["dept:"+dept], "branchId": ids["branch:"+branch], "reportingManagerId": manager,
			"buddyEmployeeId": buddy, "joiningDate": on(joining), "ctcOffered": ctc, "sendWelcomeEmail": true},
			"Idempotency-Key", "demo-onboarding-"+key), 201).ID
	}
	advance := func(id string, times int) {
		e.T.Helper()
		for i := 0; i < times; i++ {
			Status(e.T, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+id+"/advance", priya, nil), 200, "demo onboarding: advance")
		}
	}
	tick := func(s Session, id, action string, keys ...string) {
		e.T.Helper()
		for _, k := range keys {
			Status(e.T, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+id+"/items/"+k, s, map[string]any{"action": action}), 200, "demo onboarding: "+action+" "+k)
		}
	}
	blocker := func(id, version, note string, joining int) {
		e.T.Helper()
		Status(e.T, e.Do(http.MethodPut, "/api/v1/hr/onboarding/"+id, priya, map[string]any{"buddyEmployeeId": nil, "blockerNote": note, "joiningDate": on(joining)},
			"If-Match", version), 200, "demo onboarding: blocker")
	}

	// Offer accepted.
	add("karan", "Karan", "Shah", "karan.shah@personal.example", "QA Engineer", "Quality Assurance", "Bengaluru", emp("101"), nil, 14, "720000.00")
	add("ananya", "Ananya", "Rao", "ananya.rao@personal.example", "HR Executive", "Human Resources", "Chennai head office", emp("107"), emp("108"), 25, "540000.00")
	// Documents: Rahul has 5 of 13 done, the release letter and Form 11 still missing.
	rahul := add("rahul", "Rahul", "Menon", "rahul.menon@personal.example", "Engineer", "Platform", "Chennai head office", emp("101"), nil, 6, "900000.00")
	blocker(rahul, `"1"`, "Release letter and Form 11 pending", 6)
	advance(rahul, 1)
	tick(priya, rahul, "done", "age", "edu", "bank", "emerg")
	tick(priya, rahul, "verify", "age")
	tick(it, rahul, "done", "mail")
	Status(e.T, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+rahul+"/remind", priya, nil), 200, "demo onboarding: remind")
	mohit := add("mohit", "Mohit", "Verma", "mohit.verma@personal.example", "Engineer", "Engineering", "Pune", emp("105"), emp("105"), 27, "780000.00")
	blocker(mohit, `"1"`, "Education certificates not attested", 27)
	advance(mohit, 1)
	tick(priya, mohit, "done", "age", "ack", "emerg")
	// IT setup: Aditi's documents are in; her laptop is not imaged yet.
	aditi := add("aditi", "Aditi", "Kulkarni", "aditi.kulkarni@personal.example", "Engineer", "Engineering", "Bengaluru", emp("105"), emp("106"), 3, "840000.00")
	tick(priya, aditi, "done", "age", "edu", "rel", "ack", "bank", "uan", "f11", "emerg")
	tick(priya, aditi, "verify", "age", "edu", "rel", "bank")
	tick(it, aditi, "done", "mail")
	blocker(aditi, `"1"`, "Laptop not imaged yet", 3)
	advance(aditi, 2)
	// Joined two days ago, every item done.
	deepa := add("deepa", "Deepa", "Nair", "deepa.nair@personal.example", "Accountant", "Finance", "Chennai head office", emp("108"), emp("103"), -2, "660000.00")
	tick(priya, deepa, "done", "age", "edu", "rel", "ack", "bank", "uan", "f11", "nom", "regime", "prev", "emerg")
	tick(priya, deepa, "verify", "age", "edu", "rel", "bank")
	tick(it, deepa, "done", "laptop", "mail")
	advance(deepa, 3)
	// Withdrawn: accepted another offer.
	vikram := add("vikram", "Vikram", "Iyer", "vikram.iyer@personal.example", "Intern", "IT Support", "Coimbatore", emp("104"), nil, 10, "300000.00")
	Status(e.T, e.Do(http.MethodPost, "/api/v1/hr/onboarding/"+vikram+"/withdraw", priya, map[string]any{"reason": "Accepted another offer"}), 200, "demo onboarding: withdraw")
}
