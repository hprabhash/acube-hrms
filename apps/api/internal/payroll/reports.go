package payroll

// Payroll reports (PAY-010, IMP-102): cost by department for a month, the current salary
// structure, and one employee's year to date. They read the approved or paid runs' lines (and,
// for the structure, salaries) under the tables' row-level security; their totals are the runs'.

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// GetPayrollDepartmentCost groups a month's approved or paid runs by department.
func (h *Handlers) GetPayrollDepartmentCost(ctx context.Context, req api.GetPayrollDepartmentCostRequestObject) (api.GetPayrollDepartmentCostResponseObject, error) {
	var out api.DepartmentCostReport
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		if out, err = departmentCostOf(ctx, tx, b, req.Params.Period); err != nil {
			return err
		}
		return db.RecordAuditDetails(ctx, tx, b, "payroll_report.department_cost_viewed", "payroll_report", "", httpx.RequestIDFrom(ctx),
			map[string]string{"period": req.Params.Period})
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollDepartmentCost200JSONResponse{Body: out}, nil
}

// departmentCostOf reads a month's cost by department; the caller audits: the view, or the export (Z-09b3b).
func departmentCostOf(ctx context.Context, tx db.Tx, b db.Binding, period string) (api.DepartmentCostReport, error) {
	out := api.DepartmentCostReport{Period: period, Departments: []api.DepartmentCostRow{},
		Totals: api.DepartmentCost{Gross: "0.00", EmployerPf: "0.00", EmployerOther: "0.00", Cost: "0.00"}}
	err := func() error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		period, err := time.Parse("2006-01", period)
		if err != nil {
			return module.Invalid("/period", "invalid_period", "Choose a month.")
		}
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM payroll_runs WHERE period = $1 AND status IN ('approved', 'disbursed')`, period).
			Scan(&out.Runs); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `WITH l AS (
			    SELECT l.employee_id, l.gross, l.pf_employer_epf + l.pf_eps + l.pf_edli + l.pf_admin AS pf, l.esi_employer + l.lwf_employer AS other
			      FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			     WHERE r.period = $1 AND r.status IN ('approved', 'disbursed') AND l.error IS DISTINCT FROM 'no_salary'),
			  d AS (SELECT DISTINCT ON (p.employee_id) p.employee_id, p.department_id FROM employee_positions p
			     WHERE p.effective_from <= $2 AND (p.effective_to IS NULL OR p.effective_to > $2) ORDER BY p.employee_id, p.effective_from DESC)
			SELECT dep.id, dep.name, count(DISTINCT l.employee_id), sum(l.gross)::text, sum(l.pf)::text, sum(l.other)::text,
			       sum(l.gross + l.pf + l.other)::text
			  FROM l LEFT JOIN d ON d.employee_id = l.employee_id LEFT JOIN departments dep ON dep.id = d.department_id
			 GROUP BY dep.id, dep.name ORDER BY sum(l.gross + l.pf + l.other) DESC, dep.name NULLS LAST`, period, lastOfMonth(period))
		if err != nil {
			return err
		}
		defer rows.Close()
		var gross, pf, other, cost int64
		for rows.Next() {
			var id *openapi_types.UUID
			var name *string
			var r api.DepartmentCostRow
			if err := rows.Scan(&id, &name, &r.Headcount, &r.Gross, &r.EmployerPf, &r.EmployerOther, &r.Cost); err != nil {
				return err
			}
			if id != nil && name != nil {
				r.Department = &api.ReportDepartment{Id: *id, Name: *name}
			}
			for _, x := range []struct {
				sum *int64
				v   string
			}{{&gross, r.Gross}, {&pf, r.EmployerPf}, {&other, r.EmployerOther}, {&cost, r.Cost}} {
				p, err := paise(x.v)
				if err != nil {
					return err
				}
				*x.sum += int64(p)
			}
			out.Totals.Headcount += r.Headcount
			out.Departments = append(out.Departments, r)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		out.Totals.Gross, out.Totals.EmployerPf, out.Totals.EmployerOther, out.Totals.Cost = rupees(gross), rupees(pf), rupees(other), rupees(cost)
		return nil
	}()
	return out, err
}

// GetPayrollSalaryStructure lists employees not exited today with the revision in force today.
func (h *Handlers) GetPayrollSalaryStructure(ctx context.Context, _ api.GetPayrollSalaryStructureRequestObject) (api.GetPayrollSalaryStructureResponseObject, error) {
	var out api.SalaryStructureReport
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		if out, err = salaryStructureOf(ctx, tx, b); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_report.salary_structure_viewed", "payroll_report", "")
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollSalaryStructure200JSONResponse{Body: out}, nil
}

// salaryStructureOf reads the salary structure in force today; the caller audits: the view, or the export (Z-09b3b).
func salaryStructureOf(ctx context.Context, tx db.Tx, b db.Binding) (api.SalaryStructureReport, error) {
	out := api.SalaryStructureReport{Rows: []api.SalaryStructureRow{}}
	err := func() error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		var today time.Time
		if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date`).Scan(&today); err != nil {
			return err
		}
		out.AsOf = openapi_types.Date{Time: today}
		rows, err := tx.Query(ctx, `SELECT s.id, e.id, e.employee_code, `+personName+`, dep.name, br.name, s.effective_from, s.annual_ctc::text
			FROM employees e
			JOIN LATERAL (SELECT s.* FROM employee_salaries s WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id AND s.effective_from <= $1
			              ORDER BY s.effective_from DESC, s.created_at DESC LIMIT 1) s ON true
			LEFT JOIN LATERAL (SELECT p.department_id, p.branch_id FROM employee_positions p WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
			              AND p.effective_from <= $1 AND (p.effective_to IS NULL OR p.effective_to > $1) ORDER BY p.effective_from DESC LIMIT 1) p ON true
			LEFT JOIN departments dep ON dep.tenant_id = e.tenant_id AND dep.id = p.department_id
			LEFT JOIN branches br ON br.tenant_id = e.tenant_id AND br.id = p.branch_id
			WHERE (e.exit_date IS NULL OR e.exit_date >= $1) AND NOT app.joiner_never_joined(e.id) -- IMP-121, BR-ONB-001
			ORDER BY e.employee_code`, today)
		if err != nil {
			return err
		}
		var salaries []openapi_types.UUID
		for rows.Next() {
			var sid openapi_types.UUID
			var r api.SalaryStructureRow
			var from time.Time
			if err := rows.Scan(&sid, &r.Employee.Id, &r.Employee.Code, &r.Employee.Name, &r.Department, &r.Branch, &from, &r.AnnualCtc); err != nil {
				rows.Close()
				return err
			}
			r.EffectiveFrom, r.Items, r.Gross = openapi_types.Date{Time: from}, []api.ReportItem{}, "0.00"
			salaries = append(salaries, sid)
			out.Rows = append(out.Rows, r)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		at := map[openapi_types.UUID]int{}
		for i, id := range salaries {
			at[id] = i
		}
		// The components are read once (MATERIALIZED), not once per line: each read runs their row
		// security again (performance follow-up 3).
		rows, err = tx.Query(ctx, `WITH components AS MATERIALIZED (SELECT tenant_id, id, code, name, kind FROM salary_components)
			SELECT l.salary_id, c.code, c.name, c.kind, l.monthly_amount::text
			FROM employee_salary_lines l JOIN components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
			WHERE l.salary_id = ANY ($1::uuid[]) ORDER BY l.salary_id, c.kind DESC, c.code`, salaries)
		if err != nil {
			return err
		}
		defer rows.Close()
		earned := make([]int64, len(salaries))
		for rows.Next() {
			var sid openapi_types.UUID
			var it api.ReportItem
			var kind string
			if err := rows.Scan(&sid, &it.Code, &it.Name, &kind, &it.Value); err != nil {
				return err
			}
			it.Kind = api.ReportItemKind(kind)
			i := at[sid]
			out.Rows[i].Items = append(out.Rows[i].Items, it)
			if kind == "earning" {
				v, err := paise(it.Value)
				if err != nil {
					return err
				}
				earned[i] += int64(v)
			}
		}
		if err := rows.Err(); err != nil {
			return err
		}
		for i := range out.Rows {
			out.Rows[i].Gross = rupees(earned[i])
		}
		return nil
	}()
	return out, err
}

