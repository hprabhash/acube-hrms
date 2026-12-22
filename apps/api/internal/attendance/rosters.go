package attendance

// Weekly rotating rosters (Z-32h; owner decision D-22b (6)). A roster is one to four weekly
// patterns, Monday to Sunday, each day an active shift or a rest day, repeating from its first
// Monday. While in force it decides each day's shift (app.employee_shift_days, 00182), before the
// assignment and the branch default. A new roster ends the one in force the day before it starts.
// Starting with less than 21 days' notice is allowed, with a warning, never blocked. Rosters never
// reach into an approved payroll month, and night shifts in them need the safeguards and consent
// as assignments do (the database guard, ACB10).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// rosterNoticeDays is D-22b (6)'s notice: a roster starting sooner is set with a warning.
const rosterNoticeDays = 21

func readRosters(ctx context.Context, tx db.Tx, emp openapi_types.UUID, only *openapi_types.UUID) ([]api.Roster, error) {
	rows, err := tx.Query(ctx, `SELECT id, starts_on, ends_on, weeks, created_at FROM employee_rosters
		WHERE employee_id = $1 AND ($2::uuid IS NULL OR id = $2) ORDER BY starts_on DESC LIMIT 500`, emp, only)
	if err != nil {
		return nil, err
	}
	type raw struct {
		r     api.Roster
		weeks [][]*openapi_types.UUID
	}
	var all []raw
	ids := map[openapi_types.UUID]bool{}
	for rows.Next() {
		var x raw
		var starts time.Time
		var ends *time.Time
		var weeks []byte
		if err := rows.Scan(&x.r.Id, &starts, &ends, &weeks, &x.r.CreatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		if err := json.Unmarshal(weeks, &x.weeks); err != nil {
			rows.Close()
			return nil, err
		}
		x.r.StartsOn, x.r.CreatedAt = openapi_types.Date{Time: starts}, x.r.CreatedAt.UTC()
		if ends != nil {
			x.r.EndsOn = &openapi_types.Date{Time: *ends}
		}
		for _, w := range x.weeks {
			for _, d := range w {
				if d != nil {
					ids[*d] = true
				}
			}
		}
		all = append(all, x)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	shifts := map[openapi_types.UUID]api.DayShift{}
	for id := range ids {
		var s api.DayShift
		if err := tx.QueryRow(ctx, `SELECT id, name, to_char(start_time, 'HH24:MI'), to_char(end_time, 'HH24:MI') FROM shifts WHERE id = $1`, id).
			Scan(&s.Id, &s.Name, &s.StartTime, &s.EndTime); err != nil {
			return nil, err
		}
		shifts[id] = s
	}
	out := make([]api.Roster, 0, len(all))
	for _, x := range all {
		x.r.Weeks = make([][]*api.RosterDay, len(x.weeks))
		for i, w := range x.weeks {
			x.r.Weeks[i] = make([]*api.RosterDay, len(w))
			for j, d := range w {
				if d != nil {
					s := shifts[*d]
					x.r.Weeks[i][j] = &s
				}
			}
		}
		out = append(out, x.r)
	}
	return out, nil
}

func (h *Handlers) ListRosters(ctx context.Context, req api.ListRostersRequestObject) (api.ListRostersResponseObject, error) {
	var out []api.Roster
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := leave.CoveredEmployee(ctx, tx, readCodes, req.EmployeeId); err != nil {
			return err
		}
		var err error
		out, err = readRosters(ctx, tx, req.EmployeeId, nil)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListRosters200JSONResponse{Body: api.RosterList{Data: out}}, nil
}

func (h *Handlers) SetRoster(ctx context.Context, req api.SetRosterRequestObject) (api.SetRosterResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	starts := req.Body.StartsOn.Time
	out := api.RosterSet{Warnings: []api.RosterWarning{}}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := leave.CoveredEmployee(ctx, tx, []string{manageCode}, req.EmployeeId); err != nil {
			return err
		}
		if err := lock(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		if starts.Weekday() != time.Monday {
			return module.Invalid("/startsOn", "not_monday", "A roster starts on a Monday.")
		}
		weeks := req.Body.Weeks
		if len(weeks) < 1 || len(weeks) > 4 {
			return module.Invalid("/weeks", "invalid", "Give 1 to 4 weeks.")
		}
		var limit int
		var source, state string
		if err := tx.QueryRow(ctx, `SELECT d.daily_cap_minutes, d.cap_source, x.name FROM app.employee_shift_days($1, $2, $2) d
			JOIN app.attendance_state_rules x ON x.state_code = d.state_code`, req.EmployeeId, starts).Scan(&limit, &source, &state); err != nil {
			return err
		}
		working := 0
		seen := map[openapi_types.UUID]bool{}
		for i, w := range weeks {
			if len(w) != 7 {
				return module.Invalid(fmt.Sprintf("/weeks/%d", i), "invalid", "A week has 7 days, Monday to Sunday.")
			}
			for j, d := range w {
				if d == nil {
					continue
				}
				working++
				if seen[*d] {
					continue
				}
				seen[*d] = true
				at := fmt.Sprintf("/weeks/%d/%d", i, j)
				s, found, err := lookupShift(ctx, tx, *d)
				if err != nil {
					return err
				}
				if !found {
					return module.Invalid(at, "not_found", "The shift no longer exists.")
				}
				if !s.Active {
					return module.Invalid(at, "inactive", "This shift is inactive. Choose an active shift.")
				}
				if s.NetMinutes > limit {
					return module.Invalid(at, "daily_cap", fmt.Sprintf("%s is worked for %s, more than the daily limit of %s for %s. Source: %s.",
						s.Name, hours(s.NetMinutes), hours(limit), state, source))
				}
			}
		}
		if working == 0 {
			return module.Invalid("/weeks", "no_working_day", "Give at least one working day.")
		}
		if closed, err := closedThrough(ctx, tx); err != nil {
			return err
		} else if frozen(starts, closed) {
			return module.Conflict("period_closed", "The payroll for that month is approved: a roster cannot start in it")
		}
		// The roster in force ends the day before; one starting on or after this date stays.
		var openID *openapi_types.UUID
		var openStarts *time.Time
		if err := tx.QueryRow(ctx, `SELECT id, starts_on FROM employee_rosters WHERE employee_id = $1 AND (ends_on IS NULL OR ends_on >= $2)
			ORDER BY starts_on DESC LIMIT 1`, req.EmployeeId, starts).Scan(&openID, &openStarts); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if openID != nil {
			if !openStarts.Before(starts) {
				return module.Conflict("roster_scheduled", "A roster starts on or after this date. End it first")
			}
			if _, err := tx.Exec(ctx, `UPDATE employee_rosters SET ends_on = $2 WHERE id = $1`, *openID, starts.AddDate(0, 0, -1)); err != nil {
				return err
			}
		}
		raw, err := json.Marshal(weeks)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SAVEPOINT roster`); err != nil {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO employee_rosters (tenant_id, employee_id, starts_on, weeks) VALUES ($1, $2, $3, $4) RETURNING id`,
			b.TenantID, req.EmployeeId, starts, raw).Scan(&id); err != nil {
			if _, rerr := tx.Exec(ctx, `ROLLBACK TO SAVEPOINT roster`); rerr != nil {
				return rerr
			}
			if db.SQLState(err) == stateNightSafeguards {
				return module.Conflict("night_safeguards_missing",
					"A shift in this roster falls in the state's night hours: the night safeguards must be confirmed and the employee's written consent recorded first")
			}
			return err
		}
		list, err := readRosters(ctx, tx, req.EmployeeId, &id)
		if err != nil {
			return err
		}
		out.Roster = list[0]
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		days := int(starts.Sub(today).Hours() / 24)
		short := days < rosterNoticeDays
		if short {
			msg := fmt.Sprintf("The roster starts in %d days, with less than %d days' notice.", days, rosterNoticeDays)
			if days <= 0 {
				msg = fmt.Sprintf("The roster has already started, without the %d days' notice.", rosterNoticeDays)
			}
			out.Warnings = append(out.Warnings, api.RosterWarning{Code: "short_notice", Message: msg})
		}
		return auditDetails(ctx, tx, b, "attendance.roster_set", "employee", req.EmployeeId.String(), map[string]string{
			"startsOn": starts.Format(time.DateOnly), "weeks": strconv.Itoa(len(weeks)), "shortNotice": strconv.FormatBool(short)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetRoster200JSONResponse{Body: out}, nil
}

func (h *Handlers) EndRoster(ctx context.Context, req api.EndRosterRequestObject) (api.EndRosterResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	ends := req.Body.EndsOn.Time
	var out api.Roster
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := leave.CoveredEmployee(ctx, tx, []string{manageCode}, req.EmployeeId); err != nil {
			return err
		}
		if err := lock(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		var starts time.Time
		var cur *time.Time
		err := tx.QueryRow(ctx, `SELECT starts_on, ends_on FROM employee_rosters WHERE id = $1 AND employee_id = $2`, req.RosterId, req.EmployeeId).Scan(&starts, &cur)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if ends.Before(starts) {
			return module.Invalid("/endsOn", "invalid", "A roster cannot end before it starts.")
		}
		if cur != nil && ends.After(*cur) {
			return module.Invalid("/endsOn", "later", "An ended roster only ends earlier.")
		}
		if closed, err := closedThrough(ctx, tx); err != nil {
			return err
		} else if frozen(ends.AddDate(0, 0, 1), closed) {
			return module.Conflict("period_closed", "The payroll for that month is approved: the roster's days in it cannot change")
		}
		if _, err := tx.Exec(ctx, `UPDATE employee_rosters SET ends_on = $2 WHERE id = $1`, req.RosterId, ends); err != nil {
			return err
		}
		list, err := readRosters(ctx, tx, req.EmployeeId, &req.RosterId)
		if err != nil {
			return err
		}
		out = list[0]
		return auditDetails(ctx, tx, b, "attendance.roster_ended", "employee", req.EmployeeId.String(), map[string]string{"endsOn": ends.Format(time.DateOnly)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.EndRoster200JSONResponse{Body: out}, nil
}

// endNightRosters ends, the day before on, the rosters in force from on that hold a shift crossing
// the employee's state night window, when night-work consent is revoked; one starting on or after
// on refuses the revoke, as an assignment does.
func endNightRosters(ctx context.Context, tx db.Tx, employee openapi_types.UUID, on time.Time, from, to string) error {
	rows, err := tx.Query(ctx, `SELECT DISTINCT r.id, r.starts_on, to_char(s.start_time, 'HH24:MI'), to_char(s.end_time, 'HH24:MI')
		FROM employee_rosters r, jsonb_array_elements(r.weeks) w, jsonb_array_elements(w) x
		  JOIN shifts s ON jsonb_typeof(x) = 'string' AND s.id = (x #>> '{}')::uuid
		WHERE r.employee_id = $1 AND (r.ends_on IS NULL OR r.ends_on >= $2)`, employee, on)
	if err != nil {
		return err
	}
	type open struct {
		id     openapi_types.UUID
		starts time.Time
	}
	var ending []open
	seen := map[openapi_types.UUID]bool{}
	for rows.Next() {
		var o open
		var st, en string
		if err := rows.Scan(&o.id, &o.starts, &st, &en); err != nil {
			rows.Close()
			return err
		}
		if !seen[o.id] && crossesWindow(clockMinutes(st), clockMinutes(en), clockMinutes(from), clockMinutes(to)) {
			seen[o.id] = true
			ending = append(ending, o)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, o := range ending {
		if !o.starts.Before(on) {
			return module.Conflict("night_assignment_scheduled", "A roster with a night shift starts on or after this date; consent cannot be revoked before it")
		}
		if _, err := tx.Exec(ctx, `UPDATE employee_rosters SET ends_on = $2 WHERE id = $1`, o.id, on.AddDate(0, 0, -1)); err != nil {
			return err
		}
	}
	return nil
}
