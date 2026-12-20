//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

type runArrears struct {
	Employee      runPeople
	EffectiveFrom string
	RecordedAt    string
	Months        []struct{ Period, Value string }
	Value         string
}

// money parses a decimal in rupees to paise.
func money(t *testing.T, s string) int64 {
	t.Helper()
	v, err := payroll.ParseDecimal(s)
	if err != nil {
		t.Fatalf("%q: %v", s, err)
	}
	return v
}

// salaryItems are a line's salary earnings by component code, in paise.
func salaryItems(t *testing.T, l runLine) map[string]int64 {
	t.Helper()
	out := map[string]int64{}
	for _, i := range l.Items {
		if i.Kind == "earning" && i.Code != "ARREARS" && i.Code != "BONUS" {
			out[i.Code] = money(t, i.Value)
		}
	}
	return out
}

// half is each component's amount over half the month, rounded to the rupee half up, as the
// run prorates.
func half(items map[string]int64) int64 {
	var sum int64
	for _, v := range items {
		sum += (v*155 + 310*50) / (310 * 100) * 100
	}
	return sum
}

func total(items map[string]int64) int64 {
	var sum int64
	for _, v := range items {
		sum += v
	}
	return sum
}

// PAY-005 (IMP-093): a salary revision recorded after a month was approved, with an earlier
// effective date, is paid as arrears in the next monthly run computed: the difference for
// each month already paid, prorated as that month was, never twice.
func TestArrearsFromBackDatedRevisions(t *testing.T) {
	k := newRunKit(t)
	e, pay, chk, fin, ids := k.e, k.pay, k.chk, k.fin, k.ids
	open, run, compute, approve, ashaLine, arrears := k.open, k.path, k.compute, k.approve, k.ashaLine, k.arrears
	revise := func(from, ctc string) { k.revise(from, ctc) }
	// September in full and half of October paid on the old salary, both approved.
	sep := open("2026-09", "2026-09-30")
	compute(sep)
	if a := arrears(sep); len(a) != 0 {
		t.Fatalf("no arrears without a back-dated revision: %+v", a)
	}
	approve(sep)
	oct := open("2026-10", "2026-10-31")
	apitest.Status(t, e.Do(http.MethodPut, run(oct)+"/loss-of-pay/"+asha, pay, map[string]any{"days": 15.5}), 200, "half of October unpaid")
	compute(oct)
	approve(oct)
	old := salaryItems(t, ashaLine(sep))

	// An increment effective 1 September is recorded in November.
	revise("2026-09-01", "1320000.00")
	nov := open("2026-11", "2026-11-30")
	compute(nov)
	dec := open("2026-12", "2026-12-31")
	compute(dec) // computed before November is approved: it owes the same arrears for now

	novLine := ashaLine(nov)
	rev2 := salaryItems(t, novLine)
	wantSep, wantOct := total(rev2)-total(old), half(rev2)-half(old)
	if wantSep <= 0 || wantOct <= 0 {
		t.Fatalf("the revision should raise pay: %v → %v", old, rev2)
	}
	a := arrears(nov)
	if len(a) != 1 || a[0].Employee.Code != "ATS-000001" || a[0].EffectiveFrom != "2026-09-01" || a[0].RecordedAt == "" ||
		len(a[0].Months) != 2 || a[0].Months[0].Period != "2026-09" || a[0].Months[1].Period != "2026-10" ||
		money(t, a[0].Months[0].Value) != wantSep || money(t, a[0].Months[1].Value) != wantOct || money(t, a[0].Value) != wantSep+wantOct {
		t.Fatalf("November's arrears %+v, want September %d and October %d paise", a, wantSep, wantOct)
	}
	// D-16 (4) (Z-23d): one line a month, named with its tax year (IMP-093 paid one "Salary arrears").
	var named []string
	for _, i := range novLine.Items {
		if i.Code == "ARREARS" {
			named = append(named, i.Name+" "+i.Value)
		}
	}
	if len(named) != 2 || named[0] != "Salary arrears for Sep 2026 (tax year 2026-27) "+statutory.Paise(wantSep).String() ||
		named[1] != "Salary arrears for Oct 2026 (tax year 2026-27) "+statutory.Paise(wantOct).String() ||
		money(t, novLine.Gross) != total(rev2)+wantSep+wantOct {
		t.Fatalf("November's line pays the arrears in gross, a line a month: %q, %+v", named, novLine)
	}
	// The comparison with October shows them as arrears.
	v := apitest.JSON[struct {
		Categories []struct {
			Kind   string
			People int
			Value  string
		}
	}](t, e.Do(http.MethodGet, run(nov)+"/variance", fin, nil), 200)
	var seen bool
	for _, c := range v.Categories {
		if c.Kind == "arrears" {
			seen = c.People == 1 && money(t, c.Value) == wantSep+wantOct
		}
	}
	if !seen {
		t.Fatalf("variance: %+v", v.Categories)
	}

	// November is approved; December assumed nothing was paid for September and October, so
	// approving it would pay them twice.
	approve(nov)
	problem(t, e.Do(http.MethodPost, run(dec)+"/approve", chk, nil), 409, "arrears_changed")
	compute(dec)
	if a := arrears(dec); len(a) != 0 {
		t.Fatalf("computed again, December owes nothing more: %+v", a)
	}
	if len(arrearsItems(ashaLine(dec))) != 0 {
		t.Fatal("December pays no arrears")
	}
	approve(dec)

	// A second increment, effective 1 October, recorded in January: October (half paid),
	// November and December are owed the rest; September stays on the first increment.
	revise("2026-10-01", "1440000.00")
	jan := open("2027-01", "2027-01-31")
	compute(jan)
	rev3 := salaryItems(t, ashaLine(jan))
	a = arrears(jan)
	if len(a) != 1 || len(a[0].Months) != 3 || a[0].EffectiveFrom != "2026-10-01" ||
		a[0].Months[0].Period != "2026-10" || a[0].Months[1].Period != "2026-11" || a[0].Months[2].Period != "2026-12" ||
		money(t, a[0].Months[0].Value) != half(rev3)-half(rev2) ||
		money(t, a[0].Months[1].Value) != total(rev3)-total(rev2) || money(t, a[0].Months[2].Value) != total(rev3)-total(rev2) {
		t.Fatalf("January's arrears %+v; rev2 %v rev3 %v", a, rev2, rev3)
	}

	// Off-cycle runs pay none.
	oc := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay,
		map[string]any{"period": "2027-01", "payDate": "2027-01-20", "kind": "off_cycle", "label": "Award"}), 201).ID
	apitest.Status(t, e.Do(http.MethodPost, run(oc)+"/variable", pay, map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "1000.00"}), 201, "award")
	compute(oc)
	if a := arrears(oc); len(a) != 0 {
		t.Fatalf("an off-cycle run pays no arrears: %+v", a)
	}
}