// GetPayrollYearToDate is one employee's approved or paid pay in a tax year, month by month.
func (h *Handlers) GetPayrollYearToDate(ctx context.Context, req api.GetPayrollYearToDateRequestObject) (api.GetPayrollYearToDateResponseObject, error) {
	var out api.YearToDateReport
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		if out, err = yearToDateOf(ctx, tx, b, req.Params.EmployeeId, req.Params.TaxYear); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_report.year_to_date_viewed", "employee", req.Params.EmployeeId.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollYearToDate200JSONResponse{Body: out}, nil
}

// yearToDateOf reads one employee's tax year; the caller audits: the view, or the export (Z-09b3b).
func yearToDateOf(ctx context.Context, tx db.Tx, b db.Binding, employeeID openapi_types.UUID, taxYear int) (api.YearToDateReport, error) {
	out := api.YearToDateReport{TaxYear: taxYear, Months: []api.YearToDateMonth{}}
	from := time.Date(taxYear, time.April, 1, 0, 0, 0, 0, time.UTC)
	err := func() error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		e := &out.Employee
		if err := tx.QueryRow(ctx, `SELECT e.id, e.employee_code, `+personName+` FROM employees e WHERE e.id = $1`, employeeID).
			Scan(&e.Id, &e.Code, &e.Name); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return module.NotFound()
			}
			return err
		}
		rows, err := tx.Query(ctx, `SELECT to_char(r.period, 'YYYY-MM'), sum(l.gross)::text, sum(l.deductions)::text, sum(l.net)::text, sum(l.tds)::text
			FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			WHERE l.employee_id = $1 AND r.status IN ('approved', 'disbursed') AND r.period >= $2 AND r.period < $3
			  AND l.error IS DISTINCT FROM 'no_salary'
			GROUP BY r.period ORDER BY r.period`, employeeID, from, from.AddDate(1, 0, 0))
		if err != nil {
			return err
		}
		at := map[string]int{}
		for rows.Next() {
			m := api.YearToDateMonth{Items: []api.ReportItem{}}
			if err := rows.Scan(&m.Period, &m.Gross, &m.Deductions, &m.Net, &m.Tds); err != nil {
				rows.Close()
				return err
			}
			at[m.Period] = len(out.Months)
			out.Months = append(out.Months, m)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		rows, err = tx.Query(ctx, `SELECT to_char(r.period, 'YYYY-MM'), i.code, min(i.name), i.kind, sum(i.amount)::text
			FROM payroll_run_line_items i
			JOIN payroll_run_lines l ON l.tenant_id = i.tenant_id AND l.id = i.line_id
			JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			WHERE l.employee_id = $1 AND r.status IN ('approved', 'disbursed') AND r.period >= $2 AND r.period < $3
			  AND l.error IS DISTINCT FROM 'no_salary'
			GROUP BY r.period, i.kind, i.code, CASE WHEN i.code IN ('LOP_ADJ', 'SAL_REC', 'ARREARS') THEN i.name END
			ORDER BY r.period, i.kind DESC, min(i.position), i.code`, employeeID, from, from.AddDate(1, 0, 0))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var period, kind string
			var it api.ReportItem
			if err := rows.Scan(&period, &it.Code, &it.Name, &kind, &it.Value); err != nil {
				return err
			}
			it.Kind = api.ReportItemKind(kind)
			if i, ok := at[period]; ok {
				out.Months[i].Items = append(out.Months[i].Items, it)
			}
		}
		if err := rows.Err(); err != nil {
			return err
		}
		return nil
	}()
	return out, err
}

