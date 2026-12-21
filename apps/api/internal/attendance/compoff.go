package attendance

// Compensatory off (Z-30b; KL-91 part; owner decision D-20 (1)). The employee asks for credit for a
// weekly off or holiday they worked; the leave approver decides it (approval request type
// comp_off.request) and approves it only if attendance shows the work that day: a full day for at
// least the leave policy's comp_off_full_minutes, half a day for comp_off_half_minutes, nothing below
// (409 no_attendance). The credit expires comp_off_expiry_days after crediting, unused; leave of the
// company's comp_off type takes it (leave.CompOffAvailable). A company setting, on by default. It
// lives here, not in leave, because the day's worked time is attendance's (attendance imports leave).

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// CompOffRequestType is the approval request type of a compensatory off request.
const CompOffRequestType = "comp_off.request"

type compOffPolicy struct {
	on                 bool
	full, half, expiry int
}

func readCompOffPolicy(ctx context.Context, tx db.Tx) (compOffPolicy, error) {
	var p compOffPolicy
	err := tx.QueryRow(ctx, `SELECT comp_off_enabled, comp_off_full_minutes, comp_off_half_minutes, comp_off_expiry_days FROM leave_policy_settings`).
		Scan(&p.on, &p.full, &p.half, &p.expiry)
	return p, err
}

const compOffCols = `id, employee_id, work_date, reason, status, approval_request_id, decision_comment, worked_minutes, days::text, credited_on, expires_on, created_at`

// scanCompOff reads a request; a pending one shows the day's worked time as attendance has it now.
func scanCompOff(ctx context.Context, tx db.Tx, row pgx.Row) (api.CompOffRequest, error) {
	var c api.CompOffRequest
	var employee openapi_types.UUID
	var work time.Time
	var status string
	var days *string
	var credited, expires *time.Time
	if err := row.Scan(&c.Id, &employee, &work, &c.Reason, &status, &c.ApprovalRequestId, &c.DecisionComment, &c.WorkedMinutes, &days, &credited, &expires, &c.CreatedAt); err != nil {
		return c, err
	}
	c.WorkDate, c.Status, c.CreatedAt = openapi_types.Date{Time: work}, api.LeaveRequestStatus(status), c.CreatedAt.UTC()
	if days != nil {
		d := api.CompOffRequestDays(strings.TrimSuffix(strings.TrimSuffix(*days, "0"), "."))
		c.Days = &d
	}
	if credited != nil {
		c.CreditedOn = &openapi_types.Date{Time: *credited}
	}
	if expires != nil {
		c.ExpiresOn = &openapi_types.Date{Time: *expires}
	}
	if c.Status == api.LeaveRequestStatusPending {
		m, err := workedOn(ctx, tx, employee, work)
		if err != nil {
			return c, err
		}
		c.WorkedMinutes = &m
		p, err := readCompOffPolicy(ctx, tx)
		if err != nil {
			return c, err
		}
		if d := p.credit(m); d != "" {
			v := api.CompOffRequestCreditIfApproved(d)
			c.CreditIfApproved = &v
		}
	}
	return c, nil
}

// credit is the credit worked minutes earn by the policy: "1", "0.5", or "" for none.
func (p compOffPolicy) credit(minutes int) string {
	switch {
	case minutes >= p.full:
		return "1"
	case minutes >= p.half:
		return "0.5"
	}
	return ""
}

// workedOn is the employee's worked time on a day, as their attendance month shows it (punches, or an
// approved correction), read with the caller's access.
func workedOn(ctx context.Context, tx db.Tx, employee openapi_types.UUID, day time.Time) (int, error) {
	first := time.Date(day.Year(), day.Month(), 1, 0, 0, 0, 0, time.UTC)
	m, _, err := monthDays(ctx, tx, employee, first, false)
	if err != nil {
		return 0, err
	}
	for _, d := range m.Data {
		if d.Date.Time.Equal(day) {
			return d.WorkedMinutes, nil
		}
	}
	return 0, nil
}

