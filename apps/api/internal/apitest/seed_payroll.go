//go:build integration

package apitest

import (
	"fmt"
	"net/http"

	"github.com/google/uuid"
)

// The demo's payroll approver (IMP-104): Lakshmi Sundaram, the demo company's accountant.
const demoApproverEmail = "lakshmi.sundaram@acubetech.example"

// demoSalaries are the demo people's illustrative annual CTCs (IMP-104), in force from 1 April
// 2026 or the joining date if later. Nithya, the intern, is ESI-covered and has no PAN.
var demoSalaries = []struct {
	employee, ctc, from string
	pan                 bool
}{
	{"00000000-0000-7000-8000-0000000000a5", "900000.00", "2026-04-01", true}, // Asha A
	{"00000000-0000-7000-8000-0000000d0101", "3000000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0102", "1800000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0103", "1200000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0104", "1000000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0105", "1600000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0106", "700000.00", "2026-10-15", true},
	{"00000000-0000-7000-8000-0000000d0107", "2000000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0108", "1100000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0109", "600000.00", "2026-09-02", true},
	{"00000000-0000-7000-8000-0000000d0110", "800000.00", "2026-04-01", true},
	{"00000000-0000-7000-8000-0000000d0111", "216000.00", "2026-11-30", false},
	{"00000000-0000-7000-8000-0000000d0112", "1400000.00", "2026-04-01", true},
}

