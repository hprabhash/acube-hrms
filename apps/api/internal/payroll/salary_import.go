package payroll

// The salary import (Z-43c; owner decision D-37; IMP-354): a CSV file of salary revisions, each
// checked with the rules of recording one (CreateEmployeeSalary) and recorded whole or not at all.
// The structure is named in the row; its split is the preview's, so a row's CTC problem is the
// preview's message. Nobody records their own salary.

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

var salaryImportSpec = module.CSVSpec{
	Columns:  []string{"employee_code", "effective_from", "annual_ctc", "structure", "reason"},
	Required: []string{"employee_code", "effective_from", "annual_ctc", "structure", "reason"},
	MaxRows:  1000,
}

type salaryImportRow struct {
	line              int
	code, ctc, reason string
	structure         string
	from              time.Time
	dateOK            bool
	employee          openapi_types.UUID
	structureID       openapi_types.UUID
	x                 splitCTC
}

// ImportSalaries checks a file of salary revisions and, with save and no problem, records them all.
func (h *Handlers) ImportSalaries(ctx context.Context, req api.ImportSalariesRequestObject) (api.ImportSalariesResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	out := api.EmployeeImportResult{Problems: []api.EmployeeImportProblem{}}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		if len(req.Body.Csv) > 900000 {
			return module.Invalid("/csv", "too_long", "Import up to 1,000 rows at a time.")
		}
		recs, read, ps := module.ReadCSV(req.Body.Csv, salaryImportSpec)
		out.Rows = read
		rows := make([]salaryImportRow, 0, len(recs))
		var codes []string
		seen := map[string]int{}
		for _, rec := range recs {
			r := salaryImportRow{line: rec.Line, code: strings.ToUpper(rec.Cell("employee_code")), ctc: rec.Cell("annual_ctc"),
				structure: rec.Cell("structure"), reason: rec.Cell("reason")}
			if r.code == "" {
				ps.Add(r.line, "employee_code", "Give the person's employee code.")
			} else {
				codes = append(codes, r.code)
			}
			if d, err := time.Parse(time.DateOnly, rec.Cell("effective_from")); err != nil {
				ps.Add(r.line, "effective_from", "Give the date as YYYY-MM-DD.")
			} else {
				r.from, r.dateOK = d, true
				key := r.code + "\x00" + d.Format(time.DateOnly)
				if first, dup := seen[key]; dup && r.code != "" {
					ps.Add(r.line, "effective_from", fmt.Sprintf("Line %d already gives this person a salary from this date.", first))
				} else {
					seen[key] = r.line
				}
			}
			if n := len([]rune(r.reason)); n < 3 || n > 500 {
				ps.Add(r.line, "reason", "Say why the salary changes, in 3 to 500 characters.")
			}
			if r.structure == "" {
				ps.Add(r.line, "structure", "Name the salary structure.")
			}
			rows = append(rows, r)
		}

		// What only the database knows: the people, the structures, the revisions on record.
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
		structures := map[string]openapi_types.UUID{}
		inactive := map[string]bool{}
		ss, err := tx.Query(ctx, `SELECT lower(name), id, active FROM salary_structures`)
		if err != nil {
			return err
		}
		for ss.Next() {
			var name string
			var id openapi_types.UUID
			var active bool
			if err := ss.Scan(&name, &id, &active); err != nil {
				ss.Close()
				return err
			}
			if active {
				structures[name] = id
			} else {
				inactive[name] = true
			}
		}
		ss.Close()
		if err := ss.Err(); err != nil {
			return err
		}
		var ids []openapi_types.UUID
		for _, x := range people {
			ids = append(ids, x.id)
		}
		disabled, err := esiDisabled(ctx, tx, ids)
		if err != nil {
			return err
		}
		for i := range rows {
			r := &rows[i]
			x, known := people[r.code]
			switch {
			case r.code == "":
			case !known:
				ps.Add(r.line, "employee_code", "No employee of the company has this code.")
			case x.self:
				ps.Add(r.line, "employee_code", "You can't record your own salary.")
				known = false
			default:
				r.employee = x.id
			}
			if known && r.dateOK {
				if r.from.Before(x.joined) {
					ps.Add(r.line, "effective_from", "The date is on or after their joining date.")
				} else {
					var exists bool
					if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employee_salaries WHERE employee_id = $1 AND effective_from = $2)`, x.id, r.from).Scan(&exists); err != nil {
						return err
					}
					if exists {
						ps.Add(r.line, "effective_from", "A revision from this date is already recorded.")
					}
				}
			}
			name := strings.ToLower(r.structure)
			id, active := structures[name]
			switch {
			case r.structure == "":
				continue
			case !active && inactive[name]:
				ps.Add(r.line, "structure", "This structure is not active; choose an active one.")
				continue
			case !active:
				ps.Add(r.line, "structure", "No salary structure has this name.")
				continue
			}
			r.structureID = id
			on := r.from
			if !r.dateOK {
				on = time.Now()
			}
			split, err := split(ctx, tx, id, r.ctc, true, on, disabled[r.employee])
			if err != nil {
				if _, p, ok := authn.Refusal(ctx, err); ok && len(p.Errors) > 0 {
					column := "annual_ctc"
					if p.Errors[0].Pointer == "/structureId" {
						column = "structure"
					}
					ps.Add(r.line, column, p.Errors[0].Message)
					continue
				}
				return err
			}
			r.x = split
		}
		out.Problems = importProblems(ps.Sorted())
		if len(ps) > 0 || !req.Body.Save {
			return nil
		}
		for _, r := range rows {
			if _, err := insertSalary(ctx, tx, b, r.employee, r.from, r.structureID, r.reason, r.x); err != nil {
				return err
			}
			if err := audit(ctx, tx, b, "employee_salary.created", "employee", r.employee.String()); err != nil {
				return err
			}
		}
		out.Created = len(rows)
		return db.RecordAuditDetails(ctx, tx, b, "employee_salary.imported", "salary_import", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"rows": fmt.Sprint(len(rows))})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ImportSalaries200JSONResponse{Body: out}, nil
}

// importProblems turns the shared problems into the contract's.
func importProblems(ps module.ImportProblems) []api.EmployeeImportProblem {
	out := make([]api.EmployeeImportProblem, 0, len(ps))
	for _, p := range ps {
		var c *string
		if p.Column != "" {
			c = module.Ptr(p.Column)
		}
		out = append(out, api.EmployeeImportProblem{Line: p.Line, Column: c, Message: p.Message})
	}
	return out
}
