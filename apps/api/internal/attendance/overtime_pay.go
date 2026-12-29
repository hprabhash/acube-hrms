package attendance

// Overtime eligibility and the manager's approval (Z-32g2; owner decision D-22b (5)). Overtime is
// counted for everyone (overtime.go) but paid only for employees HR marks eligible, with their
// written consent recorded (OSH Code s.27 first proviso), and only as their current direct manager
// approves it for the month. A week is payable when the employee was eligible on its Monday. An
// approval is at most the payable minutes and can change until the month's payroll is approved
// (then the database refuses it, ACB12). Payroll pays the approved minutes (Z-32g3).

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// eligibleSpan is one eligibility mark: from, and the last day (nil while in force).
type eligibleSpan struct{ from, to *time.Time }

func eligibleSpans(ctx context.Context, tx db.Tx, emp openapi_types.UUID) ([]eligibleSpan, error) {
	rows, err := tx.Query(ctx, `SELECT eligible_from, ended_on FROM overtime_eligibility WHERE employee_id = $1`, emp)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []eligibleSpan
	for rows.Next() {
		var from time.Time
		var to *time.Time
		if err := rows.Scan(&from, &to); err != nil {
			return nil, err
		}
		out = append(out, eligibleSpan{from: &from, to: to})
	}
	return out, rows.Err()
}

func eligibleOn(spans []eligibleSpan, d time.Time) bool {
	for _, s := range spans {
		if !s.from.After(d) && (s.to == nil || !s.to.Before(d)) {
			return true
		}
	}
	return false
}

// overtimeRow counts one person's month: the weeks, what is payable and the approval. ok is false
// when there is no overtime.
func overtimeRow(ctx context.Context, tx db.Tx, p api.PersonRef, first time.Time, rules rulesOn) (api.OvertimeRow, bool, error) {
	row := api.OvertimeRow{Employee: p}
	weeks, err := overtimeWeeks(ctx, tx, p.Id, first, rules)
	if err != nil || len(weeks) == 0 {
		return row, false, err
	}
	spans, err := eligibleSpans(ctx, tx, p.Id)
	if err != nil {
		return row, false, err
	}
	row.Weeks = weeks
	for _, w := range weeks {
		row.Minutes += w.Minutes
		if eligibleOn(spans, w.WeekStart.Time) {
			row.Eligible = true
			row.PayableMinutes += w.Minutes
		}
	}
	var a api.OvertimeApproval
	err = tx.QueryRow(ctx, `SELECT a.minutes, a.approved_at, coalesce(`+approverName+`, 'Someone') FROM overtime_approvals a
		LEFT JOIN employees m ON m.user_id = a.approved_by_user_id WHERE a.employee_id = $1 AND a.month = $2`, p.Id, first).
		Scan(&a.Minutes, &a.ApprovedAt, &a.ApprovedBy)
	switch {
	case err == nil:
		row.Approval = &a
	case !errors.Is(err, pgx.ErrNoRows):
		return row, false, err
	}
	return row, true, nil
}

// approverName is the approving manager's name as the attendance views show people.
const approverName = `nullif(btrim(coalesce(nullif(btrim(m.preferred_name), ''), m.first_name || ' ' || m.last_name)), '')`