// seedDemoPayroll gives the demo company coherent, fictional payroll through the API, so every
// figure comes from the engine (IMP-104): Asha runs payroll and Lakshmi approves; settings on
// the provisional defaults (Chennai professional tax, Tamil Nadu LWF); the Standard structure;
// a salary, a fictional bank account (IFSC DEMO0000001, used by no bank) and, but for Nithya, a
// fictional PAN for everyone; fictional UANs (and an ESI number for the intern); September (the EPF
// ceiling's split month, IMP-194), October and November 2026 paid and December computed, waiting
// for approval. Synthetic data only.
func seedDemoPayroll(e *Env) {
	e.T.Helper()
	e.Grant(UserA1, "payroll.settings.manage", "payroll.salary.manage", "payroll.runs.view", "payroll.runs.manage",
		"payroll.bank_advice.export", "payroll.filings.export", "payroll.reports.export")
	lakshmi := e.User(TenantA, demoApproverEmail, "Lakshmi Sundaram")
	e.GrantRoleKey(lakshmi, "employee")
	e.Grant(lakshmi, "payroll.runs.view", "payroll.runs.approve")
	e.Exec(`UPDATE employees SET user_id = $1 WHERE id = '00000000-0000-7000-8000-0000000d0108'`, lakshmi)

	// The demo joiners HR has marked joined (IMP-121; seeded first) are paid like everyone else:
	// a salary at their offered CTC from their joining date, a bank account and a PAN.
	people := append([]struct {
		employee, ctc, from string
		pan                 bool
	}{}, demoSalaries...)
	rows, err := e.D.Owner(e.T).Query(e.T.Context(), `SELECT e.id::text, f.ctc_offered::text, e.joining_date::text
		FROM onboardings o JOIN employees e ON e.tenant_id = o.tenant_id AND e.id = o.employee_id
		JOIN onboarding_offers f ON f.tenant_id = o.tenant_id AND f.onboarding_id = o.id
		WHERE o.tenant_id = $1 AND o.stage = 'joined' ORDER BY e.employee_code`, TenantA)
	if err != nil {
		e.T.Fatal(err)
	}
	for rows.Next() {
		var id, ctc, from string
		if err := rows.Scan(&id, &ctc, &from); err != nil {
			e.T.Fatal(err)
		}
		people = append(people, struct {
			employee, ctc, from string
			pan                 bool
		}{id, ctc, from, true})
	}
	rows.Close()

	for i, s := range people {
		var name string
		if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT first_name || ' ' || last_name FROM employees WHERE id = $1`, s.employee).Scan(&name); err != nil {
			e.T.Fatal(err)
		}
		number := fmt.Sprintf("5010%010d", 7700+i)
		account, sealed := e.sealAccount(TenantA, number)
		e.Exec(`INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		  VALUES ($6::uuid, $1, $2, $3, $4, $5, 'DEMO0000001', true)`, TenantA, s.employee, name, sealed, number[len(number)-4:], account)
		if s.pan {
			pan := fmt.Sprintf("AAAPD%04dZ", 1001+i)
			e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5) VALUES ($1, $2, $3, $4)`,
				TenantA, s.employee, e.sealPAN(TenantA, s.employee, pan), pan[5:])
		}
	}

	asha := e.SignIn("asha@tenant-a.example")
	ok := func(method, path string, body any, want int) string {
		e.T.Helper()
		return Status(e.T, e.Do(method, "/api/v1"+path, asha, body), want, "demo payroll: "+method+" "+path)
	}
	ok(http.MethodPut, "/payroll/settings", map[string]any{"payDay": 30, "payableDaysBasis": "calendar", "pfEnabled": true, "esiEnabled": true,
		"ptCode": "TN-CHENNAI", "lwfState": "TN", "defaultRegime": "new"}, 200)
	structure := payStructure(e, asha, "Standard", "Basic 40% of CTC, HRA half of Basic, Special the balance", []payPart{
		{"BASIC", "Basic", "wages", "percent_ctc", "40.00"},
		{"HRA", "House rent allowance", "excluded", "percent_basic", "50.00"},
		{"SPECIAL", "Special allowance", "excluded", "balance", nil},
	})
	// Nobody records their own salary: Priya, the HR manager, records Asha's.
	var priyaUser string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT user_id FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0107'`).Scan(&priyaUser); err != nil {
		e.T.Fatal(err)
	}
	e.Grant(priyaUser, "payroll.salary.manage")
	priya := e.SignIn("priya.venkatesh@acubetech.example")
	for _, s := range people {
		if s.employee == "00000000-0000-7000-8000-0000000000a5" {
			Status(e.T, e.Do(http.MethodPost, "/api/v1/employees/"+s.employee+"/salaries", priya, map[string]any{"effectiveFrom": s.from, "annualCtc": s.ctc, "structureId": structure, "reason": "Annual revision"}), 201, "demo payroll: Asha's salary")
			continue
		}
		ok(http.MethodPost, "/employees/"+s.employee+"/salaries", map[string]any{"effectiveFrom": s.from, "annualCtc": s.ctc, "structureId": structure, "reason": "Annual revision"}, 201)
	}

	// IMP-194: a structure made from the salary template (Payroll settings, Pay cycle), costed on the
	// CTC with the employer's costs, beside the hand-built Standard one; nobody is paid on it yet.
	ok(http.MethodPost, "/payroll/salary-structures/from-template", map[string]any{"name": "Template for new joiners",
		"monthlyGross": "50000.00", "description": "Made from the pay cycle template: Basic, HRA on Basic, Special the balance"}, 201)
	seedDemoStatutoryNumbers(e, asha, priya, people)

	approver := e.SignIn(demoApproverEmail)
	seedDemoDeclarations(e, asha, priya, approver)
	// IMP-194: September 2026 first, the month the EPF wage ceiling rises (₹15,000 to ₹25,000 from 17
	// September, a provisional default), so its run splits PF wages by calendar days; earlier months
	// come before later ones, so each month's year-to-date tax reads the months before it.
	for _, m := range []struct{ period, payDate string }{{"2026-09", "2026-09-30"}, {"2026-10", "2026-10-30"}, {"2026-11", "2026-11-30"}, {"2026-12", "2026-12-30"}} {
		if m.period == "2026-11" {
			seedDemoPaidClaim(e, asha, priya) // before November is computed, so that run pays it
		}
		if m.period == "2026-12" {
			seedDemoLoans(e, asha, priya, approver) // before December is computed, so it is not stale
			seedDemoClaims(e, asha, priya, approver)
		}
		r := JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/payroll/runs", asha, map[string]any{"period": m.period, "payDate": m.payDate}), 201)
		ok(http.MethodPost, "/payroll/runs/"+r.ID+"/compute", nil, 200)
		if m.period == "2026-12" {
			break // December waits for Lakshmi
		}
		Status(e.T, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/approve", approver, nil), 200, "demo payroll: approve "+m.period)
		ok(http.MethodPost, "/payroll/runs/"+r.ID+"/disburse", nil, 200)
	}
}

// demoPerson is a demo employee paid by the demo's payroll.
type demoPerson = struct {
	employee, ctc, from string
	pan                 bool
}

// seedDemoStatutoryNumbers (IMP-194) records fictional statutory numbers before any run is computed,
// so the runs' ECR and ESI files list them: a UAN for everyone paid, in the pattern the tests use
// (1001001001NN, never checked with the EPFO), and an ESI IP number (31000000NN) for Nithya, the
// intern, the only person under the ESI wage limit. Priya, who holds the bank codes, records them
// (Asha's session has payroll's writes to make within the per-session limit); her own is recorded by
// Asha, since nobody records their own.
func seedDemoStatutoryNumbers(e *Env, asha, priya Session, people []demoPerson) {
	e.T.Helper()
	for i, p := range people {
		body := map[string]any{"uan": fmt.Sprintf("1001001001%02d", i+1), "esiIpNumber": nil}
		if p.employee == "00000000-0000-7000-8000-0000000d0111" {
			body["esiIpNumber"] = "3100000011"
		}
		who := priya
		if p.employee == "00000000-0000-7000-8000-0000000d0107" {
			who = asha
		}
		Status(e.T, e.Do(http.MethodPut, "/api/v1/employees/"+p.employee+"/statutory-numbers", who, body), 200, "demo statutory numbers for "+p.employee)
	}
}

