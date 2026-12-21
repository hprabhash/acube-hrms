package filings

import (
	"strconv"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// LWFFormat is the Labour Welfare Fund register (Z-28f; KL-157): this product's register for checking and
// for keying into the state's portal, not the state's prescribed return.
var LWFFormat = Format{Key: "lwf_register_v1", Name: "Labour Welfare Fund contribution register (not the state's return)",
	Source: "This product's register: the contributions the run deducted under the state's LWF rule (rule family lwf, secondary " +
		"sources), with the due date of the rule family filing_due (Z-28e; STATUTORY_RESEARCH_2026-12-21_FILING_DUE.md)",
	Tag: statutory.TagSecondary, Provisional: true,
	Unverified: []string{"the state's prescribed return form and its portal's layout (not read for any state)",
		"whether the state wants the employees listed or the totals only"}}

// LWFRegister lists everyone the run deducted LWF from, with the employee's and the employer's
// contributions and the totals, the company's LWF registration and the state, and the due date (nil:
// the rule gives none for the state).
func LWFRegister(period time.Time, state string, is Issuer, members []Member, due *time.Time) File {
	f := File{Name: "LWF_register_" + state + "_" + month(period) + "_VERIFY-BEFORE-FILING.csv", MediaType: "text/csv", Notice: Notice,
		Format: LWFFormat, Totals: map[string]statutory.Paise{}}
	where := NotSet
	if n, ok := stateNames[state]; ok {
		where = n + " (" + state + ")"
	}
	rows := [][]string{
		cells("Labour Welfare Fund register", monthName(period), where),
		cells(Notice),
		cells("Format", LWFFormat.Name+" (provisional; pay and file on the state's LWF portal)"),
		cells("Employer", show(is.LegalName)),
		cells("LWF registration", show(is.LWFRegistration)),
		{},
		cells("Employee code", "Employee name", "Gross salary", "Employee contribution", "Employer contribution", "Total"),
	}
	for _, m := range members {
		if m.LWFEmployee == 0 && m.LWFEmployer == 0 {
			continue
		}
		rows = append(rows, cells(m.Code, cleanName(m.Name), m.Gross.String(), m.LWFEmployee.String(), m.LWFEmployer.String(),
			(m.LWFEmployee+m.LWFEmployer).String()))
		f.Rows++
		f.Totals["gross"] += m.Gross
		f.Totals["employee"] += m.LWFEmployee
		f.Totals["employer"] += m.LWFEmployer
	}
	by := NotSet
	if due != nil {
		by = due.Format("02/01/2006")
	}
	rows = append(rows, cells("Total", "", f.Totals["gross"].String(), f.Totals["employee"].String(), f.Totals["employer"].String(),
		(f.Totals["employee"]+f.Totals["employer"]).String()), []string{},
		cells("Employees", strconv.Itoa(f.Rows)), cells("Due by", by))
	f.Content = writeCSV(rows)
	return f
}
