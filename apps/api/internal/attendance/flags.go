package attendance

// Half-day and "Absent?" flags for HR (IMP-156; owner decision 2026-12-16 items 2 and 3;
// BR-ATT-001 provisional defaults). The rules flag a past working day of the shift (monthDays);
// attendance_flags keeps each flag with HR's decision. Never automatic: only HR's confirmation
// makes a day loss of pay, which payroll reads as unpaid leave (app.payroll_unpaid_leave). The
// database refuses a write to a flag in an approved payroll month (ACB12, migration 00073).

import (
	"context"
	"encoding/base64"
	"encoding/json"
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
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const (
	manageFlags = "attendance.manage"
	// flagSpanDays is the most days one listing brings up to date (the shift reader's limit).
	flagSpanDays = 62
)

// storedFlag is a row of attendance_flags.
type storedFlag struct {
	id     openapi_types.UUID
	kind   api.AttendanceFlagKind
	status api.AttendanceFlagStatus
	worked int
}

// storedFlags reads an employee's flags between two dates, by day (the caller's policies apply).
func storedFlags(ctx context.Context, tx db.Tx, employee openapi_types.UUID, from, to time.Time) (map[string]storedFlag, error) {
	rows, err := tx.Query(ctx, `SELECT id, work_date, kind, status, worked_minutes FROM attendance_flags
		WHERE employee_id = $1 AND work_date BETWEEN $2 AND $3`, employee, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]storedFlag{}
	for rows.Next() {
		var f storedFlag
		var d time.Time
		var kind, status string
		if err := rows.Scan(&f.id, &d, &kind, &status, &f.worked); err != nil {
			return nil, err
		}
		f.kind, f.status = api.AttendanceFlagKind(kind), api.AttendanceFlagStatus(status)
		out[d.Format(time.DateOnly)] = f
	}
	return out, rows.Err()
}

// dayFlagOf is a day's flag: HR's decision while the day is still flagged (a confirmation
// always, as it is loss of pay), the open flag kept for the day, or the rules' flag not yet in
// HR's queue (no ID).
func dayFlagOf(f storedFlag, ok bool, want flagWant, wanted bool) *api.DayFlag {
	switch {
	case ok && f.status == api.AttendanceFlagStatusConfirmedLop:
		return &api.DayFlag{Id: &f.id, Kind: f.kind, Status: f.status}
	case ok && wanted && (f.status != api.AttendanceFlagStatusOpen || f.kind == want.kind):
		return &api.DayFlag{Id: &f.id, Kind: f.kind, Status: f.status}
	case wanted:
		return &api.DayFlag{Kind: want.kind, Status: api.AttendanceFlagStatusOpen}
	}
	return nil
}

// closedThrough is the last day of the latest approved payroll month (the attendance area's
// closed period, IMP-152); nil when none. Flags up to it are frozen.
func closedThrough(ctx context.Context, tx db.Tx) (*time.Time, error) {
	var d *time.Time
	err := tx.QueryRow(ctx, `SELECT app.policy_closed_through('attendance')`).Scan(&d)
	return d, err
}

func frozen(d time.Time, closed *time.Time) bool { return closed != nil && !d.After(*closed) }

// syncFlags brings the open flags of the employees the caller's attendance.manage grant covers
// (or one of them) up to date for from..to: a flag the rules no longer give, or give otherwise, is
// removed, and a new one is added open. Decided flags and days in an approved payroll month are
// left as they are.
func syncFlags(ctx context.Context, tx db.Tx, b db.Binding, from, to time.Time, closed *time.Time, only *openapi_types.UUID) error {
	ctx = withMemo(ctx)
	q := `SELECT e.id FROM employees e WHERE app.bound_user_covers_employee('attendance.manage', e.id)
		AND e.joining_date <= $1 AND (e.exit_date IS NULL OR e.exit_date >= $2)`
	args := []any{to, from}
	if only != nil {
		q += ` AND e.id = $3`
		args = append(args, *only)
	}
	rows, err := tx.Query(ctx, q+` ORDER BY e.id`, args...)
	if err != nil {
		return err
	}
	var people []openapi_types.UUID
	for rows.Next() {
		var id openapi_types.UUID
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		people = append(people, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	var months []time.Time
	for m := time.Date(from.Year(), from.Month(), 1, 0, 0, 0, 0, time.UTC); !m.After(to); m = m.AddDate(0, 1, 0) {
		months = append(months, m)
	}
	// Everyone's days and flags, read at once for the loop below (prefetch.go); the loop writes
	// only attendance_flags, and only the flags of the employee it is on.
	if err := prefetch(ctx, tx, people, months, true, from, to); err != nil {
		return err
	}
	for _, emp := range people {
		wants := map[string]flagWant{}
		for _, m := range months {
			_, w, err := monthDays(ctx, tx, emp, m, false)
			if err != nil {
				return err
			}
			for k, v := range w {
				wants[k] = v
			}
		}
		stored, err := readStoredFlags(ctx, tx, emp, from, to)
		if err != nil {
			return err
		}
		// Z-32f (D-22b (4), IMP-308): in a month whose payroll is approved, open flags are still raised,
		// removed and decided (the next monthly run charges a confirmed day); decided ones are final.
		for k, f := range stored {
			d, _ := time.Parse(time.DateOnly, k)
			// Z-32e (KL-127, IMP-307): a dismissed flag whose day now qualifies as the other kind is
			// raised again, open, as that kind (HR dismissed the question asked, not the new one);
			// the database audits it (attendance_flag.reraised). Any other decided flag stays, and so
			// does every decided flag of an approved month.
			if f.status == api.AttendanceFlagStatusDismissed {
				if w, ok := wants[k]; ok && w.kind != f.kind && !frozen(d, closed) {
					if _, err := tx.Exec(ctx, `UPDATE attendance_flags SET kind = $2, worked_minutes = $3, status = 'open', decided_by = NULL,
						decided_at = NULL, reason = NULL WHERE id = $1 AND status = 'dismissed'`, f.id, string(w.kind), w.worked); err != nil {
						return err
					}
				}
				continue
			}
			if f.status != api.AttendanceFlagStatusOpen {
				continue
			}
			if w, ok := wants[k]; ok && w.kind == f.kind && w.worked == f.worked {
				continue
			}
			if _, err := tx.Exec(ctx, `DELETE FROM attendance_flags WHERE id = $1 AND status = 'open'`, f.id); err != nil {
				return err
			}
			delete(stored, k)
		}
		for k, w := range wants {
			d, _ := time.Parse(time.DateOnly, k)
			if _, ok := stored[k]; ok || d.Before(from) || d.After(to) {
				continue
			}
			if _, err := tx.Exec(ctx, `INSERT INTO attendance_flags (tenant_id, employee_id, work_date, kind, worked_minutes) VALUES ($1, $2, $3, $4, $5)
				ON CONFLICT (tenant_id, employee_id, work_date) DO NOTHING`, b.TenantID, emp, d, string(w.kind), w.worked); err != nil {
				return err
			}
		}
	}
	return nil
}

const flagCols = `f.id, e.id, e.employee_code, ` + displayName + `, f.work_date, f.kind, f.worked_minutes, f.status,
	(SELECT u.display_name FROM users u WHERE u.id = f.decided_by), f.decided_at, f.reason`

const flagFrom = ` FROM attendance_flags f JOIN employees e ON e.tenant_id = f.tenant_id AND e.id = f.employee_id`

func scanFlag(row pgx.Row, closed *time.Time) (api.AttendanceFlag, error) {
	var f api.AttendanceFlag
	var d time.Time
	var kind, status string
	err := row.Scan(&f.Id, &f.Employee.Id, &f.Employee.EmployeeCode, &f.Employee.DisplayName, &d, &kind, &f.WorkedMinutes, &status,
		&f.DecidedBy, &f.DecidedAt, &f.Reason)
	f.WorkDate, f.Kind, f.Status, f.Frozen = openapi_types.Date{Time: d}, api.AttendanceFlagKind(kind), api.AttendanceFlagStatus(status), frozen(d, closed)
	if f.DecidedAt != nil {
		f.DecidedAt = module.Ptr(f.DecidedAt.UTC())
	}
	return f, err
}

func (h *Handlers) ListAttendanceFlags(ctx context.Context, req api.ListAttendanceFlagsRequestObject) (api.ListAttendanceFlagsResponseObject, error) {
	p := req.Params
	out := api.AttendanceFlagPage{Data: []api.AttendanceFlag{}}
	// A committing read: listing brings the open flags up to date (no CSRF token on a GET).
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, manageFlags); err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		yesterday := today.AddDate(0, 0, -1)
		from, to := time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, -1, 0), yesterday
		if p.From != nil {
			from = p.From.Time
		}
		if p.To != nil {
			to = p.To.Time
		}
		if to.Before(from) {
			return module.Invalid("/to", "invalid", "The end date comes on or after the start date.")
		}
		if to.Sub(from) > flagSpanDays*24*time.Hour {
			return module.Invalid("/from", "out_of_range", fmt.Sprintf("Ask for at most %d days at a time.", flagSpanDays))
		}
		closed, err := closedThrough(ctx, tx)
		if err != nil {
			return err
		}
		out.ClosedThrough = nil
		if closed != nil {
			out.ClosedThrough = &openapi_types.Date{Time: *closed}
		}
		// Only past days are flagged.
		if last := min(to.Unix(), yesterday.Unix()); last >= from.Unix() {
			if err := syncFlags(ctx, tx, b, from, time.Unix(last, 0).UTC(), closed, p.EmployeeId); err != nil {
				return err
			}
		}
		where := []string{"app.bound_user_covers_employee('attendance.manage', f.employee_id)", "f.work_date BETWEEN $1 AND $2"}
		args := []any{from, to}
		if p.Status != nil {
			args = append(args, string(*p.Status))
			where = append(where, fmt.Sprintf("f.status = $%d", len(args)))
		}
		if p.Kind != nil {
			args = append(args, string(*p.Kind))
			where = append(where, fmt.Sprintf("f.kind = $%d", len(args)))
		}
		if p.EmployeeId != nil {
			args = append(args, *p.EmployeeId)
			where = append(where, fmt.Sprintf("f.employee_id = $%d", len(args)))
		}
		cur, err := decodeCursor(p.Cursor)
		if err != nil {
			return err
		}
		if cur != nil {
			args = append(args, cur.D, cur.I)
			where = append(where, fmt.Sprintf("(f.work_date, f.id) < ($%d::date, $%d::uuid)", len(args)-1, len(args)))
		}
		limit := limitOf(p.Limit)
		args = append(args, limit+1)
		rows, err := tx.Query(ctx, `SELECT `+flagCols+flagFrom+` WHERE `+strings.Join(where, " AND ")+
			fmt.Sprintf(` ORDER BY f.work_date DESC, f.id DESC LIMIT $%d`, len(args)), args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			f, err := scanFlag(rows, closed)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, f)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		out.Page.Limit = limit
		if len(out.Data) > limit {
			last := out.Data[limit-1]
			out.Data = out.Data[:limit]
			b, _ := json.Marshal(cursor{D: last.WorkDate.Format(time.DateOnly), I: last.Id.String()})
			out.Page.NextCursor = module.Ptr(base64.RawURLEncoding.EncodeToString(b))
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListAttendanceFlags200JSONResponse{Body: out}, nil
}

func (h *Handlers) DecideAttendanceFlag(ctx context.Context, req api.DecideAttendanceFlagRequestObject) (api.DecideAttendanceFlagResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	in := req.Body
	var out api.AttendanceFlag
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, manageFlags); err != nil {
			return err
		}
		status := map[api.AttendanceFlagDecisionDecision]api.AttendanceFlagStatus{
			api.ConfirmLop: api.AttendanceFlagStatusConfirmedLop, api.Dismiss: api.AttendanceFlagStatusDismissed}[in.Decision]
		if status == "" {
			return module.Invalid("/decision", "invalid", "Choose confirm_lop or dismiss.")
		}
		reason := strings.TrimSpace(in.Reason)
		if n := len([]rune(reason)); n < 3 || n > 500 {
			return module.Invalid("/reason", "invalid", "Give a reason of 3 to 500 characters.")
		}
		var emp openapi_types.UUID
		var day time.Time
		var kind string
		var own bool
		err := tx.QueryRow(ctx, `SELECT employee_id, work_date, kind, app.bound_user_is_employee(employee_id) FROM attendance_flags
			WHERE id = $1 AND app.bound_user_covers_employee('attendance.manage', employee_id)`, req.FlagId).Scan(&emp, &day, &kind, &own)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if own {
			// Nobody decides their own flag.
			return module.Refuse(httpx.Forbidden())
		}
		if _, err := tx.Exec(ctx, `SELECT 1 FROM attendance_flags WHERE id = $1 FOR NO KEY UPDATE`, req.FlagId); err != nil {
			return err
		}
		closed, err := closedThrough(ctx, tx)
		if err != nil {
			return err
		}
		// Z-32f (D-22b (4), IMP-308): an open flag of an approved month is decided once, late; a
		// decided one there is final.
		if frozen(day, closed) {
			var current string
			if err := tx.QueryRow(ctx, `SELECT status FROM attendance_flags WHERE id = $1`, req.FlagId).Scan(&current); err != nil {
				return err
			}
			if current != string(api.AttendanceFlagStatusOpen) {
				return module.Conflict("period_closed", "The payroll for this month is approved: its decided flags can no longer change")
			}
		}
		if status == api.AttendanceFlagStatusConfirmedLop {
			// The day as it stands now: leave, work from home or a correction since it was flagged.
			_, wants, err := monthDays(ctx, tx, emp, time.Date(day.Year(), day.Month(), 1, 0, 0, 0, 0, time.UTC), false)
			if err != nil {
				return err
			}
			if w, ok := wants[day.Format(time.DateOnly)]; !ok || string(w.kind) != kind {
				return module.Conflict("flag_outdated", "This day has changed since it was flagged (leave, work from home or a correction). Reload the list.")
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE attendance_flags SET status = $2, decided_by = app.current_user_id(), decided_at = now(), reason = $3 WHERE id = $1`,
			req.FlagId, string(status), reason); err != nil {
			return err
		}
		// KL-128: the employee is told, with the day and never the reason.
		notice := map[api.AttendanceFlagStatus]string{
			api.AttendanceFlagStatusConfirmedLop: "attendance.flag_confirmed", api.AttendanceFlagStatusDismissed: "attendance.flag_dismissed"}[status]
		if err := module.Notify(ctx, tx, module.Notice{Type: notice, Employees: []string{emp.String()},
			Params: map[string]string{"date": module.DateTitle(day)}, Email: true}); err != nil {
			return err
		}
		if out, err = scanFlag(tx.QueryRow(ctx, `SELECT `+flagCols+flagFrom+` WHERE f.id = $1`, req.FlagId), closed); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "attendance.flag_decided", "attendance_flag", req.FlagId.String(),
			map[string]string{"decision": string(in.Decision), "day": day.Format(time.DateOnly), "kind": kind})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.DecideAttendanceFlag200JSONResponse{Body: out}, nil
}