// payPart is a taxable earning component and its line in a salary structure: the rule (calc)
// and its value (nil for the balance).
type payPart struct {
	code, name, wageClass, calc string
	value                       any
}

// payStructure adds the components and a salary structure of them through the API, as payroll
// does, and returns the structure's id.
func payStructure(e *Env, s Session, name, description string, parts []payPart) string {
	e.T.Helper()
	lines := make([]map[string]any, 0, len(parts))
	for _, p := range parts {
		c := JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/payroll/components", s, map[string]any{
			"code": p.code, "name": p.name, "kind": "earning", "wageClass": p.wageClass, "taxable": true}), 201)
		lines = append(lines, map[string]any{"componentId": c.ID, "calc": p.calc, "value": p.value})
	}
	return JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", s, map[string]any{
		"name": name, "description": description, "active": true, "lines": lines}), 201).ID
}

// sealAccount seals a fictional bank account number as the API seals one, bound to a new
// account id, which the row must use.
func (e *Env) sealAccount(tenant, number string) (id string, sealed []byte) {
	e.T.Helper()
	id = uuid.Must(uuid.NewV7()).String()
	sealed, err := e.Fields.Seal([]byte("acube-bank-account-v1\x00"+tenant+"\x00"+id), []byte(number))
	if err != nil {
		e.T.Fatal(err)
	}
	return id, sealed
}

// sealPAN seals a fictional PAN as the API seals one (IMP-096).
func (e *Env) sealPAN(tenant, employee, pan string) []byte {
	e.T.Helper()
	b, err := e.Fields.Seal([]byte("acube-pan-v1\x00"+tenant+"\x00"+employee), []byte(pan))
	if err != nil {
		e.T.Fatal(err)
	}
	return b
}

// demoDeclaration is a fictional tax declaration: every amount nil, then the given sections.
func demoDeclaration(regime string, sections map[string]map[string]any) map[string]any {
	z := "0.00"
	v := map[string]any{
		"regime": regime,
		"section80C": map[string]any{"fixedDeposit": z, "tuition": z, "nsc": z, "nss": z, "postOffice": z, "infraBonds": z, "nscInterest": z,
			"lifeInsurance": z, "elss": z, "nhb": z, "homePrincipal": z, "ppf": z, "pension80ccc": z},
		"otherDeductions":  map[string]any{"d80dd": z, "d80ddb": z, "d80e": z, "d80g": z},
		"rent":             map[string]any{"monthly": z, "metro": false, "landlordName": nil},
		"homeLoan":         map[string]any{"interest": z, "lender": nil},
		"otherIncome":      map[string]any{"savings": z, "deposits": z, "rental": z, "other": z},
		"previousEmployer": map[string]any{"employed": false, "salary": z, "pf": z, "pt": z, "tds": z},
	}
	for section, values := range sections {
		for k, x := range values {
			v[section].(map[string]any)[k] = x
		}
	}
	return v
}

