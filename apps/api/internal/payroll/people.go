package payroll

// Payroll people (IMP-082): every employee of the company with the payroll fields only, so
// payroll can record salaries without the employee-records permission (matrix "Employee
// records": payroll V b, payroll fields). The salary shown is the revision in force today,
// or the earliest future one when none is in force yet. Reading the list is audited once.

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/structure"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (h *Handlers) ListPayrollEmployees(ctx context.Context, _ api.ListPayrollEmployeesRequestObject) (api.ListPayrollEmployeesResponseObject, error) {
	out := api.PayrollEmployeeList{Data: []api.PayrollEmployee{}}
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryView, codeSalaryManage); err != nil {
			return err
		}
		// The structures are read once (MATERIALIZED), not once per employee: each read runs their
		// row security again (performance follow-up 3).
		rows, err := tx.Query(ctx, `WITH structures AS MATERIALIZED (SELECT tenant_id, id, name FROM salary_structures)
			SELECT e.id, e.employee_code, `+personName+`, e.status, br.name, e.joining_date, e.exit_date,
			s.id, s.effective_from, s.annual_ctc::text, s.structure_id, st.name
			FROM employees e
			LEFT JOIN LATERAL (SELECT bb.name FROM employee_positions p JOIN branches bb ON bb.tenant_id = p.tenant_id AND bb.id = p.branch_id
			    WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.effective_from <= current_date
			    ORDER BY p.effective_from DESC LIMIT 1) br ON true
			LEFT JOIN LATERAL (SELECT x.* FROM employee_salaries x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id
			    ORDER BY (x.effective_from <= current_date) DESC,
			             CASE WHEN x.effective_from <= current_date THEN x.effective_from END DESC,
			             x.effective_from
			    LIMIT 1) s ON true
			LEFT JOIN structures st ON st.tenant_id = s.tenant_id AND st.id = s.structure_id
			-- Only people whose joining HR has confirmed (IMP-121, BR-ONB-001), as in the runs.
			WHERE NOT app.joiner_never_joined(e.id)
			ORDER BY lower(`+personName+`), e.employee_code`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p api.PayrollEmployee
			var joined time.Time
			var exited *time.Time
			var sid, stID *openapi_types.UUID
			var from *time.Time
			var annual, stName *string
			var status string
			if err := rows.Scan(&p.Id, &p.Code, &p.Name, &status, &p.Branch, &joined, &exited, &sid, &from, &annual, &stID, &stName); err != nil {
				return err
			}
			p.Status = api.PayrollEmployeeStatus(status)
			p.JoiningDate = openapi_types.Date{Time: joined}
			if exited != nil {
				p.ExitDate = &openapi_types.Date{Time: *exited}
			}
			if sid != nil {
				paise, err := ParseDecimal(*annual)
				if err != nil {
					return err
				}
				monthly := structure.Monthly(statutory.Paise(paise)).String()
				p.Salary = &struct {
					AnnualCtc     api.Rupees         `json:"annualCtc"`
					EffectiveFrom openapi_types.Date `json:"effectiveFrom"`
					Id            openapi_types.UUID `json:"id"`
					MonthlyCtc    api.Rupees         `json:"monthlyCtc"`
					Structure     struct {
						Id   openapi_types.UUID `json:"id"`
						Name string             `json:"name"`
					} `json:"structure"`
				}{Id: *sid, EffectiveFrom: openapi_types.Date{Time: *from}, AnnualCtc: *annual, MonthlyCtc: monthly}
				p.Salary.Structure.Id, p.Salary.Structure.Name = *stID, *stName
			}
			out.Data = append(out.Data, p)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		// D-80 (4): the people's salaries, a sensitive view of others.
		return db.RecordSensitiveRead(ctx, tx, b, "employee_salary.viewed", "payroll_employees", "", httpx.RequestIDFrom(ctx), "salary", "", nil)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListPayrollEmployees200JSONResponse{Body: out}, nil
}
