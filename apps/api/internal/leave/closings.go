package leave

// The leave year's close (IMP-154; F2): for each employee and regular leave type with a yearly
// allowance, the year's balance carries forward up to the cap (the type's, or the leave law's),
// the days applied for and refused that year carry beyond it, and the rest lapses under the
// Karnataka Shops Act or is encashed under the OSH Code; a lapsing type's balance lapses. The
// close is recorded once and never changed; it dates later leave policy changes forward.

import (
	"context"
	"fmt"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// closingLine is one balance at a year's close, in half days.
type closingLine struct {
	employee                                  api.PersonRef
	leaveType                                 api.LeaveTypeRef
	balance, carried, refused, lapsed, encash int
}

// closeOut splits a year-end balance (F2). cap is the carry-forward cap; refused the days of the
// year applied for and refused; osh whether the OSH Code governs.
func closeOut(balance int, lapse bool, cpt, refused int, osh bool) (carried, refusedCarried, lapsed, encashed int) {
	if balance <= 0 {
		return 0, 0, 0, 0
	}
	if lapse {
		return 0, 0, balance, 0
	}
	carried = min(balance, cpt)
	rest := balance - carried
	refusedCarried = min(rest, max(refused, 0))
	over := rest - refusedCarried
	if osh {
		return carried, refusedCarried, 0, over
	}
	return carried, refusedCarried, over, 0
}

func workOutClosing(ctx context.Context, tx db.Tx, year int, p policy) ([]closingLine, error) {
	rows, err := tx.Query(ctx, `
		SELECT e.id, e.employee_code, `+displayName+`, t.id, t.code, t.name, t.paid, t.lapse_at_year_end, (t.carry_forward_cap * 2)::int,
		       (app.leave_entitlement(e.id, t.id, $1, make_date($1, 12, 31)) * 2)::int,
		       coalesce((SELECT sum(a.days * 2) FROM leave_adjustments a WHERE a.employee_id = e.id AND a.leave_type_id = t.id AND a.year = $1), 0)::int,
		       coalesce((SELECT sum(r.days * 2) FROM leave_requests r WHERE r.employee_id = e.id AND r.leave_type_id = t.id
		                 AND extract(year FROM r.start_date) = $1 AND r.status IN ('approved', 'pending')), 0)::int,
		       coalesce((SELECT sum(f.days * 2) FROM leave_refusals f WHERE f.employee_id = e.id AND f.leave_type_id = t.id AND f.year = $1), 0)::int
		  FROM employees e CROSS JOIN leave_types t
		 WHERE t.kind = 'regular' AND e.joining_date <= make_date($1, 12, 31) AND app.bound_user_covers_employee('leave.manage', e.id)
		 ORDER BY e.employee_code, t.code`, year)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []closingLine
	for rows.Next() {
		var l closingLine
		var lapse bool
		var cpt, entitled *int
		var adjusted, used, refused int
		if err := rows.Scan(&l.employee.Id, &l.employee.EmployeeCode, &l.employee.DisplayName, &l.leaveType.Id, &l.leaveType.Code,
			&l.leaveType.Name, &l.leaveType.Paid, &lapse, &cpt, &entitled, &adjusted, &used, &refused); err != nil {
			return nil, err
		}
		if entitled == nil {
			continue
		}
		l.balance = *entitled + adjusted - used
		if l.balance == 0 {
			continue
		}
		c := p.lawCap()
		if cpt != nil {
			c = *cpt
		}
		l.carried, l.refused, l.lapsed, l.encash = closeOut(l.balance, lapse, c, refused, p.law == string(api.OshCode))
		out = append(out, l)
	}
	return out, rows.Err()
}

func closingBody(year int, law string, closed bool, at *time.Time, by *string, lines []closingLine) api.LeaveYearClosing {
	out := api.LeaveYearClosing{Year: year, LeaveLaw: api.LeaveLaw(law), Closed: closed, ClosedAt: at, ClosedBy: by, Lines: []api.LeaveYearClosingLine{}}
	for _, l := range lines {
		out.Lines = append(out.Lines, api.LeaveYearClosingLine{Employee: l.employee, LeaveType: l.leaveType, Balance: daysText(l.balance),
			Carried: daysText(l.carried), RefusedCarried: daysText(l.refused), Lapsed: daysText(l.lapsed), Encashed: daysText(l.encash)})
	}
	return out
}

func (h *Handlers) CloseLeaveYear(ctx context.Context, req api.CloseLeaveYearRequestObject) (api.CloseLeaveYearResponseObject, error) {
	if req.Body == nil {
		return nil, errNoBody
	}
	in := *req.Body
	var out api.LeaveYearClosing
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeManage); err != nil {
			return err
		}
		if in.Year < 2000 || in.Year > 2100 {
			return module.Invalid("/year", "invalid", "Enter a year between 2000 and 2100.")
		}
		// One close at a time per company.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('leave_year_close:' || app.current_tenant_id()::text, 0))`); err != nil {
			return err
		}
		todayDate, err := businessDate(ctx, tx)
		if err != nil {
			return err
		}
		if in.Year >= todayDate.Year() {
			return module.Conflict("year_not_ended", "A leave year can be closed only after it ends")
		}
		var last *int
		if err := tx.QueryRow(ctx, `SELECT max(year) FROM leave_year_closings`).Scan(&last); err != nil {
			return err
		}
		if last != nil && in.Year <= *last {
			return module.Conflict("already_closed", "This year, or a later one, is already closed")
		}
		p, err := readPolicy(ctx, tx)
		if err != nil {
			return err
		}
		lines, err := workOutClosing(ctx, tx, in.Year, p)
		if err != nil {
			return err
		}
		if !in.Confirm {
			out = closingBody(in.Year, p.law, false, nil, nil, lines)
			return nil
		}
		var pending bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM leave_requests WHERE status = 'pending' AND extract(year FROM start_date) = $1)`, in.Year).Scan(&pending); err != nil {
			return err
		}
		if pending {
			return module.Conflict("pending_leave", "Leave of this year is still waiting for a decision; decide it before closing the year")
		}
		// A balance below zero (leave approved before a lower accrual, or an adjustment) is never
		// closed: HR adjusts it first (Codex, IMP-154). The preview shows it.
		negative := 0
		for _, l := range lines {
			if l.balance < 0 {
				negative++
			}
		}
		if negative > 0 {
			return module.Conflict("negative_balance", fmt.Sprintf("%d balances of this year are below zero; adjust them before closing the year", negative))
		}
		var id openapi_types.UUID
		var at time.Time
		if err := tx.QueryRow(ctx, `INSERT INTO leave_year_closings (tenant_id, year, leave_law, closed_by) VALUES ($1, $2, $3, $4) RETURNING id, closed_at`,
			b.TenantID, in.Year, p.law, b.UserID).Scan(&id, &at); err != nil {
			return err
		}
		for _, l := range lines {
			if _, err := tx.Exec(ctx, `INSERT INTO leave_year_closing_lines (tenant_id, closing_id, employee_id, leave_type_id, balance, carried, refused_carried, lapsed, encashed)
				VALUES ($1, $2, $3, $4, $5::numeric / 2, $6::numeric / 2, $7::numeric / 2, $8::numeric / 2, $9::numeric / 2)`,
				b.TenantID, id, l.employee.Id, l.leaveType.Id, l.balance, l.carried, l.refused, l.lapsed, l.encash); err != nil {
				return err
			}
		}
		var by string
		if err := tx.QueryRow(ctx, `SELECT display_name FROM users WHERE id = $1`, b.UserID).Scan(&by); err != nil {
			return err
		}
		at = at.UTC()
		out = closingBody(in.Year, p.law, true, &at, &by, lines)
		return audit(ctx, tx, b, "leave.year_closed", "leave_year_closing", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CloseLeaveYear200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListLeaveYearClosings(ctx context.Context, _ api.ListLeaveYearClosingsRequestObject) (api.ListLeaveYearClosingsResponseObject, error) {
	out := api.LeaveYearClosingList{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAny(ctx, tx, readCodes); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT c.year, c.leave_law, c.closed_at, u.display_name FROM leave_year_closings c
			JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.closed_by ORDER BY c.year DESC`)
		if err != nil {
			return err
		}
		defer rows.Close()
		out.Data = make([]struct {
			ClosedAt time.Time    `json:"closedAt"`
			ClosedBy string       `json:"closedBy"`
			LeaveLaw api.LeaveLaw `json:"leaveLaw"`
			Year     int          `json:"year"`
		}, 0)
		for rows.Next() {
			var x struct {
				ClosedAt time.Time    `json:"closedAt"`
				ClosedBy string       `json:"closedBy"`
				LeaveLaw api.LeaveLaw `json:"leaveLaw"`
				Year     int          `json:"year"`
			}
			if err := rows.Scan(&x.Year, &x.LeaveLaw, &x.ClosedAt, &x.ClosedBy); err != nil {
				return err
			}
			x.ClosedAt = x.ClosedAt.UTC()
			out.Data = append(out.Data, x)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListLeaveYearClosings200JSONResponse{Body: out}, nil
}
