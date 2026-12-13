//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
)

type offCycleRun struct {
	runDetail
	Kind  string
	Label *string
}

// PAY-005 (IMP-092): an off-cycle run pays one-time amounts outside the monthly run. Any
// number a month, each with a label; one-time pay and holds only; only the people paid are
// in it; the same maker-checker approval; once approved it counts in later runs' year to date.
func TestOffCycleRun(t *testing.T) {
	e, pay, chk, fin, a, ids := runSetup(t, "1200000.00")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	open := func(body map[string]any) *offCycleRun {
		t.Helper()
		w := e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, body)
		if w.Code != 201 {
			return nil
		}
		r := apitest.JSON[offCycleRun](t, w, 201)
		return &r
	}

	// The monthly run, approved.
	nov := open(map[string]any{"period": "2026-11", "payDate": "2026-11-30"})
	if nov == nil || nov.Kind != "regular" || nov.Label != nil {
		t.Fatalf("monthly run: %+v", nov)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/compute", pay, nil), 200, "compute November")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/approve", chk, nil), 200, "approve November")

	// Opening off-cycle runs.
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 409, "run_exists")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30", "kind": "off_cycle"}), 422, "an off-cycle run has a label")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-12", "payDate": "2026-12-31", "label": "Monthly"}), 422, "a monthly run has none")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs", fin, map[string]any{"period": "2026-11", "payDate": "2026-11-20", "kind": "off_cycle", "label": "Diwali bonus"}), 403, "finance opens none")
	oc := open(map[string]any{"period": "2026-11", "payDate": "2026-11-20", "kind": "off_cycle", "label": "  Diwali bonus "})
	if oc == nil || oc.Kind != "off_cycle" || oc.Label == nil || *oc.Label != "Diwali bonus" || oc.Status != "draft" {
		t.Fatalf("off-cycle run: %+v", oc)
	}
	if second := open(map[string]any{"period": "2026-11", "payDate": "2026-11-25", "kind": "off_cycle", "label": "Correction"}); second == nil {
		t.Fatal("a second off-cycle run in the month was refused")
	}
	base := "/api/v1/payroll/runs/" + oc.ID

	// Inputs: one-time pay and holds; no loss of pay.
	problem(t, e.Do(http.MethodPut, base+"/loss-of-pay/"+asha, pay, map[string]any{"days": 1}), 409, "off_cycle_input")
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 409, "nothing to pay yet")
	apitest.Status(t, e.Do(http.MethodPost, base+"/variable", pay, map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "1000000.00", "note": "Diwali"}), 201, "bonus")

	// The December projection, before and after the bonus is approved, shows it counts in
	// the year to date of the next run.
	dec := open(map[string]any{"period": "2026-12", "payDate": "2026-12-31"})
	decLine := func() int64 {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+dec.ID+"/compute", pay, nil), 200, "compute December")
		lines := apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+dec.ID+"/lines", fin, nil), 200).Data
		id := findLine(t, lines, "ATS-000001").ID
		d := apitest.JSON[runLine](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+dec.ID+"/lines/"+id, fin, nil), 200)
		v, err := payroll.ParseDecimal(d.ProjectedTaxable)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	before := decLine()

	got := apitest.JSON[offCycleRun](t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200)
	if got.Status != "computed" || got.Totals.Employees != 1 || got.Totals.Gross != "1000000.00" {
		t.Fatalf("computed: %+v", got)
	}
	lines := apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", fin, nil), 200).Data
	if len(lines) != 1 {
		t.Fatalf("only the people paid are in an off-cycle run: %+v", lines)
	}
	// Above the rebate band, so the bonus is taxed at the margin.
	l := apitest.JSON[runLine](t, e.Do(http.MethodGet, base+"/lines/"+lines[0].ID, fin, nil), 200)
	tds, _ := payroll.ParseDecimal(l.Tds)
	net, _ := payroll.ParseDecimal(l.Net)
	if l.Employee.Code != "ATS-000001" || l.Gross != "1000000.00" || l.Esi != "0.00" || l.Pt != "0.00" || !hasItem(l, "BONUS", "1000000.00") ||
		tds <= 0 || net != 100000000-tds {
		t.Fatalf("Asha's bonus line: %+v", l)
	}
	// The comparison with last month is for monthly runs.
	problem(t, e.Do(http.MethodGet, base+"/variance", fin, nil), 409, "not_regular")

	problem(t, e.Do(http.MethodPost, base+"/approve", pay, nil), 403, "maker_checker")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approve the bonus")
	if after := decLine(); after-before != 100000000 {
		t.Fatalf("December projection %d, was %d: the approved bonus should add ₹10,00,000", after, before)
	}

	// A December bonus approved before December's monthly run is recomputed counts in it too.
	decBonus := open(map[string]any{"period": "2026-12", "payDate": "2026-12-15", "kind": "off_cycle", "label": "Year-end award"})
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+decBonus.ID+"/variable", pay, map[string]any{"employeeId": asha, "componentId": ids["BONUS"], "value": "50000.00", "note": "Award"}), 201, "award")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+decBonus.ID+"/compute", pay, nil), 200, "compute the award")
	before = decLine()
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+decBonus.ID+"/approve", chk, nil), 200, "approve the award")
	if after := decLine(); after-before != 5000000 {
		t.Fatalf("December projection %d, was %d: the same month's approved award should add ₹50,000", after, before)
	}
	// Listed with its kind; paid; Asha sees both payslips for November.
	runs := apitest.JSON[list[offCycleRun]](t, e.Do(http.MethodGet, "/api/v1/payroll/runs", fin, nil), 200).Data
	kinds := map[string]int{}
	for _, r := range runs {
		kinds[r.Kind]++
	}
	if kinds["regular"] != 2 || kinds["off_cycle"] != 3 {
		t.Fatalf("runs: %v", kinds)
	}
	apitest.Status(t, e.Do(http.MethodPost, base+"/disburse", pay, nil), 200, "pay the bonus")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/disburse", pay, nil), 200, "pay November")
	slips := apitest.JSON[list[struct {
		Period string
		Kind   string
		Label  *string
	}]](t, e.Do(http.MethodGet, "/api/v1/me/payslips", a, nil), 200).Data
	if len(slips) != 2 {
		t.Fatalf("Asha's payslips: %+v", slips)
	}
	var bonusSlip bool
	for _, s := range slips {
		bonusSlip = bonusSlip || (s.Kind == "off_cycle" && s.Label != nil && *s.Label == "Diwali bonus" && s.Period == "2026-11")
	}
	if !bonusSlip {
		t.Fatalf("no off-cycle payslip: %+v", slips)
	}
}
