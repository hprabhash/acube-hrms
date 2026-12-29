package attendance

// The per-employee inputs of monthDays, read for every employee of a list at once (the flag and
// overtime lists; 2026-12-25 baseline follow-up). Each kind is one query for all employees: plain
// tables with employee_id = ANY($1), and the definer readers called once per employee and month
// with the very arguments monthDays gives them (unnest ... LATERAL), so the functions, row-level
// security and the definer rules still decide what is visible. The result lives in the request's
// memo only (memo.go): it is read inside the request's transaction, which writes none of these
// tables after reading them, so it is exact, not a cache. monthDays uses it when it holds the
// employee and month asked for, and reads as before otherwise (the single-employee endpoints).

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// monthsCompared is nil outside the tests (export_test.go): there, an employee's month read for
// HR is also read through a batch, in the same transaction, to prove both give the same month.
var monthsCompared func(ctx context.Context, tx db.Tx, emp openapi_types.UUID, first time.Time) error

type empMonth struct {
	emp   openapi_types.UUID
	first time.Time
}

// shiftRow is a row of app.employee_shift_days: the day's shift (nil without one) and its cap
// (nil when the state rules give none).
type shiftRow struct {
	shift *dayShift
	cap   *int
}

type correctionRow struct {
	day, in, out time.Time
	status       string
}

type leaveRow struct {
	start, end time.Time
	startHalf  string
	endHalf    string
	name       string
}

type employment struct {
	joined time.Time
	exited *time.Time
}

// batch is what prefetch read. from..to are the months' first and last days; holidays run to
// holidaysTo (the later of to and today, for the missed check-out's working days).
type batch struct {
	months      map[empMonth]bool
	from, to    time.Time
	holidaysTo  time.Time
	holidays    map[openapi_types.UUID]map[string]string
	shifts      map[empMonth]map[string]shiftRow
	punches     map[openapi_types.UUID]map[string][]api.Punch
	employed    map[openapi_types.UUID]employment
	corrections map[openapi_types.UUID][]correctionRow
	leaves      map[empMonth][]leaveRow
	wfh         map[empMonth][][2]time.Time
	onDuty      map[empMonth][]onDutyRange
	flags       map[openapi_types.UUID]map[string]storedFlag
	flagsFrom   time.Time
	flagsTo     time.Time
	hasFlags    bool
}

func (b *batch) has(emp openapi_types.UUID, first, last time.Time) bool {
	return b != nil && b.months[empMonth{emp, first}] && last.Equal(first.AddDate(0, 1, -1))
}

func batchOf(ctx context.Context) *batch {
	if m := memoOf(ctx); m != nil {
		return m.batch
	}
	return nil
}

// businessDay is leave.BusinessDate, read once per request when there is a memo (now() and the
// company's time zone do not change within the transaction).
func businessDay(ctx context.Context, tx db.Tx) (time.Time, error) {
	m := memoOf(ctx)
	if m != nil && m.today != nil {
		return *m.today, nil
	}
	d, err := leave.BusinessDate(ctx, tx)
	if err == nil && m != nil {
		m.today = &d
	}
	return d, err
}

// calendarOf is leave.ReadCalendar, from the batch when it holds the employee and the dates.
func calendarOf(ctx context.Context, tx db.Tx, emp openapi_types.UUID, start, end time.Time) (leave.Calendar, error) {
	m := memoOf(ctx)
	if b := batchOf(ctx); b != nil && m.offs != nil && b.holidays[emp] != nil && !start.Before(b.from) && !end.After(b.holidaysTo) {
		return leave.Calendar{Off: m.offs, Holidays: b.holidays[emp]}, nil
	}
	return leave.ReadCalendar(ctx, tx, emp, start, end)
}

