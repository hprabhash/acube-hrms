package payroll

// The payroll tables' CSV files (Z-09b3b, owner decision D-08): made by the API since the exports
// came under the export rules. The cases are the web's, moved with the code (register.test.tsx,
// journal.test.tsx and payroll-reports.test.tsx), so the files keep their columns and checks.

import (
	"strings"
	"testing"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
)

// csvRows is a file's lines, after its byte order mark.
func csvRows(t *testing.T, b []byte) []string {
	t.Helper()
	s := string(b)
	if !strings.HasPrefix(s, "\ufeff") {
		t.Fatalf("the file does not start with a byte order mark: %q", s[:min(len(s), 20)])
	}
	return strings.Split(strings.TrimSuffix(strings.TrimPrefix(s, "\ufeff"), "\r\n"), "\r\n")
}

func earning(code, name, value string) api.PayslipItem {
	return api.PayslipItem{Code: code, Name: name, Kind: api.PayslipItemKindEarning, Value: value}
}

func deduction(code, name, value string) api.PayslipItem {
	return api.PayslipItem{Code: code, Name: name, Kind: api.PayslipItemKindDeduction, Value: value}
}

type employerShare struct{ epf, eps, edli, pfAdmin, esi, lwf string }

func regLine(code, name string, branch *string, paid, lop float32, gross, epf, esi, pt, tds, other, deductions, net string, held bool,
	e employerShare, items ...api.PayslipItem) api.PayrollRunLineDetail {
	l := api.PayrollRunLineDetail{Employee: api.RunPeople{Code: code, Name: name}, Branch: branch, PeriodDays: 30, PaidDays: paid, LopDays: lop,
		Gross: gross, Epf: epf, Esi: esi, Pt: pt, Lwf: "0.00", Tds: tds, OtherDeductions: other, Deductions: deductions, Net: net, Held: held, Items: items}
	l.Employer.Epf, l.Employer.Eps, l.Employer.Edli, l.Employer.PfAdmin, l.Employer.Esi, l.Employer.Lwf = e.epf, e.eps, e.edli, e.pfAdmin, e.esi, e.lwf
	return l
}

func runOf(totals api.PayrollRunTotals) api.PayrollRun {
	return api.PayrollRun{Period: "2026-11", PayDate: openapi_types.Date{Time: time.Date(2026, 11, 30, 0, 0, 0, 0, time.UTC)},
		Status: api.PayrollRunStatusApproved, Totals: totals}
}

var pfShare = employerShare{"917.00", "2083.00", "125.00", "125.00", "0.00", "0.00"}

func registerFixture() api.PayrollRegister {
	head := "Chennai, head office"
	return api.PayrollRegister{
		Run: runOf(api.PayrollRunTotals{Employees: 2, Gross: "150000.00", Deductions: "6400.00", Net: "143600.00", EmployerContributions: "6500.00", Held: 1, HeldNet: "46800.00"}),
		Lines: []api.PayrollRunLineDetail{
			regLine("ATS-000001", "Asha A", &head, 30, 0, "100000.00", "3000.00", "0.00", "200.00", "0.00", "0.00", "3200.00", "96800.00", false, pfShare,
				earning("BASIC", "Basic", "40000.00"), earning("HRA", "House rent allowance", "20000.00"), earning("SPECIAL", "Special allowance", "40000.00"),
				deduction("EPF", "Employee provident fund", "3000.00"), deduction("PT", "Professional tax", "200.00")),
			// Pavithra: half the pay, held, and a one-time bonus Asha does not have.
			regLine("ATS-000077", "=SUM(A1) Pavithra", nil, 28.5, 1.5, "50000.00", "3000.00", "0.00", "200.00", "0.00", "0.00", "3200.00", "46800.00", true, pfShare,
				earning("BASIC", "Basic", "20000.00"), earning("HRA", "House rent allowance", "10000.00"), earning("SPECIAL", "Special allowance", "15000.00"),
				earning("BONUS", "Spot award", "5000.00"), deduction("EPF", "Employee provident fund", "3000.00"), deduction("PT", "Professional tax", "200.00")),
		},
	}
}

