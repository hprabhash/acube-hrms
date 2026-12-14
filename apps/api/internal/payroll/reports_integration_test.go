//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
)

type deptCost struct {
	Headcount                              int
	Gross, EmployerPf, EmployerOther, Cost string
}
type deptCostReport struct {
	Period      string
	Runs        int
	Totals      deptCost
	Departments []struct {
		deptCost
		Department *struct{ ID, Name string }
	}
}
type reportItem struct{ Code, Name, Kind, Value string }
type structureReport struct {
	AsOf string
	Rows []struct {
		Employee                        runPeople
		Department, Branch              *string
		EffectiveFrom, AnnualCtc, Gross string
		Items                           []reportItem
	}
}
type ytdReport struct {
	Employee runPeople
	TaxYear  int
	Months   []struct {
		Period, Gross, Deductions, Net, Tds string
		Items                               []reportItem
	}
}

// PAY-010, IMP-102: cost by department, salary structure and year to date, matching the runs.
func TestPayrollReports(t *testing.T) {
	e, pay, chk, fin, a, _ := runSetup(t, "480000.00")
	paise := func(s string) int64 {
		v, err := payroll.ParseDecimal(s)
		if err != nil {
			t.Fatal(s, err)
		}
		return v
	}
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '9876', 'HDFC0001234', true)`, apitest.TenantA, asha)
	// Asha in Engineering at the head office (the test fixtures' department and branch).
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2026-01-05', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`,
		apitest.TenantA, asha)
	// Pavithra was in Finance until 1 October 2026: an ended position is not her department in
	// November, nor today (Codex review, IMP-102).
	e.Exec(`INSERT INTO departments (id, tenant_id, name) VALUES ('00000000-0000-7000-8000-0000000102f1', $1, 'Finance')`, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, effective_to, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2025-01-06', '2026-10-01', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000102f1', '00000000-0000-7000-8000-0000000000a4')`,
		apitest.TenantA, payEmployee)
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
	// Before approval nothing counts.
	if got := apitest.JSON[deptCostReport](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/department-cost?period=2026-11", fin, nil), 200); got.Runs != 0 || len(got.Departments) != 0 || got.Totals.Gross != "0.00" {
		t.Fatalf("before approval: %+v", got)
	}
	approved := apitest.JSON[runDetail](t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200)
	var runTotals struct {
		Totals struct{ Gross, EmployerContributions string }
	}
	runTotals = apitest.JSON[struct {
		Totals struct{ Gross, EmployerContributions string }
	}](t, e.Do(http.MethodGet, base, fin, nil), 200)

	// Cost by department: Asha in Engineering, the payroll person with no position.
	dc := apitest.JSON[deptCostReport](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/department-cost?period=2026-11", fin, nil), 200)
	if dc.Period != "2026-11" || dc.Runs != 1 || dc.Totals.Headcount != approved.Totals.Employees || len(dc.Departments) != 2 {
		t.Fatalf("department cost: %+v", dc)
	}
	if dc.Totals.Gross != runTotals.Totals.Gross || paise(dc.Totals.EmployerPf)+paise(dc.Totals.EmployerOther) != paise(runTotals.Totals.EmployerContributions) ||
		paise(dc.Totals.Cost) != paise(runTotals.Totals.Gross)+paise(runTotals.Totals.EmployerContributions) {
		t.Fatalf("totals %+v do not match the run's %+v", dc.Totals, runTotals.Totals)
	}
	var sum, named, none int64
	for _, d := range dc.Departments {
		sum += paise(d.Cost)
		if d.Department != nil && d.Department.Name == "Engineering" && d.Headcount == 1 {
			named++
		}
		if d.Department == nil && d.Headcount == 1 {
			none++ // Pavithra: her Finance position ended before November
		}
	}
	if sum != paise(dc.Totals.Cost) || named != 1 || none != 1 || paise(dc.Departments[0].Cost) < paise(dc.Departments[1].Cost) {
		t.Fatalf("departments: %+v", dc.Departments)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/reports/department-cost?period=2026-11", a, nil), 403, "an employee reads no payroll report")

	// Salary structure: salary readers only.
	st := apitest.JSON[structureReport](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/salary-structure", pay, nil), 200)
	if len(st.Rows) != 2 || st.AsOf == "" {
		t.Fatalf("structure: %+v", st)
	}
	for _, r := range st.Rows {
		var earned int64
		for _, i := range r.Items {
			if i.Kind == "earning" {
				earned += paise(i.Value)
			}
		}
		if len(r.Items) == 0 || earned != paise(r.Gross) || r.EffectiveFrom != "2026-04-01" {
			t.Fatalf("%s: %+v", r.Employee.Code, r)
		}
		if r.Employee.Code == "ATS-000077" && (r.Department != nil || r.Branch != nil) {
			t.Fatalf("an ended position is not today's: %+v", r)
		}
		if r.Employee.Code == "ATS-000001" && (r.AnnualCtc != "480000.00" || r.Department == nil || *r.Department != "Engineering") {
			t.Fatalf("Asha's structure: %+v", r)
		}
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/reports/salary-structure", fin, nil), 403, "run readers do not read salaries")

	// Year to date: Asha's November, the same as her line.
	people := apitest.JSON[list[runPeople]](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/year-to-date/employees?taxYear=2026", fin, nil), 200)
	if len(people.Data) != 2 {
		t.Fatalf("people with pay: %+v", people)
	}
	ytd := apitest.JSON[ytdReport](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/year-to-date?taxYear=2026&employeeId="+asha, fin, nil), 200)
	line := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", fin, nil), 200).Data, "ATS-000001")
	if ytd.TaxYear != 2026 || ytd.Employee.Code != "ATS-000001" || len(ytd.Months) != 1 || ytd.Months[0].Period != "2026-11" ||
		ytd.Months[0].Gross != line.Gross || ytd.Months[0].Net != line.Net || ytd.Months[0].Tds != line.Tds || len(ytd.Months[0].Items) == 0 {
		t.Fatalf("year to date: %+v, line %+v", ytd, line)
	}
	if got := apitest.JSON[ytdReport](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/year-to-date?taxYear=2025&employeeId="+asha, fin, nil), 200); len(got.Months) != 0 {
		t.Fatalf("another tax year: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/reports/year-to-date?taxYear=2026&employeeId="+asha, a, nil), 403, "not even one's own")

	for action, want := range map[string]int{"payroll_report.department_cost_viewed": 2, "payroll_report.salary_structure_viewed": 1,
		"payroll_report.year_to_date_viewed": 2} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n != want {
			t.Errorf("audit %s: %d, want %d", action, n, want)
		}
	}
}
