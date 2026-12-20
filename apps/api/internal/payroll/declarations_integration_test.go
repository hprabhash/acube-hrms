//go:build integration

package payroll_test

import (
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

type declValues struct {
	Regime     string         `json:"regime"`
	Section80C map[string]any `json:"section80C"`
	Other      map[string]any `json:"otherDeductions"`
	Rent       map[string]any `json:"rent"`
	HomeLoan   map[string]any `json:"homeLoan"`
	Income     map[string]any `json:"otherIncome"`
	Previous   map[string]any `json:"previousEmployer"`
}

type declaration struct {
	Employee    runPeople
	TaxYear     int
	Status      string
	SubmittedAt *string
	Values      declValues
	Window      *struct{ OpensOn, ClosesOn, ProofsDue string }
	Editable    bool
}

type declList struct {
	TaxYear int
	Counts  struct{ Employees, NewRegime, OldRegime, Submitted, Draft, NotStarted int }
	Data    []struct {
		Employee runPeople
		Status   string
		Regime   *string
		Declared string
	}
}

type taxEstimate struct {
	TaxYear      int
	AnnualSalary string
	Old, New     struct{ Taxable, Tax string }
	Lower        string
	Section80C   struct{ Declared, ProvidentFund, Used, Limit string }
	Hra          struct{ Received, RentLessTenthOfBasic, ShareOfBasic, Exempt string }
}

// zeroValues is a declaration with every amount nil, in the new regime.
func zeroValues() map[string]any {
	z := "0.00"
	return map[string]any{
		"regime": "new",
		"section80C": map[string]any{"fixedDeposit": z, "tuition": z, "nsc": z, "nss": z, "postOffice": z, "infraBonds": z, "nscInterest": z,
			"lifeInsurance": z, "elss": z, "nhb": z, "homePrincipal": z, "ppf": z, "pension80ccc": z},
		"otherDeductions":  map[string]any{"d80dd": z, "d80ddb": z, "d80e": z, "d80g": z},
		"rent":             map[string]any{"monthly": z, "metro": false, "landlordName": nil},
		"homeLoan":         map[string]any{"interest": z, "lender": nil},
		"otherIncome":      map[string]any{"savings": z, "deposits": z, "rental": z, "other": z},
		"previousEmployer": map[string]any{"employed": false, "salary": z, "pf": z, "pt": z, "tds": z},
	}
}

// ashaOld: the old regime, PPF ₹1,00,000, rent ₹25,000 a month in a metro, and ₹10,00,000 from a
// previous employer this tax year with ₹1,00,000 tax deducted there.
func ashaOld() map[string]any {
	v := zeroValues()
	v["regime"] = "old"
	v["section80C"].(map[string]any)["ppf"] = "100000.00"
	v["rent"] = map[string]any{"monthly": "25000.00", "metro": true, "landlordName": "R. Landlord"}
	v["previousEmployer"] = map[string]any{"employed": true, "salary": "1000000.00", "pf": "0.00", "pt": "0.00", "tds": "100000.00"}
	return v
}

// TAX-001, TAX-003, PAY-012, IMP-105: employees declare for the tax year within the window, the
// latest submission is what payroll runs use, payroll corrects with a reason, never their own.
func TestTaxDeclarations(t *testing.T) {
	e, pay, chk, fin, a, _ := runSetup(t, "1200000.00") // Asha: Basic ₹40,000, HRA ₹20,000, Special ₹40,000 a month
	hr := e.SignIn("hr@tenant-a.example")
	// An operative PAN, so tax is at the rates (not the no-PAN rule).
	e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5, pan_status)
		VALUES ($1, $2, decode(repeat('00', 16), 'hex'), '1234A', 'operative')`, apitest.TenantA, asha)
	const mine = "/api/v1/me/tax-declaration?taxYear=2026"

	// Nothing saved yet.
	d := apitest.JSON[declaration](t, e.Do(http.MethodGet, mine, a, nil), 200)
	if d.Status != "not_started" || d.TaxYear != 2026 || d.Values.Regime != "new" || !d.Editable || d.Window != nil || d.Employee.Code != "ATS-000001" {
		t.Fatalf("not started: %+v", d)
	}
	problem(t, e.Do(http.MethodGet, mine, chk, nil), 409, "no_employee_record")
	problem(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 409, "not_saved")

	// Previous-employer amounts need the flag.
	bad := ashaOld()
	bad["previousEmployer"].(map[string]any)["employed"] = false
	problem(t, e.Do(http.MethodPut, mine, a, bad), 422, "previous_employer")

	d = apitest.JSON[declaration](t, e.Do(http.MethodPut, mine, a, ashaOld()), 200)
	if d.Status != "draft" || d.SubmittedAt != nil || d.Values.Regime != "old" || d.Values.Section80C["ppf"] != "100000.00" || d.Values.Rent["landlordName"] != "R. Landlord" {
		t.Fatalf("saved: %+v", d)
	}

	// Payroll lists everyone employed in the year; a viewer of runs does not read declarations.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/tax-declarations?taxYear=2026", fin, nil), 403, "finance")
	l := apitest.JSON[declList](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-declarations?taxYear=2026", pay, nil), 200)
	if l.Counts.Employees != len(l.Data) || l.Counts.Draft != 1 || l.Counts.Submitted != 0 || l.Counts.OldRegime != 1 || l.Counts.NotStarted != l.Counts.Employees-1 {
		t.Fatalf("list counts: %+v", l.Counts)
	}
	if l.Data[0].Employee.Code != "ATS-000001" || l.Data[0].Status != "draft" || l.Data[0].Declared != "100000.00" || *l.Data[0].Regime != "old" {
		t.Fatalf("Asha in the list: %+v", l.Data[0])
	}

	// A November run before submitting uses the company's new regime: nothing to deduct.
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
	if l := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data, "ATS-000001"); l.Tds != "0.00" {
		t.Fatalf("before submitting: %+v", l)
	}

	// Z-21 (KL-104): health insurance for self ₹20,000 and NPS ₹50,000 count in the run's TDS.
	withOther := ashaOld()
	withOther["otherDeductions"] = map[string]any{"d80dd": "0.00", "d80ddb": "0.00", "d80e": "0.00", "d80g": "0.00", "d80dSelf": "20000.00", "nps": "50000.00"}
	apitest.Status(t, e.Do(http.MethodPut, mine, a, withOther), 200, "with health insurance and NPS")

	// Submitting changes the run's inputs; computing again uses the declaration.
	d = apitest.JSON[declaration](t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200)
	if d.Status != "submitted" || d.SubmittedAt == nil {
		t.Fatalf("submitted: %+v", d)
	}
	if got := apitest.JSON[runDetail](t, e.Do(http.MethodGet, base, pay, nil), 200).InputsChanged; !reflect.DeepEqual(got, []string{"declarations"}) {
		t.Fatalf("inputs changed: %v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute again")
	line := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data, "ATS-000001")
	if detail := apitest.JSON[runLine](t, e.Do(http.MethodGet, base+"/lines/"+line.ID, pay, nil), 200); detail.ProjectedTaxable != "500000.00" {
		t.Fatalf("projected salary is the salary's: %+v", detail)
	}
	epf, err := payroll.ParseDecimal(line.Epf)
	if err != nil {
		t.Fatal(err)
	}
	// November and four months to March: salary ₹5,00,000 plus ₹10,00,000 earlier; 80C ₹1,00,000
	// and five months' PF; HRA exempt: least of ₹1,00,000 received, ₹1,25,000 rent less ₹20,000
	// and half of Basic ₹1,00,000; s.126 ₹20,000 and NPS ₹50,000. IMP-191 (F1): the old regime deducts the year's professional tax,
	// November to March projected at Karnataka's ₹200 a month and ₹300 in February: ₹1,100.
	if line.Pt != "200.00" {
		t.Fatalf("professional tax: %+v", line)
	}
	want, err := st.Defaults().AnnualTax(st.TaxInput{Regime: st.RegimeOld, GrossSalary: st.Rupees(1500000), TaxYearStart: time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC),
		ProfessionalTax: st.Rupees(1100),
		Deductions: st.Deductions{Section80C: min(st.Rupees(100000)+5*st.Paise(epf), st.Rupees(150000)), HRAExempt: st.Rupees(100000),
			Section80DSelf: st.Rupees(20000), NPS: st.Rupees(50000)}})
	if err != nil {
		t.Fatal(err)
	}
	if tds := st.MonthlyTDS(want.Total, st.Rupees(100000), 5); line.Tds != tds.String() || tds <= 0 {
		t.Fatalf("TDS %s, want %s", line.Tds, tds)
	}

	// Saving again makes a draft; runs keep the last submission.
	v := ashaOld()
	v["regime"] = "new"
	apitest.Status(t, e.Do(http.MethodPut, mine, a, v), 200, "back to draft")
	if got := apitest.JSON[runDetail](t, e.Do(http.MethodGet, base, pay, nil), 200).InputsChanged; len(got) != 0 {
		t.Fatalf("a draft is not an input: %v", got)
	}

	// The window: set by payroll settings holders, within the tax year.
	window := func(who apitest.Session, opens, closes, proofs string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPut, "/api/v1/payroll/tax-declaration-windows/2026", who, map[string]any{"opensOn": opens, "closesOn": closes, "proofsDue": proofs})
	}
	apitest.Status(t, window(chk, "2026-04-01", "2026-04-30", "2027-02-15"), 403, "checker sets no window")
	problem(t, window(pay, "2026-05-01", "2026-04-30", "2027-02-15"), 422, "order")
	problem(t, window(pay, "2026-04-01", "2026-04-30", "2027-04-15"), 422, "tax_year")
	problem(t, window(pay, "2026-03-15", "2026-04-30", "2027-02-15"), 422, "tax_year") // Codex review: not before 1 April
	apitest.Status(t, window(pay, "2026-04-01", "2026-04-30", "2027-02-15"), 200, "a closed window")
	d = apitest.JSON[declaration](t, e.Do(http.MethodGet, mine, a, nil), 200)
	if d.Editable || d.Window == nil || d.Window.ClosesOn != "2026-04-30" {
		t.Fatalf("closed: %+v", d)
	}
	problem(t, e.Do(http.MethodPut, mine, a, ashaOld()), 409, "window_closed")
	problem(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 409, "window_closed")

	// Payroll corrects at any time, with a reason, never their own; the reason is kept.
	who := "/api/v1/payroll/tax-declarations/" + asha + "?taxYear=2026"
	problem(t, e.Do(http.MethodPut, who, pay, map[string]any{"values": ashaOld(), "submit": true, "reason": "   "}), 422, "required") // blank once trimmed
	apitest.Status(t, e.Do(http.MethodPut, who, fin, map[string]any{"values": ashaOld(), "submit": true, "reason": "Receipts"}), 403, "finance changes nothing")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/tax-declarations/"+payEmployee+"?taxYear=2026", pay,
		map[string]any{"values": zeroValues(), "submit": true, "reason": "My own"}), 403, "never one's own")
	d = apitest.JSON[declaration](t, e.Do(http.MethodPut, who, hr, map[string]any{"values": ashaOld(), "submit": true, "reason": "Rent receipts checked"}), 200)
	if d.Status != "submitted" || d.Values.Regime != "old" {
		t.Fatalf("payroll's change: %+v", d)
	}
	if e.Count(`SELECT count(*) FROM tax_declaration_changes WHERE employee_id = $1 AND reason = 'Rent receipts checked'`, asha) != 1 {
		t.Fatal("reason not kept")
	}
	if e.Count(`SELECT count(*) FROM tax_declaration_submissions WHERE employee_id = $1`, asha) != 2 {
		t.Fatal("submissions not kept")
	}
	if got := apitest.JSON[declaration](t, e.Do(http.MethodGet, who, pay, nil), 200); got.Status != "submitted" {
		t.Fatalf("payroll reads it: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, who, fin, nil), 403, "finance reads none")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/tax-declarations/00000000-0000-7000-8000-00000000ffff?taxYear=2026", pay, nil), 404, "nobody")

	// Every read of others' declarations and every change is audited; refusals are not (three saves).
	for action, n := range map[string]int{"tax_declaration.saved": 3, "tax_declaration.submitted": 1, "tax_declaration.changed_by_payroll": 1,
		"tax_declaration.viewed": 2, "tax_declaration_window.set": 1} {
		if got := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); got != n {
			t.Errorf("%s audited %d times, want %d", action, got, n)
		}
	}

	// IMP-135: the first window of a year tells everyone employed but whoever set it; changing
	// it again tells nobody twice.
	got := e.Notified("tax.declarations_open")
	if !strings.Contains(got, "asha@tenant-a.example") || strings.Contains(got, "pay@tenant-a.example") {
		t.Fatalf("declarations open notified %q", got)
	}
	apitest.Status(t, window(pay, "2026-04-01", "2026-05-31", "2027-02-15"), 200, "the window moved")
	e.WantNotified("tax.declarations_open", got)
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'tax.declarations_open' AND title <> 'Tax declarations for the tax year starting 2026 are open'`) != 0 {
		t.Fatal("the title names the year")
	}
}

