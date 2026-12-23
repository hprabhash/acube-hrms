package payroll

// Year-to-date openings (Z-43e; owner decision D-37; IMP-356): pay and tax of the tax year paid
// outside ACUBE, from the tax year's start through a month, imported from a CSV file once per person
// and tax year, checked whole and saved whole or not at all. Runs of later months add them to what
// approved runs paid (addOpeningYTD), and the tax certificate draft counts them.

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// ytdAmounts are the amount columns, in the table's order; the first three are required.
var ytdAmounts = []string{"gross", "taxable", "tds", "employee_pf", "professional_tax", "hra", "basic", "half_year_gross"}

var ytdImportSpec = module.CSVSpec{
	Columns:  append([]string{"employee_code", "tax_year", "paid_through", "months_paid"}, ytdAmounts...),
	Required: []string{"employee_code", "tax_year", "paid_through", "months_paid", "gross", "taxable", "tds"},
	MaxRows:  1000,
}

type ytdRow struct {
	line     int
	code     string
	year     int
	through  time.Time
	months   int
	amounts  [8]int64 // hundredths of a rupee, in ytdAmounts' order
	employee openapi_types.UUID
	ok       bool // the year and month are good
}

// ImportYearToDate checks a file of year-to-date figures and, with save and no problem, records them.
func (h *Handlers) ImportYearToDate(ctx context.Context, req api.ImportYearToDateRequestObject) (api.ImportYearToDateResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	out := api.EmployeeImportResult{Problems: []api.EmployeeImportProblem{}}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage); err != nil {
			return err
		}
		if len(req.Body.Csv) > 900000 {
			return module.Invalid("/csv", "too_long", "Import up to 1,000 rows at a time.")
		}
		recs, read, ps := module.ReadCSV(req.Body.Csv, ytdImportSpec)
		out.Rows = read
		rows := make([]ytdRow, 0, len(recs))
		var codes []string
		seen := map[string]int{}
		for _, rec := range recs {
			r := ytdRow{line: rec.Line, code: strings.ToUpper(rec.Cell("employee_code"))}
			if r.code == "" {
				ps.Add(r.line, "employee_code", "Give the person's employee code.")
			} else {
				codes = append(codes, r.code)
			}
			y, yerr := strconv.Atoi(rec.Cell("tax_year"))
			if yerr != nil || y < 2000 || y > 2100 {
				ps.Add(r.line, "tax_year", "Give the year the tax year starts in, such as 2026 for 2026-27.")
			}
			t, terr := time.Parse("2006-01", rec.Cell("paid_through"))
			switch {
			case terr != nil:
				ps.Add(r.line, "paid_through", "Give the last month paid outside ACUBE as YYYY-MM.")
			case yerr == nil && (t.Before(time.Date(y, time.April, 1, 0, 0, 0, 0, time.UTC)) || !t.Before(time.Date(y+1, time.April, 1, 0, 0, 0, 0, time.UTC))):
				ps.Add(r.line, "paid_through", "The month is within the tax year, April to March.")
			case yerr == nil && y >= 2000 && y <= 2100:
				r.year, r.through, r.ok = y, t, true
			}
			covered := 12
			if r.ok {
				covered = (t.Year()-y)*12 + int(t.Month()) - int(time.April) + 1
			}
			if m, err := strconv.Atoi(rec.Cell("months_paid")); err != nil || m < 0 || m > covered {
				ps.Add(r.line, "months_paid", fmt.Sprintf("Give the months with a regular salary, from 0 to %d.", covered))
			} else {
				r.months = m
			}
			for i, col := range ytdAmounts {
				v := rec.Cell(col)
				if v == "" && i >= 3 {
					continue
				}
				n, err := ParseDecimal(v)
				if err != nil {
					ps.Add(r.line, col, "Give an amount in rupees, with up to two decimal places.")
					continue
				}
				r.amounts[i] = n
			}
			// The parts of the gross fit in it.
			if r.amounts[5]+r.amounts[6] > r.amounts[0] {
				ps.Add(r.line, "gross", "The gross is at least the HRA and basic together.")
			}
			if r.amounts[7] > r.amounts[0] {
				ps.Add(r.line, "half_year_gross", "The half-year's gross is part of the gross, so it is not more.")
			}
			if r.code != "" && r.ok {
				key := fmt.Sprintf("%s\x00%d", r.code, r.year)
				if first, dup := seen[key]; dup {
					ps.Add(r.line, "employee_code", fmt.Sprintf("Line %d already gives this person's figures for this tax year.", first))
				} else {
					seen[key] = r.line
				}
			}
			rows = append(rows, r)
		}

		// What only the database knows: the people, the figures on record, and ACUBE's own runs.
		type person struct {
			id     openapi_types.UUID
			joined time.Time
			self   bool
		}
		people := map[string]person{}
		rs, err := tx.Query(ctx, `SELECT employee_code, id, joining_date, app.bound_user_is_employee(id) FROM employees WHERE employee_code = ANY ($1)`, codes)
		if err != nil {
			return err
		}
		for rs.Next() {
			var c string
			var x person
			if err := rs.Scan(&c, &x.id, &x.joined, &x.self); err != nil {
				rs.Close()
				return err
			}
			people[c] = x
		}
		rs.Close()
		if err := rs.Err(); err != nil {
			return err
		}
		for i := range rows {
			r := &rows[i]
			x, known := people[r.code]
			switch {
			case r.code == "":
				continue
			case !known:
				ps.Add(r.line, "employee_code", "No employee of the company has this code.")
				continue
			case x.self:
				ps.Add(r.line, "employee_code", "You can't import your own pay.")
				continue
			}
			r.employee = x.id
			if !r.ok {
				continue
			}
			if !x.joined.Before(r.through.AddDate(0, 1, 0)) {
				ps.Add(r.line, "paid_through", "The person joined after this month, so nothing was paid by then.")
			}
			var recorded, ran bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_ytd_openings WHERE employee_id = $1 AND tax_year = $2),
				EXISTS (SELECT 1 FROM payroll_run_lines l JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
				        WHERE l.employee_id = $1 AND p.status IN ('approved', 'disbursed') AND p.period >= $3 AND p.period <= $4)`,
				x.id, r.year, time.Date(r.year, time.April, 1, 0, 0, 0, 0, time.UTC), r.through).Scan(&recorded, &ran); err != nil {
				return err
			}
			if recorded {
				ps.Add(r.line, "employee_code", "This person's figures for this tax year are already imported.")
			}
			if ran {
				ps.Add(r.line, "paid_through", "ACUBE has an approved run for this person in a month these figures cover.")
			}
		}
		out.Problems = importProblems(ps.Sorted())
		if len(ps) > 0 || !req.Body.Save {
			return nil
		}
		for _, r := range rows {
			a := r.amounts
			if _, err := tx.Exec(ctx, `INSERT INTO payroll_ytd_openings (tenant_id, employee_id, tax_year, paid_through, months_paid, gross, taxable, tds,
				employee_pf, professional_tax, hra, basic, half_year_gross, created_by)
				VALUES ($1, $2, $3, $4, $5, $6::numeric, $7::numeric, $8::numeric, $9::numeric, $10::numeric, $11::numeric, $12::numeric, $13::numeric, $14)`,
				b.TenantID, r.employee, r.year, r.through, r.months, rupees(a[0]), rupees(a[1]), rupees(a[2]), rupees(a[3]),
				rupees(a[4]), rupees(a[5]), rupees(a[6]), rupees(a[7]), b.UserID); err != nil {
				return err
			}
		}
		out.Created = len(rows)
		return db.RecordAuditDetails(ctx, tx, b, "payroll.ytd_imported", "payroll_ytd_import", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"rows": fmt.Sprint(len(rows))})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ImportYearToDate200JSONResponse{Body: out}, nil
}

// addOpeningYTD adds each person's year-to-date opening of the period's tax year, when it covers
// months before the period, to what approved runs paid; the half-year's gross only when the
// opening's month is in the period's professional-tax half-year (IMP-356).
func addOpeningYTD(ctx context.Context, tx db.Tx, period time.Time, people map[string]*payrun.Employee, order []string) error {
	rows, err := tx.Query(ctx, `SELECT employee_id, paid_through, months_paid, taxable::text, tds::text, employee_pf::text, professional_tax::text,
		hra::text, basic::text, half_year_gross::text
		FROM payroll_ytd_openings WHERE tax_year = $1 AND paid_through < $2 AND employee_id = ANY ($3::uuid[])`,
		taxYearStart(period).Year(), period, order)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var emp openapi_types.UUID
		var through time.Time
		var months int64
		var v [7]string
		if err := rows.Scan(&emp, &through, &months, &v[0], &v[1], &v[2], &v[3], &v[4], &v[5], &v[6]); err != nil {
			return err
		}
		e := people[emp.String()]
		if e == nil {
			continue
		}
		var p [7]payrun.Paise
		var errs [7]error
		for i := range v {
			p[i], errs[i] = paise(v[i])
		}
		if err := errors.Join(errs[:]...); err != nil {
			return err
		}
		e.YTD.Taxable += p[0]
		e.YTD.TDS += p[1]
		e.YTD.EPF += p[2]
		e.YTD.PT += p[3]
		e.YTD.HRA += p[4]
		e.YTD.Basic += p[5]
		e.YTD.Months += months
		if !through.Before(halfYearStart(period)) {
			e.YTD.HalfGross += p[6]
		}
	}
	return rows.Err()
}
