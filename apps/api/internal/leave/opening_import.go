package leave

// Opening leave balances (Z-43d; owner decision D-37; IMP-355): a CSV file of balances brought in
// from another system, each checked with the rules of adjusting a balance (AdjustLeaveBalance) and
// credited whole or not at all. An opening balance is a credit marked opening, one per person,
// leave type and year (00220 enforces it), so a file imported twice is refused the second time.

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

var openingImportSpec = module.CSVSpec{
	Columns:  []string{"employee_code", "leave_type", "year", "days", "reason"},
	Required: []string{"employee_code", "leave_type", "year", "days"},
	MaxRows:  1000,
}

type openingRow struct {
	line                   int
	code, typeCode, reason string
	year, halves           int
	employee               openapi_types.UUID
	leaveType              openapi_types.UUID
}

// ImportOpeningLeaveBalances checks a file of opening balances and, with save and no problem,
// credits them all.
func (h *Handlers) ImportOpeningLeaveBalances(ctx context.Context, req api.ImportOpeningLeaveBalancesRequestObject) (api.ImportOpeningLeaveBalancesResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("leave: no body")
	}
	out := api.EmployeeImportResult{Problems: []api.EmployeeImportProblem{}}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAny(ctx, tx, []string{codeManage}); err != nil {
			return err
		}
		if len(req.Body.Csv) > 900000 {
			return module.Invalid("/csv", "too_long", "Import up to 1,000 rows at a time.")
		}
		recs, read, ps := module.ReadCSV(req.Body.Csv, openingImportSpec)
		out.Rows = read
		rows := make([]openingRow, 0, len(recs))
		var codes []string
		seen := map[string]int{}
		for _, rec := range recs {
			r := openingRow{line: rec.Line, code: strings.ToUpper(rec.Cell("employee_code")), typeCode: strings.ToUpper(rec.Cell("leave_type")), reason: rec.Cell("reason")}
			if r.reason == "" {
				r.reason = "Opening balance"
			}
			if r.code == "" {
				ps.Add(r.line, "employee_code", "Give the person's employee code.")
			} else {
				codes = append(codes, r.code)
			}
			if r.typeCode == "" {
				ps.Add(r.line, "leave_type", "Give the leave type's code.")
			}
			if y, err := strconv.Atoi(rec.Cell("year")); err != nil || y < 2000 || y > 2100 {
				ps.Add(r.line, "year", "Enter a year between 2000 and 2100.")
			} else {
				r.year = y
			}
			if n, ok := halvesOf(rec.Cell("days")); !ok || n <= 0 || n > 730 {
				ps.Add(r.line, "days", "Enter whole or half days, above zero and up to 365.")
			} else {
				r.halves = n
			}
			if len([]rune(r.reason)) > 500 {
				ps.Add(r.line, "reason", "Give a reason of up to 500 characters.")
			}
			if r.code != "" && r.typeCode != "" && r.year != 0 {
				key := fmt.Sprintf("%s\x00%s\x00%d", r.code, r.typeCode, r.year)
				if first, dup := seen[key]; dup {
					ps.Add(r.line, "leave_type", fmt.Sprintf("Line %d already gives this person an opening balance of this leave for this year.", first))
				} else {
					seen[key] = r.line
				}
			}
			rows = append(rows, r)
		}

		// What only the database knows: the people and whether the caller's leave grant covers
		// them, the leave types, and the opening balances on record.
		type person struct {
			id           openapi_types.UUID
			covers, self bool
		}
		people := map[string]person{}
		rs, err := tx.Query(ctx, `SELECT employee_code, id, app.bound_user_covers_employee($2, id), app.bound_user_is_employee(id)
			FROM employees WHERE employee_code = ANY ($1)`, codes, codeManage)
		if err != nil {
			return err
		}
		for rs.Next() {
			var c string
			var x person
			if err := rs.Scan(&c, &x.id, &x.covers, &x.self); err != nil {
				rs.Close()
				return err
			}
			people[c] = x
		}
		rs.Close()
		if err := rs.Err(); err != nil {
			return err
		}
		type kind struct {
			id   openapi_types.UUID
			kind string
		}
		types := map[string]kind{}
		ts, err := tx.Query(ctx, `SELECT code, id, kind FROM leave_types`)
		if err != nil {
			return err
		}
		for ts.Next() {
			var c string
			var k kind
			if err := ts.Scan(&c, &k.id, &k.kind); err != nil {
				ts.Close()
				return err
			}
			types[c] = k
		}
		ts.Close()
		if err := ts.Err(); err != nil {
			return err
		}
		for i := range rows {
			r := &rows[i]
			x, known := people[r.code]
			switch {
			case r.code == "":
			case !known || !x.covers:
				ps.Add(r.line, "employee_code", "No employee within your leave access has this code.")
			case x.self:
				ps.Add(r.line, "employee_code", "You can't adjust your own leave.")
			default:
				r.employee = x.id
			}
			k, ok := types[r.typeCode]
			switch {
			case r.typeCode == "":
				continue
			case !ok:
				ps.Add(r.line, "leave_type", "No leave type has this code.")
				continue
			// Z-30b (D-20 (1)) and Z-35b (D-25 (2)), as for a single adjustment.
			case k.kind == string(api.LeaveKindCompOff):
				ps.Add(r.line, "leave_type", "Compensatory off is credited only by approved requests.")
				continue
			case k.kind == string(api.LeaveKindOptionalHoliday):
				ps.Add(r.line, "leave_type", "Optional holidays are taken by choosing them, within the yearly limit.")
				continue
			}
			r.leaveType = k.id
			if r.employee != (openapi_types.UUID{}) && r.year != 0 {
				var exists bool
				if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM leave_adjustments WHERE employee_id = $1 AND leave_type_id = $2 AND year = $3 AND opening)`,
					r.employee, k.id, r.year).Scan(&exists); err != nil {
					return err
				}
				if exists {
					ps.Add(r.line, "leave_type", "This person already has an opening balance of this leave for this year.")
				}
			}
		}
		out.Problems = importProblems(ps.Sorted())
		if len(ps) > 0 || !req.Body.Save {
			return nil
		}
		for _, r := range rows {
			if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('leave:' || $1::text, 0))`, r.employee); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id, opening)
				VALUES ($1, $2, $3, $4, $5::numeric / 2, $6, $7, true)`, b.TenantID, r.employee, r.leaveType, r.year, r.halves, r.reason, b.UserID); err != nil {
				return err
			}
			if err := audit(ctx, tx, b, "leave.balance_adjusted", "employee", r.employee.String()); err != nil {
				return err
			}
		}
		out.Created = len(rows)
		return db.RecordAuditDetails(ctx, tx, b, "leave.opening_balances_imported", "leave_opening_import", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"rows": fmt.Sprint(len(rows))})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ImportOpeningLeaveBalances200JSONResponse{Body: out}, nil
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
