package leave

// Leave encashment on request (Z-92c; owner decision D-43; KL-122; IMP-378; provisional until a CA
// confirms). In the last month of the leave year (December) an employee may ask to encash earned
// days of a paid leave type that does not lapse at the year end, up to the company's limit (Leave >
// Policy; by default the days above the carry-forward cap). The limit is measured on the balance as
// if nothing had been encashed, so an approval does not lower it; what one may still ask is the
// least of the limit less the days already asked for this year (pending or approved) and the
// available balance less the pending asks. HR (leave.manage covering the employee, never the
// employee) approves, which re-checks the days and takes them off the year's balance as a leave
// adjustment, or rejects; payroll pays an approved request in a monthly run from December at the
// leave policy's encashment rate (package payroll, migration 00236). The employee may cancel a
// pending request.

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// encashToday is the date the window reads: the company's today, pinned by tests (export_test.go).
var encashToday = func(today time.Time) time.Time { return today }

// encashWindow is the year asked for, its window's first day, and whether the window is open.
func encashWindow(ctx context.Context, tx db.Tx) (today time.Time, year int, opens time.Time, open bool, err error) {
	d, err := businessDate(ctx, tx)
	if err != nil {
		return
	}
	today = encashToday(d)
	year = today.Year()
	opens = time.Date(year, 12, 1, 0, 0, 0, 0, time.UTC)
	return today, year, opens, today.Month() == time.December, nil
}