// seedDemoDeclarations (IMP-107) gives the demo fictional 2026-27 tax declarations before any
// run is computed, so the runs use them and none is stale: Asha (old regime) and Lakshmi (new)
// submit their own, Priya keeps a draft, the window is then set, and payroll (Asha) enters two
// paper declarations with a reason. The rest have not started. Synthetic data only.
func seedDemoDeclarations(e *Env, asha, priya, lakshmi Session) {
	e.T.Helper()
	const mine = "/api/v1/me/tax-declaration?taxYear=2026"
	submit := func(s Session, who string, v map[string]any) {
		e.T.Helper()
		Status(e.T, e.Do(http.MethodPut, mine, s, v), 200, "demo declaration: "+who+" saves")
		Status(e.T, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", s, nil), 200, "demo declaration: "+who+" submits")
	}
	submit(asha, "Asha", demoDeclaration("old", map[string]map[string]any{
		"section80C":  {"ppf": "60000.00", "lifeInsurance": "25000.00", "elss": "40000.00"},
		"rent":        {"monthly": "18000.00", "metro": true, "landlordName": "K. Natarajan (fictional)"},
		"otherIncome": {"savings": "6000.00"},
	}))
	submit(lakshmi, "Lakshmi", demoDeclaration("new", nil))
	Status(e.T, e.Do(http.MethodPut, mine, priya, demoDeclaration("old", map[string]map[string]any{
		"section80C": {"tuition": "50000.00"},
	})), 200, "demo declaration: Priya's draft")

	Status(e.T, e.Do(http.MethodPut, "/api/v1/payroll/tax-declaration-windows/2026", asha,
		map[string]any{"opensOn": "2026-04-01", "closesOn": "2027-01-31", "proofsDue": "2027-02-15"}), 200, "demo declaration window")
	for _, p := range []struct {
		employee string
		values   map[string]any
	}{
		{"00000000-0000-7000-8000-0000000d0101", demoDeclaration("old", map[string]map[string]any{
			"section80C":      {"ppf": "150000.00"},
			"otherDeductions": {"d80g": "10000.00"},
			"homeLoan":        {"interest": "200000.00", "lender": "Fictional Home Finance"},
		})},
		{"00000000-0000-7000-8000-0000000d0103", demoDeclaration("old", map[string]map[string]any{
			"section80C":      {"ppf": "50000.00", "tuition": "30000.00"},
			"otherDeductions": {"d80e": "30000.00"},
			"rent":            {"monthly": "25000.00", "metro": true, "landlordName": "S. Raman (fictional)"},
		})},
	} {
		Status(e.T, e.Do(http.MethodPut, "/api/v1/payroll/tax-declarations/"+p.employee+"?taxYear=2026", asha,
			map[string]any{"values": p.values, "submit": true, "reason": "Entered from the employee's paper declaration form"}), 200, "demo declaration for "+p.employee)
	}
}

// seedDemoLoans makes fictional loans through the API once November is paid (IMP-109): Priya's
// salary advance, which Asha approves, so it is recovered from the month of approval; Lakshmi's
// advance, which Asha rejects with a reason; and Lakshmi's second advance request, waiting for
// payroll. Amounts follow the company's loan settings (IMP-164: advances only, personal loans off
// by owner decision 2026-12-16 item 12; BR-LOAN-001 provisional).
func seedDemoLoans(e *Env, asha, priya, lakshmi Session) {
	e.T.Helper()
	ask := func(who Session, body map[string]any) string {
		e.T.Helper()
		return JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/me/loans", who, body), 201).ID
	}
	decide := func(id, action string, body any) {
		e.T.Helper()
		Status(e.T, e.Do(http.MethodPost, "/api/v1/payroll/loans/"+id+"/"+action, asha, body), 200, "demo loans: "+action)
	}
	decide(ask(priya, map[string]any{"kind": "advance", "principal": "25000.00", "months": 3, "purpose": "Medical expense"}), "approve", nil)
	decide(ask(lakshmi, map[string]any{"kind": "advance", "principal": "15000.00", "months": 2, "purpose": "Festival shopping"}), "reject",
		map[string]any{"reason": "An advance is for urgent needs; the festival bonus run covers this."})
	ask(lakshmi, map[string]any{"kind": "advance", "principal": "15000.00", "months": 3, "purpose": "Home repairs"})
}

// demoClaim submits a fictional reimbursement claim through the API (IMP-111) and returns its id.
// Under the owner's claim settings (IMP-166: a bill upload above Rs 500) each demo claim carries a
// sample bill, uploaded and scanned like any other.
func demoClaim(e *Env, who Session, typeID, date, value, purpose, bill string) string {
	e.T.Helper()
	file := e.UploadFor(who, "claim_bill", bill+".pdf", "application/pdf", SamplePDF(bill+" (sample)"))
	return JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/me/reimbursements", who, map[string]any{
		"typeId": typeID, "expenseDate": date, "value": value, "purpose": purpose, "billKept": true, "billFileIds": []string{file},
	}, "Idempotency-Key", "demo-claim-"+typeID+"-"+date+"-"+value), 201).ID
}

// demoClaimTypes reads the company's claim types by code.
func demoClaimTypes(e *Env, s Session) map[string]string {
	e.T.Helper()
	got := JSON[struct{ Data []struct{ ID, Code string } }](e.T, e.Do(http.MethodGet, "/api/v1/payroll/claim-types", s, nil), 200).Data
	byCode := map[string]string{}
	for _, t := range got {
		byCode[t.Code] = t.ID
	}
	return byCode
}

