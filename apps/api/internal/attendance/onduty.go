package attendance

// On duty (UX-A-034; owner decision D-82, 2026-12-27; migration 00285; IMP-400): the employee asks to
// be on duty away from the office, whole days or part of one day, with the place and the reason; the
// leave approver decides it through approvals (request type on_duty.request), as work from home. An
// approved day counts as present: the day view (monthDays) makes a whole day worked and counts a
// part day's hours as worked for its flags. Provisional (BR-ATT-ONDUTY).

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// OnDutyRequestType is the approval request type of an on-duty request.
const OnDutyRequestType = "on_duty.request"

func (x problem) VisitListMyOnDutyResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitRequestOnDutyResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitCancelMyOnDutyResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetOnDutyResponse(w http.ResponseWriter) error { return x.Write(w) }

const onDutyCols = `id, start_date, end_date, to_char(from_time, 'HH24:MI'), to_char(to_time, 'HH24:MI'), days, place, reason, status,
	approval_request_id, decision_comment, created_at`

func scanOnDuty(row pgx.Row) (api.OnDutyRequest, error) {
	var o api.OnDutyRequest
	var s, e time.Time
	var status string
	err := row.Scan(&o.Id, &s, &e, &o.FromTime, &o.ToTime, &o.Days, &o.Place, &o.Reason, &status, &o.ApprovalRequestId, &o.DecisionComment, &o.CreatedAt)
	o.StartDate, o.EndDate, o.Status, o.CreatedAt = openapi_types.Date{Time: s}, openapi_types.Date{Time: e}, api.OnDutyRequestStatus(status), o.CreatedAt.UTC()
	return o, err
}

