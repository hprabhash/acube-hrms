// Package attendance serves web check-in and check-out, a month of attendance days, and
// attendance corrections (S9; IMP-067) with no location or devices (BR-DATA-001), so a day
// shows its punches, its hours and its facts (weekly off, holiday, approved leave, work from
// home). Shifts, the grace period and late marks (recorded only) came with IMP-146; the
// half-day and "Absent?" flags for HR with IMP-156 (flags.go): never automatic, only HR's
// confirmation makes a day loss of pay (BR-ATT-001 provisional defaults). A correction goes to
// the same approver as leave (app.leave_approver) and is settled through the approvals package
// (Settle). The database enforces who reads and writes what (migrations 00025, 00068, 00073).
package attendance

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const (
	// RequestType is the approval request type of an attendance correction.
	RequestType = "attendance.correction"
)

// readCodes read others' attendance: attendance.view, or attendance.manage.
var readCodes = []string{"attendance.view", "attendance.manage"}

// Handlers serves the attendance operations.
type Handlers struct {
	module.Base
	// Store keeps the attendance exports (Z-32d; owner decision D-08).
	Store storage.Storage
}

type problem struct{ module.Problem }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string) error {
	return db.RecordAudit(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx))
}

// lock serialises one employee's punches and corrections.
func lock(ctx context.Context, tx db.Tx, employee openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('attendance:' || $1::text, 0))`, employee)
	return err
}

// ---- Punches ----

func readPunches(ctx context.Context, tx db.Tx, employee openapi_types.UUID, from, to time.Time) (map[string][]api.Punch, error) {
	if b := batchOf(ctx); b.has(employee, from, to) {
		// Every punch of the batch's dates; monthDays reads only the month's days.
		return b.punches[employee], nil
	}
	rows, err := tx.Query(ctx, `SELECT id, work_date, punched_at, direction, source, location, distance_metres FROM attendance_punches
		WHERE employee_id = $1 AND work_date BETWEEN $2 AND $3 ORDER BY punched_at, id`, employee, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]api.Punch{}
	for rows.Next() {
		var p api.Punch
		var d time.Time
		var dir, src string
		var loc *string
		if err := rows.Scan(&p.Id, &d, &p.PunchedAt, &dir, &src, &loc, &p.DistanceMetres); err != nil {
			return nil, err
		}
		if loc != nil {
			p.Location = (*api.PunchLocation)(loc)
		}
		p.Direction, p.Source, p.PunchedAt = api.PunchDirection(dir), api.PunchSource(src), p.PunchedAt.UTC()
		k := d.Format(time.DateOnly)
		out[k] = append(out[k], p)
	}
	return out, rows.Err()
}

func (h *Handlers) GetMyAttendanceToday(ctx context.Context, _ api.GetMyAttendanceTodayRequestObject) (api.GetMyAttendanceTodayResponseObject, error) {
	var out api.Today
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		// The attendance day: a night shift's punches after midnight stay on its start date (IMP-146).
		day, ps, err := currentDay(ctx, tx, me)
		if err != nil {
			return err
		}
		// Z-33a (D-22): the web asks for the position only where the branch's geofence is on.
		asked, err := locationRequested(ctx, tx)
		if err != nil {
			return err
		}
		out = api.Today{Date: openapi_types.Date{Time: day}, Punches: ps, LocationRequested: asked}
		out.CheckedIn = len(out.Punches) > 0 && out.Punches[len(out.Punches)-1].Direction == api.PunchDirectionIn
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyAttendanceToday200JSONResponse{Body: out}, nil
}

func (h *Handlers) PunchMyAttendance(ctx context.Context, req api.PunchMyAttendanceRequestObject) (api.PunchMyAttendanceResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	dir := string(req.Body.Direction)
	var p api.Punch
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if dir != "in" && dir != "out" {
			return module.Invalid("/direction", "invalid", "Choose in or out.")
		}
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if err := lock(ctx, tx, me); err != nil {
			return err
		}
		// The last punch of the current attendance day, night shifts kept on their start date (IMP-146).
		_, today, err := currentDay(ctx, tx, me)
		if err != nil {
			return err
		}
		checkedIn := len(today) > 0 && today[len(today)-1].Direction == api.PunchDirectionIn
		if dir == "in" && checkedIn {
			return module.Conflict("already_checked_in", "You are already checked in")
		}
		if dir == "out" && !checkedIn {
			return module.Conflict("not_checked_in", "Check in before checking out")
		}
		// Z-33a (D-22): inside or outside the branch geofence and the distance; never blocked, and the
		// position itself is not kept.
		where, dist, err := placePunch(ctx, tx, req.Body.Position)
		if err != nil {
			return err
		}
		var src string
		var d string
		if err := tx.QueryRow(ctx, `INSERT INTO attendance_punches (tenant_id, employee_id, direction, location, distance_metres) VALUES ($1, $2, $3, $4, $5)
			RETURNING id, punched_at, direction, source`, b.TenantID, me, dir, where, dist).Scan(&p.Id, &p.PunchedAt, &d, &src); err != nil {
			return err
		}
		p.Location, p.DistanceMetres = (*api.PunchLocation)(where), dist
		p.Direction, p.Source, p.PunchedAt = api.PunchDirection(d), api.PunchSource(src), p.PunchedAt.UTC()
		return audit(ctx, tx, b, "attendance.punched", "attendance_punch", p.Id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.PunchMyAttendance201JSONResponse{Body: p, Headers: api.PunchMyAttendance201ResponseHeaders{
		ETag: module.Ptr(module.ETag(p.PunchedAt)), Location: module.Location("/me/attendance/today")}}, nil
}

// ---- A month of days ----

var monthPattern = regexp.MustCompile(`^\d{4}-(0[1-9]|1[0-2])$`)

// firstOf is the first day of the month asked for, or of this month.
func firstOf(ctx context.Context, tx db.Tx, m *string) (time.Time, error) {
	if m == nil {
		d, err := leave.BusinessDate(ctx, tx)
		return time.Date(d.Year(), d.Month(), 1, 0, 0, 0, 0, time.UTC), err
	}
	t, err := time.Parse("2006-01", *m)
	if !monthPattern.MatchString(*m) || err != nil || t.Year() < 2000 || t.Year() > 2100 {
		return t, module.Invalid("/month", "invalid", "Give the month as YYYY-MM.")
	}
	return t, nil
}

type leaveDay struct {
	name string
	full bool
}

// flagWant is a day the rules flag for HR (IMP-156): its kind and the minutes worked.
type flagWant struct {
	kind   api.AttendanceFlagKind
	worked int
}

// readMonth is a month of days with their flags for HR. withLimit adds the over_daily_limit
// mark, for the employee's manager and attendance readers only (IMP-146).
func readMonth(ctx context.Context, tx db.Tx, employee openapi_types.UUID, first time.Time, withLimit bool) (api.AttendanceMonth, error) {
	out, wants, err := monthDays(ctx, tx, employee, first, withLimit)
	if err != nil {
		return out, err
	}
	stored, err := storedFlags(ctx, tx, employee, first, first.AddDate(0, 1, -1))
	if err != nil {
		return out, err
	}
	for i := range out.Data {
		k := out.Data[i].Date.Format(time.DateOnly)
		f, ok := stored[k]
		w, wanted := wants[k]
		out.Data[i].Flag = dayFlagOf(f, ok, w, wanted)
	}
	return out, nil
}

// correctionWindow is how many days back a correction may go: the company's attendance setting
// (KL-119; owner decision D-22b (3); IMP-388), 60 days by default.
func correctionWindow(ctx context.Context, tx db.Tx) (int, error) {
	m := memoOf(ctx)
	if m != nil && m.window != nil {
		return *m.window, nil
	}
	var days int
	err := tx.QueryRow(ctx, `SELECT correction_days FROM attendance_settings WHERE tenant_id = app.current_tenant_id()`).Scan(&days)
	if err == nil && m != nil {
		m.window = &days
	}
	return days, err
}

// monthDays is a month of days, and the days the rules flag for HR (IMP-156): past working days
// of the shift while employed, not holidays, weekly offs, leave (a half day too) or work from
// home, and without a correction waiting: no punches and no approved correction is "Absent?"
// (when on); fewer minutes worked than the threshold in force that day is a half day (unless 0).
func monthDays(ctx context.Context, tx db.Tx, employee openapi_types.UUID, first time.Time, withLimit bool) (api.AttendanceMonth, map[string]flagWant, error) {
	out := api.AttendanceMonth{Month: first.Format("2006-01"), Data: []api.AttendanceDay{}}
	// KL-119 (D-22b (3); IMP-388): the company's correction window, for the month's correctable days.
	window, err := correctionWindow(ctx, tx)
	if err != nil {
		return out, nil, err
	}
	out.CorrectionDays = window
	wants := map[string]flagWant{}
	last := first.AddDate(0, 1, -1)
	// The flag and overtime lists read these for all their employees at once (prefetch.go).
	cal, err := calendarOf(ctx, tx, employee, first, last)
	if err != nil {
		return out, nil, err
	}
	zone, err := companyZone(ctx, tx)
	if err != nil {
		return out, nil, err
	}
	shifts, err := readShiftDays(ctx, tx, employee, first, last)
	if err != nil {
		return out, nil, err
	}
	rules, err := attendanceRules(ctx, tx)
	if err != nil {
		return out, nil, err
	}
	punches, err := readPunches(ctx, tx, employee, first, last)
	if err != nil {
		return out, nil, err
	}
	work, err := employmentOf(ctx, tx, employee)
	if err != nil {
		return out, nil, err
	}
	joined, exited := work.joined, work.exited
	type fix struct {
		in, out time.Time
		pending bool
		ok      bool
	}
	fixes := map[string]*fix{}
	corrections, err := readCorrections(ctx, tx, employee, first, last)
	if err != nil {
		return out, nil, err
	}
	for _, c := range corrections {
		k := c.day.Format(time.DateOnly)
		if fixes[k] == nil {
			fixes[k] = &fix{}
		}
		if c.status == "approved" {
			fixes[k].in, fixes[k].out, fixes[k].ok = c.in, c.out, true
		} else {
			fixes[k].pending = true
		}
	}
	leaves := map[string]leaveDay{}
	leaveRows, err := readLeaveDays(ctx, tx, employee, first, last)
	if err != nil {
		return out, nil, err
	}
	for _, l := range leaveRows {
		for d := l.start; !d.After(l.end); d = d.AddDate(0, 0, 1) {
			half := (d.Equal(l.start) && l.startHalf == "second_half") || (d.Equal(l.end) && l.endHalf == "first_half")
			leaves[d.Format(time.DateOnly)] = leaveDay{name: l.name, full: !half}
		}
	}
	// Approved work from home (IMP-154, item 21): a working day counts as present.
	wfh := map[string]bool{}
	wfhRows, err := readWFHDays(ctx, tx, employee, first, last)
	if err != nil {
		return out, nil, err
	}
	for _, r := range wfhRows {
		for d := r[0]; !d.After(r[1]); d = d.AddDate(0, 0, 1) {
			wfh[d.Format(time.DateOnly)] = true
		}
	}
	// On duty (UX-A-034, D-82): an approved whole day counts as present, as work from home does; a
	// part day counts its hours as worked for the day's flags and covers a late start or an early
	// end inside them.
	onDuty := map[string]onDutyRange{}
	onDutyRows, err := readOnDutyDays(ctx, tx, employee, first, last)
	if err != nil {
		return out, nil, err
	}
	for _, r := range onDutyRows {
		for d := r.start; !d.After(r.end); d = d.AddDate(0, 0, 1) {
			onDuty[d.Format(time.DateOnly)] = r
		}
	}
	today, err := businessDay(ctx, tx)
	if err != nil {
		return out, nil, err
	}
	// Z-32a: the working days after a missed check-out run past the month, so their calendar is
	// read once, when a day needs it.
	var since *leave.Calendar
	for d := first; !d.After(last); d = d.AddDate(0, 0, 1) {
		k := d.Format(time.DateOnly)
		day := api.AttendanceDay{Date: openapi_types.Date{Time: d}, Punches: punches[k]}
		if day.Punches == nil {
			day.Punches = []api.Punch{}
		}
		var open *time.Time
		for i := range day.Punches {
			p := day.Punches[i]
			if p.Direction == api.PunchDirectionIn {
				if day.FirstIn == nil {
					day.FirstIn = module.Ptr(p.PunchedAt)
				}
				open = module.Ptr(p.PunchedAt)
			} else if open != nil {
				day.WorkedMinutes += int(p.PunchedAt.Sub(*open).Minutes())
				day.LastOut, open = module.Ptr(p.PunchedAt), nil
			}
		}
		if f := fixes[k]; f != nil {
			if f.ok {
				day.FirstIn, day.LastOut = module.Ptr(f.in.UTC()), module.Ptr(f.out.UTC())
				day.WorkedMinutes = int(f.out.Sub(f.in).Minutes())
				day.Correction = module.Ptr(api.DayCorrectionApproved)
			}
			if f.pending {
				day.Correction = module.Ptr(api.DayCorrectionPending)
			}
		}
		if n, ok := cal.Holidays[k]; ok {
			day.Holiday = module.Ptr(n)
		}
		// Z-32a (D-22b (2)): a past day whose last punch is a check-in, not replaced by an approved
		// correction, misses its check-out.
		missed := open != nil && !(fixes[k] != nil && fixes[k].ok) && d.Before(today)
		_, leaveDay := leaves[k]
		duty, dutyDay := onDuty[k]
		wholeDuty := dutyDay && duty.from == nil
		// A part day's hours, in minutes into the day.
		var dutyFrom, dutyTo int
		if dutyDay && !wholeDuty {
			dutyFrom, dutyTo = clockMinutes(*duty.from), clockMinutes(*duty.to)
		}
		day.Marks = []api.DayMark{}
		if s := shifts[k]; s != nil && s.works(d) {
			day.Shift = &api.DayShift{Id: s.id, Name: s.name, StartTime: minutesClock(s.start), EndTime: minutesClock(s.end)}
			// Late: the first check-in after the start (a flexi shift's core start) plus the grace,
			// on a working day of the shift that is not a holiday. Recorded only (BR-ATT-001).
			// On duty at the shift's start (a whole day, or a part day from then) is not late.
			dutyAtStart := wholeDuty || (dutyDay && dutyFrom <= s.lateAfter(rules.on(d).grace))
			if day.FirstIn != nil && day.Holiday == nil && !dutyAtStart && minutesInto(*day.FirstIn, d, zone) > s.lateAfter(rules.on(d).grace) {
				day.Marks = append(day.Marks, api.DayMarkLate)
				out.LateDays++
			}
			// Z-32a (D-22b (1)): early leave, the day's last check-out more than the minutes set before
			// the shift's end (a night shift's the next day). Recorded only. A flexi shift is judged
			// by its hours, so it has no early mark.
			// On duty until the shift's end (a whole day, or a part day to then) is not early.
			dutyAtEnd := wholeDuty || (dutyDay && dutyTo >= s.endMinute()-rules.on(d).early)
			if r := rules.on(d); r.early > 0 && s.kind != "flexi" && day.LastOut != nil && !missed && day.Holiday == nil && !leaveDay && !wfh[k] && !dutyAtEnd &&
				minutesInto(*day.LastOut, d, zone) < s.endMinute()-r.early {
				day.Marks = append(day.Marks, api.DayMarkEarlyLeave)
			}
		}
		if missed {
			day.Marks = append(day.Marks, api.DayMarkMissedCheckOut)
		}
		if s := shifts[k]; withLimit && s != nil && day.WorkedMinutes > s.capMinutes {
			day.Marks = append(day.Marks, api.DayMarkOverDailyLimit)
		}
		// Z-33a (D-22): a punch outside the branch geofence (or with the location refused) on a day
		// without approved work from home, for the manager and HR only.
		if withLimit && !wfh[k] && !dutyDay && slices.ContainsFunc(day.Punches, func(p api.Punch) bool { return p.Location != nil && *p.Location == api.Outside }) {
			day.Marks = append(day.Marks, api.DayMarkOutsideOffice)
		}
		l, onLeave := leaves[k]
		off := cal.Off[d.Weekday()]
		if onLeave && day.Holiday == nil && !off {
			day.Leave = module.Ptr(l.name)
		}
		day.WorkFromHome = wfh[k] && day.Holiday == nil && !off
		if dutyDay && day.Holiday == nil && !off {
			day.OnDuty = &api.AttendanceDayOnDuty{Place: duty.place, FromTime: duty.from, ToTime: duty.to}
		}
		switch {
		case len(day.Punches) > 0 || (fixes[k] != nil && fixes[k].ok):
			day.Kind = api.AttendanceDayKindWorked
		case day.WorkFromHome && !(day.Leave != nil && l.full):
			day.Kind = api.AttendanceDayKindWorked
		case day.OnDuty != nil && !(day.Leave != nil && l.full):
			day.Kind = api.AttendanceDayKindWorked
		case day.Holiday != nil:
			day.Kind = api.AttendanceDayKindHoliday
		case off:
			day.Kind = api.AttendanceDayKindWeeklyOff
		case day.Leave != nil && l.full:
			day.Kind = api.AttendanceDayKindLeave
		case !d.Before(today):
			day.Kind = api.AttendanceDayKindUpcoming
		default:
			day.Kind = api.AttendanceDayKindNoRecord
		}
		// Flags for HR (IMP-156): never automatic, only a question; a half-day leave counts as leave.
		employed := !d.Before(joined) && (exited == nil || !d.After(*exited))
		if s := shifts[k]; s != nil && s.works(d) && d.Before(today) && employed && day.Holiday == nil && !off && !onLeave && !wfh[k] && !wholeDuty &&
			!(fixes[k] != nil && fixes[k].pending) {
			r := rules.on(d)
			// A part day on duty is present for its hours: worked, and its minutes outside the
			// punched span count towards the half day.
			worked := len(day.Punches) > 0 || (fixes[k] != nil && fixes[k].ok) || dutyDay
			credited := day.WorkedMinutes
			if dutyDay {
				credited += dutyMinutesOutside(dutyFrom, dutyTo, day.FirstIn, day.LastOut, d, zone)
			}
			switch {
			// Z-32a (D-22b (2)): a missed check-out asks for a correction first; still uncorrected after
			// the working days set, it is flagged like "Absent?", never as a half day.
			case missed && worked:
				if since == nil {
					c, err := calendarOf(ctx, tx, employee, d, today)
					if err != nil {
						return out, nil, err
					}
					since = &c
				}
				if workingDaysAfter(*since, d, today) >= r.missedDays {
					wants[k] = flagWant{kind: api.AttendanceFlagKindMissedCheckOut, worked: day.WorkedMinutes}
				}
			case !worked && r.absent:
				wants[k] = flagWant{kind: api.AttendanceFlagKindAbsent}
			case worked && r.halfDay > 0 && credited < r.halfDay:
				wants[k] = flagWant{kind: api.AttendanceFlagKindHalfDay, worked: credited}
			}
		}
		out.Data = append(out.Data, day)
	}
	return out, wants, nil
}

// workingDaysAfter counts the working days after d and before today (Z-32a): neither the
// company's weekly offs nor the employee's holidays.
func workingDaysAfter(cal leave.Calendar, d, today time.Time) int {
	n := 0
	for x := d.AddDate(0, 0, 1); x.Before(today); x = x.AddDate(0, 0, 1) {
		if _, h := cal.Holidays[x.Format(time.DateOnly)]; !cal.Off[x.Weekday()] && !h {
			n++
		}
	}
	return n
}

func (h *Handlers) ListMyAttendanceDays(ctx context.Context, req api.ListMyAttendanceDaysRequestObject) (api.ListMyAttendanceDaysResponseObject, error) {
	var out api.AttendanceMonth
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		first, err := firstOf(ctx, tx, req.Params.Month)
		if err != nil {
			return err
		}
		if out, err = readMonth(ctx, tx, me, first, false); err != nil {
			return err
		}
		out.Rules, err = ownRules(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyAttendanceDays200JSONResponse{Body: out}, nil
}

// readable answers nil when the caller manages the employee, or one of readCodes covers them.
func readable(ctx context.Context, tx db.Tx, employee openapi_types.UUID) error {
	var manages bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_manages_employee($1)`, employee).Scan(&manages); err != nil {
		return err
	}
	if manages {
		return nil
	}
	return leave.CoveredEmployee(ctx, tx, readCodes, employee)
}

