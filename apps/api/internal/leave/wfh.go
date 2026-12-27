package leave

// Work from home (IMP-154; owner decision 2026-12-16 item 21, ATT-007): a request type approved
// by the leave approver (approval request type wfh.request); an approved working day counts as
// present in attendance; the company may set a monthly cap (none by default).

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

// WFHRequestType is the approval request type of a work-from-home request.
const WFHRequestType = "wfh.request"

const wfhCols = `id, start_date, end_date, days, reason, status, approval_request_id, decision_comment, created_at`

func scanWFH(row pgx.Row) (api.WorkFromHomeRequest, error) {
	var w api.WorkFromHomeRequest
	var s, e time.Time
	var status string
	err := row.Scan(&w.Id, &s, &e, &w.Days, &w.Reason, &status, &w.ApprovalRequestId, &w.DecisionComment, &w.CreatedAt, &w.SecondStep)
	w.StartDate, w.EndDate, w.Status = openapi_types.Date{Time: s}, openapi_types.Date{Time: e}, api.LeaveRequestStatus(status)
	w.CreatedAt = w.CreatedAt.UTC()
	return w, err
}

func (h *Handlers) ListMyWorkFromHome(ctx context.Context, _ api.ListMyWorkFromHomeRequestObject) (api.ListMyWorkFromHomeResponseObject, error) {
	out := api.WorkFromHomeList{Data: []api.WorkFromHomeRequest{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		p, err := readPolicy(ctx, tx)
		if err != nil {
			return err
		}
		out.MonthlyCap = p.wfhCap
		rows, err := tx.Query(ctx, `SELECT `+wfhCols+`, `+SecondStep("work_from_home_requests")+` FROM work_from_home_requests WHERE employee_id = $1 ORDER BY start_date DESC, id DESC LIMIT 100`, me)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			w, err := scanWFH(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, w)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyWorkFromHome200JSONResponse{Body: out}, nil
}

// ListWorkFromHome lists work-from-home requests for a manager (team) or HR in scope (KL-124,
// IMP-214), by listLeaveRequests' rule, newest first by start date.
func (h *Handlers) ListWorkFromHome(ctx context.Context, req api.ListWorkFromHomeRequestObject) (api.ListWorkFromHomeResponseObject, error) {
	out := api.WorkFromHomePage{Data: []api.WorkFromHomeEntry{}}
	p := req.Params
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		where, args, err := requestFilter(ctx, tx, listFilter{p.Team, p.Status, p.EmployeeId, p.From, p.To})
		if err != nil {
			return err
		}
		d, id, err := decodeCursor(p.Cursor)
		if err != nil {
			return err
		}
		if d != nil {
			args = append(args, *d, *id)
			where = append(where, fmt.Sprintf("(r.start_date, r.id) < ($%d, $%d)", len(args)-1, len(args)))
		}
		limit := limitOf(p.Limit)
		args = append(args, limit+1)
		rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+displayName+`, r.`+strings.ReplaceAll(wfhCols, ", ", ", r.")+`, `+SecondStep("r")+`
			FROM work_from_home_requests r JOIN employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
			WHERE `+strings.Join(where, " AND ")+fmt.Sprintf(` ORDER BY r.start_date DESC, r.id DESC LIMIT $%d`, len(args)), args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var x api.WorkFromHomeEntry
			var s, en time.Time
			var status string
			w := &x.Request
			if err := rows.Scan(&x.Employee.Id, &x.Employee.EmployeeCode, &x.Employee.DisplayName,
				&w.Id, &s, &en, &w.Days, &w.Reason, &status, &w.ApprovalRequestId, &w.DecisionComment, &w.CreatedAt, &w.SecondStep); err != nil {
				return err
			}
			w.StartDate, w.EndDate, w.Status, w.CreatedAt = openapi_types.Date{Time: s}, openapi_types.Date{Time: en}, api.LeaveRequestStatus(status), w.CreatedAt.UTC()
			out.Data = append(out.Data, x)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		out.Page.Limit = limit
		if len(out.Data) > limit {
			last := out.Data[limit-1].Request
			out.Data = out.Data[:limit]
			out.Page.NextCursor = module.Ptr(encodeCursor(last.StartDate.Time, last.Id))
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListWorkFromHome200JSONResponse{Body: out}, nil
}

func (h *Handlers) RequestWorkFromHome(ctx context.Context, req api.RequestWorkFromHomeRequestObject) (api.RequestWorkFromHomeResponseObject, error) {
	if req.Body == nil {
		return nil, errNoBody
	}
	in := req.Body
	var w api.WorkFromHomeRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('leave:' || $1::text, 0))`, me); err != nil {
			return err
		}
		start, end := in.StartDate.Time, in.EndDate.Time
		if end.Before(start) {
			return module.Invalid("/endDate", "invalid", "The end date is before the start date.")
		}
		if start.Year() != end.Year() || start.Month() != end.Month() {
			return module.Invalid("/endDate", "invalid", "A request stays within one calendar month; split it at the month's end.")
		}
		reason := strings.TrimSpace(in.Reason)
		if reason == "" || len([]rune(reason)) > 500 {
			return module.Invalid("/reason", "required", "Give a reason of up to 500 characters.")
		}
		halves, _, err := countDays(ctx, tx, me, start, end, api.StartHalfFull, api.EndHalfFull)
		if err != nil {
			return err
		}
		n := halves / 2
		if n == 0 {
			return module.Invalid("/startDate", "no_working_days", "These dates have no working days.")
		}
		var overlap bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM work_from_home_requests WHERE employee_id = $1 AND status IN ('pending', 'approved')
				AND start_date <= $3 AND end_date >= $2)
			OR EXISTS (SELECT 1 FROM leave_requests WHERE employee_id = $1 AND status IN ('pending', 'approved') AND start_date <= $3 AND end_date >= $2)
			OR EXISTS (SELECT 1 FROM on_duty_requests WHERE employee_id = $1 AND status IN ('pending', 'approved') AND start_date <= $3 AND end_date >= $2)`,
			me, start, end).Scan(&overlap); err != nil {
			return err
		}
		if overlap {
			return module.Conflict("overlapping_request", "You already have work from home, on duty or leave requested or approved on these dates")
		}
		p, err := readPolicy(ctx, tx)
		if err != nil {
			return err
		}
		if p.wfhCap != nil {
			var used int
			first := time.Date(start.Year(), start.Month(), 1, 0, 0, 0, 0, time.UTC)
			if err := tx.QueryRow(ctx, `SELECT coalesce(sum(days), 0)::int FROM work_from_home_requests WHERE employee_id = $1 AND status IN ('pending', 'approved')
				AND start_date >= $2 AND start_date < $3`, me, first, first.AddDate(0, 1, 0)).Scan(&used); err != nil {
				return err
			}
			if used+n > *p.wfhCap {
				return module.Conflict("wfh_cap_reached", fmt.Sprintf("The company allows %d work-from-home days a month; you have %d left in %s",
					*p.wfhCap, max(0, *p.wfhCap-used), first.Format("January 2006")))
			}
		}
		approver, err := Approver(ctx, tx, me)
		if err != nil {
			return err
		}
		if approver == nil {
			return module.Conflict("no_approver", "Nobody can approve your request yet; ask HR to set your reporting manager")
		}
		var id, apr openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT uuidv7()`).Scan(&id); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
			VALUES ($1, $2, $3, $4) RETURNING id`, b.TenantID, WFHRequestType, id, b.UserID).Scan(&apr); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`,
			b.TenantID, apr, *approver); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO work_from_home_requests (id, tenant_id, employee_id, start_date, end_date, days, reason, approval_request_id)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, id, b.TenantID, me, start, end, n, reason, apr); err != nil {
			return err
		}
		// KL-124: the approver is told, as for leave (the catalogue's leave.requested covers both).
		if err := module.Notify(ctx, tx, module.Notice{Type: "leave.requested", Users: []string{approver.String()}, Email: true}); err != nil {
			return err
		}
		if w, err = scanWFH(tx.QueryRow(ctx, `SELECT `+wfhCols+`, `+SecondStep("work_from_home_requests")+` FROM work_from_home_requests WHERE id = $1`, id)); err != nil {
			return err
		}
		return audit(ctx, tx, b, "wfh.requested", "work_from_home_request", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RequestWorkFromHome201JSONResponse{Body: w}, nil
}

func (h *Handlers) CancelMyWorkFromHome(ctx context.Context, req api.CancelMyWorkFromHomeRequestObject) (api.CancelMyWorkFromHomeResponseObject, error) {
	var w api.WorkFromHomeRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var status string
		var start time.Time
		var apr *openapi_types.UUID
		err = tx.QueryRow(ctx, `SELECT status, start_date, approval_request_id FROM work_from_home_requests WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`,
			req.RequestId, me).Scan(&status, &start, &apr)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		todayDate, err := businessDate(ctx, tx)
		if err != nil {
			return err
		}
		if !(status == "pending" || (status == "approved" && start.After(todayDate))) {
			return module.Conflict("not_cancellable", "Only a pending request, or an approved one that has not started, can be cancelled")
		}
		if _, err := tx.Exec(ctx, `UPDATE work_from_home_requests SET status = 'cancelled' WHERE id = $1`, req.RequestId); err != nil {
			return err
		}
		if apr != nil && status == "pending" {
			if _, err := tx.Exec(ctx, `UPDATE approval_requests SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'`, *apr); err != nil {
				return err
			}
		}
		if w, err = scanWFH(tx.QueryRow(ctx, `SELECT `+wfhCols+`, `+SecondStep("work_from_home_requests")+` FROM work_from_home_requests WHERE id = $1`, req.RequestId)); err != nil {
			return err
		}
		return audit(ctx, tx, b, "wfh.cancelled", "work_from_home_request", req.RequestId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelMyWorkFromHome200JSONResponse{Body: w}, nil
}

