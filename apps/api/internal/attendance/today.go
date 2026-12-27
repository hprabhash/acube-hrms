package attendance

// Today's attendance counts for the people overview (Z-92d; owner decision D-46; KL-98): who has
// checked in on the company's today, who of them is late and who checked in or out outside the
// office, over the people the caller's attendance.view grant covers. The marks follow the day view
// (monthDays): late is the first check-in (an approved correction's, if any) after the shift's
// start, or a flexi shift's core start, plus the grace in force today, on a working day of the
// shift that is not a holiday; outside office is a punch outside the branch geofence on a day
// without approved work from home. Shifts come from app.employee_shift_days as in the day view, so
// the two cannot drift apart. Counts only. UX-A-034 (D-82): who is on duty, apart from those in the
// office, and the early departures: the last punch a check-out (an approved correction's, if any)
// more than the early-going minutes before the shift's end, by the day view's rule.

import (
	"context"
	"net/http"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetAttendanceTodayResponse(w http.ResponseWriter) error { return x.Write(w) }

func (h *Handlers) GetAttendanceToday(ctx context.Context, req api.GetAttendanceTodayRequestObject) (api.GetAttendanceTodayResponseObject, error) {
	var out api.AttendanceToday
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		ok, err := db.HasPermission(ctx, tx, "attendance.view")
		if err != nil {
			return err
		}
		if !ok {
			return module.Refuse(httpx.Forbidden())
		}
		zone, err := companyZone(ctx, tx)
		if err != nil {
			return err
		}
		now := time.Now().In(zone)
		today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
		out.Date = openapi_types.Date{Time: today}
		rules, err := attendanceRules(ctx, tx)
		if err != nil {
			return err
		}
		grace, early := rules.on(today).grace, rules.on(today).early
		inOffice, earlyOut := 0, 0
		rows, err := tx.Query(ctx, `WITH people AS (
			SELECT x.employee_id, min(x.punched_at) FILTER (WHERE x.direction = 'in') AS first_in, coalesce(bool_or(x.location = 'outside'), false) AS outside,
			       (array_agg(x.punched_at ORDER BY x.punched_at DESC))[1] AS last_at, (array_agg(x.direction ORDER BY x.punched_at DESC))[1] AS last_dir
			  FROM attendance_punches x
			 WHERE x.work_date = $1 AND app.bound_user_covers_employee('attendance.view', x.employee_id)
			 GROUP BY x.employee_id
			HAVING bool_or(x.direction = 'in'))
			SELECT coalesce(fix.check_in, p.first_in), p.outside,
			       EXISTS (SELECT 1 FROM app.attendance_wfh_days(p.employee_id, $1, $1)),
			       EXISTS (SELECT 1 FROM holidays hd JOIN holiday_calendars c ON c.tenant_id = hd.tenant_id AND c.id = hd.holiday_calendar_id
			                WHERE c.status = 'published' AND hd.holiday_date = $1
			                  AND (c.branch_id IS NULL OR c.branch_id = pos.branch_id)),
			       s.kind, (extract(epoch FROM s.start_time) / 60)::int, (extract(epoch FROM s.core_start) / 60)::int, s.weekdays::int[],
			       (extract(epoch FROM s.end_time) / 60)::int, coalesce(fix.check_out, CASE WHEN p.last_dir = 'out' THEN p.last_at END),
			       duty.whole, (extract(epoch FROM duty.to_time) / 60)::int,
			       EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = p.employee_id AND l.status = 'approved'
			                AND l.start_date <= $1 AND l.end_date >= $1)
			  FROM people p
			  LEFT JOIN LATERAL (SELECT ep.branch_id FROM employee_positions ep WHERE ep.employee_id = p.employee_id
			                       AND ep.effective_from <= $1 AND (ep.effective_to IS NULL OR ep.effective_to > $1)
			                     ORDER BY ep.effective_from DESC LIMIT 1) pos ON true
			  LEFT JOIN LATERAL (SELECT (c.work_date + c.check_in) AT TIME ZONE t.timezone AS check_in,
			                            CASE WHEN c.check_out > c.check_in THEN (c.work_date + c.check_out) AT TIME ZONE t.timezone
			                                 ELSE (c.work_date + 1 + c.check_out) AT TIME ZONE t.timezone END AS check_out
			                       FROM attendance_corrections c JOIN tenants t ON t.id = c.tenant_id
			                      WHERE c.employee_id = p.employee_id AND c.work_date = $1 AND c.status = 'approved'
			                      ORDER BY c.created_at DESC LIMIT 1) fix ON true
			  LEFT JOIN LATERAL (SELECT d.kind, d.start_time, d.end_time, d.core_start, d.weekdays FROM app.employee_shift_days(p.employee_id, $1, $1) d
			                      WHERE d.shift_id IS NOT NULL LIMIT 1) s ON true
			  LEFT JOIN LATERAL (SELECT o.from_time IS NULL AS whole, o.to_time FROM app.attendance_on_duty_days(p.employee_id, $1, $1) o LIMIT 1) duty ON true
			 WHERE $2::uuid IS NULL OR pos.branch_id = $2`, today, req.Params.BranchId)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var firstIn *time.Time
			var outside, wfh, holiday bool
			var kind *string
			var start, core *int
			var weekdays []int
			var end, dutyTo *int
			var lastOut *time.Time
			var wholeDuty *bool
			var onLeave bool
			if err := rows.Scan(&firstIn, &outside, &wfh, &holiday, &kind, &start, &core, &weekdays, &end, &lastOut, &wholeDuty, &dutyTo, &onLeave); err != nil {
				return err
			}
			onDuty := wholeDuty != nil
			out.CheckedIn++
			if kind != nil && start != nil && firstIn != nil && !holiday {
				s := dayShift{kind: *kind, start: *start, coreStart: core, weekdays: weekdays}
				if s.works(today) && minutesInto(*firstIn, today, zone) > s.lateAfter(grace) {
					out.Late++
				}
			}
			if outside && !wfh && !onDuty {
				out.OutsideOffice++
			}
			// A whole day on duty is on duty, not in the office (app.attendance_today_on_duty counts it).
			if !wfh && !(onDuty && *wholeDuty) {
				inOffice++
			}
			// Early departures (D-82): the day view's early-leave rule on today's last check-out.
			if kind != nil && start != nil && end != nil && lastOut != nil && early > 0 && *kind != "flexi" && !holiday && !wfh && !onLeave {
				s := dayShift{kind: *kind, start: *start, end: *end, coreStart: core, weekdays: weekdays}
				covered := onDuty && (*wholeDuty || (dutyTo != nil && *dutyTo >= s.endMinute()-early))
				if s.works(today) && !covered && minutesInto(*lastOut, today, zone) < s.endMinute()-early {
					earlyOut++
				}
			}
		}
		if err := rows.Err(); err != nil {
			return err
		}
		rows.Close()
		// D-77 (UX-A-034): who works from home today and who is away on full-day leave without a
		// check-in, over everyone the grant covers and employed today, in one statement (00261).
		var wfh, away, duty int
		if err := tx.QueryRow(ctx, `SELECT p.work_from_home, p.on_leave, app.attendance_today_on_duty($1, $2) FROM app.attendance_today_parts($1, $2) p`,
			today, req.Params.BranchId).Scan(&wfh, &away, &duty); err != nil {
			return err
		}
		out.InOffice, out.WorkFromHome, out.OnLeave, out.OnDuty, out.EarlyDepartures = &inOffice, &wfh, &away, &duty, &earlyOut
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetAttendanceToday200JSONResponse{Body: out}, nil
}