func (h *Handlers) ListEmployeeAttendanceDays(ctx context.Context, req api.ListEmployeeAttendanceDaysRequestObject) (api.ListEmployeeAttendanceDaysResponseObject, error) {
	var out api.AttendanceMonth
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := readable(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		first, err := firstOf(ctx, tx, req.Params.Month)
		if err != nil {
			return err
		}
		out, err = readMonth(ctx, tx, req.EmployeeId, first, true)
		if err == nil && monthsCompared != nil {
			err = monthsCompared(ctx, tx, req.EmployeeId, first)
		}
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListEmployeeAttendanceDays200JSONResponse{Body: out}, nil
}

// ---- Corrections ----

const displayName = `coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name)`

const correctionCols = `c.id, e.id, e.employee_code, ` + displayName + `, c.work_date, to_char(c.check_in, 'HH24:MI'),
	to_char(c.check_out, 'HH24:MI'), c.check_out_next_day, c.reason, c.status, c.approval_request_id, c.decision_comment, c.created_at,
	EXISTS (SELECT 1 FROM approval_steps st WHERE st.tenant_id = c.tenant_id AND st.approval_request_id = c.approval_request_id
		AND st.step_number > 1 AND st.status = 'pending'), ` + /* leave.SecondStep("c") (Z-31c) */ `cb.id, cb.name`

// correctionFrom also reads the branch (cb) of the employee's position on the company's date, for
// whoever reads the correction: none without a position today.
const correctionFrom = ` FROM attendance_corrections c JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id
	LEFT JOIN employee_positions cp ON cp.tenant_id = c.tenant_id AND cp.employee_id = c.employee_id
	     AND cp.effective_from <= (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)
	     AND (cp.effective_to IS NULL OR cp.effective_to > (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t))
	LEFT JOIN branches cb ON cb.tenant_id = cp.tenant_id AND cb.id = cp.branch_id`

func scanCorrection(row pgx.Row) (api.Correction, error) {
	var c api.Correction
	var d time.Time
	var status string
	var branchID *openapi_types.UUID
	var branchName *string
	err := row.Scan(&c.Id, &c.Employee.Id, &c.Employee.EmployeeCode, &c.Employee.DisplayName, &d, &c.CheckIn, &c.CheckOut,
		&c.CheckOutNextDay, &c.Reason, &status, &c.ApprovalRequestId, &c.DecisionComment, &c.CreatedAt, &c.SecondStep, &branchID, &branchName)
	if branchID != nil && branchName != nil {
		c.Branch = &api.Ref{Id: *branchID, Name: *branchName}
	}
	c.WorkDate, c.Status = openapi_types.Date{Time: d}, api.CorrectionStatus(status)
	return c, err
}

func readCorrection(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Correction, error) {
	c, err := scanCorrection(tx.QueryRow(ctx, `SELECT `+correctionCols+correctionFrom+` WHERE c.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return c, module.NotFound()
	}
	return c, err
}

type cursor struct {
	D string `json:"d"`
	I string `json:"i"`
}

func decodeCursor(s *string) (*cursor, error) {
	if s == nil {
		return nil, nil
	}
	b, err := base64.RawURLEncoding.DecodeString(*s)
	var c cursor
	var id openapi_types.UUID
	if err != nil || json.Unmarshal(b, &c) != nil || id.UnmarshalText([]byte(c.I)) != nil {
		return nil, module.Invalid("/cursor", "invalid", "The page cursor is not valid.")
	}
	if _, err := time.Parse(time.DateOnly, c.D); err != nil {
		return nil, module.Invalid("/cursor", "invalid", "The page cursor is not valid.")
	}
	return &c, nil
}

func limitOf(l *int) int {
	if l == nil || *l < 1 {
		return 25
	}
	return min(*l, 100)
}

// pageCorrections lists corrections newest work date first, under where (args from $1).
func pageCorrections(ctx context.Context, tx db.Tx, where []string, args []any, cur *string, lim *int) (api.CorrectionPage, error) {
	out := api.CorrectionPage{Data: []api.Correction{}}
	c, err := decodeCursor(cur)
	if err != nil {
		return out, err
	}
	if c != nil {
		args = append(args, c.D, c.I)
		where = append(where, fmt.Sprintf("(c.work_date, c.id) < ($%d::date, $%d::uuid)", len(args)-1, len(args)))
	}
	limit := limitOf(lim)
	args = append(args, limit+1)
	q := `SELECT ` + correctionCols + correctionFrom
	if len(where) > 0 {
		q += ` WHERE ` + strings.Join(where, " AND ")
	}
	q += fmt.Sprintf(` ORDER BY c.work_date DESC, c.id DESC LIMIT $%d`, len(args))
	rows, err := tx.Query(ctx, q, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		x, err := scanCorrection(rows)
		if err != nil {
			return out, err
		}
		out.Data = append(out.Data, x)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.Page.Limit = limit
	if len(out.Data) > limit {
		last := out.Data[limit-1]
		out.Data = out.Data[:limit]
		b, _ := json.Marshal(cursor{D: last.WorkDate.Format(time.DateOnly), I: last.Id.String()})
		out.Page.NextCursor = module.Ptr(base64.RawURLEncoding.EncodeToString(b))
	}
	return out, nil
}

func (h *Handlers) ListMyAttendanceCorrections(ctx context.Context, req api.ListMyAttendanceCorrectionsRequestObject) (api.ListMyAttendanceCorrectionsResponseObject, error) {
	var out api.CorrectionPage
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		out, err = pageCorrections(ctx, tx, []string{"c.employee_id = $1"}, []any{me}, req.Params.Cursor, req.Params.Limit)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyAttendanceCorrections200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListAttendanceCorrections(ctx context.Context, req api.ListAttendanceCorrectionsRequestObject) (api.ListAttendanceCorrectionsResponseObject, error) {
	var out api.CorrectionPage
	p := req.Params
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var where []string
		var args []any
		if p.Team != nil && *p.Team {
			// The current direct reports as a set, evaluated once (IMP-225, NFR-004; test 124).
			where = append(where, "c.employee_id IN (SELECT app.bound_user_reports())")
		} else {
			if err := leave.NeedAny(ctx, tx, readCodes); err != nil {
				return err
			}
			// An all-branch holder covers everyone: checked once; otherwise the covered employees as a set, also once (IMP-225).
			where = append(where, "((SELECT app.bound_user_all_scope('attendance.view')) OR (SELECT app.bound_user_all_scope('attendance.manage'))"+
				" OR c.employee_id IN (SELECT app.bound_user_covered_employees('attendance.view')) OR c.employee_id IN (SELECT app.bound_user_covered_employees('attendance.manage')))")
		}
		if p.Status != nil {
			args = append(args, string(*p.Status))
			where = append(where, fmt.Sprintf("c.status = $%d", len(args)))
		}
		var err error
		out, err = pageCorrections(ctx, tx, where, args, p.Cursor, p.Limit)
		if err != nil || p.Cursor != nil {
			return err
		}
		// D-70 (UX-C-031): the first page says how many rows the same list holds, counted
		// under the same filters and scope (and row-level security: the caller's company).
		var total int
		if err := tx.QueryRow(ctx, `SELECT count(*)`+correctionFrom+` WHERE `+strings.Join(where, " AND "), args...).Scan(&total); err != nil {
			return err
		}
		out.Total = &total
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListAttendanceCorrections200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetAttendanceCorrection(ctx context.Context, req api.GetAttendanceCorrectionRequestObject) (api.GetAttendanceCorrectionResponseObject, error) {
	var c api.Correction
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		c, err = readCorrection(ctx, tx, req.CorrectionId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetAttendanceCorrection200JSONResponse{Body: c}, nil
}

var clock = regexp.MustCompile(`^([01]\d|2[0-3]):([0-5]\d)$`)

// minutesOf reads an HH:MM time in 15-minute steps.
func minutesOf(s, field string) (int, error) {
	m := clock.FindStringSubmatch(s)
	if m == nil {
		return 0, module.Invalid(field, "invalid", "Give the time as HH:MM, 24-hour.")
	}
	var hh, mm int
	fmt.Sscanf(m[1]+" "+m[2], "%d %d", &hh, &mm)
	if mm%15 != 0 {
		return 0, module.Invalid(field, "invalid", "Use 15-minute steps (:00, :15, :30, :45).")
	}
	return hh*60 + mm, nil
}

func (h *Handlers) RequestAttendanceCorrection(ctx context.Context, req api.RequestAttendanceCorrectionRequestObject) (api.RequestAttendanceCorrectionResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	in := req.Body
	var c api.Correction
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		d := in.WorkDate.Time
		if d.After(today) {
			return module.Invalid("/workDate", "invalid", "A correction is for today or an earlier day.")
		}
		window, err := correctionWindow(ctx, tx)
		if err != nil {
			return err
		}
		if d.Before(today.AddDate(0, 0, -window)) {
			return module.Invalid("/workDate", "invalid", fmt.Sprintf("A correction goes back at most %d days.", window))
		}
		var joined time.Time
		if err := tx.QueryRow(ctx, `SELECT joining_date FROM employees WHERE id = $1`, me).Scan(&joined); err != nil {
			return err
		}
		if d.Before(joined) {
			return module.Invalid("/workDate", "invalid", "A correction is for a day after you joined.")
		}
		from, err := minutesOf(in.CheckIn, "/checkIn")
		if err != nil {
			return err
		}
		to, err := minutesOf(in.CheckOut, "/checkOut")
		if err != nil {
			return err
		}
		// Z-32b (D-22b (7)): a night shift's check-out the next day, before the check-in time.
		next := in.CheckOutNextDay != nil && *in.CheckOutNextDay
		if !next && to <= from {
			return module.Invalid("/checkOut", "invalid", "Check-out comes after check-in; for a night shift, give it as the next day.")
		}
		if next && to >= from {
			return module.Invalid("/checkOut", "invalid", "A check-out the next day comes before the check-in time.")
		}
		reason := strings.TrimSpace(in.Reason)
		if reason == "" || len([]rune(reason)) > 500 {
			return module.Invalid("/reason", "invalid", "Give a reason of up to 500 characters.")
		}
		if err := lock(ctx, tx, me); err != nil {
			return err
		}
		// Z-32b (D-22b (3)): never into a month whose payroll is approved.
		if err := openForCorrection(ctx, tx, d); err != nil {
			return err
		}
		var pending bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM attendance_corrections WHERE employee_id = $1 AND work_date = $2 AND status = 'pending')`, me, d).Scan(&pending); err != nil {
			return err
		}
		if pending {
			return module.Conflict("correction_pending", "A correction for this day is already waiting for a decision")
		}
		approver, err := leave.Approver(ctx, tx, me)
		if err != nil {
			return err
		}
		if approver == nil {
			return module.Conflict("no_approver", "Nobody can approve your correction yet; ask HR to set your reporting manager")
		}
		var id, apr openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT uuidv7()`).Scan(&id); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
			VALUES ($1, $2, $3, $4) RETURNING id`, b.TenantID, RequestType, id, b.UserID).Scan(&apr); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`,
			b.TenantID, apr, *approver); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO attendance_corrections (id, tenant_id, employee_id, work_date, check_in, check_out, check_out_next_day, reason, approval_request_id)
			VALUES ($1, $2, $3, $4, $5::time, $6::time, $7, $8, $9)`, id, b.TenantID, me, d, in.CheckIn, in.CheckOut, next, reason, apr); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "attendance.correction_requested", Users: []string{approver.String()}, Email: true}); err != nil {
			return err
		}
		if c, err = readCorrection(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "attendance.correction_requested", "attendance_correction", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RequestAttendanceCorrection201JSONResponse{Body: c, Headers: api.RequestAttendanceCorrection201ResponseHeaders{
		ETag: module.Ptr(module.ETag(c.CreatedAt)), Location: module.Location("/attendance/corrections/%s", c.Id)}}, nil
}