func readOnDuty(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.OnDutyRequest, error) {
	o, err := scanOnDuty(tx.QueryRow(ctx, `SELECT `+onDutyCols+` FROM on_duty_requests WHERE id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return o, module.NotFound()
	}
	return o, err
}

func (h *Handlers) ListMyOnDuty(ctx context.Context, _ api.ListMyOnDutyRequestObject) (api.ListMyOnDutyResponseObject, error) {
	out := api.OnDutyList{Data: []api.OnDutyRequest{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+onDutyCols+` FROM on_duty_requests WHERE employee_id = $1 ORDER BY start_date DESC, id DESC LIMIT 100`, me)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			o, err := scanOnDuty(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, o)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyOnDuty200JSONResponse{Body: out}, nil
}

func (h *Handlers) RequestOnDuty(ctx context.Context, req api.RequestOnDutyRequestObject) (api.RequestOnDutyResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	in := req.Body
	var o api.OnDutyRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		// One request at a time per person, as leave and work from home take.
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
		part := in.FromTime != nil || in.ToTime != nil
		var from, to *string
		if part {
			if in.FromTime == nil || in.ToTime == nil {
				return module.Invalid("/toTime", "required", "Give both the start and the end of a part day.")
			}
			if !start.Equal(end) {
				return module.Invalid("/endDate", "invalid", "A part day is one day; give the same start and end date.")
			}
			// The contract's pattern has checked both are HH:MM.
			if clockMinutes(*in.ToTime) <= clockMinutes(*in.FromTime) {
				return module.Invalid("/toTime", "invalid", "The end time is after the start time.")
			}
			from, to = in.FromTime, in.ToTime
		}
		place, reason := strings.TrimSpace(in.Place), strings.TrimSpace(in.Reason)
		if n := len([]rune(place)); n < 2 || n > 120 {
			return module.Invalid("/place", "required", "Say where, in 2 to 120 characters.")
		}
		if n := len([]rune(reason)); n < 3 || n > 500 {
			return module.Invalid("/reason", "required", "Give a reason of 3 to 500 characters.")
		}
		cal, err := leave.ReadCalendar(ctx, tx, me, start, end)
		if err != nil {
			return err
		}
		working := 0
		for d := start; !d.After(end); d = d.AddDate(0, 0, 1) {
			if _, holiday := cal.Holidays[d.Format(time.DateOnly)]; !holiday && !cal.Off[d.Weekday()] {
				working++
			}
		}
		if working == 0 {
			return module.Invalid("/startDate", "no_working_days", "These dates have no working days.")
		}
		var days *int
		if !part {
			days = &working
		}
		var overlap bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM on_duty_requests WHERE employee_id = $1 AND status IN ('pending', 'approved')
				AND start_date <= $3 AND end_date >= $2)
			OR EXISTS (SELECT 1 FROM work_from_home_requests WHERE employee_id = $1 AND status IN ('pending', 'approved') AND start_date <= $3 AND end_date >= $2)
			OR EXISTS (SELECT 1 FROM leave_requests WHERE employee_id = $1 AND status IN ('pending', 'approved') AND start_date <= $3 AND end_date >= $2)`,
			me, start, end).Scan(&overlap); err != nil {
			return err
		}
		if overlap {
			return module.Conflict("overlapping_request", "You already have on duty, work from home or leave requested or approved on these dates")
		}
		approver, err := leave.Approver(ctx, tx, me)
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
			VALUES ($1, $2, $3, $4) RETURNING id`, b.TenantID, OnDutyRequestType, id, b.UserID).Scan(&apr); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`,
			b.TenantID, apr, *approver); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO on_duty_requests (id, tenant_id, employee_id, start_date, end_date, from_time, to_time, days, place, reason, approval_request_id)
			VALUES ($1, $2, $3, $4, $5, $6::time, $7::time, $8, $9, $10, $11)`, id, b.TenantID, me, start, end, from, to, days, place, reason, apr); err != nil {
			return err
		}
		// The approver is told, as for leave and work from home (the catalogue's leave.requested).
		if err := module.Notify(ctx, tx, module.Notice{Type: "leave.requested", Users: []string{approver.String()}, Email: true}); err != nil {
			return err
		}
		if o, err = readOnDuty(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "on_duty.requested", "on_duty_request", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RequestOnDuty201JSONResponse{Body: o}, nil
}

func (h *Handlers) CancelMyOnDuty(ctx context.Context, req api.CancelMyOnDutyRequestObject) (api.CancelMyOnDutyResponseObject, error) {
	var o api.OnDutyRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var status string
		var start time.Time
		var apr *openapi_types.UUID
		err = tx.QueryRow(ctx, `SELECT status, start_date, approval_request_id FROM on_duty_requests WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`,
			req.OnDutyId, me).Scan(&status, &start, &apr)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		if !(status == "pending" || (status == "approved" && start.After(today))) {
			return module.Conflict("not_cancellable", "Only a pending request, or an approved one that has not started, can be withdrawn")
		}
		if _, err := tx.Exec(ctx, `UPDATE on_duty_requests SET status = 'cancelled' WHERE id = $1`, req.OnDutyId); err != nil {
			return err
		}
		if apr != nil && status == "pending" {
			if _, err := tx.Exec(ctx, `UPDATE approval_requests SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'`, *apr); err != nil {
				return err
			}
		}
		if o, err = readOnDuty(ctx, tx, req.OnDutyId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "on_duty.cancelled", "on_duty_request", req.OnDutyId.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelMyOnDuty200JSONResponse{Body: o}, nil
}

// GetOnDuty is one request, to the employee, its approvers, their manager and attendance readers in
// scope (row security decides; anything else is a 404).
func (h *Handlers) GetOnDuty(ctx context.Context, req api.GetOnDutyRequestObject) (api.GetOnDutyResponseObject, error) {
	var o api.OnDutyRequest
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		o, err = readOnDuty(ctx, tx, req.OnDutyId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetOnDuty200JSONResponse{Body: o}, nil
}

// LockOnDuty takes the row lock on the on-duty request behind an approval request.
func LockOnDuty(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM on_duty_requests WHERE approval_request_id = $1 FOR NO KEY UPDATE`, approvalRequest)
	return err
}

// SettleOnDuty records an approver's decision on an on-duty request.
func SettleOnDuty(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID, approved bool, comment *string) error {
	status := "rejected"
	if approved {
		status = "approved"
	}
	tag, err := tx.Exec(ctx, `UPDATE on_duty_requests SET status = $2, decision_comment = $3 WHERE approval_request_id = $1 AND status = 'pending'`,
		approvalRequest, status, comment)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("settle on_duty_requests: %d pending rows for approval request %s", tag.RowsAffected(), approvalRequest)
	}
	return nil
}
