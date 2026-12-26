package attendance

// The attendance export (Z-32d; owner decisions D-08, D-22b (8); KL-93 part): a month's attendance,
// a row per person and day, for the people the caller's attendance grant covers, read as the
// attendance views read it, kept through app.record_export as a private export file of the
// caller's (kind attendance_register) and audited without its content.

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/csvfile"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const exportCode = "attendance.export"

var exportHeader = []string{"Employee code", "Employee", "Date", "Day", "Shift", "First check-in", "Last check-out", "Minutes worked",
	"Marks", "Leave", "Work from home", "Holiday", "Correction", "Flag for HR"}

var dayKindWords = map[api.AttendanceDayKind]string{
	api.AttendanceDayKindWorked: "Worked", api.AttendanceDayKindLeave: "Leave", api.AttendanceDayKindHoliday: "Holiday",
	api.AttendanceDayKindWeeklyOff: "Weekly off", api.AttendanceDayKindNoRecord: "No record", api.AttendanceDayKindUpcoming: "Upcoming",
}

var exportMarkWords = map[api.DayMark]string{
	api.DayMarkLate: "Late", api.DayMarkOverDailyLimit: "Over the daily limit", api.DayMarkEarlyLeave: "Left early",
	api.DayMarkMissedCheckOut: "Missed check-out",
}

var flagKindWords = map[api.AttendanceFlagKind]string{
	api.AttendanceFlagKindHalfDay: "Half day?", api.AttendanceFlagKindAbsent: "Absent?", api.AttendanceFlagKindMissedCheckOut: "Missed check-out?",
}

var flagStatusWords = map[api.AttendanceFlagStatus]string{
	api.AttendanceFlagStatusOpen: "open", api.AttendanceFlagStatusConfirmedLop: "confirmed as loss of pay", api.AttendanceFlagStatusDismissed: "dismissed",
}

// ExportAttendanceRegister makes a month's attendance into a private CSV export file of the caller's.
func (h *Handlers) ExportAttendanceRegister(ctx context.Context, req api.ExportAttendanceRegisterRequestObject) (api.ExportAttendanceRegisterResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	var out api.SavedReportExport
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// D-08: exporting needs its own permission, never only reading attendance; reading is
		// checked too, and only the people the read grant covers are in the file.
		if err := module.Need(ctx, tx, exportCode); err != nil {
			return err
		}
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		first, err := firstOf(ctx, tx, &req.Body.Month)
		if err != nil {
			return err
		}
		content, rows, err := attendanceRegister(ctx, tx, first, req.Body.BranchId)
		if err != nil {
			return err
		}
		params := map[string]any{"month": first.Format("2006-01")}
		if req.Body.BranchId != nil {
			params["branchId"] = req.Body.BranchId.String()
		}
		name := "attendance-" + first.Format("2006-01") + ".csv"
		outcome, m, err := exports.Record(ctx, tx, h.Store, b.TenantID, "attendance_register", name, "text/csv", content, rows, params)
		if errors.Is(err, storage.ErrUnavailable) {
			return module.Refuse(httpx.Unavailable())
		}
		if err != nil {
			return err
		}
		if err := exports.Refusal(outcome, "rows"); err != nil {
			return err
		}
		out = api.SavedReportExport{ExportId: uuid.MustParse(m.ExportID), FileId: uuid.MustParse(m.FileID), FileName: exports.SafeName(name),
			Rows: rows, ExpiresAt: m.ExpiresAt}
		details := map[string]string{"rows": strconv.Itoa(rows), "exportId": m.ExportID}
		for k, v := range params {
			details[k] = fmt.Sprint(v)
		}
		return db.RecordAuditDetails(ctx, tx, b, "attendance.register_exported", "export", m.ExportID, httpx.RequestIDFrom(ctx), details)
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportAttendanceRegister200JSONResponse{Body: out}, nil
}