func arrearsItems(l runLine) []string {
	var out []string
	for _, i := range l.Items {
		if i.Code == "ARREARS" {
			out = append(out, i.Value)
		}
	}
	return out
}

// runKit runs months for Asha (₹12,00,000 a year from April, with a bank account).
type runKit struct {
	t             *testing.T
	e             *apitest.Env
	pay, chk, fin apitest.Session
	ids           map[string]string
}

func newRunKit(t *testing.T) *runKit {
	e, pay, chk, fin, _, ids := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	return &runKit{t: t, e: e, pay: pay, chk: chk, fin: fin, ids: ids}
}

func (k *runKit) path(id string) string { return "/api/v1/payroll/runs/" + id }

func (k *runKit) open(period, payDate string) string {
	k.t.Helper()
	return apitest.JSON[runDetail](k.t, k.e.Do(http.MethodPost, "/api/v1/payroll/runs", k.pay, map[string]any{"period": period, "payDate": payDate}), 201).ID
}

func (k *runKit) compute(id string) {
	k.t.Helper()
	apitest.Status(k.t, k.e.Do(http.MethodPost, k.path(id)+"/compute", k.pay, nil), 200, "compute")
}

func (k *runKit) approve(id string) {
	k.t.Helper()
	apitest.Status(k.t, k.e.Do(http.MethodPost, k.path(id)+"/approve", k.chk, nil), 200, "approve")
}

func (k *runKit) ashaLine(id string) runLine {
	k.t.Helper()
	lines := apitest.JSON[list[runLine]](k.t, k.e.Do(http.MethodGet, k.path(id)+"/lines", k.fin, nil), 200).Data
	return apitest.JSON[runLine](k.t, k.e.Do(http.MethodGet, k.path(id)+"/lines/"+findLine(k.t, lines, "ATS-000001").ID, k.fin, nil), 200)
}

func (k *runKit) arrears(id string) []runArrears {
	k.t.Helper()
	return apitest.JSON[struct{ Arrears []runArrears }](k.t, k.e.Do(http.MethodGet, k.path(id)+"/inputs", k.fin, nil), 200).Arrears
}

// revise records a revision for Asha and returns its monthly components by code, in paise.
func (k *runKit) revise(from, ctc string) map[string]int64 {
	k.t.Helper()
	s := apitest.JSON[salary](k.t, k.e.Do(http.MethodPost, "/api/v1/employees/"+asha+"/salaries", k.pay,
		map[string]any{"effectiveFrom": from, "annualCtc": ctc, "structureId": k.ids["structure"], "reason": "Revision"}), 201)
	out := map[string]int64{}
	for _, l := range s.Lines {
		out[l.Code] = money(k.t, l.Monthly)
	}
	return out
}