func TestRegisterCSV(t *testing.T) {
	b, err := registerCSV(registerFixture())
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"Employee code,Employee,Branch,Paid days,Loss-of-pay days,Basic,House rent allowance,Special allowance,Spot award," +
			"Gross earnings,Employee PF,Employee ESI,Professional tax,Employee LWF,TDS,Other deductions,Total deductions,Net pay,Held," +
			"Employer EPF,EPS,EDLI,PF admin,Employer ESI,Employer LWF",
		`ATS-000001,Asha A,"Chennai, head office",30,0,40000.00,20000.00,40000.00,0.00,100000.00,3000.00,0.00,200.00,0.00,0.00,0.00,3200.00,96800.00,No,917.00,2083.00,125.00,125.00,0.00,0.00`,
		// A name that looks like a formula is defused; no branch is an empty cell.
		"ATS-000077,'=SUM(A1) Pavithra,,28.5,1.5,20000.00,10000.00,15000.00,5000.00,50000.00,3000.00,0.00,200.00,0.00,0.00,0.00,3200.00,46800.00,Yes,917.00,2083.00,125.00,125.00,0.00,0.00",
		"Total (2 employees),,,,,60000.00,30000.00,55000.00,5000.00,150000.00,6000.00,0.00,400.00,0.00,0.00,0.00,6400.00,143600.00,1,1834.00,4166.00,250.00,250.00,0.00,0.00",
	}
	if got := csvRows(t, b); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("register:\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}

	t.Run("an earning twice on one line adds into its one column", func(t *testing.T) {
		r := registerFixture()
		l := &r.Lines[0]
		l.Items = []api.PayslipItem{l.Items[0], l.Items[1], earning("SPECIAL", "Special allowance", "20000.00"), earning("SPECIAL", "Special allowance", "20000.00")}
		b, err := registerCSV(r)
		if err != nil {
			t.Fatal(err)
		}
		if row := csvRows(t, b)[1]; !strings.Contains(row, ",40000.00,20000.00,40000.00,0.00,100000.00,") {
			t.Fatalf("row %q", row)
		}
	})

	t.Run("a line whose earnings do not make its gross is refused", func(t *testing.T) {
		r := registerFixture()
		r.Lines[1].Items = append(r.Lines[1].Items[:3:3], r.Lines[1].Items[4:]...)
		if _, err := registerCSV(r); err == nil || !strings.Contains(err.Error(), "ATS-000077") {
			t.Fatalf("err %v", err)
		}
	})

	t.Run("a line whose deductions and net do not make its gross is refused", func(t *testing.T) {
		r := registerFixture()
		r.Lines[0].Deductions = "3100.00"
		if _, err := registerCSV(r); err == nil || !strings.Contains(err.Error(), "ATS-000001") {
			t.Fatalf("err %v", err)
		}
	})

	t.Run("lines that do not add up to the run's totals are refused", func(t *testing.T) {
		r := registerFixture()
		r.Run.Totals.Net = "143599.00"
		if _, err := registerCSV(r); err == nil || !strings.Contains(err.Error(), "do not add up") {
			t.Fatalf("err %v", err)
		}
	})
}

func journalFixture() api.PayrollRegister {
	return api.PayrollRegister{
		Run: runOf(api.PayrollRunTotals{Employees: 2, Gross: "150000.00", Deductions: "8613.00", Net: "141387.00", EmployerContributions: "4875.00", Held: 1, HeldNet: "49587.00"}),
		Lines: []api.PayrollRunLineDetail{
			regLine("ATS-000001", "Asha A", nil, 30, 0, "100000.00", "3000.00", "0.00", "200.00", "5000.00", "0.00", "8200.00", "91800.00", false, pfShare,
				earning("BASIC", "Basic", "60000.00"), earning("SPECIAL", "Special allowance", "40000.00")),
			regLine("ATS-000002", "Ravi S", nil, 30, 0, "50000.00", "0.00", "375.00", "0.00", "0.00", "38.00", "413.00", "49587.00", true,
				employerShare{"0.00", "0.00", "0.00", "0.00", "1625.00", "0.00"},
				earning("BASIC", "Basic", "30000.00"), earning("SPECIAL", "Special allowance", "15000.00"), earning("BONUS", "Spot award", "5000.00")),
		},
	}
}

