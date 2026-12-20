package payroll

// The payroll tables' CSV files (Z-09b3b, owner decision D-08). The browser made them until the
// exports came under the export rules; the columns, names and checks are unchanged (IMP-089,
// IMP-102, IMP-107). Amounts are added in whole paise, never in floating point.

import (
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/csvfile"
)

// paiseOf is a rupee string in paise. The API wrote every figure, so one that does not read is a
// fault, not a refusal.
func paiseOf(s string) (int64, error) {
	v, err := ParseDecimal(s)
	if err != nil {
		return 0, fmt.Errorf("amount %q: %w", s, err)
	}
	return v, nil
}

// adder sums rupee strings and keeps the first amount that does not read.
type adder struct{ err error }

func (a *adder) of(s string) int64 {
	v, err := paiseOf(s)
	if err != nil && a.err == nil {
		a.err = err
	}
	return v
}

// cell is a missing text as an empty cell.
func cell(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func people(n int) string {
	if n == 1 {
		return "1 employee"
	}
	return strconv.Itoa(n) + " employees"
}

// registerCSV is an approved run's register: a column per earning (in the order they first
// appear), the employee's deductions, net pay and the employer's contributions, then a total row.
// A line whose earnings do not make its gross, or whose deductions and net do not, and lines that
// do not add up to the run's totals are refused, so a wrong file is never kept.
func registerCSV(reg api.PayrollRegister) ([]byte, error) {
	var earnings []string
	names := map[string]string{}
	for _, l := range reg.Lines {
		for _, i := range l.Items {
			if _, seen := names[i.Code]; i.Kind == api.PayslipItemKindEarning && !seen {
				names[i.Code] = i.Name
				earnings = append(earnings, i.Code)
			}
		}
	}
	var a adder
	earned := func(l api.PayrollRunLineDetail, code string) int64 {
		var v int64
		for _, i := range l.Items {
			if i.Kind == api.PayslipItemKindEarning && i.Code == code {
				v += a.of(i.Value)
			}
		}
		return v
	}
	for _, l := range reg.Lines {
		var items int64
		for _, code := range earnings {
			items += earned(l, code)
		}
		if gross := a.of(l.Gross); items != gross || a.of(l.Deductions)+a.of(l.Net) != gross {
			if a.err != nil {
				return nil, a.err
			}
			return nil, fmt.Errorf("the register's line for %s does not add up", l.Employee.Code)
		}
	}
	money := func(l api.PayrollRunLineDetail) []string {
		out := make([]string, 0, len(earnings)+9)
		for _, code := range earnings {
			out = append(out, rupees(earned(l, code)))
		}
		return append(out, l.Gross, l.Epf, l.Esi, l.Pt, l.Lwf, l.Tds, l.OtherDeductions, l.Deductions, l.Net)
	}
	employer := func(l api.PayrollRunLineDetail) []string {
		e := l.Employer
		return []string{e.Epf, e.Eps, e.Edli, e.PfAdmin, e.Esi, e.Lwf}
	}
	width := len(earnings) + 9
	sums := make([]int64, width+6)
	rows := make([][]string, 0, len(reg.Lines)+1)
	held := 0
	for _, l := range reg.Lines {
		m, e := money(l), employer(l)
		for i, v := range append(append([]string{}, m...), e...) {
			sums[i] += a.of(v)
		}
		flag := "No"
		if l.Held {
			flag, held = "Yes", held+1
		}
		row := append([]string{l.Employee.Code, l.Employee.Name, cell(l.Branch), days(l.PaidDays), days(l.LopDays)}, m...)
		rows = append(rows, append(append(row, flag), e...))
	}
	var employerSum int64
	for _, v := range sums[width:] {
		employerSum += v
	}
	t := reg.Run.Totals
	if len(reg.Lines) != t.Employees || sums[len(earnings)] != a.of(t.Gross) || sums[len(earnings)+7] != a.of(t.Deductions) ||
		sums[len(earnings)+8] != a.of(t.Net) || employerSum != a.of(t.EmployerContributions) {
		if a.err != nil {
			return nil, a.err
		}
		return nil, errors.New("the register's lines do not add up to the run's totals")
	}
	if a.err != nil {
		return nil, a.err
	}
	header := []string{"Employee code", "Employee", "Branch", "Paid days", "Loss-of-pay days"}
	for _, code := range earnings {
		header = append(header, names[code])
	}
	header = append(header, "Gross earnings", "Employee PF", "Employee ESI", "Professional tax", "Employee LWF", "TDS", "Other deductions",
		"Total deductions", "Net pay", "Held", "Employer EPF", "EPS", "EDLI", "PF admin", "Employer ESI", "Employer LWF")
	total := []string{"Total (" + people(len(reg.Lines)) + ")", "", "", "", ""}
	for _, v := range sums[:width] {
		total = append(total, rupees(v))
	}
	total = append(total, strconv.Itoa(held))
	for _, v := range sums[width:] {
		total = append(total, rupees(v))
	}
	return csvfile.Bytes(header, append(rows, total)), nil
}

// journalCSV is an approved run as one balanced journal entry, in a generic CSV (the Tally and
// Zoho Books layouts wait on BR-INT-001). Debits: each earning, then the employer's contributions.
// Credits: net pay (held pay apart) and each statutory payable. The ledger names are provisional
// defaults. Only a register that adds up (registerCSV's checks) makes a journal, and the entry
// must balance. Zero lines are left out.
func journalCSV(reg api.PayrollRegister) ([]byte, error) {
	if _, err := registerCSV(reg); err != nil {
		return nil, err
	}
	var a adder
	sum := func(f func(api.PayrollRunLineDetail) string, only func(api.PayrollRunLineDetail) bool) int64 {
		var v int64
		for _, l := range reg.Lines {
			if only == nil || only(l) {
				v += a.of(f(l))
			}
		}
		return v
	}
	type ledger struct {
		name  string
		total int64
	}
	var debits []ledger
	at := map[string]int{}
	for _, l := range reg.Lines {
		for _, i := range l.Items {
			if i.Kind != api.PayslipItemKindEarning {
				continue
			}
			k, ok := at[i.Code]
			if !ok {
				k = len(debits)
				at[i.Code] = k
				debits = append(debits, ledger{name: "Salaries and wages: " + i.Name})
			}
			debits[k].total += a.of(i.Value)
		}
	}
	epf := sum(func(l api.PayrollRunLineDetail) string { return l.Employer.Epf }, nil)
	eps := sum(func(l api.PayrollRunLineDetail) string { return l.Employer.Eps }, nil)
	edli := sum(func(l api.PayrollRunLineDetail) string { return l.Employer.Edli }, nil)
	admin := sum(func(l api.PayrollRunLineDetail) string { return l.Employer.PfAdmin }, nil)
	esi := sum(func(l api.PayrollRunLineDetail) string { return l.Employer.Esi }, nil)
	lwf := sum(func(l api.PayrollRunLineDetail) string { return l.Employer.Lwf }, nil)
	debits = append(debits,
		ledger{"Employer provident fund (EPF and EPS)", epf + eps},
		ledger{"Employer EDLI contribution", edli},
		ledger{"PF administration charges", admin},
		ledger{"Employer ESI contribution", esi},
		ledger{"Employer LWF contribution", lwf})
	net := func(l api.PayrollRunLineDetail) string { return l.Net }
	credits := []ledger{
		{"Net salaries payable", sum(net, func(l api.PayrollRunLineDetail) bool { return !l.Held })},
		{"Held salaries payable", sum(net, func(l api.PayrollRunLineDetail) bool { return l.Held })},
		{"Provident fund payable", sum(func(l api.PayrollRunLineDetail) string { return l.Epf }, nil) + epf + eps + edli + admin},
		{"ESI payable", sum(func(l api.PayrollRunLineDetail) string { return l.Esi }, nil) + esi},
		{"Professional tax payable", sum(func(l api.PayrollRunLineDetail) string { return l.Pt }, nil)},
		{"TDS payable", sum(func(l api.PayrollRunLineDetail) string { return l.Tds }, nil)},
		{"LWF payable", sum(func(l api.PayrollRunLineDetail) string { return l.Lwf }, nil) + lwf},
		{"Other deductions recovered", sum(func(l api.PayrollRunLineDetail) string { return l.OtherDeductions }, nil)},
	}
	if a.err != nil {
		return nil, a.err
	}
	var dr, cr int64
	for _, d := range debits {
		dr += d.total
	}
	for _, c := range credits {
		cr += c.total
	}
	if dr != cr {
		return nil, fmt.Errorf("the journal does not balance: debits %d, credits %d paise", dr, cr)
	}
	period, err := time.Parse("2006-01", reg.Run.Period)
	if err != nil {
		return nil, err
	}
	date, voucher, narration := reg.Run.PayDate.Format("2006-01-02"), "PAYROLL-"+reg.Run.Period, "Payroll for "+period.Format("January 2006")
	var rows [][]string
	for _, d := range debits {
		if d.total != 0 {
			rows = append(rows, []string{date, voucher, d.name, rupees(d.total), "", narration})
		}
	}
	for _, c := range credits {
		if c.total != 0 {
			rows = append(rows, []string{date, voucher, c.name, "", rupees(c.total), narration})
		}
	}
	rows = append(rows, []string{"", "", "Total", rupees(dr), rupees(cr), ""})
	return csvfile.Bytes([]string{"Date", "Voucher", "Ledger", "Debit", "Credit", "Narration"}, rows), nil
}

// departmentCostCSV is a month's cost by department, with its total.
func departmentCostCSV(r api.DepartmentCostReport) []byte {
	row := func(name string, headcount int, gross, pf, other, cost string) []string {
		return []string{name, strconv.Itoa(headcount), gross, pf, other, cost}
	}
	rows := make([][]string, 0, len(r.Departments)+1)
	for _, d := range r.Departments {
		name := "No department"
		if d.Department != nil {
			name = d.Department.Name
		}
		rows = append(rows, row(name, d.Headcount, d.Gross, d.EmployerPf, d.EmployerOther, d.Cost))
	}
	t := r.Totals
	rows = append(rows, row("Total", t.Headcount, t.Gross, t.EmployerPf, t.EmployerOther, t.Cost))
	return csvfile.Bytes([]string{"Department", "Headcount", "Gross pay", "Employer PF", "Other employer contributions", "Monthly cost"}, rows)
}

// reportColumns is the components of several lists in one order: earnings, then deductions,
// each as first seen.
func reportColumns(lists [][]api.ReportItem) []api.ReportItem {
	var out []api.ReportItem
	seen := map[string]bool{}
	for _, kind := range []api.ReportItemKind{api.ReportItemKindEarning, api.ReportItemKindDeduction} {
		for _, list := range lists {
			for _, i := range list {
				if i.Kind == kind && !seen[i.Code] {
					seen[i.Code] = true
					out = append(out, i)
				}
			}
		}
	}
	return out
}

// valueOf is a component's amount in a list, in paise; a component the list does not have is 0.
func (a *adder) valueOf(items []api.ReportItem, code string) int64 {
	var v int64
	for _, i := range items {
		if i.Code == code {
			v += a.of(i.Value)
		}
	}
	return v
}

// structureCSV is the salary structure in force: a column per component.
func structureCSV(r api.SalaryStructureReport) ([]byte, error) {
	lists := make([][]api.ReportItem, len(r.Rows))
	for i, x := range r.Rows {
		lists[i] = x.Items
	}
	cols := reportColumns(lists)
	header := []string{"Employee code", "Employee", "Department", "Branch", "Effective from", "Annual CTC"}
	for _, c := range cols {
		header = append(header, c.Name)
	}
	var a adder
	rows := make([][]string, 0, len(r.Rows))
	for _, x := range r.Rows {
		row := []string{x.Employee.Code, x.Employee.Name, cell(x.Department), cell(x.Branch), x.EffectiveFrom.Format("2006-01-02"), x.AnnualCtc}
		for _, c := range cols {
			row = append(row, rupees(a.valueOf(x.Items, c.Code)))
		}
		rows = append(rows, append(row, x.Gross))
	}
	if a.err != nil {
		return nil, a.err
	}
	return csvfile.Bytes(append(header, "Monthly gross"), rows), nil
}

// yearToDateCSV is one employee's tax year: a row per component, a column per month and the
// year's total, then the months' gross, deductions, net and income tax.
func yearToDateCSV(r api.YearToDateReport) ([]byte, error) {
	lists := make([][]api.ReportItem, len(r.Months))
	header := []string{"Component", "Kind"}
	for i, m := range r.Months {
		lists[i] = m.Items
		month, err := time.Parse("2006-01", m.Period)
		if err != nil {
			return nil, err
		}
		header = append(header, month.Format("Jan 2006"))
	}
	var a adder
	var rows [][]string
	for _, c := range reportColumns(lists) {
		kind := "Deduction"
		if c.Kind == api.ReportItemKindEarning {
			kind = "Earning"
		}
		row := []string{c.Name, kind}
		var total int64
		for _, m := range r.Months {
			v := a.valueOf(m.Items, c.Code)
			total += v
			row = append(row, rupees(v))
		}
		rows = append(rows, append(row, rupees(total)))
	}
	summary := func(name string, pick func(api.YearToDateMonth) string) []string {
		row := []string{name, ""}
		var total int64
		for _, m := range r.Months {
			total += a.of(pick(m))
			row = append(row, pick(m))
		}
		return append(row, rupees(total))
	}
	rows = append(rows,
		summary("Gross pay", func(m api.YearToDateMonth) string { return m.Gross }),
		summary("Total deductions", func(m api.YearToDateMonth) string { return m.Deductions }),
		summary("Net pay", func(m api.YearToDateMonth) string { return m.Net }),
		summary("Income tax (TDS)", func(m api.YearToDateMonth) string { return m.Tds }))
	if a.err != nil {
		return nil, a.err
	}
	return csvfile.Bytes(append(header, "Total"), rows), nil
}

// employmentWords are the liability report's "Type" (the design's PayrollReports: Permanent or Fixed-term).
var employmentWords = map[api.EmploymentType]string{api.FullTime: "Permanent", api.FixedTerm: "Fixed-term", api.Intern: "Intern"}

// gratuityCSV is the gratuity liability on a day, with its totals.
func gratuityCSV(r api.GratuityReport) []byte {
	rows := make([][]string, 0, len(r.Rows)+1)
	for _, x := range r.Rows {
		rows = append(rows, []string{x.Employee.Code, x.Employee.Name, employmentWords[x.EmploymentType], x.JoiningDate.Format("2006-01-02"),
			strconv.Itoa(x.ServiceYears), strconv.Itoa(x.ServiceMonths), x.Wages, strconv.Itoa(x.YearsCounted), x.Accrued, x.Payable})
	}
	rows = append(rows, []string{"Total", "", "", "", "", "", "", "", r.Totals.Accrued, r.Totals.Payable})
	return csvfile.Bytes([]string{"Employee code", "Employee", "Type", "Joining date", "Service years", "Service months", "Monthly wages",
		"Years counted", "Accrued liability", "Payable on resignation"}, rows)
}

// india is the payroll's day: the day a declaration was submitted is India's (IST has no daylight
// saving, so a fixed zone needs no time zone database).
var india = time.FixedZone("IST", 5*60*60+30*60)

// declarationsCSV is the tax declarations of a tax year: a row per old-regime submission and a
// total.
func declarationsCSV(r api.TaxDeclarationsReport) ([]byte, error) {
	cols := func(x api.TaxDeclarationsReportRow) []string {
		return []string{x.Section80C, x.RentYearly, x.D80dSelf, x.D80dParents, x.D80dd, x.D80ddb, x.D80e, x.D80g, x.Nps, x.HomeLoanInterest, x.Declared}
	}
	var a adder
	totals := make([]int64, 11)
	rows := make([][]string, 0, len(r.Rows)+1)
	for _, x := range r.Rows {
		c := cols(x)
		for i, v := range c {
			totals[i] += a.of(v)
		}
		rows = append(rows, append([]string{x.Employee.Code, x.Employee.Name, x.SubmittedAt.In(india).Format("2006-01-02")}, c...))
	}
	if a.err != nil {
		return nil, a.err
	}
	total := []string{"Total (" + people(len(r.Rows)) + ")", "", ""}
	for _, v := range totals {
		total = append(total, rupees(v))
	}
	return csvfile.Bytes([]string{"Employee code", "Employee", "Submitted", "80C declared", "Rent paid (year)", "80D self and family", "80D parents",
		"80DD", "80DDB", "80E", "80G", "NPS 80CCD(1B)", "Home loan interest", "Deductions declared"}, append(rows, total)), nil
}
