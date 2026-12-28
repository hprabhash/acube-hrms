package demodata

import (
	"fmt"
	"strings"
)

func people(r *run) {
	hr := r.as("hema")
	for i, m := range everyone() {
		pos := obj{"branchId": r.get("branch " + m.branch), "departmentId": r.get("dept " + m.dept), "designationId": r.get("title " + m.title)}
		if m.manager != "" {
			pos["reportingManagerId"] = r.get("emp " + m.manager)
		}
		made := hr.post("/employees", obj{"firstName": m.first, "lastName": m.last, "workEmail": strings.ToLower(m.first+"."+m.last) + "@" + r.slug + ".example",
			"gender": m.gender, "birthDate": m.birth, "joiningDate": r.day(-m.joined), "mobilePhone": fmt.Sprintf("+91 90000 %05d", 10101+i), "status": "active", "position": pos})
		id := r.set("emp "+m.key, made.id())
		r.ids["code "+m.key] = made.str("employeeCode")
		if m.role != "" {
			if err := r.l.Store.DemoDataLink(r.ctx, r.id, r.users[m.key].id, id); err != nil {
				stopf("the %s user was not linked to its employee record", m.roleName)
			}
		}
	}
	hr.changeRow("PUT", "/branches/"+r.get("branch BLR")+"/head", "/branches", r.get("branch BLR"), obj{"employeeId": r.get("emp arun")})
	hr.changeRow("PUT", "/branches/"+r.get("branch MUM")+"/head", "/branches", r.get("branch MUM"), obj{"employeeId": r.get("emp farida")})
}

// payClerk is who records a person's pay and bank details: Payroll, but for their own.
func (r *run) payClerk(key string) *user {
	if key == "pradeep" {
		return r.as("hema")
	}
	return r.as("pradeep")
}

func peopleRecords(r *run) {
	hr := r.as("hema")
	for i, m := range everyone() {
		emp := "/employees/" + r.get("emp "+m.key)
		if m.key != "hema" {
			hr.change("PATCH", emp, emp, obj{"personalEmail": m.first + "." + m.last + "@home.example", "currentAddress": fmt.Sprintf("Flat %d, Sample Residency", 101+i),
				"currentCity": map[string]string{"BLR": "Bengaluru", "MUM": "Mumbai"}[m.branch], "currentPin": map[string]string{"BLR": "560001", "MUM": "400001"}[m.branch],
				"emergencyContactName": "Contact of " + m.first, "emergencyContactRelation": "Family", "emergencyContactPhone": fmt.Sprintf("+91 90000 %05d", 20101+i)})
		}
		pay := r.payClerk(m.key)
		acc := pay.post(emp+"/bank-accounts", obj{"accountHolderName": m.first + " " + m.last, "accountNumber": fmt.Sprintf("5010%010d", 7700+i), "ifsc": "DEMO0000001", "isPrimary": true})
		if m.key != "kavya" && m.key != "zoya" {
			pay.post(emp+"/bank-accounts/"+acc.id()+"/verify", nil)
		}
		pay.put(emp+"/pan", obj{"pan": fmt.Sprintf("AAAPD%04dZ", 1001+i), "inoperative": false})
		numbers := obj{"uan": fmt.Sprintf("1001001001%02d", i+1), "esiIpNumber": nil}
		if m.key == "kavya" {
			numbers["esiIpNumber"] = "3100000011"
		}
		pay.put(emp+"/statutory-numbers", numbers)
	}
	emp := func(key string) string { return "/employees/" + r.get("emp "+key) }
	r.as("pradeep").put(emp("suresh")+"/pt-exemption", obj{"class": "disability"})
	for _, k := range []string{"rohit", "ananya", "esha", "meera"} {
		hr.post(emp(k)+"/verification", nil)
	}
	// A promotion and a move.
	hr.post(emp("sneha")+"/positions", obj{"effectiveFrom": r.day(-120), "branchId": r.get("branch BLR"), "departmentId": r.get("dept Engineering"),
		"designationId": r.get("title Senior Software Engineer"), "reportingManagerId": r.get("emp karthik")})
	notice := int(hr.get("/aadhaar-settings")["noticeVersion"].(float64))
	hr.put(emp("rohit")+"/aadhaar", obj{"last4": "2468", "consent": true, "noticeVersion": max(notice, 1)})

	for _, q := range []struct {
		key, degree, place string
		year               int
	}{{"rohit", "B.E. Computer Science", "Sample Institute of Technology, Pune", 2015}, {"ananya", "B.Tech Information Technology", "Example College, Chennai", 2019}, {"divya", "MBA Marketing", "Example School of Business, Mumbai", 2016}} {
		hr.post(emp(q.key)+"/education/qualifications", obj{"qualification": q.degree, "institution": q.place, "yearCompleted": q.year})
	}
	hr.post(emp("rohit")+"/education/previous-employment", obj{"designation": "Software Engineer", "employer": "Example Software Works", "city": "Pune",
		"startedOn": r.day(-2600), "endedOn": r.day(-930), "duty": "Web applications", "reasonForLeaving": "Growth"})
	hr.post(emp("rohit")+"/skills/skills", obj{"name": "Go", "category": "languages_frameworks", "proficiency": 4, "years": 6})
	hr.post(emp("ananya")+"/skills/skills", obj{"name": "PostgreSQL", "category": "data", "proficiency": 3, "years": 3})
	cert := hr.post(emp("rohit")+"/skills/certifications", obj{"name": "Cloud Practitioner (sample)", "issuer": "Example Certification Board", "issuedOn": r.day(-700), "expiresOn": r.day(30)})
	hr.post(emp("rohit")+"/skills/certifications/"+cert.list("certifications")[0].id()+"/verify", nil)
	hr.first("PUT", emp("divya")+"/passport", obj{"number": "Z0000001", "nameOnPassport": "Divya Menon", "placeOfIssue": "Mumbai",
		"issuedOn": r.day(-2000), "expiresOn": r.day(1650), "ecrStatus": "ecnr"})
	hr.post(emp("divya")+"/visas", obj{"country": "Singapore", "visaType": "Business", "validFrom": r.day(-100), "validUntil": r.day(265), "entries": "multiple"})
	family := hr.post(emp("rohit")+"/family/members", obj{"fullName": "Kiran Deshpande", "relation": "spouse", "birthDate": "1994-05-02", "bloodGroup": "B+"})
	hr.put(emp("rohit")+"/family/nominations/epf", obj{"nominees": []obj{{"familyMemberId": family.list("members")[0].id(), "sharePercent": "100.00"}}})
	hr.post(emp("rohit")+"/family/nominations/epf/verify", nil)
}