func TestJournalCSV(t *testing.T) {
	b, err := journalCSV(journalFixture())
	if err != nil {
		t.Fatal(err)
	}
	n := ",Payroll for November 2026"
	want := []string{
		"Date,Voucher,Ledger,Debit,Credit,Narration",
		"2026-11-30,PAYROLL-2026-11,Salaries and wages: Basic,90000.00," + n,
		"2026-11-30,PAYROLL-2026-11,Salaries and wages: Special allowance,55000.00," + n,
		"2026-11-30,PAYROLL-2026-11,Salaries and wages: Spot award,5000.00," + n,
		"2026-11-30,PAYROLL-2026-11,Employer provident fund (EPF and EPS),3000.00," + n,
		"2026-11-30,PAYROLL-2026-11,Employer EDLI contribution,125.00," + n,
		"2026-11-30,PAYROLL-2026-11,PF administration charges,125.00," + n,
		"2026-11-30,PAYROLL-2026-11,Employer ESI contribution,1625.00," + n,
		"2026-11-30,PAYROLL-2026-11,Net salaries payable,,91800.00" + n,
		"2026-11-30,PAYROLL-2026-11,Held salaries payable,,49587.00" + n,
		"2026-11-30,PAYROLL-2026-11,Provident fund payable,,6250.00" + n,
		"2026-11-30,PAYROLL-2026-11,ESI payable,,2000.00" + n,
		"2026-11-30,PAYROLL-2026-11,Professional tax payable,,200.00" + n,
		"2026-11-30,PAYROLL-2026-11,TDS payable,,5000.00" + n,
		"2026-11-30,PAYROLL-2026-11,Other deductions recovered,,38.00" + n,
		",,Total,154875.00,154875.00,",
	}
	if got := csvRows(t, b); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("journal:\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}

	t.Run("an entry that does not balance is refused, which the register's checks do not see", func(t *testing.T) {
		r := journalFixture()
		r.Lines[0].OtherDeductions = "10.00"
		if _, err := journalCSV(r); err == nil || !strings.Contains(err.Error(), "does not balance") {
			t.Fatalf("err %v", err)
		}
	})

	t.Run("a register that does not add up is refused, as the register is", func(t *testing.T) {
		r := journalFixture()
		r.Run.Totals.Gross = "1.00"
		if _, err := journalCSV(r); err == nil || !strings.Contains(err.Error(), "do not add up") {
			t.Fatalf("err %v", err)
		}
	})
}

func reportItem(code, name string, kind api.ReportItemKind, value string) api.ReportItem {
	return api.ReportItem{Code: code, Name: name, Kind: kind, Value: value}
}

func TestPayrollReportCSVs(t *testing.T) {
	asha, ravi := api.RunPeople{Code: "ATS-000001", Name: "Asha A"}, api.RunPeople{Code: "ATS-000002", Name: "Ravi S"}
	day := func(y int, m time.Month, d int) openapi_types.Date {
		return openapi_types.Date{Time: time.Date(y, m, d, 0, 0, 0, 0, time.UTC)}
	}
	must := func(b []byte, err error) []byte {
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	check := func(t *testing.T, b []byte, want ...string) {
		t.Helper()
		if got := csvRows(t, b); strings.Join(got, "\n") != strings.Join(want, "\n") {
			t.Fatalf("got\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
		}
	}

	t.Run("cost by department, with no department named and a total", func(t *testing.T) {
		cost := func(h int, gross, pf, other, total string) api.DepartmentCost {
			return api.DepartmentCost{Headcount: h, Gross: gross, EmployerPf: pf, EmployerOther: other, Cost: total}
		}
		row := func(d *api.ReportDepartment, c api.DepartmentCost) api.DepartmentCostRow {
			return api.DepartmentCostRow{Department: d, Headcount: c.Headcount, Gross: c.Gross, EmployerPf: c.EmployerPf, EmployerOther: c.EmployerOther, Cost: c.Cost}
		}
		check(t, departmentCostCSV(api.DepartmentCostReport{Period: "2026-11", Runs: 1, Totals: cost(2, "150000.00", "6500.00", "0.00", "156500.00"),
			Departments: []api.DepartmentCostRow{
				row(&api.ReportDepartment{Name: "Engineering"}, cost(1, "100000.00", "3250.00", "0.00", "103250.00")),
				row(nil, cost(1, "50000.00", "3250.00", "0.00", "53250.00")),
			}}),
			"Department,Headcount,Gross pay,Employer PF,Other employer contributions,Monthly cost",
			"Engineering,1,100000.00,3250.00,0.00,103250.00",
			"No department,1,50000.00,3250.00,0.00,53250.00",
			"Total,2,150000.00,6500.00,0.00,156500.00")
	})

	t.Run("the salary structure, a column per component, a missing one as zero", func(t *testing.T) {
		eng, head := "Engineering", "Head office"
		check(t, must(structureCSV(api.SalaryStructureReport{AsOf: day(2026, 12, 14), Rows: []api.SalaryStructureRow{
			{Employee: asha, Department: &eng, Branch: &head, EffectiveFrom: day(2026, 4, 1), AnnualCtc: "1200000.00", Gross: "93333.00",
				Items: []api.ReportItem{reportItem("BASIC", "Basic", api.ReportItemKindEarning, "50000.00"),
					reportItem("HRA", "House rent allowance", api.ReportItemKindEarning, "25000.00"),
					reportItem("SPECIAL", "Special allowance", api.ReportItemKindEarning, "18333.00")}},
			{Employee: ravi, EffectiveFrom: day(2026, 10, 1), AnnualCtc: "600000.00", Gross: "46667.00",
				Items: []api.ReportItem{reportItem("BASIC", "Basic", api.ReportItemKindEarning, "25000.00"),
					reportItem("SPECIAL", "Special allowance", api.ReportItemKindEarning, "21667.00")}},
		}})),
			"Employee code,Employee,Department,Branch,Effective from,Annual CTC,Basic,House rent allowance,Special allowance,Monthly gross",
			"ATS-000001,Asha A,Engineering,Head office,2026-04-01,1200000.00,50000.00,25000.00,18333.00,93333.00",
			"ATS-000002,Ravi S,,,2026-10-01,600000.00,25000.00,0.00,21667.00,46667.00")
	})

	t.Run("one employee's year to date, a row per component and the year's totals", func(t *testing.T) {
		month := func(period, gross, net string) api.YearToDateMonth {
			return api.YearToDateMonth{Period: period, Gross: gross, Deductions: "3200.00", Net: net, Tds: "0.00", Items: []api.ReportItem{
				reportItem("EPF", "Employee provident fund", api.ReportItemKindDeduction, "3000.00"),
				reportItem("BASIC", "Basic", api.ReportItemKindEarning, gross),
				reportItem("PT", "Professional tax", api.ReportItemKindDeduction, "200.00")}}
		}
		check(t, must(yearToDateCSV(api.YearToDateReport{Employee: asha, TaxYear: 2026,
			Months: []api.YearToDateMonth{month("2026-10", "100000.00", "96800.00"), month("2026-11", "100000.00", "96800.00")}})),
			"Component,Kind,Oct 2026,Nov 2026,Total",
			"Basic,Earning,100000.00,100000.00,200000.00",
			"Employee provident fund,Deduction,3000.00,3000.00,6000.00",
			"Professional tax,Deduction,200.00,200.00,400.00",
			"Gross pay,,100000.00,100000.00,200000.00",
			"Total deductions,,3200.00,3200.00,6400.00",
			"Net pay,,96800.00,96800.00,193600.00",
			"Income tax (TDS),,0.00,0.00,0.00")
	})

	t.Run("gratuity liability with its totals", func(t *testing.T) {
		r := api.GratuityReport{AsOf: day(2026, 12, 14), Rows: []api.GratuityRow{
			{Employee: asha, EmploymentType: api.FullTime, JoiningDate: day(2020, 6, 1), ServiceYears: 6, ServiceMonths: 6, Wages: "20000.00", YearsCounted: 6, Accrued: "69231.00", Payable: "69231.00"},
			{Employee: ravi, EmploymentType: api.FixedTerm, JoiningDate: day(2025, 1, 6), ServiceYears: 1, ServiceMonths: 11, Wages: "25000.00", YearsCounted: 2, Accrued: "28846.00", Payable: "28846.00"},
		}}
		r.Totals.Accrued, r.Totals.Payable = "98077.00", "98077.00"
		check(t, gratuityCSV(r),
			"Employee code,Employee,Type,Joining date,Service years,Service months,Monthly wages,Years counted,Accrued liability,Payable on resignation",
			"ATS-000001,Asha A,Permanent,2020-06-01,6,6,20000.00,6,69231.00,69231.00",
			"ATS-000002,Ravi S,Fixed-term,2025-01-06,1,11,25000.00,2,28846.00,28846.00",
			"Total,,,,,,,,98077.00,98077.00")
	})

	t.Run("tax declarations, the day submitted in India, and a total", func(t *testing.T) {
		row := api.TaxDeclarationsReportRow{Employee: asha, SubmittedAt: time.Date(2026, 11, 28, 20, 0, 0, 0, time.UTC), Section80C: "120000.00",
			RentYearly: "300000.00", D80dSelf: "25000.00", D80dParents: "0.00", D80dd: "0.00", D80ddb: "0.00", D80e: "30000.00", D80g: "0.00", Nps: "50000.00",
			HomeLoanInterest: "50000.00", Declared: "275000.00"}
		check(t, must(declarationsCSV(api.TaxDeclarationsReport{TaxYear: 2026, Rows: []api.TaxDeclarationsReportRow{row}})),
			"Employee code,Employee,Submitted,80C declared,Rent paid (year),80D self and family,80D parents,80DD,80DDB,80E,80G,NPS 80CCD(1B),Home loan interest,Deductions declared",
			// 20:00 UTC on the 28th is 01:30 on the 29th in India.
			"ATS-000001,Asha A,2026-11-29,120000.00,300000.00,25000.00,0.00,0.00,0.00,30000.00,0.00,50000.00,50000.00,275000.00",
			"Total (1 employee),,,120000.00,300000.00,25000.00,0.00,0.00,0.00,30000.00,0.00,50000.00,50000.00,275000.00")
	})
}
