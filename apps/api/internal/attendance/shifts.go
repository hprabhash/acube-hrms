package attendance

// Shifts and attendance policy (IMP-146, ATT-004; BR-ATT-001 provisional defaults, decisions
// L196): the company's shifts, a branch's default shift, an employee's assignments, the late
// grace minutes, the women's night-work safeguards and consent. The database enforces who
// writes what (migration 00068): all-branch attendance.manage for shifts, settings and a
// branch's shift; attendance.manage covering the employee for assignments and consent; and the
// night rule (ACB10) in the assignment guard.

import (
	"context"
	"errors"
	"fmt"
	"slices"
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
	manageCode = "attendance.manage"

	// spreadOverMinutes is the longest a shift may span (BR-ATT-001: 12 hours in all four states).
	spreadOverMinutes = 720
	spreadSource      = "Provisional default (BR-ATT-001): a 12-hour spread-over, research 2026-12-15 item 6"

	// nightRule is shown with the safeguards: recorded, not judged.
	nightRule = "Women may work in the state's night hours only with their written consent and these safeguards in place " +
		"(OSH Code s.43; research 2026-12-15 item 18; provisional default, BR-ATT-001). Recorded, not judged."

	// stateNightSafeguards is the database's answer when the night rule refuses an assignment.
	stateNightSafeguards = "ACB10"
)

// safeguardItems are the checklist items, all of which are needed (research item 18).
var safeguardItems = []string{"transport", "gps", "verified_drivers", "guards", "cctv", "lighting", "emergency_numbers", "icc"}

// needRead answers 403 unless the caller holds attendance.view or attendance.manage.
func needRead(ctx context.Context, tx db.Tx) error {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT app.current_user_has_permission('attendance.view') OR app.current_user_has_permission('attendance.manage')`).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

// needManageAll answers 403 unless the caller holds attendance.manage for all branches.
func needManageAll(ctx context.Context, tx db.Tx) error {
	if err := module.Need(ctx, tx, manageCode); err != nil {
		return err
	}
	var all bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, manageCode).Scan(&all); err != nil {
		return err
	}
	if !all {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

func auditDetails(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string, details map[string]string) error {
	return db.RecordAuditDetails(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx), details)
}

// clockMinutes reads "HH:MM" as minutes after midnight.
func clockMinutes(s string) int {
	var h, m int
	_, _ = fmt.Sscanf(s, "%d:%d", &h, &m)
	return h*60 + m
}

// span is a shift's length from start to end; an end at or before the start crosses midnight.
func span(start, end int) int {
	return ((end-start)%1440 + 1440) % 1440
}

// ---- Shifts ----

const shiftCols = `s.id, s.name, s.kind, to_char(s.start_time, 'HH24:MI'), to_char(s.end_time, 'HH24:MI'), s.break_minutes,
	s.weekdays::int[], to_char(s.core_start, 'HH24:MI'), to_char(s.core_end, 'HH24:MI'), s.net_minutes, s.active, s.source, s.updated_at,
	coalesce((SELECT json_agg(json_build_object('id', b.id, 'name', b.name) ORDER BY b.name, b.id) FROM branches b WHERE b.default_shift_id = s.id), '[]')`

func scanShift(row pgx.Row) (api.Shift, time.Time, error) {
	var s api.Shift
	var kind string
	var net *int
	var v time.Time
	if err := row.Scan(&s.Id, &s.Name, &kind, &s.StartTime, &s.EndTime, &s.BreakMinutes, &s.Weekdays, &s.CoreStart, &s.CoreEnd,
		&net, &s.Active, &s.Source, &v, &s.Branches); err != nil {
		return s, v, err
	}
	s.Kind = api.ShiftKind(kind)
	sp := span(clockMinutes(s.StartTime), clockMinutes(s.EndTime))
	s.CrossesMidnight = clockMinutes(s.EndTime) <= clockMinutes(s.StartTime)
	if net != nil {
		s.NetMinutes = *net
	} else {
		s.NetMinutes = sp - s.BreakMinutes
	}
	s.Version = module.ETag(v)
	return s, v, nil
}

func oneShift(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Shift, time.Time, error) {
	s, v, err := scanShift(tx.QueryRow(ctx, `SELECT `+shiftCols+` FROM shifts s WHERE s.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return s, v, module.NotFound()
	}
	return s, v, err
}

func stateRules(ctx context.Context, tx db.Tx) ([]api.StateRule, error) {
	rows, err := tx.Query(ctx, `SELECT state_code, name, daily_cap_minutes, to_char(night_start, 'HH24:MI'), to_char(night_end, 'HH24:MI'), source
		FROM app.attendance_state_rules ORDER BY state_code = '*', state_code`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (api.StateRule, error) {
		var s api.StateRule
		err := r.Scan(&s.StateCode, &s.Name, &s.DailyCapMinutes, &s.NightStart, &s.NightEnd, &s.Source)
		return s, err
	})
}