// The estimate: the year's tax on the salary in force under each regime, with the declaration.
func TestTaxEstimate(t *testing.T) {
	e, _, chk, _, a, _ := runSetup(t, "1200000.00")
	problem(t, e.Do(http.MethodGet, "/api/v1/me/tax-declaration/estimate?taxYear=2026", chk, nil), 409, "no_employee_record")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, ashaOld()), 200, "saved")
	x := apitest.JSON[taxEstimate](t, e.Do(http.MethodGet, "/api/v1/me/tax-declaration/estimate?taxYear=2026", a, nil), 200)
	// Twelve months: HRA ₹2,40,000; rent ₹3,00,000 less ₹48,000 = ₹2,52,000; half of Basic ₹2,40,000.
	if x.TaxYear != 2026 || x.AnnualSalary != "1200000.00" || x.Hra.Received != "240000.00" || x.Hra.RentLessTenthOfBasic != "252000.00" ||
		x.Hra.ShareOfBasic != "240000.00" || x.Hra.Exempt != "240000.00" {
		t.Fatalf("estimate: %+v", x)
	}
	// No payslips yet: no Provident Fund counted.
	if x.Section80C.Declared != "100000.00" || x.Section80C.ProvidentFund != "0.00" || x.Section80C.Used != "100000.00" || x.Section80C.Limit != "150000.00" {
		t.Fatalf("80C: %+v", x.Section80C)
	}
	// Old: ₹12,00,000 + ₹10,00,000 earlier − 50,000 − 1,00,000 − 2,40,000 = ₹18,10,000.
	// New: ₹22,00,000 − 75,000 = ₹21,25,000.
	if x.Old.Taxable != "1810000.00" || x.New.Taxable != "2125000.00" || x.Lower == "" {
		t.Fatalf("regimes: %+v", x)
	}
	// Z-21 (KL-104): the old regime's other deductions, each within the tax rule's limit: health
	// insurance ₹30,000 for self (₹25,000 under 60), NPS ₹60,000 (₹50,000), education-loan interest
	// ₹20,000 (no limit), and the new fields are returned when read back.
	v := ashaOld()
	v["otherDeductions"] = map[string]any{"d80dd": "0.00", "d80ddb": "0.00", "d80e": "20000.00", "d80g": "0.00", "d80dSelf": "30000.00",
		"d80dParents": "0.00", "d80dParentsSenior": false, "nps": "60000.00"}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, v), 200, "saved with the deductions")
	x = apitest.JSON[taxEstimate](t, e.Do(http.MethodGet, "/api/v1/me/tax-declaration/estimate?taxYear=2026", a, nil), 200)
	if x.Old.Taxable != "1715000.00" || x.New.Taxable != "2125000.00" {
		t.Fatalf("with the deductions: %+v", x)
	}
	got := apitest.JSON[declaration](t, e.Do(http.MethodGet, "/api/v1/me/tax-declaration?taxYear=2026", a, nil), 200).Values.Other
	if got["d80dSelf"] != "30000.00" || got["nps"] != "60000.00" || got["d80ddSevere"] != false || got["d80dParents"] != "0.00" {
		t.Fatalf("read back: %v", got)
	}
}

