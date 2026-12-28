package demodata

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

// month is the first of the month that many months from the load's first day.
func (r *run) month(offset int) time.Time {
	return time.Date(r.today.Year(), r.today.Month()+time.Month(offset), 1, 0, 0, 0, 0, time.UTC)
}

func period(d time.Time) string { return d.Format("2006-01") }

// taxYear is the year the tax year of a day starts in (April to March).
func taxYear(d time.Time) int {
	if d.Month() < time.April {
		return d.Year() - 1
	}
	return d.Year()
}

func april(year int) time.Time { return time.Date(year, time.April, 1, 0, 0, 0, 0, time.UTC) }

func later(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

// person is the member with that key.
func person(key string) member {
	for _, m := range everyone() {
		if m.key == key {
			return m
		}
	}
	stopf("no person %s", key)
	return member{}
}

func (r *run) joined(m member) time.Time { return r.today.AddDate(0, 0, -m.joined) }

// The payroll runs of the load: three months paid here, and this month's left open. Months before
// them come as year-to-date totals from "the earlier system".
const firstRun = -3

func salaries(r *run) {
	pay := r.as("pradeep")
	made := pay.post("/payroll/salary-structures/from-template", obj{"name": "Standard", "description": "Basic, house rent allowance and special allowance"})
	r.set("structure", made.obj("structure").id())
	from := april(taxYear(r.month(firstRun - 1)))
	for _, m := range everyone() {
		r.payClerk(m.key).post("/employees/"+r.get("emp "+m.key)+"/salaries", obj{"effectiveFrom": iso(later(from, r.joined(m))), "annualCtc": m.ctc,
			"structureId": r.get("structure"), "reason": "Salary at the start of the tax year"})
	}
	// What the earlier system paid this tax year, up to the month before the first run here.
	upTo := r.month(firstRun - 1)
	year := taxYear(upTo)
	var csv strings.Builder
	for _, m := range everyone() {
		start := later(april(year), time.Date(r.joined(m).Year(), r.joined(m).Month(), 1, 0, 0, 0, 0, time.UTC))
		n := (upTo.Year()-start.Year())*12 + int(upTo.Month()-start.Month()) + 1
		if n < 1 {
			continue
		}
		ctc, err := strconv.Atoi(strings.TrimSuffix(m.ctc, ".00"))
		if err != nil {
			stopf("the salary of %s is not in whole rupees", m.key)
		}
		gross := ctc / 12 * n
		if m.key == "pradeep" {
			continue // never one's own, and nobody else imports them here
		}
		if csv.Len() == 0 {
			csv.WriteString("employee_code,tax_year,paid_through,months_paid,gross,taxable,tds,employee_pf,professional_tax,hra,basic,half_year_gross\n")
		}
		fmt.Fprintf(&csv, "%s,%d,%s,%d,%d,%d,%d,%d,%d,%d,%d,\n", r.get("code "+m.key), year, period(upTo), n, gross, gross, max(0, gross-400000)/10, 1800*n, 200*n, gross/5, gross/2)
	}
	// An import is saved whole or not at all, and its problems come with a 200: rows that are all
	// there already are an earlier start's import, its answer lost.
	for _, p := range pay.post("/ytd-imports", obj{"csv": csv.String(), "save": true}).list("problems") {
		if !strings.HasSuffix(p.str("message"), "are already imported.") {
			stopf("the year-to-date import was refused: %s", p.str("message"))
		}
	}
}

// declared is a tax declaration with nothing but the changes.
func declared(regime string, changes obj) obj {
	zero := func(keys ...string) obj {
		o := obj{}
		for _, k := range keys {
			o[k] = "0.00"
		}
		return o
	}
	d := obj{"regime": regime,
		"section80C":       zero("fixedDeposit", "tuition", "nsc", "nss", "postOffice", "infraBonds", "nscInterest", "lifeInsurance", "elss", "nhb", "homePrincipal", "ppf", "pension80ccc"),
		"otherDeductions":  zero("d80dd", "d80ddb", "d80e", "d80g", "d80dSelf", "d80dParents", "nps"),
		"rent":             obj{"monthly": "0.00", "metro": false, "landlordName": nil},
		"homeLoan":         obj{"interest": "0.00", "lender": nil},
		"otherIncome":      zero("savings", "deposits", "rental", "other"),
		"previousEmployer": zero("salary", "pf", "pt", "tds"),
	}
	d["previousEmployer"].(obj)["employed"] = false
	for section, v := range changes {
		for k, x := range v.(obj) {
			d[section].(obj)[k] = x
		}
	}
	return d
}

func declarations(r *run) {
	pay, esha, karthik, meera := r.as("pradeep"), r.as("esha"), r.as("karthik"), r.as("meera")
	year := taxYear(r.today)
	q := fmt.Sprintf("?taxYear=%d", year)
	end := april(year+1).AddDate(0, 0, -1)
	closes := r.today.AddDate(0, 0, 20)
	if closes.After(end) {
		closes = end
	}
	proofs := later(closes, end.AddDate(0, 0, -45))
	pay.put(fmt.Sprintf("/payroll/tax-declaration-windows/%d", year), obj{"opensOn": iso(april(year)), "closesOn": iso(closes), "proofsDue": iso(proofs)})
	esha.put("/me/tax-declaration"+q, declared("old", obj{"section80C": obj{"ppf": "90000.00", "lifeInsurance": "24000.00"},
		"otherDeductions": obj{"d80dSelf": "18000.00"}, "rent": obj{"monthly": "22000.00", "landlordName": "S. Landlord", "landlordPan": "AAAPL1234K"}}))
	esha.post("/me/tax-declaration/submit"+q, nil)
	karthik.put("/me/tax-declaration"+q, declared("new", nil))
	karthik.post("/me/tax-declaration/submit"+q, nil)
	meera.put("/me/tax-declaration"+q, declared("old", obj{"homeLoan": obj{"interest": "160000.00", "lender": "Sahyadri Demo Bank"}}))
	pay.put("/payroll/tax-declarations/"+r.get("emp rohit")+q, obj{"values": declared("old", obj{"section80C": obj{"elss": "60000.00"}}), "submit": true, "reason": "Given on paper; no sign-in yet"})
	pay.post("/payroll/tax-declarations/reminders", obj{"taxYear": year, "employeeIds": []string{r.get("emp meera")}})

	proof := func(section, item, claimed, title string) string {
		body := obj{"section": section, "claimed": claimed, "fileIds": []string{esha.upload("tax_proof", title+".pdf", "application/pdf", r.samplePDF(title))}}
		if item != "" {
			body["item"] = item
		}
		return esha.post("/me/tax-proofs"+q, body).id()
	}
	ppf, insurance := proof("c80", "ppf", "90000.00", "PPF statement"), proof("c80", "lifeInsurance", "24000.00", "Life insurance receipt")
	rent := proof("hra", "", "264000.00", "Rent receipts")
	proof("d80d_self", "", "18000.00", "Health insurance receipt") // waits for payroll
	pay.post("/payroll/tax-proofs/"+ppf+"/verify", obj{"verified": "90000.00"})
	pay.post("/payroll/tax-proofs/"+insurance+"/reject", obj{"reason": "The receipt is for another year; please send this year's"})
	pay.post("/payroll/tax-proofs/"+rent+"/ask", obj{"reason": "Please add the rental agreement"})
	pay.post("/payroll/tax-proof-reminders"+q, nil)
	pay.post("/payroll/tax-proof-push"+q, nil)
}

func claimsAndLoans(r *run) {
	pay, esha, karthik := r.as("pradeep"), r.as("esha"), r.as("karthik")
	types := map[string]string{}
	for _, t := range esha.get("/me/reimbursements").list("types") {
		types[t.obj("type").str("code")] = t.obj("type").id()
	}
	claim := func(u *user, kind, value, purpose string, day time.Time, project string, bill bool) string {
		body := obj{"typeId": types[kind], "expenseDate": iso(day), "value": value, "purpose": purpose, "billKept": bill}
		if project != "" {
			body["projectId"] = r.get("project " + project)
		}
		if bill {
			body["billFileIds"] = []string{u.upload("claim_bill", "bill.pdf", "application/pdf", r.samplePDF("Bill: "+purpose))}
		}
		return u.post("/me/reimbursements", body).id()
	}
	travel := claim(esha, "TRAVEL", "6480.00", "Train to Chennai for the bank's workshop", r.work(-10), "portal", true)
	r.decide(travel, "approve", "")
	pay.post("/payroll/reimbursements/"+travel+"/verify", obj{})
	food := claim(karthik, "FOOD", "1840.00", "Team lunch after the release", r.work(-9), "", true)
	r.decide(food, "approve", "")
	pay.post("/payroll/reimbursements/"+food+"/send-back", obj{"note": "Please add the names of those who attended"})
	phone := claim(karthik, "INTERNET", "999.00", "Home broadband for on-call work", r.work(-7), "", true)
	r.decide(phone, "approve", "")
	claim(esha, "CONVEY", "320.00", "Cab to the client's office", r.work(-2), "portal", false)
	odd := claim(esha, "OTHER", "450.00", "Desk plant", r.work(-6), "", false)
	r.decide(odd, "reject", "Not a business expense")
}

// Payroll prepares a run, and HR's approver approves it.
func (r *run) computeRun(id string) { r.as("pradeep").post("/payroll/runs/"+id+"/compute", nil) }
func (r *run) approveRun(id string) { r.as("hema").post("/payroll/runs/"+id+"/approve", nil) }

func payrollRuns(r *run) {
	pay, hr := r.as("pradeep"), r.as("hema")
	bonus := r.get("pay BONUS")
	open := func(offset int) string {
		return r.set("run "+period(r.month(offset)), pay.post("/payroll/runs", obj{"period": period(r.month(offset))}).id())
	}
	paid := func(id string) {
		pay.post("/payroll/runs/"+id+"/bank-advice", nil)
		pay.post("/payroll/runs/"+id+"/disburse", nil)
	}
	// The first: a bonus, a day's loss of pay, and a salary held, then released.
	one := open(firstRun)
	run := "/payroll/runs/" + one
	pay.post(run+"/variable", obj{"employeeId": r.get("emp rohit"), "componentId": bonus, "value": "15000.00", "note": "Quarterly target met"})
	pay.put(run+"/loss-of-pay/"+r.get("emp suresh"), obj{"days": 1})
	pay.put(run+"/holds/"+r.get("emp tarun"), obj{"reason": "Bank account being changed"})
	r.computeRun(one)
	r.approveRun(one)
	hr.post(run+"/holds/"+r.get("emp tarun")+"/release", obj{"reason": "The new account is verified"})
	paid(one)

	// PF is now deducted, and a payslip is paid: loans and voluntary PF may be asked for.
	loans(r)

	two := open(firstRun + 1)
	r.computeRun(two)
	r.approveRun(two)
	paid(two)

	// A raise from two months back, paid with arrears in the third; which is unlocked once to correct it.
	r.payClerk("sneha").post("/employees/"+r.get("emp sneha")+"/salaries", obj{"effectiveFrom": iso(r.month(firstRun + 1)), "annualCtc": "1050000.00",
		"structureId": r.get("structure"), "reason": "Promotion to Senior Software Engineer"})
	three := open(firstRun + 2)
	r.computeRun(three)
	r.approveRun(three)
	pay.post("/payroll/runs/"+three+"/unlock", obj{"reason": "Pooja's incentive was left out"})
	hr.post("/payroll/runs/"+three+"/unlock/approve", nil)
	pay.post("/payroll/runs/"+three+"/variable", obj{"employeeId": r.get("emp pooja"), "componentId": bonus, "value": "8000.00", "note": "Sales incentive"})
	r.computeRun(three)
	r.approveRun(three)
	paid(three)

	extra := pay.post("/payroll/runs", obj{"kind": "off_cycle", "label": "Spot awards", "period": period(r.month(firstRun + 2))}).id()
	pay.post("/payroll/runs/"+extra+"/variable", obj{"employeeId": r.get("emp ananya"), "componentId": bonus, "value": "5000.00", "note": "Spot award"})
	r.computeRun(extra)
	r.approveRun(extra)
	paid(extra)

	// Unpaid leave asked for after its month was paid: this month's run charges it.
	late := r.month(firstRun+2).AddDate(0, 0, 9)
	for !r.working(late) {
		late = late.AddDate(0, 0, 1)
	}
	unpaid := r.as("imran").post("/me/leave/requests", obj{"leaveTypeId": r.get("leave LOP"), "startDate": iso(late), "endDate": iso(late), "reason": "Personal work; no leave balance used"})
	r.decide(unpaid.id(), "approve", "")

	// This month's is open, computed and not yet approved.
	four := open(firstRun + 3)
	pay.post("/payroll/runs/"+four+"/variable", obj{"employeeId": r.get("emp nikhil"), "componentId": bonus, "value": "12000.00", "note": "Sales incentive"})
	r.computeRun(four)
}

func loans(r *run) {
	pay, esha, karthik, meera := r.as("pradeep"), r.as("esha"), r.as("karthik"), r.as("meera")
	loan := esha.post("/me/loans", obj{"kind": "loan", "principal": "60000.00", "months": 12, "purpose": "Laptop and course fees"})
	pay.post("/payroll/loans/"+loan.id()+"/approve", nil)
	advance := karthik.post("/me/loans", obj{"kind": "advance", "principal": "20000.00", "months": 2, "purpose": "House repairs"})
	pay.post("/payroll/loans/"+advance.id()+"/reject", obj{"reason": "Please ask again after the appraisal month"})
	medical := meera.post("/me/loans", obj{"kind": "loan", "principal": "50000.00", "months": 10, "purpose": "Medical treatment of a parent"})
	pay.post("/payroll/loans/"+medical.id()+"/approve", nil)
	pay.put("/payroll/loans/"+medical.id()+"/perquisite-terms", obj{"medical": true, "insuranceReimbursed": "10000.00", "reason": "Hospital papers seen"})
	vpf := esha.post("/me/vpf", obj{"percent": 5})
	pay.post("/payroll/vpf/"+vpf.id()+"/approve", nil)
	karthik.post("/me/vpf", obj{"percent": 8})
}

func payrollAfter(r *run) {
	pay := r.as("pradeep")
	first := period(r.month(firstRun))
	pay.put("/payroll/filings/tds_deposit/"+first, obj{"filedOn": iso(r.month(firstRun+1).AddDate(0, 0, 5)), "reference": "00012", "bsrCode": "0510308", "note": "Demo entry"})
	pay.put("/payroll/filings/pf/"+first, obj{"filedOn": iso(r.month(firstRun+1).AddDate(0, 0, 11)), "reference": "TRRN1000000001", "note": "Demo entry"})
	pay.post("/payroll/runs/"+r.get("run "+first)+"/ecr", nil)
	cert := pay.upload("tax_certificate", "form-part-c.pdf", "application/pdf", r.samplePDF("Salary particulars (sample, not a real form)"))
	pay.post("/payroll/tax-certificates", obj{"employeeId": r.get("emp esha"), "taxYear": taxYear(r.month(firstRun)), "part": "C", "fileId": cert})
	pay.put("/payroll/report-schedules/register", obj{"frequency": "monthly", "monthDay": 5})
	pay.post("/payroll/reports/exports", obj{"report": "register", "runId": r.get("run " + first), "format": "xlsx"})
}