// GetWorkFromHome is one request, to the employee, its approvers and leave readers in scope (row
// security decides; anything else is a 404), so an approver never decides it unseen (IMP-155).
func (h *Handlers) GetWorkFromHome(ctx context.Context, req api.GetWorkFromHomeRequestObject) (api.GetWorkFromHomeResponseObject, error) {
	var w api.WorkFromHomeRequest
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		w, err = scanWFH(tx.QueryRow(ctx, `SELECT `+wfhCols+`, `+SecondStep("work_from_home_requests")+` FROM work_from_home_requests WHERE id = $1`, req.RequestId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetWorkFromHome200JSONResponse{Body: w}, nil
}

// LockWFH takes the row lock on the work-from-home request behind an approval request.
func LockWFH(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM work_from_home_requests WHERE approval_request_id = $1 FOR NO KEY UPDATE`, approvalRequest)
	return err
}

// SettleWFH records an approver's decision on a work-from-home request.
func SettleWFH(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID, approved bool, comment *string) error {
	status := "rejected"
	if approved {
		status = "approved"
	}
	tag, err := tx.Exec(ctx, `UPDATE work_from_home_requests SET status = $2, decision_comment = $3 WHERE approval_request_id = $1 AND status = 'pending'`,
		approvalRequest, status, comment)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("settle work_from_home_requests: %d pending rows for approval request %s", tag.RowsAffected(), approvalRequest)
	}
	return nil
}