func overtimeOf(ctx context.Context, tx db.Tx, month *string, who string) (api.OvertimeMonth, error) {
	ctx = withMemo(ctx)
	out := api.OvertimeMonth{Data: []api.OvertimeRow{}}
	first, err := firstOf(ctx, tx, month)
	if err != nil {
		return out, err
	}
	out.Month = first.Format("2006-01")
	last := first.AddDate(0, 1, -1)
	rules, err := attendanceRules(ctx, tx)
	if err != nil {
		return out, err
	}
	out.WeeklyLimitMinutes = rules.on(last).overtimeWeekly
	// Only people with punches or an approved correction in the weeks: nobody else worked.
	rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+displayName+` FROM employees e
		WHERE `+who+`
		  AND (EXISTS (SELECT 1 FROM attendance_punches p WHERE p.employee_id = e.id AND p.punched_at >= $1::date - 8 AND p.punched_at < $2::date + 2)
		    OR EXISTS (SELECT 1 FROM attendance_corrections c WHERE c.employee_id = e.id AND c.status = 'approved' AND c.work_date BETWEEN $1::date - 7 AND $2))
		ORDER BY e.employee_code LIMIT 2000`, first, last)
	if err != nil {
		return out, err
	}
	var people []api.PersonRef
	for rows.Next() {
		var p api.PersonRef
		if err := rows.Scan(&p.Id, &p.EmployeeCode, &p.DisplayName); err != nil {
			rows.Close()
			return out, err
		}
		people = append(people, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	// Everyone's days, read at once for the loop below (prefetch.go).
	ids := make([]openapi_types.UUID, len(people))
	for i, p := range people {
		ids[i] = p.Id
	}
	if err := prefetch(ctx, tx, ids, overtimeMonths(first), false, time.Time{}, time.Time{}); err != nil {
		return out, err
	}
	for _, p := range people {
		row, ok, err := overtimeRow(ctx, tx, p, first, rules)
		if err != nil {
			return out, err
		}
		if ok {
			out.Data = append(out.Data, row)
		}
	}
	return out, nil
}

// ListTeamOvertime is the caller's direct reports' overtime for a month, to approve.
func (h *Handlers) ListTeamOvertime(ctx context.Context, req api.ListTeamOvertimeRequestObject) (api.ListTeamOvertimeResponseObject, error) {
	var out api.OvertimeMonth
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		out, err = overtimeOf(ctx, tx, req.Params.Month, `e.id IN (SELECT app.bound_user_reports())`)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListTeamOvertime200JSONResponse{Body: out}, nil
}

// ApproveOvertime sets, changes or (0) withdraws a direct report's approved overtime for a month.
func (h *Handlers) ApproveOvertime(ctx context.Context, req api.ApproveOvertimeRequestObject) (api.ApproveOvertimeResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	var out api.OvertimeRow
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var p api.PersonRef
		var mine bool
		err := tx.QueryRow(ctx, `SELECT e.id, e.employee_code, `+displayName+`, app.bound_user_is_employee(e.id) FROM employees e
			WHERE e.id = $1 AND (app.bound_user_manages_employee(e.id) OR app.bound_user_is_employee(e.id))`, req.EmployeeId).
			Scan(&p.Id, &p.EmployeeCode, &p.DisplayName, &mine)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if mine {
			return module.Refuse(httpx.Forbidden())
		}
		if err := lock(ctx, tx, p.Id); err != nil {
			return err
		}
		first, err := firstOf(ctx, tx, &req.Params.Month)
		if err != nil {
			return err
		}
		if closed, err := closedThrough(ctx, tx); err != nil {
			return err
		} else if frozen(first, closed) {
			return module.Conflict("period_closed", "The payroll for this month is approved: its overtime approval can no longer change")
		}
		rules, err := attendanceRules(ctx, tx)
		if err != nil {
			return err
		}
		row, _, err := overtimeRow(ctx, tx, p, first, rules)
		if err != nil {
			return err
		}
		n := req.Body.Minutes
		action := "attendance.overtime_approved"
		switch {
		case n == 0:
			if row.Approval == nil {
				out = row
				return nil
			}
			if _, err := tx.Exec(ctx, `DELETE FROM overtime_approvals WHERE employee_id = $1 AND month = $2`, p.Id, first); err != nil {
				return err
			}
			action = "attendance.overtime_approval_withdrawn"
		case row.PayableMinutes == 0:
			return module.Conflict("not_eligible", "Nothing to approve: no overtime this month in weeks the employee was eligible")
		case n < 0 || n > row.PayableMinutes:
			return module.Invalid("/minutes", "over_payable", "Approve at most the payable overtime.")
		default:
			if _, err := tx.Exec(ctx, `INSERT INTO overtime_approvals (tenant_id, employee_id, month, minutes, counted_minutes, approved_by_user_id)
				VALUES ($1, $2, $3, $4, $5, app.current_user_id())
				ON CONFLICT (tenant_id, employee_id, month) DO UPDATE SET minutes = EXCLUDED.minutes, counted_minutes = EXCLUDED.counted_minutes,
				  approved_by_user_id = EXCLUDED.approved_by_user_id, approved_at = now()`,
				b.TenantID, p.Id, first, n, row.PayableMinutes); err != nil {
				return err
			}
		}
		if out, _, err = overtimeRow(ctx, tx, p, first, rules); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, action, "employee", p.Id.String(), map[string]string{
			"month": first.Format("2006-01"), "minutes": strconv.Itoa(n), "payableMinutes": strconv.Itoa(row.PayableMinutes)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ApproveOvertime200JSONResponse{Body: out}, nil
}

func readEligibility(ctx context.Context, tx db.Tx, emp openapi_types.UUID) (api.OvertimeEligibility, error) {
	out := api.OvertimeEligibility{History: []api.OvertimeEligibilityRecord{}}
	rows, err := tx.Query(ctx, `SELECT id, eligible_from, consent_on, ended_on, end_reason FROM overtime_eligibility
		WHERE employee_id = $1 ORDER BY eligible_from DESC, created_at DESC LIMIT 200`, emp)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var r api.OvertimeEligibilityRecord
		var from, consent time.Time
		var ended *time.Time
		if err := rows.Scan(&r.Id, &from, &consent, &ended, &r.EndReason); err != nil {
			return out, err
		}
		r.EligibleFrom, r.ConsentOn = openapi_types.Date{Time: from}, openapi_types.Date{Time: consent}
		if ended != nil {
			r.EndedOn = &openapi_types.Date{Time: *ended}
		} else {
			out.InForce = true
		}
		out.History = append(out.History, r)
	}
	return out, rows.Err()
}

func (h *Handlers) GetOvertimeEligibility(ctx context.Context, req api.GetOvertimeEligibilityRequestObject) (api.GetOvertimeEligibilityResponseObject, error) {
	var out api.OvertimeEligibility
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := leave.CoveredEmployee(ctx, tx, readCodes, req.EmployeeId); err != nil {
			return err
		}
		var err error
		out, err = readEligibility(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetOvertimeEligibility200JSONResponse{Body: out}, nil
}

func (h *Handlers) RecordOvertimeEligibility(ctx context.Context, req api.RecordOvertimeEligibilityRequestObject) (api.RecordOvertimeEligibilityResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	on := req.Body.Date.Time
	var out api.OvertimeEligibility
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := leave.CoveredEmployee(ctx, tx, []string{manageCode}, req.EmployeeId); err != nil {
			return err
		}
		var self bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1)`, req.EmployeeId).Scan(&self); err != nil {
			return err
		}
		if self {
			return module.Refuse(httpx.Forbidden())
		}
		if err := lock(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		var openID *openapi_types.UUID
		var from *time.Time
		if err := tx.QueryRow(ctx, `SELECT id, eligible_from FROM overtime_eligibility WHERE employee_id = $1 AND ended_on IS NULL`, req.EmployeeId).
			Scan(&openID, &from); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		details := map[string]string{"date": on.Format(time.DateOnly)}
		var action string
		switch req.Body.Action {
		case api.Mark:
			if openID != nil {
				return module.Conflict("already_eligible", "The employee is already marked overtime-eligible")
			}
			if req.Body.ConsentOn == nil {
				return module.Invalid("/consentOn", "required", "Give the date the employee's written consent was given.")
			}
			if req.Body.ConsentOn.After(on) {
				return module.Invalid("/consentOn", "after_start", "The written consent must be given on or before the first eligible day.")
			}
			if _, err := tx.Exec(ctx, `INSERT INTO overtime_eligibility (tenant_id, employee_id, eligible_from, consent_on) VALUES ($1, $2, $3, $4)`,
				b.TenantID, req.EmployeeId, on, req.Body.ConsentOn.Time); err != nil {
				return err
			}
			details["consentOn"] = req.Body.ConsentOn.Format(time.DateOnly)
			action = "attendance.overtime_eligibility_set"
		case api.End:
			if openID == nil {
				return module.Conflict("not_eligible", "The employee is not marked overtime-eligible")
			}
			if req.Body.Reason == nil || len(*req.Body.Reason) < 3 {
				return module.Invalid("/reason", "required", "Give a reason, such as consent withdrawn.")
			}
			if on.Before(*from) {
				return module.Invalid("/date", "invalid", "The eligibility cannot end before it started.")
			}
			if _, err := tx.Exec(ctx, `UPDATE overtime_eligibility SET ended_on = $2, end_reason = $3 WHERE id = $1`, *openID, on, *req.Body.Reason); err != nil {
				return err
			}
			action = "attendance.overtime_eligibility_ended"
		default:
			return module.Invalid("/action", "invalid", "Choose mark or end.")
		}
		var err error
		if out, err = readEligibility(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, action, "employee", req.EmployeeId.String(), details)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RecordOvertimeEligibility200JSONResponse{Body: out}, nil
}