// demoDecideClaim decides, as whichever of approvers holds it, the manager step of the claim with
// this id.
func demoDecideClaim(e *Env, approvers []Session, claimID string, body map[string]any) {
	e.T.Helper()
	for _, approver := range approvers {
		team := JSON[struct {
			Claims []struct {
				Claim    struct{ ID string }
				Approval struct {
					RequestID, StepID string
					Pending           bool
				}
			}
		}](e.T, e.Do(http.MethodGet, "/api/v1/team/reimbursements", approver, nil), 200).Claims
		for _, c := range team {
			if c.Claim.ID == claimID && c.Approval.Pending {
				Status(e.T, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+c.Approval.RequestID+"/steps/"+c.Approval.StepID+"/decision", approver, body), 200, "demo claims: decide")
				return
			}
		}
	}
	e.T.Fatalf("demo claims: claim %s is not waiting in an approver's team list", claimID)
}

// seedDemoPaidClaim (IMP-113) adds the suggested claim types (the owner's six business types of
// 2026-12-16, IMP-166; provisional defaults) and Asha's phone bill for November, which Priya, her
// approver, approves and then verifies as payroll before November is computed, so the November run
// pays it. The expense dates are fixed in November 2026, as the runs are.
func seedDemoPaidClaim(e *Env, asha, priya Session) {
	e.T.Helper()
	Status(e.T, e.Do(http.MethodPost, "/api/v1/payroll/claim-types/suggested", asha, nil), 200, "demo claims: suggested types")
	types := demoClaimTypes(e, asha)
	phone := demoClaim(e, asha, types["INTERNET"], "2026-11-05", "999.00", "Postpaid mobile for client calls, October bill", "Mobile bill October")
	demoDecideClaim(e, []Session{priya}, phone, map[string]any{"decision": "approve"})
	Status(e.T, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+phone+"/verify", priya, nil), 200, "demo claims: Priya verifies Asha's phone bill")
}

// seedDemoClaims (IMP-113) makes fictional claims in every other state before December is
// computed, so December is not stale. Every claim goes to the claimant's approver first, then
// payroll (IMP-166): Asha's hotel stay approved by Priya and waiting for payroll; Arjun's
// conveyance waiting for Asha, his fallback approver; Meena's client travel approved by Asha and
// verified, so December pays it; Farhan's client dinner rejected by Asha with a reason; Lakshmi's
// book claim withdrawn and her broadband bill approved by her approver, then rejected by payroll
// with a reason.
func seedDemoClaims(e *Env, asha, priya, lakshmi Session) {
	e.T.Helper()
	types := demoClaimTypes(e, asha)
	arjun := e.SignIn("arjun.subramanian@acubetech.example")
	meena := e.SignIn("meena.krishnan@acubetech.example")
	farhan := e.SignIn("farhan.ahmed@acubetech.example")

	hotel := demoClaim(e, asha, types["TRAVEL"], "2026-11-18", "8900.00", "Two nights in Bengaluru for the customer portal workshop", "Hotel invoice")
	demoDecideClaim(e, []Session{priya}, hotel, map[string]any{"decision": "approve"})
	demoClaim(e, arjun, types["CONVEY"], "2026-11-24", "740.00", "Cabs to the client office, three days of user acceptance testing", "Cab receipts")
	travel := demoClaim(e, meena, types["TRAVEL"], "2026-11-12", "6840.00", "Train from Coimbatore to Chennai and back for the quarterly planning", "Train tickets")
	demoDecideClaim(e, []Session{asha}, travel, map[string]any{"decision": "approve"})
	Status(e.T, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+travel+"/verify", asha, nil), 200, "demo claims: Asha verifies Meena's travel")
	meals := demoClaim(e, farhan, types["FOOD"], "2026-11-20", "2400.00", "Team dinner after the release", "Restaurant bill")
	demoDecideClaim(e, []Session{asha}, meals, map[string]any{"decision": "reject", "comment": "A team dinner is not a business meal; ask HR about the team budget."})
	books := demoClaim(e, lakshmi, types["OTHER"], "2026-11-08", "1450.00", "A book on payroll accounting", "Book invoice")
	Status(e.T, e.Do(http.MethodPost, "/api/v1/me/reimbursements/"+books+"/withdraw", lakshmi, nil), 200, "demo claims: Lakshmi withdraws")
	phone := demoClaim(e, lakshmi, types["INTERNET"], "2026-11-15", "1000.00", "Broadband for remote work, November bill", "Broadband bill November")
	demoDecideClaim(e, []Session{asha, priya}, phone, map[string]any{"decision": "approve"})
	Status(e.T, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+phone+"/reject", asha, map[string]any{"reason": "The bill is in another person's name; attach one in yours."}), 200, "demo claims: Asha rejects Lakshmi's phone bill")
}