// prefetch reads, for each employee and each month (its first day), what monthDays reads, and
// keeps it in ctx's memo (no-op without a memo). withFlags also reads the stored flags of
// flagsFrom..flagsTo. An employee the caller may not read gets no rows, as before.
func prefetch(ctx context.Context, tx db.Tx, emps []openapi_types.UUID, months []time.Time, withFlags bool, flagsFrom, flagsTo time.Time) error {
	m := memoOf(ctx)
	if m == nil || len(emps) == 0 || len(months) == 0 {
		return nil
	}
	firsts := make([]time.Time, len(months))
	lasts := make([]time.Time, len(months))
	for i, f := range months {
		firsts[i], lasts[i] = f, f.AddDate(0, 1, -1)
	}
	today, err := businessDay(ctx, tx)
	if err != nil {
		return err
	}
	var offs []int16
	if err := tx.QueryRow(ctx, `SELECT weekly_off_days FROM leave_settings`).Scan(&offs); err != nil {
		return err
	}
	off := map[time.Weekday]bool{}
	for _, d := range offs {
		off[time.Weekday(d%7)] = true
	}
	b := &batch{months: map[empMonth]bool{}, from: firsts[0], to: lasts[len(lasts)-1],
		holidays: map[openapi_types.UUID]map[string]string{}, shifts: map[empMonth]map[string]shiftRow{},
		punches: map[openapi_types.UUID]map[string][]api.Punch{}, employed: map[openapi_types.UUID]employment{},
		corrections: map[openapi_types.UUID][]correctionRow{}, leaves: map[empMonth][]leaveRow{}, wfh: map[empMonth][][2]time.Time{},
		onDuty: map[empMonth][]onDutyRange{}}
	for _, f := range firsts[1:] {
		b.from = minTime(b.from, f)
	}
	for _, l := range lasts {
		b.to = maxTime(b.to, l)
	}
	b.holidaysTo = maxTime(b.to, today)
	for _, e := range emps {
		b.holidays[e] = map[string]string{}
		b.punches[e] = map[string][]api.Punch{}
		for _, f := range firsts {
			k := empMonth{e, f}
			b.months[k] = true
			b.shifts[k] = map[string]shiftRow{}
		}
	}
	ok, err := b.read(ctx, tx, emps, firsts, lasts)
	if err != nil || !ok {
		return err
	}
	if withFlags {
		b.flags, b.flagsFrom, b.flagsTo, b.hasFlags = map[openapi_types.UUID]map[string]storedFlag{}, flagsFrom, flagsTo, true
		for _, e := range emps {
			b.flags[e] = map[string]storedFlag{}
		}
		rows, err := tx.Query(ctx, `SELECT employee_id, id, work_date, kind, status, worked_minutes FROM attendance_flags
			WHERE employee_id = ANY($1) AND work_date BETWEEN $2 AND $3`, emps, flagsFrom, flagsTo)
		if err != nil {
			return err
		}
		for rows.Next() {
			var e openapi_types.UUID
			var f storedFlag
			var d time.Time
			var kind, status string
			if err := rows.Scan(&e, &f.id, &d, &kind, &status, &f.worked); err != nil {
				rows.Close()
				return nil // read as before
			}
			f.kind, f.status = api.AttendanceFlagKind(kind), api.AttendanceFlagStatus(status)
			if b.flags[e] != nil {
				b.flags[e][d.Format(time.DateOnly)] = f
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
	}
	m.offs, m.batch = off, b
	return nil
}

func minTime(a, b time.Time) time.Time {
	if b.Before(a) {
		return b
	}
	return a
}

func maxTime(a, b time.Time) time.Time {
	if b.After(a) {
		return b
	}
	return a
}

// read fills the batch. ok is false when a row does not scan as monthDays scans it (a value the
// per-employee reads would refuse): then the batch is dropped and monthDays reads as before, so it
// fails, or not, exactly as it did.
func (b *batch) read(ctx context.Context, tx db.Tx, emps []openapi_types.UUID, firsts, lasts []time.Time) (bool, error) {
	// Holidays (leave.ReadCalendar), for the branch each employee is in on each date.
	rows, err := tx.Query(ctx, `
		SELECT x.emp, h.holiday_date, h.name FROM unnest($1::uuid[]) AS x(emp)
		  CROSS JOIN holidays h
		  JOIN holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
		 WHERE c.status = 'published' AND h.holiday_date BETWEEN $2 AND $3
		   AND (c.branch_id IS NULL OR c.branch_id = (
		        SELECT p.branch_id FROM employee_positions p WHERE p.employee_id = x.emp
		           AND p.effective_from <= h.holiday_date AND (p.effective_to IS NULL OR p.effective_to > h.holiday_date)
		         ORDER BY p.effective_from DESC LIMIT 1))`, emps, b.from, b.holidaysTo)
	if err != nil {
		return false, err
	}
	for rows.Next() {
		var e openapi_types.UUID
		var d time.Time
		var n string
		if err := rows.Scan(&e, &d, &n); err != nil {
			rows.Close()
			return false, nil
		}
		b.holidays[e][d.Format(time.DateOnly)] = n
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return false, err
	}
	// Each day's shift (readShiftDays) and cap (overtimeWeeks), per employee and month. A day's row
	// depends on its date alone, not on the range asked for, so when the months span at most the 63
	// days app.employee_shift_days answers, one call per employee covers them all and each day goes
	// to its own month (2026-12-26 follow-up); otherwise one call per employee and month, as before.
	byMonth := map[string]time.Time{}
	for _, f := range firsts {
		byMonth[f.Format("2006-01")] = f
	}
	if span := int(b.to.Sub(b.from).Hours()/24 + 0.5); span <= 62 {
		rows, err = tx.Query(ctx, `SELECT x.emp, NULL::date, s.work_date, s.shift_id, s.name, s.kind, (extract(epoch FROM s.start_time) / 60)::int,
		(extract(epoch FROM s.end_time) / 60)::int, s.break_minutes, s.weekdays::int[], (extract(epoch FROM s.core_start) / 60)::int, s.net_minutes,
		s.from_assignment, s.daily_cap_minutes, s.cap_source
		FROM unnest($1::uuid[]) AS x(emp) CROSS JOIN LATERAL app.employee_shift_days(x.emp, $2, $3) s`, emps, b.from, b.to)
	} else {
		rows, err = tx.Query(ctx, `SELECT x.emp, m.first_day, s.work_date, s.shift_id, s.name, s.kind, (extract(epoch FROM s.start_time) / 60)::int,
		(extract(epoch FROM s.end_time) / 60)::int, s.break_minutes, s.weekdays::int[], (extract(epoch FROM s.core_start) / 60)::int, s.net_minutes,
		s.from_assignment, s.daily_cap_minutes, s.cap_source
		FROM unnest($1::uuid[]) AS x(emp) CROSS JOIN unnest($2::date[], $3::date[]) AS m(first_day, last_day)
		CROSS JOIN LATERAL app.employee_shift_days(x.emp, m.first_day, m.last_day) s`, emps, firsts, lasts)
	}
	if err != nil {
		return false, err
	}
	for rows.Next() {
		var e openapi_types.UUID
		var f *time.Time
		var d time.Time
		var id *openapi_types.UUID
		var name, kind, capSource *string
		var start, end, brk, net, capMinutes *int
		var fromAssignment *bool
		s := &dayShift{}
		if err := rows.Scan(&e, &f, &d, &id, &name, &kind, &start, &end, &brk, &s.weekdays, &s.coreStart, &net,
			&fromAssignment, &capMinutes, &capSource); err != nil {
			rows.Close()
			return false, nil
		}
		r := shiftRow{cap: capMinutes}
		if id != nil {
			if name == nil || kind == nil || start == nil || end == nil || brk == nil || fromAssignment == nil ||
				capMinutes == nil || capSource == nil {
				rows.Close()
				return false, nil
			}
			s.id, s.name, s.kind, s.start, s.end, s.breakMinutes = *id, *name, *kind, *start, *end, *brk
			s.fromAssignment, s.capMinutes, s.capSource = *fromAssignment, *capMinutes, *capSource
			if net != nil {
				s.net = *net
			} else {
				s.net = span(s.start, s.end) - s.breakMinutes
			}
			r.shift = s
		}
		first, ok := byMonth[d.Format("2006-01")]
		if f != nil {
			first, ok = *f, true
		}
		if m := b.shifts[empMonth{e, first}]; ok && m != nil {
			m[d.Format(time.DateOnly)] = r
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return false, err
	}
	// Punches (readPunches), in each employee's order.
	rows, err = tx.Query(ctx, `SELECT employee_id, id, work_date, punched_at, direction, source, location, distance_metres FROM attendance_punches
		WHERE employee_id = ANY($1) AND work_date BETWEEN $2 AND $3 ORDER BY employee_id, punched_at, id`, emps, b.from, b.to)
	if err != nil {
		return false, err
	}
	for rows.Next() {
		var e openapi_types.UUID
		var p api.Punch
		var d time.Time
		var dir, src string
		var loc *string
		if err := rows.Scan(&e, &p.Id, &d, &p.PunchedAt, &dir, &src, &loc, &p.DistanceMetres); err != nil {
			rows.Close()
			return false, nil
		}
		if loc != nil {
			p.Location = (*api.PunchLocation)(loc)
		}
		p.Direction, p.Source, p.PunchedAt = api.PunchDirection(dir), api.PunchSource(src), p.PunchedAt.UTC()
		if m := b.punches[e]; m != nil {
			k := d.Format(time.DateOnly)
			m[k] = append(m[k], p)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return false, err
	}
	// Employment dates; an employee without a row reads as before (404).
	rows, err = tx.Query(ctx, `SELECT id, joining_date, exit_date FROM employees WHERE id = ANY($1)`, emps)
	if err != nil {
		return false, err
	}
	for rows.Next() {
		var e openapi_types.UUID
		var w employment
		if err := rows.Scan(&e, &w.joined, &w.exited); err != nil {
			rows.Close()
			return false, nil
		}
		b.employed[e] = w
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return false, err
	}
	// Corrections waiting or approved, in each employee's order of creation.
	rows, err = tx.Query(ctx, `SELECT c.employee_id, c.work_date, c.status, (c.work_date + c.check_in) AT TIME ZONE t.timezone,
		(c.work_date + c.check_out + CASE WHEN c.check_out_next_day THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE t.timezone
		FROM attendance_corrections c JOIN tenants t ON t.id = c.tenant_id
		WHERE c.employee_id = ANY($1) AND c.work_date BETWEEN $2 AND $3 AND c.status IN ('pending', 'approved') ORDER BY c.employee_id, c.created_at, c.id`,
		emps, b.from, b.to)
	if err != nil {
		return false, err
	}
	for rows.Next() {
		var e openapi_types.UUID
		var c correctionRow
		if err := rows.Scan(&e, &c.day, &c.status, &c.in, &c.out); err != nil {
			rows.Close()
			return false, nil
		}
		b.corrections[e] = append(b.corrections[e], c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return false, err
	}
	// Leave and work from home through their definer readers, called as monthDays calls them, rows
	// in the order each call gives them.
	rows, err = tx.Query(ctx, `SELECT x.emp, m.first_day, l.start_date, l.end_date, l.start_half, l.end_half, l.name
		FROM unnest($1::uuid[]) AS x(emp) CROSS JOIN unnest($2::date[], $3::date[]) AS m(first_day, last_day)
		CROSS JOIN LATERAL app.attendance_leave_days(x.emp, m.first_day, m.last_day) WITH ORDINALITY AS l(start_date, end_date, start_half, end_half, name, n)
		ORDER BY x.emp, m.first_day, l.n`, emps, firsts, lasts)
	if err != nil {
		return false, err
	}
	for rows.Next() {
		var e openapi_types.UUID
		var f time.Time
		var l leaveRow
		if err := rows.Scan(&e, &f, &l.start, &l.end, &l.startHalf, &l.endHalf, &l.name); err != nil {
			rows.Close()
			return false, nil
		}
		k := empMonth{e, f}
		b.leaves[k] = append(b.leaves[k], l)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return false, err
	}
	// Work from home: one call per employee over all the months, each range kept for every month it
	// overlaps, which is what a call for that month answers. monthDays only marks the days of
	// the ranges (the requests do not overlap), so the order of the ranges does not matter.
	rows, err = tx.Query(ctx, `SELECT x.emp, w.start_date, w.end_date
		FROM unnest($1::uuid[]) AS x(emp) CROSS JOIN LATERAL app.attendance_wfh_days(x.emp, $2, $3) WITH ORDINALITY AS w(start_date, end_date, n)
		ORDER BY x.emp, w.n`, emps, b.from, b.to)
	if err != nil {
		return false, err
	}
	for rows.Next() {
		var e openapi_types.UUID
		var s, en time.Time
		if err := rows.Scan(&e, &s, &en); err != nil {
			rows.Close()
			return false, nil
		}
		for i, f := range firsts {
			if !s.After(lasts[i]) && !en.Before(f) {
				k := empMonth{e, f}
				b.wfh[k] = append(b.wfh[k], [2]time.Time{s, en})
			}
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return false, err
	}
	// On duty (UX-A-034), the same way: one call per employee over all the months.
	rows, err = tx.Query(ctx, `SELECT x.emp, `+onDutyDayCols+`
		FROM unnest($1::uuid[]) AS x(emp) CROSS JOIN LATERAL app.attendance_on_duty_days(x.emp, $2, $3) WITH ORDINALITY AS o(start_date, end_date, from_time, to_time, place, n)
		ORDER BY x.emp, o.n`, emps, b.from, b.to)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	for rows.Next() {
		var e openapi_types.UUID
		var r onDutyRange
		if err := rows.Scan(&e, &r.start, &r.end, &r.from, &r.to, &r.place); err != nil {
			return false, err
		}
		for i, f := range firsts {
			if !r.start.After(lasts[i]) && !r.end.Before(f) {
				k := empMonth{e, f}
				b.onDuty[k] = append(b.onDuty[k], r)
			}
		}
	}
	return true, rows.Err()
}

// onDutyRange is an approved on-duty request (UX-A-034): whole days, or part of one day from..to.
type onDutyRange struct {
	start, end time.Time
	from, to   *string
	place      string
}

const onDutyDayCols = `o.start_date, o.end_date, to_char(o.from_time, 'HH24:MI'), to_char(o.to_time, 'HH24:MI'), o.place`

// readOnDutyDays is the employee's approved on-duty requests overlapping from..to.
func readOnDutyDays(ctx context.Context, tx db.Tx, emp openapi_types.UUID, from, to time.Time) ([]onDutyRange, error) {
	if b := batchOf(ctx); b.has(emp, from, to) {
		return b.onDuty[empMonth{emp, from}], nil
	}
	rows, err := tx.Query(ctx, `SELECT `+onDutyDayCols+` FROM app.attendance_on_duty_days($1, $2, $3) o`, emp, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []onDutyRange
	for rows.Next() {
		var r onDutyRange
		if err := rows.Scan(&r.start, &r.end, &r.from, &r.to, &r.place); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// employmentOf is the employee's joining and exit dates (404 when the caller may not see them).
func employmentOf(ctx context.Context, tx db.Tx, emp openapi_types.UUID) (employment, error) {
	if b := batchOf(ctx); b != nil {
		if w, ok := b.employed[emp]; ok {
			return w, nil
		}
	}
	var w employment
	if err := tx.QueryRow(ctx, `SELECT joining_date, exit_date FROM employees WHERE id = $1`, emp).Scan(&w.joined, &w.exited); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return w, module.NotFound()
		}
		return w, err
	}
	return w, nil
}

// readCorrections is the employee's pending and approved corrections of from..to in the order
// they were made. Z-32b (D-22b (7)): a night shift's check-out may fall the next day; the day
// stays the start date.
func readCorrections(ctx context.Context, tx db.Tx, emp openapi_types.UUID, from, to time.Time) ([]correctionRow, error) {
	if b := batchOf(ctx); b.has(emp, from, to) {
		var out []correctionRow
		for _, c := range b.corrections[emp] {
			if !c.day.Before(from) && !c.day.After(to) {
				out = append(out, c)
			}
		}
		return out, nil
	}
	rows, err := tx.Query(ctx, `SELECT c.work_date, c.status, (c.work_date + c.check_in) AT TIME ZONE t.timezone,
		(c.work_date + c.check_out + CASE WHEN c.check_out_next_day THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE t.timezone
		FROM attendance_corrections c JOIN tenants t ON t.id = c.tenant_id
		WHERE c.employee_id = $1 AND c.work_date BETWEEN $2 AND $3 AND c.status IN ('pending', 'approved') ORDER BY c.created_at, c.id`, emp, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []correctionRow
	for rows.Next() {
		var c correctionRow
		if err := rows.Scan(&c.day, &c.status, &c.in, &c.out); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// readLeaveDays is the employee's approved leave overlapping from..to, through a definer reader,
// so attendance readers without a leave code see leave days too.
func readLeaveDays(ctx context.Context, tx db.Tx, emp openapi_types.UUID, from, to time.Time) ([]leaveRow, error) {
	if b := batchOf(ctx); b.has(emp, from, to) {
		return b.leaves[empMonth{emp, from}], nil
	}
	rows, err := tx.Query(ctx, `SELECT start_date, end_date, start_half, end_half, name FROM app.attendance_leave_days($1, $2, $3)`, emp, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []leaveRow
	for rows.Next() {
		var l leaveRow
		if err := rows.Scan(&l.start, &l.end, &l.startHalf, &l.endHalf, &l.name); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// readWFHDays is the employee's approved work-from-home ranges overlapping from..to.
func readWFHDays(ctx context.Context, tx db.Tx, emp openapi_types.UUID, from, to time.Time) ([][2]time.Time, error) {
	if b := batchOf(ctx); b.has(emp, from, to) {
		return b.wfh[empMonth{emp, from}], nil
	}
	rows, err := tx.Query(ctx, `SELECT start_date, end_date FROM app.attendance_wfh_days($1, $2, $3)`, emp, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out [][2]time.Time
	for rows.Next() {
		var s, e time.Time
		if err := rows.Scan(&s, &e); err != nil {
			return nil, err
		}
		out = append(out, [2]time.Time{s, e})
	}
	return out, rows.Err()
}

// readStoredFlags is storedFlags, from the batch when it holds the employee and the dates.
func readStoredFlags(ctx context.Context, tx db.Tx, emp openapi_types.UUID, from, to time.Time) (map[string]storedFlag, error) {
	if b := batchOf(ctx); b != nil && b.hasFlags && b.flags[emp] != nil && from.Equal(b.flagsFrom) && to.Equal(b.flagsTo) {
		return b.flags[emp], nil
	}
	return storedFlags(ctx, tx, emp, from, to)
}

// shiftCaps is each day's daily cap of from..to (overtimeWeeks), from the batch when it holds
// every day with a cap; nil, false otherwise.
func shiftCaps(ctx context.Context, emp openapi_types.UUID, from, to time.Time) (map[string]int, bool) {
	b := batchOf(ctx)
	if b == nil {
		return nil, false
	}
	caps := map[string]int{}
	for d := from; !d.After(to); d = d.AddDate(0, 0, 1) {
		first := time.Date(d.Year(), d.Month(), 1, 0, 0, 0, 0, time.UTC)
		if !b.months[empMonth{emp, first}] {
			return nil, false
		}
		m := b.shifts[empMonth{emp, first}]
		r, ok := m[d.Format(time.DateOnly)]
		if !ok {
			// The reader gave no row for the day (the employee is not visible): read as before.
			return nil, false
		}
		if r.cap == nil {
			return nil, false // the per-employee read refuses a null cap; let it
		}
		caps[d.Format(time.DateOnly)] = *r.cap
	}
	return caps, true
}