func documents(r *run) {
	hr := r.as("hema")
	for _, k := range []string{"rohit", "ananya", "esha", "pooja"} {
		emp := "/employees/" + r.get("emp "+k)
		// What HR attaches itself counts as checked.
		hr.post(emp+"/documents", obj{"fileId": hr.upload("employee_document", "offer-letter-"+k+".pdf", "application/pdf", r.samplePDF("Offer letter")), "documentType": "offer_letter"})
	}
	karthik := r.as("karthik")
	bad := karthik.post("/me/documents", obj{"fileId": karthik.upload("employee_document", "address-proof.pdf", "application/pdf", r.samplePDF("Address proof")), "documentType": "address_proof"})
	hr.post("/employees/"+r.get("emp karthik")+"/documents/"+bad.id()+"/reject", obj{"note": "The page is cut off; please upload the whole page"})
	degree := karthik.post("/me/documents", obj{"fileId": karthik.upload("employee_document", "degree.pdf", "application/pdf", r.samplePDF("Degree certificate")), "documentType": "degree_certificate"})
	hr.post("/employees/"+r.get("emp karthik")+"/documents/"+degree.id()+"/verify", nil)
	hr.post("/employees/bulk/document-request", obj{"employeeIds": []string{r.get("emp esha"), r.get("emp meera"), r.get("emp karthik")}, "documentType": "address_proof",
		"note": "For the yearly address check"})
}

// ownRecords are what people keep themselves.
func ownRecords(r *run) {
	esha, meera := r.as("esha"), r.as("meera")
	esha.change("PUT", "/me/profile/about", "/me/profile", obj{"about": "Backend engineer who likes tidy APIs, long treks and filter coffee."})
	esha.change("PATCH", "/me/profile/contact", "/me/profile", obj{"preferredName": "Esha"})
	notice := int(r.as("hema").get("/aadhaar-settings")["noticeVersion"].(float64))
	esha.put("/me/aadhaar", obj{"last4": "1357", "consent": true, "noticeVersion": max(notice, 1)})
	esha.post("/me/skills/skills", obj{"name": "TypeScript", "category": "languages_frameworks", "proficiency": 3, "years": 4})
	skills := esha.post("/me/skills/skills", obj{"name": "Kubernetes", "category": "cloud_devops", "proficiency": 2, "years": 1})
	meera.put("/employees/"+r.get("emp esha")+"/skills/skills/"+skills.list("skills")[0].id()+"/endorsement", nil)
	esha.post("/me/skills/certifications", obj{"name": "API Design (sample)", "issuer": "Example Certification Board", "issuedOn": r.day(-300)})
	esha.first("PUT", "/me/passport", obj{"number": "Z0000002", "nameOnPassport": "Esha Banerjee", "placeOfIssue": "Kolkata", "issuedOn": r.day(-1000), "expiresOn": r.day(2650)})
	esha.post("/me/family/members", obj{"fullName": "Rina Banerjee", "relation": "mother", "birthDate": "1968-03-11", "gender": "female"})
	family := esha.post("/me/family/members", obj{"fullName": "Tapan Banerjee", "relation": "father", "birthDate": "1964-10-02", "gender": "male"}).list("members")
	esha.put("/me/family/nominations/gratuity", obj{"nominees": []obj{{"familyMemberId": family[0].id(), "sharePercent": "60.00"}, {"familyMemberId": family[1].id(), "sharePercent": "40.00"}}})
	doc := esha.post("/me/documents", obj{"fileId": esha.upload("employee_document", "address-proof.pdf", "application/pdf", r.samplePDF("Address proof")), "documentType": "address_proof"})
	esha.post("/me/change-requests", obj{"changeType": "personal_details", "details": obj{"field": "permanent_address", "permanentAddress": "8 Lake View Road", "permanentCity": "Kolkata",
		"permanentPin": "700029"}, "proofDocumentId": doc.id(), "note": "My parents have moved"})
	bank := meera.post("/me/change-requests", obj{"changeType": "bank_account", "bankAccount": obj{"bankName": "Sahyadri Demo Bank", "accountNumber": "50100000009901", "ifsc": "DEMO0000002",
		"accountHolderName": "Meera Iyer", "accountType": "savings", "makePrimary": false}, "note": "A second account"})
	r.decide(bank.id(), "approve", "")
	esha.put("/me/notification-preferences", obj{"email": []obj{{"category": "announcements", "enabled": false}}})
}