// ListPayrollYearToDateEmployees lists the people with a line in an approved or paid run of the year.
func (h *Handlers) ListPayrollYearToDateEmployees(ctx context.Context, req api.ListPayrollYearToDateEmployeesRequestObject) (api.ListPayrollYearToDateEmployeesResponseObject, error) {
	out := []api.RunPeople{}
	from := time.Date(req.Params.TaxYear, time.April, 1, 0, 0, 0, 0, time.UTC)
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRunRead(ctx, tx); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+personName+` FROM employees e
			WHERE EXISTS (SELECT 1 FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			              WHERE l.employee_id = e.id AND r.status IN ('approved', 'disbursed') AND r.period >= $1 AND r.period < $2
			                AND l.error IS DISTINCT FROM 'no_salary')
			ORDER BY e.employee_code`, from, from.AddDate(1, 0, 0))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p api.RunPeople
			if err := rows.Scan(&p.Id, &p.Code, &p.Name); err != nil {
				return err
			}
			out = append(out, p)
		}
		return rows.Err()
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListPayrollYearToDateEmployees200JSONResponse{Body: struct {
		Data []api.RunPeople `json:"data"`
	}{Data: out}}, nil
}

// rupees writes paise as a decimal string, like "40000.00".
func rupees(p int64) string {
	sign := ""
	if p < 0 {
		sign, p = "-", -p
	}
	return fmt.Sprintf("%s%d.%02d", sign, p/100, p%100)
}
