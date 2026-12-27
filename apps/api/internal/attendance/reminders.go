package attendance

// The check-in reminder (UX-C-030; owner decision D-80 (7); Attendance.dc.html "Remind" on a team
// row): a manager tells a report who has not checked in today, on a working day of their shift,
// not on approved leave nor a holiday, in the app and by email, at most once a day.

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (x problem) VisitRemindTeamCheckInResponse(w http.ResponseWriter) error { return x.Write(w) }

func (h *Handlers) RemindTeamCheckIn(ctx context.Context, req api.RemindTeamCheckInRequestObject) (api.RemindTeamCheckInResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	var out api.ReminderResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		zone, err := companyZone(ctx, tx)
		if err != nil {
			return err
		}
		now := time.Now().In(zone)
		today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
		// The caller's own reports who have not checked in on a working day of theirs.
		var waiting []string
		if err := tx.QueryRow(ctx, `SELECT coalesce(array_agg(x::text), '{}') FROM unnest($1::uuid[]) x
			WHERE x IN (SELECT app.bound_user_reports())
			  AND EXISTS (SELECT 1 FROM app.employee_shift_days(x, $2, $2) d WHERE d.shift_id IS NOT NULL AND extract(isodow FROM d.work_date)::smallint = ANY (d.weekdays))
			  AND NOT EXISTS (SELECT 1 FROM attendance_punches p WHERE p.employee_id = x AND p.work_date = $2 AND p.direction = 'in')
			  AND NOT EXISTS (SELECT 1 FROM app.attendance_leave_days(x, $2, $2))
			  AND NOT EXISTS (SELECT 1 FROM holidays hd JOIN holiday_calendars c ON c.tenant_id = hd.tenant_id AND c.id = hd.holiday_calendar_id
			                   WHERE c.status = 'published' AND hd.holiday_date = $2
			                     AND (c.branch_id IS NULL OR c.branch_id = (SELECT ep.branch_id FROM employee_positions ep WHERE ep.employee_id = x
			                           AND ep.effective_from <= $2 AND (ep.effective_to IS NULL OR ep.effective_to > $2) ORDER BY ep.effective_from DESC LIMIT 1)))`,
			req.Body.EmployeeIds, today).Scan(&waiting); err != nil {
			return err
		}
		told, already, err := module.Remind(ctx, tx, b, module.Reminder{Kind: "check_in", Item: today.Format(time.DateOnly), Waiting: waiting,
			Notice: module.Notice{Type: "attendance.check_in_reminder"}})
		if err != nil {
			return err
		}
		out = api.ReminderResult{Reminded: told, AlreadyToday: already, NotPending: len(req.Body.EmployeeIds) - len(waiting)}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemindTeamCheckIn200JSONResponse{Body: out}, nil
}