// KL-104: the HRA exemption counts the HRA earlier runs actually paid. Two employees with the same
// pay in October, one with half the HRA that month (the rest as Special allowance), the same from
// November: the second has the smaller exemption, so more tax in the year. Counting November's
// salary HRA for October too, as before, gave both the same year's tax.
func TestHRAExemptionCountsWhatEarlierRunsPaid(t *testing.T) {
	// yearsTax is October's TDS and November's for the five months to March.
	yearsTax := func(lowOctoberHRA bool) st.Paise {
		e, pay, chk, _, a, ids := runSetup(t, "3600000.00") // Basic ₹1,20,000, HRA ₹60,000, Special ₹1,20,000 a month
		givePAN(e, asha, "1234A", "operative")
		e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
			VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
		if lowOctoberHRA {
			low := standard(ids)
			low["name"] = "Low HRA"
			low["lines"].([]map[string]any)[1]["value"] = "25.00"
			s := apitest.JSON[structure](t, e.Do(http.MethodPost, "/api/v1/payroll/salary-structures", pay, low), 201)
			for _, r := range []struct{ from, structure string }{{"2026-10-01", s.ID}, {"2026-11-01", ids["structure"]}} {
				apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", pay,
					map[string]any{"effectiveFrom": r.from, "annualCtc": "3600000.00", "structureId": r.structure, "reason": "Split"}), 201, "revision "+r.from)
			}
		}
		v := zeroValues()
		v["regime"] = "old"
		// Rent high enough that the rent is never the least of the three.
		v["rent"] = map[string]any{"monthly": "200000.00", "metro": true, "landlordName": "R. Landlord"}
		apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, v), 200, "declared")
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submitted")
		oct := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-10", "payDate": "2026-10-31"}), 201)
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oct.ID+"/compute", pay, nil), 200, "October")
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oct.ID+"/approve", chk, nil), 200, "October approved")
		octLine := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+oct.ID+"/lines", pay, nil), 200).Data, "ATS-000001")
		nov := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/compute", pay, nil), 200, "November")
		l := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+nov.ID+"/lines", pay, nil), 200).Data, "ATS-000001")
		d := apitest.JSON[runLine](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+nov.ID+"/lines/"+l.ID, pay, nil), 200)
		if d.ProjectedTaxable != "1800000.00" {
			t.Fatalf("the same pay either way: %+v", d)
		}
		octTDS, err1 := payroll.ParseDecimal(octLine.Tds)
		novTDS, err2 := payroll.ParseDecimal(l.Tds)
		if err1 != nil || err2 != nil {
			t.Fatal(err1, err2)
		}
		// November spreads what is left of the year's tax over November to March.
		return st.Paise(octTDS) + 5*st.Paise(novTDS)
	}
	full, low := yearsTax(false), yearsTax(true)
	// Exemption ₹3,60,000 (HRA paid, equal to half of Basic) against ₹3,30,000 (₹30,000 paid in
	// October): ₹30,000 more taxed at 30% with 4% cess: ₹9,360 more tax in the year.
	if low-full != st.Rupees(9360) {
		t.Fatalf("the year's tax %v with October's usual HRA, %v with half of it", full, low)
	}
}