// shiftShape is a shift's times, checked before it is saved.
type shiftShape struct {
	kind               string
	start, end         string
	breakMinutes       int
	weekdays           []int
	coreStart, coreEnd *string
	netMinutes         *int
	name               string
}

func (s shiftShape) worked() int {
	if s.kind == "flexi" && s.netMinutes != nil {
		return *s.netMinutes
	}
	return span(clockMinutes(s.start), clockMinutes(s.end)) - s.breakMinutes
}

// check refuses a shape the defaults do not allow: a span over the spread-over, a break as
// long as the shift, a flexi shift without core and net hours or with more net hours than its
// span, and (for a shift already in use) more hours than the strictest daily cap among its
// branches and assigned people (BR-ATT-001).
func (s shiftShape) check(ctx context.Context, tx db.Tx, id *openapi_types.UUID) error {
	if s.start == s.end {
		return module.Invalid("/endTime", "invalid", "The end must differ from the start.")
	}
	sp := span(clockMinutes(s.start), clockMinutes(s.end))
	if sp > spreadOverMinutes {
		return module.Invalid("/endTime", "spread_over", "A shift may span at most 12 hours from start to end. Source: "+spreadSource+".")
	}
	if len(s.weekdays) == 0 {
		return module.Invalid("/weekdays", "required", "Choose the days the shift works.")
	}
	switch s.kind {
	case "fixed":
		if s.coreStart != nil || s.coreEnd != nil || s.netMinutes != nil {
			return module.Invalid("/kind", "invalid", "A fixed shift has no core hours or net hours.")
		}
		if s.breakMinutes >= sp {
			return module.Invalid("/breakMinutes", "invalid", "The break must be shorter than the shift.")
		}
	case "flexi":
		if s.coreStart == nil || s.coreEnd == nil {
			return module.Invalid("/coreStart", "required", "A flexi shift needs its core hours.")
		}
		if s.netMinutes == nil {
			return module.Invalid("/netMinutes", "required", "A flexi shift needs its net hours.")
		}
		if *s.coreStart == *s.coreEnd {
			return module.Invalid("/coreEnd", "invalid", "The core hours must end after they start.")
		}
		if *s.netMinutes > sp {
			return module.Invalid("/netMinutes", "invalid", "The net hours cannot be more than the shift's span.")
		}
	default:
		return module.Invalid("/kind", "invalid", "Choose fixed or flexi.")
	}
	if id == nil {
		return nil
	}
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return err
	}
	var limit int
	var source, state string
	// The branches whose default it is, and the branches of the people assigned it today or later.
	err = tx.QueryRow(ctx, `SELECT x.daily_cap_minutes, x.source, x.name FROM (
		  SELECT b.state_code FROM branches b WHERE b.default_shift_id = $1
		  UNION ALL
		  SELECT b.state_code FROM employee_shift_assignments a
		    JOIN employee_positions p ON p.tenant_id = a.tenant_id AND p.employee_id = a.employee_id
		     AND p.effective_from <= greatest(a.effective_from, $2::date) AND (p.effective_to IS NULL OR p.effective_to > greatest(a.effective_from, $2::date))
		    JOIN branches b ON b.tenant_id = p.tenant_id AND b.id = p.branch_id
		   WHERE a.shift_id = $1 AND (a.effective_to IS NULL OR a.effective_to > $2::date)) u
		JOIN app.attendance_state_rules x ON x.state_code = coalesce((SELECT y.state_code FROM app.attendance_state_rules y WHERE y.state_code = u.state_code), '*')
		ORDER BY x.daily_cap_minutes LIMIT 1`, *id, today).Scan(&limit, &source, &state)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if s.worked() > limit {
		return module.Invalid("/startTime", "daily_cap", fmt.Sprintf("The shift is worked for %s, more than the %s daily limit of %s for %s, where it is used. Source: %s.",
			hours(s.worked()), state, hours(limit), state, source))
	}
	return nil
}

func hours(m int) string {
	if m%60 == 0 {
		return fmt.Sprintf("%d h", m/60)
	}
	return fmt.Sprintf("%d h %d min", m/60, m%60)
}

func shiftRefusal(err error) error {
	switch db.SQLState(err) {
	case db.StateUnique:
		return module.Conflict("duplicate_name", "A shift with this name already exists")
	case db.StateCheck:
		return module.Invalid("", "invalid", "The shift's times are not valid.")
	}
	return err
}

func weekdays(w []api.ShiftWeekday) []int {
	out := slices.Clone(w)
	slices.Sort(out)
	return slices.Compact(out)
}