// lockEncash serialises one employee's asks and approvals, so two at once cannot pass the limit together.
func lockEncash(ctx context.Context, tx db.Tx, employee openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('leave-encashment:' || $1::text, 0))`, employee)
	return err
}

// encashOption is one leave type's offer, in half days.
type encashOption struct {
	t                     api.LeaveTypeRef
	available, limit, ask int
	approvedDays, asked   int
}

// encashOptions works out what the employee may ask to encash of each eligible leave type in year,
// leaving the request except out of the days already asked (for re-checking it on approval).
func encashOptions(ctx context.Context, tx db.Tx, employee openapi_types.UUID, year int, today time.Time, except *openapi_types.UUID) ([]encashOption, error) {
	p, err := readPolicy(ctx, tx)
	if err != nil {
		return nil, err
	}
	bs, err := balancesAsOf(ctx, tx, employee, year, today)
	if err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, `SELECT t.id, (t.carry_forward_cap * 2)::int,
		       coalesce((SELECT sum(q.days * 2) FROM leave_encashment_requests q WHERE q.employee_id = $1 AND q.leave_type_id = t.id AND q.year = $2
		                   AND q.status = 'approved' AND q.id IS DISTINCT FROM $3), 0)::int,
		       coalesce((SELECT sum(q.days * 2) FROM leave_encashment_requests q WHERE q.employee_id = $1 AND q.leave_type_id = t.id AND q.year = $2
		                   AND q.status = 'pending' AND q.id IS DISTINCT FROM $3), 0)::int
		  FROM leave_types t WHERE t.kind = 'regular' AND t.paid AND NOT t.lapse_at_year_end AND t.status = 'active'`, employee, year, except)
	if err != nil {
		return nil, err
	}
	type typeRow struct {
		cpt               *int
		approved, pending int
	}
	eligible := map[string]typeRow{}
	for rows.Next() {
		var id openapi_types.UUID
		var r typeRow
		if err := rows.Scan(&id, &r.cpt, &r.approved, &r.pending); err != nil {
			return nil, err
		}
		eligible[id.String()] = r
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var out []encashOption
	for _, b := range bs {
		r, ok := eligible[b.t.Id.String()]
		av := b.available()
		if !ok || av == nil {
			continue
		}
		o := encashOption{t: b.t, available: *av, approvedDays: r.approved, asked: r.approved + r.pending}
		if p.encashLimit != nil {
			o.limit = *p.encashLimit
		} else {
			c := p.lawCap()
			if r.cpt != nil {
				c = *r.cpt
			}
			o.limit = max(0, *av+r.approved-c)
		}
		o.ask = max(0, min(o.limit-o.asked, *av-r.pending))
		out = append(out, o)
	}
	return out, nil
}

const encashCols = `q.id, e.id, e.employee_code, ` + displayName + `, t.id, t.code, t.name, t.paid, q.year, q.days::text, q.reason, q.status,
	q.decision_comment, q.decided_at, q.created_at`

const encashFrom = ` FROM leave_encashment_requests q JOIN employees e ON e.id = q.employee_id JOIN leave_types t ON t.id = q.leave_type_id`

func scanEncash(row pgx.Row, extra ...any) (api.LeaveEncashmentRequest, error) {
	var x api.LeaveEncashmentRequest
	var days string
	err := row.Scan(append([]any{&x.Id, &x.Employee.Id, &x.Employee.EmployeeCode, &x.Employee.DisplayName, &x.LeaveType.Id, &x.LeaveType.Code,
		&x.LeaveType.Name, &x.LeaveType.Paid, &x.Year, &days, &x.Reason, &x.Status, &x.DecisionComment, &x.DecidedAt, &x.CreatedAt}, extra...)...)
	if h, ok := halvesOf(days); ok {
		days = daysText(h)
	}
	x.Days = days
	return x, err
}

func oneEncash(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.LeaveEncashmentRequest, error) {
	return scanEncash(tx.QueryRow(ctx, `SELECT `+encashCols+encashFrom+` WHERE q.id = $1`, id))
}

func (h *Handlers) ListMyLeaveEncashments(ctx context.Context, _ api.ListMyLeaveEncashmentsRequestObject) (api.ListMyLeaveEncashmentsResponseObject, error) {
	var out api.MyLeaveEncashments
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		today, year, opens, open, err := encashWindow(ctx, tx)
		if err != nil {
			return err
		}
		out = api.MyLeaveEncashments{Year: year, Open: open, OpensOn: openapi_types.Date{Time: opens}, Data: []api.LeaveEncashmentRequest{},
			Options: []api.LeaveEncashmentOption{}}
		rows, err := tx.Query(ctx, `SELECT `+encashCols+encashFrom+` WHERE q.employee_id = $1 AND q.year = $2 ORDER BY q.created_at DESC`, me, year)
		if err != nil {
			return err
		}
		for rows.Next() {
			x, err := scanEncash(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, x)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		rows.Close()
		if !open {
			return nil
		}
		opts, err := encashOptions(ctx, tx, me, year, today, nil)
		if err != nil {
			return err
		}
		for _, o := range opts {
			out.Options = append(out.Options, api.LeaveEncashmentOption{LeaveType: o.t, Available: daysText(o.available), Limit: daysText(o.limit), MayAsk: daysText(o.ask)})
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyLeaveEncashments200JSONResponse{Body: out}, nil
}

func (h *Handlers) RequestLeaveEncashment(ctx context.Context, req api.RequestLeaveEncashmentRequestObject) (api.RequestLeaveEncashmentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("leave: no body")
	}
	in := *req.Body
	var out api.LeaveEncashmentRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		days, ok := halvesOf(in.Days)
		if !ok || days <= 0 {
			return module.Invalid("/days", "invalid", "Enter whole or half days, more than 0.")
		}
		var reason *string
		if in.Reason != nil && strings.TrimSpace(*in.Reason) != "" {
			reason = module.Ptr(strings.TrimSpace(*in.Reason))
		}
		today, year, _, open, err := encashWindow(ctx, tx)
		if err != nil {
			return err
		}
		if !open {
			return module.Conflict("window_closed", "Leave can be encashed on request only in the leave year's last month, December")
		}
		if err := lockEncash(ctx, tx, me); err != nil {
			return err
		}
		opts, err := encashOptions(ctx, tx, me, year, today, nil)
		if err != nil {
			return err
		}
		var o *encashOption
		for i := range opts {
			if opts[i].t.Id == in.LeaveTypeId {
				o = &opts[i]
			}
		}
		if o == nil {
			return module.Invalid("/leaveTypeId", "not_encashable", "Only a paid leave type that does not lapse at the year end can be encashed.")
		}
		var pending bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM leave_encashment_requests WHERE employee_id = $1 AND leave_type_id = $2 AND year = $3 AND status = 'pending')`,
			me, in.LeaveTypeId, year).Scan(&pending); err != nil {
			return err
		}
		if pending {
			return module.Conflict("pending_request", "A request to encash this leave type is already waiting for HR")
		}
		if days > o.ask {
			return module.Invalid("/days", "over_limit", fmt.Sprintf("You may ask to encash up to %s days of %s.", daysText(o.ask), o.t.Name))
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO leave_encashment_requests (tenant_id, employee_id, leave_type_id, year, days, reason)
			VALUES ($1, $2, $3, $4, $5::numeric / 2, $6) RETURNING id`, b.TenantID, me, in.LeaveTypeId, year, days, reason).Scan(&id); err != nil {
			return err
		}
		var branch *string
		if err := tx.QueryRow(ctx, `SELECT branch_id::text FROM employee_positions WHERE employee_id = $1 AND effective_from <= $2
			AND (effective_to IS NULL OR effective_to > $2) ORDER BY effective_from DESC LIMIT 1`, me, today).Scan(&branch); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		hr, err := module.Holders(ctx, tx, codeManage, branch)
		if err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "leave.encashment_requested", Users: module.Without(hr, b.UserID), Email: true}); err != nil {
			return err
		}
		if out, err = oneEncash(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "leave.encashment_requested", "leave_encashment_request", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RequestLeaveEncashment201JSONResponse{Body: out}, nil
}

func (h *Handlers) CancelMyLeaveEncashment(ctx context.Context, req api.CancelMyLeaveEncashmentRequestObject) (api.CancelMyLeaveEncashmentResponseObject, error) {
	var out api.LeaveEncashmentRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var status string
		err = tx.QueryRow(ctx, `SELECT status FROM leave_encashment_requests WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`, req.RequestId, me).Scan(&status)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != "pending" {
			return module.Conflict("not_cancellable", "Only a pending request can be cancelled")
		}
		if _, err := tx.Exec(ctx, `UPDATE leave_encashment_requests SET status = 'cancelled' WHERE id = $1`, req.RequestId); err != nil {
			return err
		}
		if out, err = oneEncash(ctx, tx, req.RequestId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "leave.encashment_cancelled", "leave_encashment_request", req.RequestId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelMyLeaveEncashment200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListLeaveEncashments(ctx context.Context, req api.ListLeaveEncashmentsRequestObject) (api.ListLeaveEncashmentsResponseObject, error) {
	var out api.LeaveEncashmentList
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAny(ctx, tx, readCodes); err != nil {
			return err
		}
		_, year, _, _, err := encashWindow(ctx, tx)
		if err != nil {
			return err
		}
		if req.Params.Year != nil {
			year = *req.Params.Year
		}
		out = api.LeaveEncashmentList{Year: year, Data: []api.LeaveEncashmentRequest{}}
		var status *string
		if req.Params.Status != nil {
			status = module.Ptr(string(*req.Params.Status))
		}
		// Row security keeps the employees within the caller's leave.view or leave.manage grant.
		rows, err := tx.Query(ctx, `SELECT `+encashCols+`, app.bound_user_covers_employee('leave.manage', q.employee_id) AND NOT app.bound_user_is_employee(q.employee_id)`+
			encashFrom+` WHERE q.year = $1 AND ($2::text IS NULL OR q.status = $2) ORDER BY q.status <> 'pending', q.created_at DESC`, year, status)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var can bool
			x, err := scanEncash(rows, &can)
			if err != nil {
				return err
			}
			x.CanDecide = &can
			out.Data = append(out.Data, x)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListLeaveEncashments200JSONResponse{Body: out}, nil
}

func (h *Handlers) DecideLeaveEncashment(ctx context.Context, req api.DecideLeaveEncashmentRequestObject) (api.DecideLeaveEncashmentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("leave: no body")
	}
	in := *req.Body
	var out api.LeaveEncashmentRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		var emp, lt openapi_types.UUID
		var status, days string
		var year int
		var mine, covered bool
		err := tx.QueryRow(ctx, `SELECT employee_id, leave_type_id, status, days::text, year, app.bound_user_is_employee(employee_id),
			app.bound_user_covers_employee('leave.manage', employee_id) FROM leave_encashment_requests WHERE id = $1 FOR NO KEY UPDATE`, req.RequestId).
			Scan(&emp, &lt, &status, &days, &year, &mine, &covered)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && (mine || !covered)) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != "pending" {
			return module.Conflict("not_pending", "This request has already been decided or cancelled")
		}
		var comment *string
		if in.Comment != nil && strings.TrimSpace(*in.Comment) != "" {
			comment = module.Ptr(strings.TrimSpace(*in.Comment))
		}
		action, notice := "leave.encashment_rejected", "leave.encashment_rejected"
		switch in.Decision {
		case api.LeaveEncashmentDecisionDecisionApprove:
			action, notice = "leave.encashment_approved", "leave.encashment_approved"
			var closed bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM leave_year_closings WHERE year = $1)`, year).Scan(&closed); err != nil {
				return err
			}
			if closed {
				return module.Conflict("year_closed", "The leave year is closed; its days can no longer be encashed on request")
			}
			if err := lockEncash(ctx, tx, emp); err != nil {
				return err
			}
			today, _, _, _, err := encashWindow(ctx, tx)
			if err != nil {
				return err
			}
			opts, err := encashOptions(ctx, tx, emp, year, today, &req.RequestId)
			if err != nil {
				return err
			}
			h, _ := halvesOf(days)
			fits := false
			for _, o := range opts {
				if o.t.Id == lt && h <= o.ask {
					fits = true
				}
			}
			if !fits {
				return module.Conflict("over_limit", "The balance or the company's limit no longer covers these days")
			}
			var adj openapi_types.UUID
			if err := tx.QueryRow(ctx, `INSERT INTO leave_adjustments (tenant_id, employee_id, leave_type_id, year, days, reason, created_by_user_id)
				VALUES ($1, $2, $3, $4, -$5::numeric, 'Encashed on request', $6) RETURNING id`, b.TenantID, emp, lt, year, days, b.UserID).Scan(&adj); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `UPDATE leave_encashment_requests SET status = 'approved', decided_by_user_id = $2, decided_at = now(),
				decision_comment = $3, adjustment_id = $4 WHERE id = $1`, req.RequestId, b.UserID, comment, adj); err != nil {
				return err
			}
		case api.LeaveEncashmentDecisionDecisionReject:
			if _, err := tx.Exec(ctx, `UPDATE leave_encashment_requests SET status = 'rejected', decided_by_user_id = $2, decided_at = now(),
				decision_comment = $3 WHERE id = $1`, req.RequestId, b.UserID, comment); err != nil {
				return err
			}
		default:
			return module.Invalid("/decision", "invalid", "Choose approve or reject.")
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: notice, Employees: []string{emp.String()}, Email: true}); err != nil {
			return err
		}
		if out, err = oneEncash(ctx, tx, req.RequestId); err != nil {
			return err
		}
		return audit(ctx, tx, b, action, "leave_encashment_request", req.RequestId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.DecideLeaveEncashment200JSONResponse{Body: out}, nil
}