func (h *Handlers) ListMyCompOff(ctx context.Context, _ api.ListMyCompOffRequestObject) (api.ListMyCompOffResponseObject, error) {
	out := api.CompOffList{Data: []api.CompOffRequest{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		p, err := readCompOffPolicy(ctx, tx)
		if err != nil {
			return err
		}
		out.Enabled, out.FullDayMinutes, out.HalfDayMinutes, out.ExpiryDays = p.on, p.full, p.half, p.expiry
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		left, err := leave.CompOffAvailable(ctx, tx, me, today)
		if err != nil {
			return err
		}
		out.Available = halfDays(left)
		// The ids first: a pending request's worked time is read with other queries.
		rows, err := tx.Query(ctx, `SELECT id FROM comp_off_requests WHERE employee_id = $1 ORDER BY work_date DESC, id DESC LIMIT 100`, me)
		if err != nil {
			return err
		}
		var ids []openapi_types.UUID
		for rows.Next() {
			var id openapi_types.UUID
			if err := rows.Scan(&id); err != nil {
				rows.Close()
				return err
			}
			ids = append(ids, id)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for _, id := range ids {
			c, err := scanCompOff(ctx, tx, tx.QueryRow(ctx, `SELECT `+compOffCols+` FROM comp_off_requests WHERE id = $1`, id))
			if err != nil {
				return err
			}
			out.Data = append(out.Data, c)
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyCompOff200JSONResponse{Body: out}, nil
}

// halfDays writes half days as the contract's Days ("1", "0.5", "2.5").
func halfDays(n int) string {
	if n%2 == 0 {
		return fmt.Sprintf("%d", n/2)
	}
	return fmt.Sprintf("%d.5", n/2)
}

func (h *Handlers) RequestCompOff(ctx context.Context, req api.RequestCompOffRequestObject) (api.RequestCompOffResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	var c api.CompOffRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('leave:' || $1::text, 0))`, me); err != nil {
			return err
		}
		p, err := readCompOffPolicy(ctx, tx)
		if err != nil {
			return err
		}
		if !p.on {
			return module.Conflict("comp_off_off", "The company does not take compensatory off requests")
		}
		day := req.Body.WorkDate.Time
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		if day.After(today) {
			return module.Invalid("/workDate", "invalid", "Ask for compensatory off once the day is worked.")
		}
		if day.Before(today.AddDate(0, 0, -p.expiry)) {
			return module.Invalid("/workDate", "too_old", fmt.Sprintf("Ask within %d days of the day worked.", p.expiry))
		}
		var joined time.Time
		if err := tx.QueryRow(ctx, `SELECT joining_date FROM employees WHERE id = $1`, me).Scan(&joined); err != nil {
			return err
		}
		if day.Before(joined) {
			return module.Invalid("/workDate", "invalid", "This day is before you joined.")
		}
		cal, err := leave.ReadCalendar(ctx, tx, me, day, day)
		if err != nil {
			return err
		}
		if _, holiday := cal.Holidays[day.Format(time.DateOnly)]; !holiday && !cal.Off[day.Weekday()] {
			return module.Invalid("/workDate", "not_off_day", "Choose a weekly off or holiday you worked.")
		}
		reason := strings.TrimSpace(req.Body.Reason)
		if reason == "" || len([]rune(reason)) > 500 {
			return module.Invalid("/reason", "required", "Give a reason of up to 500 characters.")
		}
		var open bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM comp_off_requests WHERE employee_id = $1 AND work_date = $2 AND status IN ('pending', 'approved'))`,
			me, day).Scan(&open); err != nil {
			return err
		}
		if open {
			return module.Conflict("already_requested", "You have already asked for compensatory off for this day")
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
			VALUES ($1, $2, $3, $4) RETURNING id`, b.TenantID, CompOffRequestType, id, b.UserID).Scan(&apr); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`,
			b.TenantID, apr, *approver); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO comp_off_requests (id, tenant_id, employee_id, work_date, reason, approval_request_id) VALUES ($1, $2, $3, $4, $5, $6)`,
			id, b.TenantID, me, day, reason, apr); err != nil {
			return err
		}
		// The approver is told as for leave (the catalogue's leave.requested).
		if err := module.Notify(ctx, tx, module.Notice{Type: "leave.requested", Users: []string{approver.String()}, Email: true}); err != nil {
			return err
		}
		if c, err = scanCompOff(ctx, tx, tx.QueryRow(ctx, `SELECT `+compOffCols+` FROM comp_off_requests WHERE id = $1`, id)); err != nil {
			return err
		}
		return audit(ctx, tx, b, "comp_off.requested", "comp_off_request", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RequestCompOff201JSONResponse{Body: c}, nil
}

func (h *Handlers) CancelMyCompOff(ctx context.Context, req api.CancelMyCompOffRequestObject) (api.CancelMyCompOffResponseObject, error) {
	var c api.CompOffRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var status string
		var apr *openapi_types.UUID
		err = tx.QueryRow(ctx, `SELECT status, approval_request_id FROM comp_off_requests WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`,
			req.CompOffId, me).Scan(&status, &apr)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != "pending" {
			return module.Conflict("not_cancellable", "Only a request waiting for its decision can be withdrawn")
		}
		if _, err := tx.Exec(ctx, `UPDATE comp_off_requests SET status = 'cancelled' WHERE id = $1`, req.CompOffId); err != nil {
			return err
		}
		if apr != nil {
			if _, err := tx.Exec(ctx, `UPDATE approval_requests SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'`, *apr); err != nil {
				return err
			}
		}
		if c, err = scanCompOff(ctx, tx, tx.QueryRow(ctx, `SELECT `+compOffCols+` FROM comp_off_requests WHERE id = $1`, req.CompOffId)); err != nil {
			return err
		}
		return audit(ctx, tx, b, "comp_off.cancelled", "comp_off_request", c.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelMyCompOff200JSONResponse{Body: c}, nil
}

func (h *Handlers) GetCompOff(ctx context.Context, req api.GetCompOffRequestObject) (api.GetCompOffResponseObject, error) {
	var c api.CompOffRequest
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		c, err = scanCompOff(ctx, tx, tx.QueryRow(ctx, `SELECT `+compOffCols+` FROM comp_off_requests WHERE id = $1`, req.CompOffId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetCompOff200JSONResponse{Body: c}, nil
}

// LockCompOff takes the row lock on the request behind an approval request.
func LockCompOff(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM comp_off_requests WHERE approval_request_id = $1 FOR NO KEY UPDATE`, approvalRequest)
	return err
}

// SettleCompOff records the approver's decision. An approval needs the day's worked time to reach the
// half-day time (409 no_attendance); it credits a full day at the full-day time, else half a day,
// from the company's today, expiring after the policy's days.
func SettleCompOff(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID, approved bool, comment *string) error {
	var employee openapi_types.UUID
	var day time.Time
	if err := tx.QueryRow(ctx, `SELECT employee_id, work_date FROM comp_off_requests WHERE approval_request_id = $1 AND status = 'pending'`,
		approvalRequest).Scan(&employee, &day); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("settle comp_off_requests: no pending request for approval request %s", approvalRequest)
		}
		return err
	}
	worked, err := workedOn(ctx, tx, employee, day)
	if err != nil {
		return err
	}
	if !approved {
		_, err := tx.Exec(ctx, `UPDATE comp_off_requests SET status = 'rejected', decision_comment = $2, worked_minutes = $3 WHERE approval_request_id = $1`,
			approvalRequest, comment, worked)
		return err
	}
	p, err := readCompOffPolicy(ctx, tx)
	if err != nil {
		return err
	}
	days := p.credit(worked)
	if days == "" {
		return module.Conflict("no_attendance", fmt.Sprintf("Attendance shows %s worked on %s; compensatory off needs at least %s",
			hoursText(worked), day.Format("2 Jan 2006"), hoursText(p.half)))
	}
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE comp_off_requests SET status = 'approved', decision_comment = $2, worked_minutes = $3, days = $4::numeric,
		credited_on = $5, expires_on = $5::date + $6::int WHERE approval_request_id = $1`, approvalRequest, comment, worked, days, today, p.expiry)
	return err
}

// hoursText writes minutes as "4 h" or "3 h 20 min".
func hoursText(m int) string {
	if m%60 == 0 {
		return fmt.Sprintf("%d h", m/60)
	}
	if m < 60 {
		return fmt.Sprintf("%d min", m)
	}
	return fmt.Sprintf("%d h %d min", m/60, m%60)
}