func (h *Handlers) CancelMyAttendanceCorrection(ctx context.Context, req api.CancelMyAttendanceCorrectionRequestObject) (api.CancelMyAttendanceCorrectionResponseObject, error) {
	var c api.Correction
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var status string
		var apr *openapi_types.UUID
		err = tx.QueryRow(ctx, `SELECT status, approval_request_id FROM attendance_corrections WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`,
			req.CorrectionId, me).Scan(&status, &apr)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != "pending" {
			return module.Conflict("not_cancellable", "Only a pending correction can be cancelled")
		}
		if _, err := tx.Exec(ctx, `UPDATE attendance_corrections SET status = 'cancelled' WHERE id = $1`, req.CorrectionId); err != nil {
			return err
		}
		if apr != nil {
			if _, err := tx.Exec(ctx, `UPDATE approval_requests SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'`, *apr); err != nil {
				return err
			}
		}
		if c, err = readCorrection(ctx, tx, req.CorrectionId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "attendance.correction_cancelled", "attendance_correction", c.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelMyAttendanceCorrection200JSONResponse{Body: c}, nil
}

// Lock takes the row lock on the correction behind an approval request, before the approval
// rows change: the order CancelMyAttendanceCorrection uses.
func Lock(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM attendance_corrections WHERE approval_request_id = $1 FOR NO KEY UPDATE`, approvalRequest)
	return err
}

// openForCorrection refuses a day in a month whose payroll is approved (Z-32b; D-22b (3)).
func openForCorrection(ctx context.Context, tx db.Tx, d time.Time) error {
	// UX-D-023 (D-80 (11); 00277): unless HR has unlocked the month.
	var locked bool
	if err := tx.QueryRow(ctx, `SELECT app.attendance_locked(app.current_tenant_id(), $1)`, d).Scan(&locked); err != nil {
		return err
	}
	if locked {
		return errAttendanceLocked()
	}
	return nil
}

// errAttendanceLocked is the 409 for a correction in a month whose payroll is approved, while HR
// has not unlocked it; the database guard (ACB17) answers the same.
func errAttendanceLocked() error {
	return module.Conflict("period_closed", "The payroll for this month is approved: its days can no longer be corrected unless HR unlocks the month")
}

// Settle records the approver's decision on the correction behind an approval request.
func Settle(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID, approved bool, comment *string) error {
	status := "rejected"
	if approved {
		status = "approved"
		// Z-32b (D-22b (3)): a correction asked for before the month's payroll was approved is
		// approved no longer; it may still be rejected.
		var d time.Time
		if err := tx.QueryRow(ctx, `SELECT work_date FROM attendance_corrections WHERE approval_request_id = $1`, approvalRequest).Scan(&d); err != nil {
			return err
		}
		if err := openForCorrection(ctx, tx, d); err != nil {
			return err
		}
	}
	tag, err := tx.Exec(ctx, `UPDATE attendance_corrections SET status = $2, decision_comment = $3 WHERE approval_request_id = $1 AND status = 'pending'`,
		approvalRequest, status, comment)
	if err != nil {
		return err
	}
	// The subject is locked first and still pending; anything else is an inconsistency, so the
	// decision rolls back rather than settling nothing (review CL-S9-1 #6; defensive).
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("settle attendance_corrections: %d pending rows for approval request %s", tag.RowsAffected(), approvalRequest)
	}
	return nil
}

// ownRules are the rules the caller's days are read against today (D-77, UX-C-026): the attendance
// settings in force and, when it is on, their own branch geofence's radius, never its coordinates.
func ownRules(ctx context.Context, tx db.Tx) (*api.OwnAttendanceRules, error) {
	rules, err := attendanceRules(ctx, tx)
	if err != nil {
		return nil, err
	}
	zone, err := companyZone(ctx, tx)
	if err != nil {
		return nil, err
	}
	now := time.Now().In(zone)
	r := rules.on(time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC))
	out := &api.OwnAttendanceRules{GraceMinutes: r.grace, HalfDayMinutes: r.halfDay, EarlyLeaveMinutes: r.early}
	var radius int
	err = tx.QueryRow(ctx, `SELECT radius_metres FROM app.my_geofence()`).Scan(&radius)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return nil, err
	}
	out.GeofenceRadiusMetres = &radius
	return out, nil
}

// ---- The attendance lock of an approved payroll month (UX-D-023; D-80 (11); 00277) ----

// UnlockAttendanceMonth opens an approved month's attendance for corrections, with HR's reason;
// the database checks the all-branch grant, that the month is locked, and audits it.
func (h *Handlers) UnlockAttendanceMonth(ctx context.Context, req api.UnlockAttendanceMonthRequestObject) (api.UnlockAttendanceMonthResponseObject, error) {
	reason := strings.TrimSpace(req.Body.Reason)
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if reason == "" || utf8.RuneCountInString(reason) > 300 {
			return module.Invalid("/reason", "invalid", "Give a reason of 1 to 300 characters.")
		}
		_, err := tx.Exec(ctx, `SELECT app.unlock_attendance(to_date($1, 'YYYY-MM'), $2)`, req.Period, reason)
		if db.SQLState(err) == db.StateLockState {
			return module.Conflict("not_locked", "This month's attendance is not locked: no payroll is approved for it, or it is already unlocked.")
		}
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UnlockAttendanceMonth204Response{}, nil
}

// RelockAttendanceMonth ends HR's open unlock of the month.
func (h *Handlers) RelockAttendanceMonth(ctx context.Context, req api.RelockAttendanceMonthRequestObject) (api.RelockAttendanceMonthResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		_, err := tx.Exec(ctx, `SELECT app.relock_attendance(to_date($1, 'YYYY-MM'))`, req.Period)
		if db.SQLState(err) == db.StateLockState {
			return module.Conflict("not_unlocked", "This month's attendance is not unlocked.")
		}
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RelockAttendanceMonth204Response{}, nil
}

// dutyMinutesOutside is a part day on duty's minutes (from..to, minutes into the day) outside the
// day's punched span (first check-in to last check-out), so on-duty time and punched time never
// count twice (UX-A-034).
func dutyMinutesOutside(from, to int, firstIn, lastOut *time.Time, d time.Time, zone *time.Location) int {
	total := to - from
	if firstIn == nil || lastOut == nil {
		return total
	}
	a, b := minutesInto(*firstIn, d, zone), minutesInto(*lastOut, d, zone)
	if overlap := min(to, b) - max(from, a); overlap > 0 {
		total -= overlap
	}
	return total
}