// attendanceRegister lays out the month of each covered person employed in it (optionally one
// branch, by the position on the month's last day, or today for the current month).
func attendanceRegister(ctx context.Context, tx db.Tx, first time.Time, branch *openapi_types.UUID) ([]byte, int, error) {
	last := first.AddDate(0, 1, -1)
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return nil, 0, err
	}
	ref := last
	if today.Before(ref) {
		ref = today
	}
	type person struct {
		id         openapi_types.UUID
		code, name string
		joined     time.Time
		exited     *time.Time
	}
	q, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+displayName+`, e.joining_date, e.exit_date FROM employees e
		WHERE (app.bound_user_covers_employee('attendance.view', e.id) OR app.bound_user_covers_employee('attendance.manage', e.id))
		  AND e.joining_date <= $1 AND (e.exit_date IS NULL OR e.exit_date >= $2)
		  AND ($3::uuid IS NULL OR (SELECT p.branch_id FROM employee_positions p WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
		       AND p.effective_from <= $4 AND (p.effective_to IS NULL OR p.effective_to > $4) ORDER BY p.effective_from DESC LIMIT 1) = $3)
		ORDER BY e.employee_code`, last, first, branch, ref)
	if err != nil {
		return nil, 0, err
	}
	var people []person
	for q.Next() {
		var p person
		if err := q.Scan(&p.id, &p.code, &p.name, &p.joined, &p.exited); err != nil {
			q.Close()
			return nil, 0, err
		}
		people = append(people, p)
	}
	q.Close()
	if err := q.Err(); err != nil {
		return nil, 0, err
	}
	if len(people) == 0 {
		if branch != nil {
			return nil, 0, module.Invalid("/branchId", "empty", "Nobody your access covers was in this branch in that month.")
		}
		return nil, 0, module.Invalid("/month", "empty", "Nobody your access covers was employed in that month.")
	}
	zone, err := companyZone(ctx, tx)
	if err != nil {
		return nil, 0, err
	}
	clock := func(t *time.Time) string {
		if t == nil {
			return ""
		}
		return t.In(zone).Format("15:04")
	}
	rows := [][]string{}
	for _, p := range people {
		m, err := readMonth(ctx, tx, p.id, first, false)
		if err != nil {
			return nil, 0, err
		}
		for _, d := range m.Data {
			if d.Date.Before(p.joined) || (p.exited != nil && d.Date.After(*p.exited)) {
				continue
			}
			rows = append(rows, append([]string{p.code, p.name}, dayCells(d, clock)...))
		}
	}
	return csvfile.Bytes(exportHeader, rows), len(rows), nil
}

// dayCells are a day's columns from Date on, as the register and the own export write them.
func dayCells(d api.AttendanceDay, clock func(*time.Time) string) []string {
	marks := make([]string, 0, len(d.Marks))
	for _, k := range d.Marks {
		marks = append(marks, exportMarkWords[k])
	}
	shift, holiday, leaveName, correction, flag, wfh := "", "", "", "", "", ""
	if d.Shift != nil {
		shift = d.Shift.Name
	}
	if d.Holiday != nil {
		holiday = *d.Holiday
	}
	if d.Leave != nil {
		leaveName = *d.Leave
	}
	if d.WorkFromHome {
		wfh = "Yes"
	}
	if d.Correction != nil {
		correction = map[api.DayCorrection]string{api.DayCorrectionApproved: "Approved", api.DayCorrectionPending: "Pending"}[*d.Correction]
	}
	if d.Flag != nil {
		flag = flagKindWords[d.Flag.Kind] + " (" + flagStatusWords[d.Flag.Status] + ")"
	}
	return []string{d.Date.Format(time.DateOnly), dayKindWords[d.Kind], shift, clock(d.FirstIn), clock(d.LastOut),
		strconv.Itoa(d.WorkedMinutes), strings.Join(marks, "; "), leaveName, wfh, holiday, correction, flag}
}