func (h *Handlers) ListShifts(ctx context.Context, _ api.ListShiftsRequestObject) (api.ListShiftsResponseObject, error) {
	out := api.ShiftList{Data: []api.Shift{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+shiftCols+` FROM shifts s ORDER BY NOT s.active, lower(s.name), s.id`)
		if err != nil {
			return err
		}
		for rows.Next() {
			s, _, err := scanShift(rows)
			if err != nil {
				rows.Close()
				return err
			}
			out.Data = append(out.Data, s)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		out.Rules, err = stateRules(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListShifts200JSONResponse{Body: out}, nil
}

func (h *Handlers) CreateShift(ctx context.Context, req api.CreateShiftRequestObject) (api.CreateShiftResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	p := req.Body
	shape := shiftShape{kind: string(p.Kind), start: p.StartTime, end: p.EndTime, weekdays: weekdays(p.Weekdays),
		coreStart: p.CoreStart, coreEnd: p.CoreEnd, netMinutes: p.NetMinutes, name: strings.TrimSpace(p.Name)}
	if p.BreakMinutes != nil {
		shape.breakMinutes = *p.BreakMinutes
	}
	var s api.Shift
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		if shape.name == "" {
			return module.Invalid("/name", "required", "Enter a name.")
		}
		if err := shape.check(ctx, tx, nil); err != nil {
			return err
		}
		var id openapi_types.UUID
		if _, err := tx.Exec(ctx, `SAVEPOINT shift`); err != nil {
			return err
		}
		err := tx.QueryRow(ctx, `INSERT INTO shifts (tenant_id, name, kind, start_time, end_time, break_minutes, weekdays, core_start, core_end, net_minutes)
			VALUES ($1, $2, $3, $4::time, $5::time, $6, $7::smallint[], $8::time, $9::time, $10) RETURNING id`,
			b.TenantID, shape.name, shape.kind, shape.start, shape.end, shape.breakMinutes, shape.weekdays, shape.coreStart, shape.coreEnd, shape.netMinutes).Scan(&id)
		if err != nil {
			if _, rerr := tx.Exec(ctx, `ROLLBACK TO SAVEPOINT shift`); rerr != nil {
				return rerr
			}
			return shiftRefusal(err)
		}
		if s, v, err = oneShift(ctx, tx, id); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "shift.created", "shift", id.String(), map[string]string{"name": s.Name, "times": s.StartTime + "-" + s.EndTime})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateShift201JSONResponse{Body: s, Headers: api.CreateShift201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/shifts/%s", s.Id)}}, nil
}

func (h *Handlers) UpdateShift(ctx context.Context, req api.UpdateShiftRequestObject) (api.UpdateShiftResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	p := req.Body
	var s api.Shift
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT 1 FROM shifts WHERE id = $1 FOR NO KEY UPDATE`, req.ShiftId); err != nil {
			return err
		}
		cur, at, err := oneShift(ctx, tx, req.ShiftId)
		if err != nil {
			return err
		}
		if !at.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		shape := shiftShape{kind: string(cur.Kind), start: cur.StartTime, end: cur.EndTime, breakMinutes: cur.BreakMinutes, weekdays: cur.Weekdays,
			coreStart: cur.CoreStart, coreEnd: cur.CoreEnd, name: cur.Name}
		if cur.Kind == api.ShiftKindFlexi {
			shape.netMinutes = module.Ptr(cur.NetMinutes)
		}
		if p.Name != nil {
			shape.name = strings.TrimSpace(*p.Name)
		}
		if p.StartTime != nil {
			shape.start = *p.StartTime
		}
		if p.EndTime != nil {
			shape.end = *p.EndTime
		}
		if p.BreakMinutes != nil {
			shape.breakMinutes = *p.BreakMinutes
		}
		if p.Weekdays != nil {
			shape.weekdays = weekdays(*p.Weekdays)
		}
		if p.CoreStart != nil {
			shape.coreStart = p.CoreStart
		}
		if p.CoreEnd != nil {
			shape.coreEnd = p.CoreEnd
		}
		if p.NetMinutes != nil {
			shape.netMinutes = p.NetMinutes
		}
		active := cur.Active
		if p.Active != nil {
			active = *p.Active
		}
		if shape.name == "" {
			return module.Invalid("/name", "required", "Enter a name.")
		}
		if err := shape.check(ctx, tx, &req.ShiftId); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SAVEPOINT shift`); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE shifts SET name = $2, start_time = $3::time, end_time = $4::time, break_minutes = $5, weekdays = $6::smallint[],
			core_start = $7::time, core_end = $8::time, net_minutes = $9, active = $10 WHERE id = $1`,
			req.ShiftId, shape.name, shape.start, shape.end, shape.breakMinutes, shape.weekdays, shape.coreStart, shape.coreEnd, shape.netMinutes, active); err != nil {
			if _, rerr := tx.Exec(ctx, `ROLLBACK TO SAVEPOINT shift`); rerr != nil {
				return rerr
			}
			return shiftRefusal(err)
		}
		if s, v, err = oneShift(ctx, tx, req.ShiftId); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "shift.updated", "shift", s.Id.String(), map[string]string{"name": s.Name, "times": s.StartTime + "-" + s.EndTime,
			"active": fmt.Sprint(s.Active)})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UpdateShift200JSONResponse{Body: s, Headers: api.UpdateShift200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// ---- A branch's shift ----

func (h *Handlers) SetBranchDefaultShift(ctx context.Context, req api.SetBranchDefaultShiftRequestObject) (api.SetBranchDefaultShiftResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	var br api.Branch
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		var state *string
		if err := tx.QueryRow(ctx, `SELECT state_code FROM branches WHERE id = $1`, req.BranchId).Scan(&state); errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if id := req.Body.ShiftId; id != nil {
			s, found, err := lookupShift(ctx, tx, *id)
			if err != nil {
				return err
			}
			if !found {
				return module.Invalid("/shiftId", "not_found", "The shift no longer exists.")
			}
			if !s.Active {
				return module.Invalid("/shiftId", "inactive", "This shift is inactive. Choose an active shift.")
			}
			var limit int
			var source, name string
			if err := tx.QueryRow(ctx, `SELECT daily_cap_minutes, source, name FROM app.attendance_state_rules
				WHERE state_code = coalesce((SELECT state_code FROM app.attendance_state_rules WHERE state_code = $1), '*')`, state).Scan(&limit, &source, &name); err != nil {
				return err
			}
			if s.NetMinutes > limit {
				return module.Invalid("/shiftId", "daily_cap", fmt.Sprintf("The shift is worked for %s, more than the daily limit of %s for %s. Source: %s.",
					hours(s.NetMinutes), hours(limit), name, source))
			}
		}
		row := tx.QueryRow(ctx, `SELECT id, code, name, city, state, state_code, default_shift_id, status, is_head_office, updated_at FROM app.app_set_branch_shift($1, $2)`,
			req.BranchId, req.Body.ShiftId)
		var status string
		if err := row.Scan(&br.Id, &br.Code, &br.Name, &br.City, &br.State, &br.StateCode, &br.DefaultShiftId, &status, &br.HeadOffice, &v); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return module.NotFound()
			}
			return err
		}
		br.Status, br.Version = api.ActiveStatus(status), module.ETag(v)
		shift := "none"
		if req.Body.ShiftId != nil {
			shift = req.Body.ShiftId.String()
		}
		return auditDetails(ctx, tx, b, "branch.default_shift_set", "branch", br.Id.String(), map[string]string{"shift": shift})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SetBranchDefaultShift200JSONResponse{Body: br, Headers: api.SetBranchDefaultShift200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// lookupShift is a shift named in a request body: a missing one is a field error, not a 404.
func lookupShift(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Shift, bool, error) {
	s, _, err := scanShift(tx.QueryRow(ctx, `SELECT `+shiftCols+` FROM shifts s WHERE s.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return s, false, nil
	}
	return s, err == nil, err
}

// ---- An employee's shifts ----

func shiftRefOf(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.ShiftRef, error) {
	var r api.ShiftRef
	var kind string
	err := tx.QueryRow(ctx, `SELECT id, name, kind, to_char(start_time, 'HH24:MI'), to_char(end_time, 'HH24:MI') FROM shifts WHERE id = $1`, id).
		Scan(&r.Id, &r.Name, &kind, &r.StartTime, &r.EndTime)
	r.Kind = api.ShiftKind(kind)
	return r, err
}

func readAssignments(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.ShiftAssignments, error) {
	out := api.ShiftAssignments{Data: []api.ShiftAssignment{}, CurrentFrom: api.ShiftAssignmentsCurrentFromNone}
	rows, err := tx.Query(ctx, `SELECT a.id, a.effective_from, a.effective_to, a.created_at, s.id, s.name, s.kind, to_char(s.start_time, 'HH24:MI'), to_char(s.end_time, 'HH24:MI')
		FROM employee_shift_assignments a JOIN shifts s ON s.tenant_id = a.tenant_id AND s.id = a.shift_id
		WHERE a.employee_id = $1 ORDER BY a.effective_from DESC, a.id`, employee)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var a api.ShiftAssignment
		var from time.Time
		var to *time.Time
		var kind string
		if err := rows.Scan(&a.Id, &from, &to, &a.CreatedAt, &a.Shift.Id, &a.Shift.Name, &kind, &a.Shift.StartTime, &a.Shift.EndTime); err != nil {
			rows.Close()
			return out, err
		}
		a.Shift.Kind = api.ShiftKind(kind)
		a.EffectiveFrom = openapi_types.Date{Time: from}
		if to != nil {
			a.EffectiveTo = &openapi_types.Date{Time: *to}
		}
		a.CreatedAt = a.CreatedAt.UTC()
		out.Data = append(out.Data, a)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return out, err
	}
	days, err := readShiftDays(ctx, tx, employee, today, today)
	if err != nil {
		return out, err
	}
	if d := days[today.Format(time.DateOnly)]; d != nil {
		out.Current = &api.ShiftRef{Id: d.id, Name: d.name, Kind: api.ShiftKind(d.kind), StartTime: minutesClock(d.start), EndTime: minutesClock(d.end)}
		out.CurrentFrom = api.ShiftAssignmentsCurrentFromBranch
		if d.fromAssignment {
			out.CurrentFrom = api.ShiftAssignmentsCurrentFromAssignment
		}
	}
	return out, nil
}

func minutesClock(m int) string { return fmt.Sprintf("%02d:%02d", m/60, m%60) }

func (h *Handlers) ListShiftAssignments(ctx context.Context, req api.ListShiftAssignmentsRequestObject) (api.ListShiftAssignmentsResponseObject, error) {
	var out api.ShiftAssignments
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := leave.CoveredEmployee(ctx, tx, readCodes, req.EmployeeId); err != nil {
			return err
		}
		var err error
		out, err = readAssignments(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListShiftAssignments200JSONResponse{Body: out}, nil
}

func (h *Handlers) AssignShift(ctx context.Context, req api.AssignShiftRequestObject) (api.AssignShiftResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	from := req.Body.EffectiveFrom.Time
	var a api.ShiftAssignment
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := leave.CoveredEmployee(ctx, tx, []string{manageCode}, req.EmployeeId); err != nil {
			return err
		}
		if err := lock(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		s, found, err := lookupShift(ctx, tx, req.Body.ShiftId)
		if err != nil {
			return err
		}
		if !found {
			return module.Invalid("/shiftId", "not_found", "The shift no longer exists.")
		}
		if !s.Active {
			return module.Invalid("/shiftId", "inactive", "This shift is inactive. Choose an active shift.")
		}
		var limit int
		var source, state string
		if err := tx.QueryRow(ctx, `SELECT d.daily_cap_minutes, d.cap_source, x.name FROM app.employee_shift_days($1, $2, $2) d
			JOIN app.attendance_state_rules x ON x.state_code = d.state_code`, req.EmployeeId, from).Scan(&limit, &source, &state); err != nil {
			return err
		}
		if s.NetMinutes > limit {
			return module.Invalid("/shiftId", "daily_cap", fmt.Sprintf("The shift is worked for %s, more than the daily limit of %s for %s. Source: %s.",
				hours(s.NetMinutes), hours(limit), state, source))
		}
		// An open assignment that began earlier ends where this one starts.
		var openID *openapi_types.UUID
		var openFrom *time.Time
		if err := tx.QueryRow(ctx, `SELECT id, effective_from FROM employee_shift_assignments WHERE employee_id = $1 AND effective_to IS NULL`, req.EmployeeId).
			Scan(&openID, &openFrom); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if openID != nil {
			if !openFrom.Before(from) {
				return module.Invalid("/effectiveFrom", "overlap", "The current shift starts on or after this date. Choose a later date.")
			}
			if _, err := tx.Exec(ctx, `UPDATE employee_shift_assignments SET effective_to = $2 WHERE id = $1`, *openID, from); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `SAVEPOINT assign`); err != nil {
			return err
		}
		var to *time.Time
		err = tx.QueryRow(ctx, `INSERT INTO employee_shift_assignments (tenant_id, employee_id, shift_id, effective_from) VALUES ($1, $2, $3, $4)
			RETURNING id, effective_from, effective_to, created_at`, b.TenantID, req.EmployeeId, req.Body.ShiftId, from).Scan(&a.Id, &from, &to, &a.CreatedAt)
		if err != nil {
			if _, rerr := tx.Exec(ctx, `ROLLBACK TO SAVEPOINT assign`); rerr != nil {
				return rerr
			}
			switch db.SQLState(err) {
			case stateNightSafeguards:
				return module.Conflict("night_safeguards_missing",
					"This shift falls in the state's night hours: the night safeguards must be confirmed and the employee's written consent recorded first")
			case "23P01":
				return module.Invalid("/effectiveFrom", "overlap", "Another assignment covers this date.")
			case db.StateCheck:
				return module.Invalid("/shiftId", "inactive", "This shift is inactive. Choose an active shift.")
			}
			return err
		}
		a.EffectiveFrom, a.CreatedAt = openapi_types.Date{Time: from}, a.CreatedAt.UTC()
		if a.Shift, err = shiftRefOf(ctx, tx, req.Body.ShiftId); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "shift.assigned", "employee", req.EmployeeId.String(),
			map[string]string{"shift": s.Name, "from": from.Format(time.DateOnly)})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AssignShift201JSONResponse{Body: a, Headers: api.AssignShift201ResponseHeaders{
		ETag: module.Ptr(module.ETag(a.CreatedAt)), Location: module.Location("/employees/%s/shift-assignments", req.EmployeeId)}}, nil
}

// ---- Settings ----

func readSettings(ctx context.Context, tx db.Tx) (api.AttendanceSettings, time.Time, error) {
	var s api.AttendanceSettings
	var v time.Time
	var items []string
	// The source is the latest version's (IMP-152), else the area's default.
	err := tx.QueryRow(ctx, `SELECT a.grace_minutes, a.half_day_minutes, a.absent_flag_enabled, a.early_leave_minutes, a.missed_checkout_flag_days, a.correction_days, a.flag_review_day, a.overtime_weekly_minutes,
		a.overtime_rate_percent, a.overtime_day_divisor, a.overtime_daily_minutes, a.devices_enabled,
		a.safeguards, a.safeguards_confirmed_at,
		(SELECT u.display_name FROM users u WHERE u.id = a.safeguards_confirmed_by), a.updated_at,
		coalesce((SELECT v.source FROM policy_setting_versions v WHERE v.area = 'attendance' ORDER BY v.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'attendance'))
		FROM attendance_settings a WHERE a.tenant_id = app.current_tenant_id()`).Scan(&s.GraceMinutes, &s.HalfDayMinutes, &s.AbsentFlagEnabled,
		&s.EarlyLeaveMinutes, &s.MissedCheckOutFlagDays, &s.CorrectionDays, &s.FlagReviewDay, &s.OvertimeWeeklyMinutes,
		&s.OvertimeRatePercent, &s.OvertimeDayDivisor, &s.OvertimeDailyMinutes, &s.DevicesEnabled, &items, &s.Safeguards.ConfirmedAt, &s.Safeguards.ConfirmedBy, &v, &s.Source)
	if err != nil {
		return s, v, err
	}
	s.Safeguards.Items = []api.SafeguardItem{}
	for _, k := range safeguardItems {
		if slices.Contains(items, k) {
			s.Safeguards.Items = append(s.Safeguards.Items, api.SafeguardItem(k))
		}
	}
	s.Safeguards.Complete = s.Safeguards.ConfirmedAt != nil && len(s.Safeguards.Items) == len(safeguardItems)
	if s.Safeguards.ConfirmedAt != nil {
		s.Safeguards.ConfirmedAt = module.Ptr(s.Safeguards.ConfirmedAt.UTC())
	}
	s.Safeguards.Rule = nightRule
	s.Version = module.ETag(v)
	// UX-C-032 (D-82): the attendance policy the pages link.
	if s.PolicyDocument, err = readPolicyDocument(ctx, tx); err != nil {
		return s, v, err
	}
	s.Rules, err = stateRules(ctx, tx)
	return s, v, err
}

func (h *Handlers) GetAttendanceSettings(ctx context.Context, _ api.GetAttendanceSettingsRequestObject) (api.GetAttendanceSettingsResponseObject, error) {
	var s api.AttendanceSettings
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		var err error
		s, v, err = readSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetAttendanceSettings200JSONResponse{Body: s, Headers: api.GetAttendanceSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func (h *Handlers) UpdateAttendanceSettings(ctx context.Context, req api.UpdateAttendanceSettingsRequestObject) (api.UpdateAttendanceSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	var s api.AttendanceSettings
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		g, half, absent := req.Body.GraceMinutes, req.Body.HalfDayMinutes, req.Body.AbsentFlagEnabled
		if g < 0 || g > 120 {
			return module.Invalid("/graceMinutes", "out_of_range", "Give 0 to 120 minutes.")
		}
		// IMP-156: the half-day threshold (0 turns half-day flags off) and the "Absent?" flag; left
		// out, unchanged.
		if half != nil && (*half < 0 || *half > 720) {
			return module.Invalid("/halfDayMinutes", "out_of_range", "Give 0 to 720 minutes (0 turns half-day flags off).")
		}
		// Z-32a (D-22b (1), (2)): the early-leave minutes (0 turns the mark off) and the missed
		// check-out days; left out, unchanged.
		early, missed := req.Body.EarlyLeaveMinutes, req.Body.MissedCheckOutFlagDays
		if early != nil && (*early < 0 || *early > 240) {
			return module.Invalid("/earlyLeaveMinutes", "out_of_range", "Give 0 to 240 minutes (0 turns the early-leave mark off).")
		}
		if missed != nil && (*missed < 1 || *missed > 30) {
			return module.Invalid("/missedCheckOutFlagDays", "out_of_range", "Give 1 to 30 working days.")
		}
		// KL-119 (D-22b (3); IMP-388): how far back a correction may go, 1 to 60 days; left out, unchanged.
		window := req.Body.CorrectionDays
		if window != nil && (*window < 1 || *window > 60) {
			return module.Invalid("/correctionDays", "out_of_range", "Give 1 to 60 days.")
		}
		// Z-32e (KL-126): the day of the month HR is reminded of last month's flags; 0 turns it off.
		review := req.Body.FlagReviewDay
		if review != nil && (*review < 0 || *review > 28) {
			return module.Invalid("/flagReviewDay", "out_of_range", "Give a day from 1 to 28, or 0 to turn the reminder off.")
		}
		// Z-32g1 (D-22b (5)): the weekly overtime limit, 10 to 72 hours.
		weekly := req.Body.OvertimeWeeklyMinutes
		if weekly != nil && (*weekly < 600 || *weekly > 4320) {
			return module.Invalid("/overtimeWeeklyMinutes", "out_of_range", "Give 600 to 4320 minutes (10 to 72 hours).")
		}
		// Z-32g3 (D-22b (5)): the overtime pay rate, provisional defaults for the adviser.
		rate, divisor, daily := req.Body.OvertimeRatePercent, req.Body.OvertimeDayDivisor, req.Body.OvertimeDailyMinutes
		if rate != nil && (*rate < 100 || *rate > 400) {
			return module.Invalid("/overtimeRatePercent", "out_of_range", "Give 100 to 400 percent.")
		}
		if divisor != nil && (*divisor < 20 || *divisor > 31) {
			return module.Invalid("/overtimeDayDivisor", "out_of_range", "Give 20 to 31 days.")
		}
		if daily != nil && (*daily < 360 || *daily > 720) {
			return module.Invalid("/overtimeDailyMinutes", "out_of_range", "Give 360 to 720 minutes (6 to 12 hours).")
		}
		tag, err := tx.Exec(ctx, `UPDATE attendance_settings SET grace_minutes = $2, half_day_minutes = coalesce($3, half_day_minutes),
			absent_flag_enabled = coalesce($4, absent_flag_enabled), early_leave_minutes = coalesce($5, early_leave_minutes),
			missed_checkout_flag_days = coalesce($6, missed_checkout_flag_days), flag_review_day = coalesce($7, flag_review_day),
			overtime_weekly_minutes = coalesce($8, overtime_weekly_minutes), overtime_rate_percent = coalesce($9, overtime_rate_percent),
			overtime_day_divisor = coalesce($10, overtime_day_divisor), overtime_daily_minutes = coalesce($11, overtime_daily_minutes),
			devices_enabled = coalesce($12, devices_enabled), correction_days = coalesce($13, correction_days)
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, g, half, absent, early, missed, review, weekly, rate, divisor, daily, req.Body.DevicesEnabled, window)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, v, err = readSettings(ctx, tx); err != nil {
			return err
		}
		details := map[string]string{"graceMinutes": fmt.Sprint(g)}
		if half != nil {
			details["halfDayMinutes"] = fmt.Sprint(*half)
		}
		if absent != nil {
			details["absentFlagEnabled"] = fmt.Sprint(*absent)
		}
		if early != nil {
			details["earlyLeaveMinutes"] = fmt.Sprint(*early)
		}
		if missed != nil {
			details["missedCheckOutFlagDays"] = fmt.Sprint(*missed)
		}
		if window != nil {
			details["correctionDays"] = fmt.Sprint(*window)
		}
		if review != nil {
			details["flagReviewDay"] = fmt.Sprint(*review)
		}
		if weekly != nil {
			details["overtimeWeeklyMinutes"] = fmt.Sprint(*weekly)
		}
		// Z-33b (D-22): biometric devices on or off.
		if d := req.Body.DevicesEnabled; d != nil {
			details["devicesEnabled"] = fmt.Sprint(*d)
		}
		for k, x := range map[string]*int{"overtimeRatePercent": rate, "overtimeDayDivisor": divisor, "overtimeDailyMinutes": daily} {
			if x != nil {
				details[k] = fmt.Sprint(*x)
			}
		}
		return auditDetails(ctx, tx, b, "attendance.settings_updated", "attendance_settings", b.TenantID, details)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateAttendanceSettings200JSONResponse{Body: s, Headers: api.UpdateAttendanceSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func (h *Handlers) ConfirmNightSafeguards(ctx context.Context, req api.ConfirmNightSafeguardsRequestObject) (api.ConfirmNightSafeguardsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	items := []string{}
	for _, it := range req.Body.Items {
		if !slices.Contains(safeguardItems, string(it)) {
			return answerInvalid(ctx, "/items", "invalid", "Choose from the listed safeguards.")
		}
		if !slices.Contains(items, string(it)) {
			items = append(items, string(it))
		}
	}
	var s api.AttendanceSettings
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE attendance_settings SET safeguards = $1, safeguards_confirmed_at = now(), safeguards_confirmed_by = app.current_user_id()
			WHERE tenant_id = app.current_tenant_id()`, items); err != nil {
			return err
		}
		var err error
		if s, v, err = readSettings(ctx, tx); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "attendance.night_safeguards_confirmed", "attendance_settings", b.TenantID,
			map[string]string{"items": strings.Join(items, ","), "complete": fmt.Sprint(s.Safeguards.Complete)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ConfirmNightSafeguards200JSONResponse{Body: s, Headers: api.ConfirmNightSafeguards200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func answerInvalid(ctx context.Context, pointer, code, msg string) (problem, error) {
	p, _, err := answer(ctx, module.Invalid(pointer, code, msg))
	return p, err
}

// ---- Night-work consent ----

// crossesWindow is whether a shift overlaps a daily window, either crossing midnight: the same
// rule as app.shift_crosses_window.
func crossesWindow(start, end, from, to int) bool {
	if end <= start {
		end += 1440
	}
	if to <= from {
		to += 1440
	}
	for _, k := range []int{-1440, 0, 1440} {
		if start < to+k && from+k < end {
			return true
		}
	}
	return false
}

// endNightAssignments ends, on the day consent is revoked, the employee's assignments in
// progress whose shift crosses the night window of their state: revoking ends their
// eligibility (spec item 4). One that would start on or after that day is refused, as an
// assignment cannot be withdrawn; it is gender-neutral, as consent is recorded only for night work.
func endNightAssignments(ctx context.Context, tx db.Tx, employee openapi_types.UUID, on time.Time) error {
	var from, to string
	if err := tx.QueryRow(ctx, `SELECT to_char(night_start, 'HH24:MI'), to_char(night_end, 'HH24:MI') FROM app.employee_night_rule($1, $2)`, employee, on).
		Scan(&from, &to); err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `SELECT a.id, a.effective_from, to_char(s.start_time, 'HH24:MI'), to_char(s.end_time, 'HH24:MI')
		FROM employee_shift_assignments a JOIN shifts s ON s.tenant_id = a.tenant_id AND s.id = a.shift_id
		WHERE a.employee_id = $1 AND (a.effective_to IS NULL OR a.effective_to > $2) ORDER BY a.effective_from`, employee, on)
	if err != nil {
		return err
	}
	type open struct {
		id   openapi_types.UUID
		from time.Time
	}
	var ending []open
	for rows.Next() {
		var o open
		var s, e string
		if err := rows.Scan(&o.id, &o.from, &s, &e); err != nil {
			rows.Close()
			return err
		}
		if crossesWindow(clockMinutes(s), clockMinutes(e), clockMinutes(from), clockMinutes(to)) {
			ending = append(ending, o)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, o := range ending {
		if !o.from.Before(on) {
			return module.Conflict("night_assignment_scheduled", "A night shift starts on or after this date; consent cannot be revoked before it")
		}
		if _, err := tx.Exec(ctx, `UPDATE employee_shift_assignments SET effective_to = $2 WHERE id = $1`, o.id, on); err != nil {
			return err
		}
	}
	// Z-32h: rosters holding a night shift end too.
	return endNightRosters(ctx, tx, employee, on, from, to)
}

func readConsent(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (api.NightConsent, error) {
	out := api.NightConsent{History: []api.NightConsentRecord{}}
	rows, err := tx.Query(ctx, `SELECT id, given_on, revoked_on FROM night_consents WHERE employee_id = $1 ORDER BY given_on DESC, created_at DESC`, employee)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var r api.NightConsentRecord
		var given time.Time
		var revoked *time.Time
		if err := rows.Scan(&r.Id, &given, &revoked); err != nil {
			return out, err
		}
		r.GivenOn = openapi_types.Date{Time: given}
		if revoked != nil {
			r.RevokedOn = &openapi_types.Date{Time: *revoked}
		} else {
			out.InForce = true
		}
		out.History = append(out.History, r)
	}
	return out, rows.Err()
}

func (h *Handlers) GetNightConsent(ctx context.Context, req api.GetNightConsentRequestObject) (api.GetNightConsentResponseObject, error) {
	var out api.NightConsent
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := leave.CoveredEmployee(ctx, tx, readCodes, req.EmployeeId); err != nil {
			return err
		}
		var err error
		out, err = readConsent(ctx, tx, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetNightConsent200JSONResponse{Body: out}, nil
}

func (h *Handlers) RecordNightConsent(ctx context.Context, req api.RecordNightConsentRequestObject) (api.RecordNightConsentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	on := req.Body.Date.Time
	var out api.NightConsent
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := leave.CoveredEmployee(ctx, tx, []string{manageCode}, req.EmployeeId); err != nil {
			return err
		}
		if err := lock(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		var openID *openapi_types.UUID
		var given *time.Time
		if err := tx.QueryRow(ctx, `SELECT id, given_on FROM night_consents WHERE employee_id = $1 AND revoked_on IS NULL`, req.EmployeeId).
			Scan(&openID, &given); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		var action string
		switch req.Body.Action {
		case api.Give:
			if openID != nil {
				return module.Conflict("already_given", "Written consent is already recorded")
			}
			var id openapi_types.UUID
			if err := tx.QueryRow(ctx, `INSERT INTO night_consents (tenant_id, employee_id, given_on) VALUES ($1, $2, $3) RETURNING id`,
				b.TenantID, req.EmployeeId, on).Scan(&id); err != nil {
				return err
			}
			action = "attendance.night_consent_recorded"
		case api.Revoke:
			if openID == nil {
				return module.Conflict("not_given", "No written consent is in force")
			}
			if on.Before(*given) {
				return module.Invalid("/date", "invalid", "The consent cannot end before it was given.")
			}
			if _, err := tx.Exec(ctx, `UPDATE night_consents SET revoked_on = $2 WHERE id = $1`, *openID, on); err != nil {
				return err
			}
			if err := endNightAssignments(ctx, tx, req.EmployeeId, on); err != nil {
				return err
			}
			action = "attendance.night_consent_revoked"
		default:
			return module.Invalid("/action", "invalid", "Choose give or revoke.")
		}
		var err error
		if out, err = readConsent(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, action, "employee", req.EmployeeId.String(), map[string]string{"date": on.Format(time.DateOnly)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RecordNightConsent200JSONResponse{Body: out}, nil
}
